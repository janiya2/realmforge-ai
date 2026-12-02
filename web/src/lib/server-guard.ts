import crypto from "crypto";
import type { NextRequest } from "next/server";
import {
  AI_CREDIT_COSTS,
  DEFAULT_FREE_CREDITS,
  GNOFORGE_TREASURY_ADDRESS,
  PLAN_TIERS,
  type PlanTierId,
} from "./wallet-vault";

export const QUOTA_COOKIE_NAME = "gnoforge_quota";

export interface QuotaTokenPayload {
  remaining: number;
  tier: PlanTierId;
  wallet: string;
  exp: number;
}

const HMAC_SECRET = crypto
  .createHash("sha256")
  .update(
    `${process.env.GEMINI_API_KEY || "gnoforge-onyx1-dev-secret"}::gnoforge-quota-v1`
  )
  .digest("hex");

// Sliding-window in-memory rate limits & anti-replay claim tracking
const rateBucket = new Map<string, number[]>();
const hackathonGrantBucket = new Map<string, number[]>();
const claimedTxHashes = new Set<string>();

export function getClientKey(req: NextRequest, walletAddress?: string): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  const ip = fwd || realIp || "local";
  const wallet = (walletAddress || req.headers.get("x-gnoforge-wallet") || "").trim().toLowerCase();
  return wallet ? `${ip}:${wallet}` : ip;
}

export function checkSlidingRateLimit(
  key: string,
  maxPerMinute = 15,
  maxPerHour = 90
): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const oneHourAgo = now - 3_600_000;
  const oneMinuteAgo = now - 60_000;

  const existing = (rateBucket.get(key) || []).filter((ts) => ts > oneHourAgo);
  const lastMin = existing.filter((ts) => ts > oneMinuteAgo);

  if (lastMin.length >= maxPerMinute) {
    const oldestMin = lastMin[0] || now;
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((oldestMin + 60_000 - now) / 1000)) };
  }
  if (existing.length >= maxPerHour) {
    const oldestHr = existing[0] || now;
    return { ok: false, retryAfterSec: Math.max(5, Math.ceil((oldestHr + 3_600_000 - now) / 1000)) };
  }

  existing.push(now);
  rateBucket.set(key, existing);

  // Light pruning if map grows large
  if (rateBucket.size > 2000) {
    for (const [k, list] of rateBucket.entries()) {
      if (list.every((ts) => ts <= oneHourAgo)) rateBucket.delete(k);
    }
  }
  return { ok: true };
}

export function checkHackathonGrantLimit(ipKey: string, maxPerDay = 2): boolean {
  const now = Date.now();
  const dayAgo = now - 86_400_000;
  const list = (hackathonGrantBucket.get(ipKey) || []).filter((ts) => ts > dayAgo);
  if (list.length >= maxPerDay) return false;
  list.push(now);
  hackathonGrantBucket.set(ipKey, list);
  return true;
}

export function signQuotaCookie(payload: QuotaTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", HMAC_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function readQuotaCookie(
  req: NextRequest,
  fallbackWallet = ""
): { payload: QuotaTokenPayload; hadValidCookie: boolean } {
  const raw = req.cookies.get(QUOTA_COOKIE_NAME)?.value;
  const defaultPayload: QuotaTokenPayload = {
    remaining: DEFAULT_FREE_CREDITS,
    tier: "free",
    wallet: fallbackWallet,
    exp: Date.now() + 7 * 86_400_000,
  };

  if (!raw || !raw.includes(".")) {
    return { payload: defaultPayload, hadValidCookie: false };
  }

  const [encoded, sig] = raw.split(".");
  if (!encoded || !sig) {
    return { payload: defaultPayload, hadValidCookie: false };
  }

  const expectedSig = crypto.createHmac("sha256", HMAC_SECRET).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { payload: defaultPayload, hadValidCookie: false };
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as QuotaTokenPayload;
    if (!parsed || typeof parsed.remaining !== "number" || Date.now() > parsed.exp) {
      return { payload: defaultPayload, hadValidCookie: false };
    }
    return {
      payload: {
        remaining: Math.max(0, Math.floor(parsed.remaining)),
        tier: parsed.tier in PLAN_TIERS ? parsed.tier : "free",
        wallet: parsed.wallet || fallbackWallet,
        exp: parsed.exp,
      },
      hadValidCookie: true,
    };
  } catch {
    return { payload: defaultPayload, hadValidCookie: false };
  }
}

export function getCostForMode(mode: string): number {
  if (mode === "audit") return AI_CREDIT_COSTS.audit;
  if (mode === "generate_tests") return AI_CREDIT_COSTS.generate_tests;
  if (mode === "explain") return AI_CREDIT_COSTS.explain;
  return AI_CREDIT_COSTS.chat;
}

function normalizeOnyxTxHashParam(rawHash: string): string | null {
  const clean = rawHash.trim();
  if (!clean) return null;
  const noPrefix = clean.replace(/^0x/i, "");
  if (/^[0-9a-f]{64}$/i.test(noPrefix)) {
    return `0x${noPrefix.toUpperCase()}`;
  }
  try {
    const buf = Buffer.from(clean, "base64");
    if (buf.length === 32) {
      return `0x${buf.toString("hex").toUpperCase()}`;
    }
  } catch {
    // ignore invalid base64
  }
  return null;
}

export async function verifyOnyxBoostTx(params: {
  txHash: string;
  tierId: PlanTierId;
  walletAddress?: string;
}): Promise<{ ok: true; height: string } | { ok: false; error: string }> {
  const tier = PLAN_TIERS[params.tierId];
  if (!tier || tier.ugnotCost <= 0) {
    return { ok: false, error: "Invalid paid tier specified." };
  }

  const hashParam = normalizeOnyxTxHashParam(params.txHash);
  if (!hashParam) {
    return { ok: false, error: "Invalid Onyx-1 transaction hash format." };
  }
  if (claimedTxHashes.has(hashParam)) {
    return { ok: false, error: "Transaction hash already verified and claimed." };
  }

  const rpcUrl = process.env.NEXT_PUBLIC_GNO_RPC_URL || "https://rpc.onyx.testnets.gno.land";
  const res = await fetch(`${rpcUrl}/tx?hash=${encodeURIComponent(hashParam)}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    return { ok: false, error: `Onyx-1 RPC /tx lookup failed (HTTP ${res.status}).` };
  }

  const json = (await res.json()) as {
    result?: {
      height?: string;
      tx?: string;
      tx_result?: {
        ResponseBase?: { Error?: unknown; Log?: string };
      };
    };
    error?: { message?: string };
  };

  if (json.error?.message || !json.result) {
    return { ok: false, error: json.error?.message || "Transaction not found yet on Onyx-1." };
  }
  if (json.result.tx_result?.ResponseBase?.Error) {
    return { ok: false, error: "On-chain transaction failed execution." };
  }

  const decodedTx = json.result.tx
    ? Buffer.from(json.result.tx, "base64").toString("utf8")
    : "";
  if (!decodedTx.includes("/bank.MsgSend")) {
    return { ok: false, error: "Transaction is not a /bank.MsgSend payment." };
  }
  if (!decodedTx.includes(GNOFORGE_TREASURY_ADDRESS)) {
    return { ok: false, error: "Transaction recipient does not match Platform Owner Treasury." };
  }
  if (!decodedTx.includes(`${tier.ugnotCost}ugnot`)) {
    return { ok: false, error: `Transaction amount does not include ${tier.ugnotCost}ugnot.` };
  }
  if (params.walletAddress && !decodedTx.includes(params.walletAddress.trim())) {
    return { ok: false, error: "Transaction sender does not match connected wallet address." };
  }

  claimedTxHashes.add(hashParam);
  return { ok: true, height: String(json.result.height || "") };
}
