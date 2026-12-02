import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import type { NextRequest } from "next/server";
import {
  AI_CREDIT_COSTS,
  DEFAULT_FREE_CREDITS,
  PLAN_TIERS,
  REALMFORGE_TREASURY_ADDRESS,
  type PlanTierId,
} from "./wallet-vault";

export const QUOTA_COOKIE_NAME = "realmforge_quota";

export interface QuotaTokenPayload {
  remaining: number;
  tier: PlanTierId;
  wallet: string;
  exp: number;
}

export interface DecodedMsgSend {
  fromAddress: string;
  toAddress: string;
  ugnotAmount: number;
}

interface LedgerQuotaEntry {
  remaining: number;
  tier: PlanTierId;
  wallet: string;
  updatedAt: number;
}

interface SecurityLedgerState {
  quotas: Record<string, LedgerQuotaEntry>;
  claimedTxHashes: Record<
    string,
    { wallet: string; tier: PlanTierId; height: string; claimedAt: number }
  >;
  hackathonGrants: Record<string, number[]>;
  rateBuckets: Record<string, number[]>;
}

const EPHEMERAL_BOOT_SECRET = crypto.randomBytes(32).toString("hex");
const HMAC_SECRET = crypto
  .createHash("sha256")
  .update(
    `${
      process.env.REALMFORGE_QUOTA_SECRET ||
      process.env.GNOFORGE_QUOTA_SECRET ||
      process.env.GEMINI_API_KEY ||
      EPHEMERAL_BOOT_SECRET
    }::realmforge-quota-v2`
  )
  .digest("hex");

const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL || "";
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || "";
const LEDGER_REDIS_KEY = "realmforge:security-ledger:v1";
const LOCAL_LEDGER_PATH = path.join(os.tmpdir(), "realmforge-security-ledger-v1.json");

let memoryLedger: SecurityLedgerState | null = null;
let writeChain: Promise<void> = Promise.resolve();

function createEmptyLedger(): SecurityLedgerState {
  return {
    quotas: {},
    claimedTxHashes: {},
    hackathonGrants: {},
    rateBuckets: {},
  };
}

function normalizeLedger(raw: unknown): SecurityLedgerState {
  if (!raw || typeof raw !== "object") return createEmptyLedger();
  const obj = raw as Partial<SecurityLedgerState>;
  return {
    quotas: obj.quotas && typeof obj.quotas === "object" ? obj.quotas : {},
    claimedTxHashes:
      obj.claimedTxHashes && typeof obj.claimedTxHashes === "object" ? obj.claimedTxHashes : {},
    hackathonGrants:
      obj.hackathonGrants && typeof obj.hackathonGrants === "object" ? obj.hackathonGrants : {},
    rateBuckets: obj.rateBuckets && typeof obj.rateBuckets === "object" ? obj.rateBuckets : {},
  };
}

function pruneLedger(ledger: SecurityLedgerState): void {
  const now = Date.now();
  const oneHourAgo = now - 3_600_000;
  const oneDayAgo = now - 86_400_000;

  for (const [k, list] of Object.entries(ledger.rateBuckets)) {
    const filtered = list.filter((ts) => ts > oneHourAgo);
    if (filtered.length === 0) delete ledger.rateBuckets[k];
    else ledger.rateBuckets[k] = filtered;
  }

  for (const [k, list] of Object.entries(ledger.hackathonGrants)) {
    const filtered = list.filter((ts) => ts > oneDayAgo);
    if (filtered.length === 0) delete ledger.hackathonGrants[k];
    else ledger.hackathonGrants[k] = filtered;
  }

  const quotaKeys = Object.keys(ledger.quotas);
  if (quotaKeys.length > 4000) {
    quotaKeys
      .sort((a, b) => (ledger.quotas[a]?.updatedAt || 0) - (ledger.quotas[b]?.updatedAt || 0))
      .slice(0, quotaKeys.length - 3500)
      .forEach((k) => delete ledger.quotas[k]);
  }
}

async function loadLedger(): Promise<SecurityLedgerState> {
  if (UPSTASH_URL && UPSTASH_TOKEN) {
    try {
      const res = await fetch(`${UPSTASH_URL}/get/${encodeURIComponent(LEDGER_REDIS_KEY)}`, {
        headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as { result?: string | null };
        if (json.result) {
          memoryLedger = normalizeLedger(JSON.parse(json.result));
          return memoryLedger;
        }
      }
    } catch {
      // fall through cleanly to memory/file ledger
    }
  }

  if (memoryLedger) return memoryLedger;

  try {
    if (fs.existsSync(LOCAL_LEDGER_PATH)) {
      const raw = fs.readFileSync(LOCAL_LEDGER_PATH, "utf8");
      memoryLedger = normalizeLedger(JSON.parse(raw));
      return memoryLedger;
    }
  } catch {
    // ignore corrupt/unavailable temp ledger and start fresh
  }

  memoryLedger = createEmptyLedger();
  return memoryLedger;
}

async function persistLedger(ledger: SecurityLedgerState): Promise<void> {
  pruneLedger(ledger);
  memoryLedger = ledger;
  const serialized = JSON.stringify(ledger);

  writeChain = writeChain.then(async () => {
    if (UPSTASH_URL && UPSTASH_TOKEN) {
      try {
        await fetch(`${UPSTASH_URL}/set/${encodeURIComponent(LEDGER_REDIS_KEY)}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${UPSTASH_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: serialized,
          cache: "no-store",
        });
      } catch {
        // continue to local fallback
      }
    }
    try {
      const tmp = `${LOCAL_LEDGER_PATH}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, serialized, "utf8");
      fs.renameSync(tmp, LOCAL_LEDGER_PATH);
    } catch {
      // ignore read-only fs environments (e.g., serverless RO root)
    }
  });

  await writeChain;
}

export function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  return fwd || realIp || "local";
}

export function getClientKey(req: NextRequest, walletAddress?: string): string {
  const ip = getClientIp(req);
  const wallet = (
    walletAddress ||
    req.headers.get("x-realmforge-wallet") ||
    req.headers.get("x-gnoforge-wallet") ||
    ""
  )
    .trim()
    .toLowerCase();
  return wallet ? `${ip}:${wallet}` : ip;
}

export async function checkSlidingRateLimit(
  key: string,
  maxPerMinute = 15,
  maxPerHour = 90
): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
  const ledger = await loadLedger();
  const now = Date.now();
  const oneHourAgo = now - 3_600_000;
  const oneMinuteAgo = now - 60_000;

  const existing = (ledger.rateBuckets[key] || []).filter((ts) => ts > oneHourAgo);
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
  ledger.rateBuckets[key] = existing;
  await persistLedger(ledger);
  return { ok: true };
}

export async function checkHackathonGrantLimit(ipKey: string, maxPerDay = 2): Promise<boolean> {
  const ledger = await loadLedger();
  const now = Date.now();
  const dayAgo = now - 86_400_000;
  const list = (ledger.hackathonGrants[ipKey] || []).filter((ts) => ts > dayAgo);
  if (list.length >= maxPerDay) return false;
  list.push(now);
  ledger.hackathonGrants[ipKey] = list;
  await persistLedger(ledger);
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

/**
 * Authoritative quota resolution combining the durable server ledger + HMAC cookie.
 * Deleting browser cookies or spoofing unverified wallet headers CANNOT reset free quota to 10,000.
 */
export async function resolveAuthorizedQuota(
  req: NextRequest,
  walletAddress = ""
): Promise<{
  payload: QuotaTokenPayload;
  ledgerKey: string;
  ipKey: string;
  persistenceMode: "upstash-redis" | "durable-file-ledger";
}> {
  const ledger = await loadLedger();
  const ip = getClientIp(req);
  const ipKey = `ip:${ip}`;
  const cleanWallet = walletAddress.trim().toLowerCase();
  const walletKey = cleanWallet ? `w:${cleanWallet}` : "";
  const { payload: cookiePayload, hadValidCookie } = readQuotaCookie(req, cleanWallet);

  const ipEntry = ledger.quotas[ipKey];
  const walletEntry = walletKey ? ledger.quotas[walletKey] : undefined;

  // Paid / server-boosted wallets track their own verified balance; unverified free callers share IP free budget.
  const useWalletLedger = Boolean(walletEntry && walletEntry.tier !== "free");
  const ledgerKey = useWalletLedger ? walletKey : ipKey;
  const activeEntry = useWalletLedger ? walletEntry! : ipEntry;

  let remaining: number;
  let tier: PlanTierId;

  if (activeEntry) {
    // Never allow cookie deletion or stale cookie inflation to bump quota above authoritative server ledger
    remaining = hadValidCookie
      ? Math.min(activeEntry.remaining, cookiePayload.remaining)
      : activeEntry.remaining;
    tier = activeEntry.tier;
  } else {
    remaining = hadValidCookie
      ? Math.min(DEFAULT_FREE_CREDITS, cookiePayload.remaining)
      : DEFAULT_FREE_CREDITS;
    tier = "free";
    ledger.quotas[ledgerKey] = {
      remaining,
      tier,
      wallet: cleanWallet,
      updatedAt: Date.now(),
    };
    await persistLedger(ledger);
  }

  return {
    payload: {
      remaining: Math.max(0, Math.floor(remaining)),
      tier,
      wallet: cleanWallet || activeEntry?.wallet || "",
      exp: Date.now() + 7 * 86_400_000,
    },
    ledgerKey,
    ipKey,
    persistenceMode: UPSTASH_URL && UPSTASH_TOKEN ? "upstash-redis" : "durable-file-ledger",
  };
}

export async function commitQuotaSpend(
  ledgerKey: string,
  nextRemaining: number,
  tier: PlanTierId,
  walletAddress = ""
): Promise<void> {
  const ledger = await loadLedger();
  ledger.quotas[ledgerKey] = {
    remaining: Math.max(0, Math.floor(nextRemaining)),
    tier,
    wallet: walletAddress.trim().toLowerCase(),
    updatedAt: Date.now(),
  };
  await persistLedger(ledger);
}

export async function grantVerifiedCreditsInLedger(params: {
  ipKey: string;
  walletAddress?: string;
  tierId: PlanTierId;
  addCredits: number;
  maxCap?: number;
}): Promise<QuotaTokenPayload> {
  const ledger = await loadLedger();
  const cleanWallet = (params.walletAddress || "").trim().toLowerCase();
  const ledgerKey = cleanWallet ? `w:${cleanWallet}` : params.ipKey;
  const existing = ledger.quotas[ledgerKey] || ledger.quotas[params.ipKey];
  const baseRemaining = existing ? existing.remaining : DEFAULT_FREE_CREDITS;
  const nextRemaining = Math.min(
    params.maxCap ?? 2_000_000,
    baseRemaining + Math.max(0, Math.floor(params.addCredits))
  );

  const entry: LedgerQuotaEntry = {
    remaining: nextRemaining,
    tier: params.tierId,
    wallet: cleanWallet,
    updatedAt: Date.now(),
  };
  ledger.quotas[ledgerKey] = entry;
  // Also advance IP entry if boosting without a wallet so hackathon boosts can't double-reset via IP fallback
  if (!cleanWallet) {
    ledger.quotas[params.ipKey] = entry;
  }
  await persistLedger(ledger);

  return {
    remaining: nextRemaining,
    tier: params.tierId,
    wallet: cleanWallet,
    exp: Date.now() + 7 * 86_400_000,
  };
}

export function signAuditReportProvenance(params: {
  sourceHash: string;
  reportHash: string;
  score: number;
  model: string;
}): string {
  const message = `${params.sourceHash}|${params.reportHash}|${params.score}|${params.model}`;
  const hex = crypto.createHmac("sha256", HMAC_SECRET).update(message).digest("hex");
  return `hmac-sha256:${hex.slice(0, 32)}`;
}

export function getCostForMode(mode: string): number {
  if (mode === "audit") return AI_CREDIT_COSTS.audit;
  if (mode === "generate_tests") return AI_CREDIT_COSTS.generate_tests;
  if (mode === "explain") return AI_CREDIT_COSTS.explain;
  return AI_CREDIT_COSTS.chat;
}

function readVarint(buf: Uint8Array, offset: number): { value: number; next: number } | null {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length && shift < 49) {
    const byte = buf[pos++];
    result += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return { value: result, next: pos };
    shift += 7;
  }
  return null;
}

function decodeProtobufFields(buf: Uint8Array): Map<number, Uint8Array[]> {
  const fields = new Map<number, Uint8Array[]>();
  let pos = 0;
  while (pos < buf.length) {
    const tagRes = readVarint(buf, pos);
    if (!tagRes || tagRes.value === 0) break;
    const tag = tagRes.value;
    pos = tagRes.next;
    const fieldNum = Math.floor(tag / 8);
    const wireType = tag & 0x07;

    if (wireType === 0) {
      const v = readVarint(buf, pos);
      if (!v) break;
      pos = v.next;
    } else if (wireType === 1) {
      pos += 8;
    } else if (wireType === 2) {
      const lenRes = readVarint(buf, pos);
      if (!lenRes || lenRes.value < 0 || lenRes.next + lenRes.value > buf.length) break;
      const slice = buf.slice(lenRes.next, lenRes.next + lenRes.value);
      const list = fields.get(fieldNum) || [];
      list.push(slice);
      fields.set(fieldNum, list);
      pos = lenRes.next + lenRes.value;
    } else if (wireType === 5) {
      pos += 4;
    } else {
      break;
    }
  }
  return fields;
}

function parseUgnotCoinsField(chunks: Uint8Array[]): number {
  let total = 0;
  for (const chunk of chunks) {
    const asText = Buffer.from(chunk).toString("utf8");
    // 1. Gno TM2 string format: e.g. "250000ugnot" or "100uatom,250000ugnot"
    if (/^[0-9a-zA-Z,/._-]+$/.test(asText)) {
      const match = asText.match(/(?:^|,)(\d+)ugnot(?:$|,)/i);
      if (match) {
        total += Number(match[1]);
        continue;
      }
    }
    // 2. Cosmos Coin sub-message fallback: field 1 = denom, field 2 = amount
    const coinFields = decodeProtobufFields(chunk);
    const denom = Buffer.from(coinFields.get(1)?.[0] || []).toString("utf8");
    const amount = Buffer.from(coinFields.get(2)?.[0] || []).toString("utf8");
    if (denom === "ugnot" && /^\d+$/.test(amount)) {
      total += Number(amount);
    }
  }
  return Number.isFinite(total) ? total : 0;
}

/**
 * Decodes TM2 / Cosmos Protobuf `msgs` (Top-level field 1) strictly, ignoring `memo` (field 4)
 * and `fee` (field 2), and extracts structured `/bank.MsgSend` transfers (`from`, `to`, `ugnot`).
 */
export function extractBankMsgSendsFromTxBytes(txBytes: Uint8Array): DecodedMsgSend[] {
  const results: DecodedMsgSend[] = [];
  const topFields = decodeProtobufFields(txBytes);

  const inspectAnyMessages = (anyChunks: Uint8Array[]) => {
    for (const anyBytes of anyChunks) {
      const anyFields = decodeProtobufFields(anyBytes);
      const typeUrl = Buffer.from(anyFields.get(1)?.[0] || []).toString("utf8");
      if (typeUrl !== "/bank.MsgSend") continue;
      const valueBytes = anyFields.get(2)?.[0];
      if (!valueBytes) continue;

      const msgFields = decodeProtobufFields(valueBytes);
      const fromAddress = Buffer.from(msgFields.get(1)?.[0] || []).toString("utf8").trim();
      const toAddress = Buffer.from(msgFields.get(2)?.[0] || []).toString("utf8").trim();
      const ugnotAmount = parseUgnotCoinsField(msgFields.get(3) || []);

      if (fromAddress && toAddress && ugnotAmount > 0) {
        results.push({ fromAddress, toAddress, ugnotAmount });
      }
    }
  };

  // TM2 std.Tx: field 1 contains repeated google.protobuf.Any messages; field 4 is memo (never parsed)
  inspectAnyMessages(topFields.get(1) || []);

  // Fallback for Cosmos TxRaw -> TxBody (field 1 body_bytes -> field 1 repeated Any)
  if (results.length === 0) {
    const firstChunk = topFields.get(1)?.[0];
    if (firstChunk) {
      const firstFields = decodeProtobufFields(firstChunk);
      const typeUrlCheck = Buffer.from(firstFields.get(1)?.[0] || []).toString("utf8");
      if (!typeUrlCheck.startsWith("/")) {
        inspectAnyMessages(firstFields.get(1) || []);
      }
    }
  }

  return results;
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

  const ledger = await loadLedger();
  const prevClaim = ledger.claimedTxHashes[hashParam];
  if (prevClaim) {
    const reqWallet = (params.walletAddress || "").trim().toLowerCase();
    // Allow idempotent re-restore for same wallet on initial vault sync without granting duplicate credits
    return {
      ok: false,
      error:
        reqWallet && reqWallet === prevClaim.wallet.toLowerCase()
          ? "Transaction hash already redeemed for this wallet."
          : "Transaction hash already claimed.",
    };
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
  if (!json.result.tx) {
    return { ok: false, error: "Missing raw transaction payload from Onyx-1 RPC." };
  }

  const txBytes = new Uint8Array(Buffer.from(json.result.tx, "base64"));
  const sends = extractBankMsgSendsFromTxBytes(txBytes);
  if (sends.length === 0) {
    return { ok: false, error: "Decoded protobuf transaction contains no /bank.MsgSend message." };
  }

  const expectedRecipient = REALMFORGE_TREASURY_ADDRESS.trim().toLowerCase();
  const expectedSender = params.walletAddress?.trim().toLowerCase();

  const matchingSend = sends.find((msg) => {
    const toOk = msg.toAddress.toLowerCase() === expectedRecipient;
    const amountOk = msg.ugnotAmount >= tier.ugnotCost;
    const fromOk = !expectedSender || msg.fromAddress.toLowerCase() === expectedSender;
    return toOk && amountOk && fromOk;
  });

  if (!matchingSend) {
    return {
      ok: false,
      error: `Structured MsgSend check failed: expected >=${tier.ugnotCost}ugnot from ${
        params.walletAddress || "wallet"
      } to ${REALMFORGE_TREASURY_ADDRESS}.`,
    };
  }

  ledger.claimedTxHashes[hashParam] = {
    wallet: matchingSend.fromAddress,
    tier: params.tierId,
    height: String(json.result.height || ""),
    claimedAt: Date.now(),
  };
  await persistLedger(ledger);
  return { ok: true, height: String(json.result.height || "") };
}
