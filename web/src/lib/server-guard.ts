import crypto from "crypto";
import fs from "fs";
import { isIP } from "net";
import os from "os";
import path from "path";
import type { NextRequest } from "next/server";
import {
  AI_CREDIT_COSTS,
  DEFAULT_FREE_CREDITS,
  MAX_WALLET_CREDITS_CAP,
  PLAN_TIERS,
  REALMFORGE_TREASURY_ADDRESS,
  type PlanTierId,
} from "./wallet-vault";

export const QUOTA_COOKIE_NAME = "realmforge_quota";
export const WALLET_AUTH_COOKIE_NAME = "realmforge_wallet_auth";

export interface QuotaTokenPayload {
  remaining: number;
  tier: PlanTierId;
  wallet: string;
  exp: number;
}

export interface WalletAuthPayload {
  wallet: string;
  method: "ecdsa_nonce";
  nonceId: string;
  iat: number;
  exp: number;
}

export interface DecodedMsgSend {
  fromAddress: string;
  toAddress: string;
  ugnotAmount: number;
}

export interface DecodedTxSignature {
  typeUrl: string;
  pubKeyBytes: Uint8Array;
  signatureBytes: Uint8Array;
  derivedAddress: string | null;
}

interface NonceRecord {
  wallet: string;
  exp: number;
}

interface ClaimRecord {
  wallet: string;
  tier: PlanTierId;
  height: string;
  claimedAt: number;
}

interface LocalAtomicStore {
  quotas: Record<string, number>;
  tiers: Record<string, PlanTierId>;
  claimedTxHashes: Record<string, ClaimRecord>;
  nonces: Record<string, NonceRecord>;
  rateMin: Record<string, { count: number; expiresAt: number }>;
  rateHr: Record<string, { count: number; expiresAt: number }>;
  hackathonGrants: Record<string, number[]>;
  globalDailyCaps: Record<string, number>;
}

const DEV_FALLBACK_HMAC_SECRET = crypto.randomBytes(32).toString("hex");
const UPSTASH_URL = (process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/+$/, "");
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || "";
const LOCAL_STORE_PATH = path.join(os.tmpdir(), "realmforge-atomic-store-v3.json");
const TTL_30_DAYS_SEC = 30 * 86_400;

let localMutex: Promise<void> = Promise.resolve();
let memoryStore: LocalAtomicStore | null = null;

export function isRedisConfigured(env: Partial<NodeJS.ProcessEnv> = process.env): boolean {
  const url = (env.UPSTASH_REDIS_REST_URL || "").trim();
  const tok = (env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  return Boolean(url && tok);
}

export function hasDedicatedHmacSecret(env: NodeJS.ProcessEnv = process.env): boolean {
  const explicit = (env.REALMFORGE_QUOTA_SECRET || env.GNOFORGE_QUOTA_SECRET || "").trim();
  return explicit.length >= 16;
}

/**
 * Enforces fail-closed security configuration in production runtime:
 * - Dedicated HMAC secret (`REALMFORGE_QUOTA_SECRET` >= 16 chars; never reuses GEMINI_API_KEY)
 * - Persistent Upstash Redis (disables `/tmp` fallback in serverless production)
 */
export function validateProductionSecurityEnv(
  env: NodeJS.ProcessEnv = process.env
): { ok: true } | { ok: false; error: string } {
  if (env.NODE_ENV !== "production") {
    return { ok: true };
  }
  if (!hasDedicatedHmacSecret(env)) {
    return {
      ok: false,
      error:
        "Production security fail-closed: dedicated REALMFORGE_QUOTA_SECRET (>=16 chars) is missing.",
    };
  }
  if (!isRedisConfigured(env)) {
    return {
      ok: false,
      error:
        "Production security fail-closed: Upstash Redis configuration is required (tmp fallback disabled in production).",
    };
  }
  return { ok: true };
}

function getEffectiveHmacSecret(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = (env.REALMFORGE_QUOTA_SECRET || env.GNOFORGE_QUOTA_SECRET || "").trim();
  if (explicit.length >= 16) {
    return explicit;
  }
  if (env.NODE_ENV === "production") {
    throw new Error(
      "Production security fail-closed: dedicated REALMFORGE_QUOTA_SECRET (>=16 chars) is required."
    );
  }
  return DEV_FALLBACK_HMAC_SECRET;
}

function getHmacKey(env: NodeJS.ProcessEnv = process.env): string {
  return crypto
    .createHash("sha256")
    .update(`${getEffectiveHmacSecret(env)}::realmforge-quota-v3`)
    .digest("hex");
}

function assertPersistentStorageReady(
  operation: string,
  env: Partial<NodeJS.ProcessEnv> = process.env
): void {
  if (env.NODE_ENV === "production" && !isRedisConfigured(env)) {
    throw new Error(
      `Production persistence fail-closed for ${operation}: Upstash Redis is required in production.`
    );
  }
}

function emptyStore(): LocalAtomicStore {
  return {
    quotas: {},
    tiers: {},
    claimedTxHashes: {},
    nonces: {},
    rateMin: {},
    rateHr: {},
    hackathonGrants: {},
    globalDailyCaps: {},
  };
}

function loadLocalStore(): LocalAtomicStore {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(LOCAL_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_STORE_PATH, "utf8")) as Partial<LocalAtomicStore>;
      memoryStore = {
        quotas: parsed.quotas || {},
        tiers: parsed.tiers || {},
        claimedTxHashes: parsed.claimedTxHashes || {},
        nonces: parsed.nonces || {},
        rateMin: parsed.rateMin || {},
        rateHr: parsed.rateHr || {},
        hackathonGrants: parsed.hackathonGrants || {},
        globalDailyCaps: parsed.globalDailyCaps || {},
      };
      return memoryStore;
    }
  } catch {
    // ignore corrupt temp cache and recreate cleanly
  }
  memoryStore = emptyStore();
  return memoryStore;
}

function saveLocalStore(store: LocalAtomicStore): void {
  const now = Date.now();
  const todayUtc = new Date(now).toISOString().slice(0, 10);
  for (const [k, rec] of Object.entries(store.nonces)) {
    if (rec.exp < now) delete store.nonces[k];
  }
  for (const [k, rec] of Object.entries(store.rateMin)) {
    if (rec.expiresAt < now) delete store.rateMin[k];
  }
  for (const [k, rec] of Object.entries(store.rateHr)) {
    if (rec.expiresAt < now) delete store.rateHr[k];
  }
  for (const k of Object.keys(store.globalDailyCaps || {})) {
    // Prune stale UTC day buckets older than ~2 days while retaining custom test day overrides safely
    if (/^\d{4}-\d{2}-\d{2}$/.test(k.split(":").pop() || "")) {
      const dayPart = k.split(":").pop() || "";
      if (dayPart < todayUtc && now - Date.parse(`${dayPart}T00:00:00Z`) > 2 * 86_400_000) {
        delete store.globalDailyCaps[k];
      }
    }
  }
  memoryStore = store;
  try {
    const tmp = `${LOCAL_STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store), "utf8");
    fs.renameSync(tmp, LOCAL_STORE_PATH);
  } catch {
    // ignore read-only fs errors
  }
}

function withLocalAtomicLock<T>(fn: (store: LocalAtomicStore) => T): Promise<T> {
  const run = localMutex.then(() => {
    const store = loadLocalStore();
    const out = fn(store);
    saveLocalStore(store);
    return out;
  });
  localMutex = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function redisCommand<T = unknown>(args: Array<string | number>): Promise<T> {
  const res = await fetch(UPSTASH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${UPSTASH_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args.map((a) => String(a))),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) {
    throw new Error(`Upstash Redis HTTP ${res.status}`);
  }
  const data = (await res.json()) as { result?: T; error?: string };
  if (data.error) {
    throw new Error(`Upstash Redis error: ${data.error}`);
  }
  return data.result as T;
}

async function redisEval<T = unknown>(
  script: string,
  keys: string[],
  args: Array<string | number>
): Promise<T> {
  return redisCommand<T>(["EVAL", script, keys.length, ...keys, ...args]);
}

// Atomic Lua scripts executed directly inside Redis (eliminates all multi-instance race conditions)
const LUA_SLIDING_RATE = `
local minKey = KEYS[1]
local hrKey  = KEYS[2]
local maxMin = tonumber(ARGV[1])
local maxHr  = tonumber(ARGV[2])

local curMin = redis.call("INCR", minKey)
if curMin == 1 then redis.call("EXPIRE", minKey, 60) end
if curMin > maxMin then
  local ttl = redis.call("TTL", minKey)
  return {0, ttl > 0 and ttl or 60}
end

local curHr = redis.call("INCR", hrKey)
if curHr == 1 then redis.call("EXPIRE", hrKey, 3600) end
if curHr > maxHr then
  local ttl = redis.call("TTL", hrKey)
  return {0, ttl > 0 and ttl or 3600}
end

return {1, 0}
`;

const LUA_ATOMIC_RESERVE_QUOTA = `
local qKey   = KEYS[1]
local tKey   = KEYS[2]
local defVal = tonumber(ARGV[1])
local cost   = tonumber(ARGV[2])
local ttl    = tonumber(ARGV[3])
local isWallet = string.sub(qKey, 1, 7) == "rf:q:w:"

local raw = redis.call("GET", qKey)
local cur
if not raw then
  if isWallet then
    redis.call("SET", qKey, defVal)
  else
    redis.call("SET", qKey, defVal, "EX", ttl)
  end
  cur = defVal
else
  cur = tonumber(raw) or 0
end

local tier = redis.call("GET", tKey) or "free"
if cur < cost then
  return {0, cur, tier}
end

local nextVal = redis.call("DECRBY", qKey, cost)
if isWallet then
  redis.call("PERSIST", qKey)
else
  redis.call("EXPIRE", qKey, ttl)
end
return {1, nextVal, tier}
`;

const LUA_ATOMIC_GRANT_QUOTA = `
local qKey   = KEYS[1]
local tKey   = KEYS[2]
local ipKey  = KEYS[3]
local defVal = tonumber(ARGV[1])
local addVal = tonumber(ARGV[2])
local maxCap = tonumber(ARGV[3])
local newTier = ARGV[4]
local ttl    = tonumber(ARGV[5])
local syncIp = ARGV[6]
local isWallet = string.sub(qKey, 1, 7) == "rf:q:w:"

-- Strict ledger isolation: wallet ledgers NEVER inherit anonymous IP credits.
local baseRaw
if isWallet then
  baseRaw = redis.call("GET", qKey)
else
  baseRaw = redis.call("GET", ipKey)
end
local base = tonumber(baseRaw) or defVal
if base + addVal > maxCap then
  return {-1, base}
end
local nextVal = base + addVal
if isWallet then
  redis.call("SET", qKey, nextVal)
  redis.call("SET", tKey, newTier)
else
  redis.call("SET", qKey, nextVal, "EX", ttl)
  redis.call("SET", tKey, newTier, "EX", ttl)
end
if syncIp == "1" then
  redis.call("SET", ipKey, nextVal, "EX", ttl)
end
return {1, nextVal}
`;

// Single atomic Redis EVAL: verifies TX has never been claimed, enforces wallet ledger isolation
// and balance capacity BEFORE locking claimKey, and grants permanent paid wallet credits atomically.
const LUA_ATOMIC_CLAIM_AND_GRANT = `
local claimKey = KEYS[1]
local qKey     = KEYS[2]
local tKey     = KEYS[3]
local ipKey    = KEYS[4]
local claimVal = ARGV[1]
local defVal   = tonumber(ARGV[2])
local addVal   = tonumber(ARGV[3])
local maxCap   = tonumber(ARGV[4])
local newTier  = ARGV[5]
local quotaTtl = tonumber(ARGV[6])
local syncIp   = ARGV[7]
local isWallet = string.sub(qKey, 1, 7) == "rf:q:w:"

if redis.call("EXISTS", claimKey) == 1 then
  return {0, 0}
end

local baseRaw
if isWallet then
  baseRaw = redis.call("GET", qKey)
else
  baseRaw = redis.call("GET", ipKey)
end
local base = tonumber(baseRaw) or defVal
if base + addVal > maxCap then
  return {2, base}
end
local nextVal = base + addVal
redis.call("SET", claimKey, claimVal)
if isWallet then
  redis.call("SET", qKey, nextVal)
  redis.call("SET", tKey, newTier)
else
  redis.call("SET", qKey, nextVal, "EX", quotaTtl)
  redis.call("SET", tKey, newTier, "EX", quotaTtl)
end
if syncIp == "1" then
  redis.call("SET", ipKey, nextVal, "EX", quotaTtl)
end
return {1, nextVal}
`;

function signHmacToken<T extends object>(payload: T): string {
  const secret = getHmacKey();
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function readHmacToken<T extends { exp?: number }>(raw?: string): T | null {
  if (!raw || !raw.includes(".")) return null;
  const [encoded, sig] = raw.split(".");
  if (!encoded || !sig) return null;

  let expectedSig: string;
  try {
    expectedSig = crypto.createHmac("sha256", getHmacKey()).update(encoded).digest("base64url");
  } catch {
    return null;
  }
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
    if (!parsed || (typeof parsed.exp === "number" && Date.now() > parsed.exp)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function signQuotaCookie(payload: QuotaTokenPayload): string {
  return signHmacToken(payload);
}

export function readQuotaCookie(
  req: NextRequest,
  fallbackWallet = ""
): { payload: QuotaTokenPayload; hadValidCookie: boolean } {
  const defaultPayload: QuotaTokenPayload = {
    remaining: DEFAULT_FREE_CREDITS,
    tier: "free",
    wallet: fallbackWallet,
    exp: Date.now() + 7 * 86_400_000,
  };
  const parsed = readHmacToken<QuotaTokenPayload>(req.cookies.get(QUOTA_COOKIE_NAME)?.value);
  if (!parsed || typeof parsed.remaining !== "number") {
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
}

export function signWalletAuthCookie(payload: WalletAuthPayload): string {
  return signHmacToken(payload);
}

export function readWalletAuthCookie(req: NextRequest): WalletAuthPayload | null {
  const parsed = readHmacToken<WalletAuthPayload>(req.cookies.get(WALLET_AUTH_COOKIE_NAME)?.value);
  if (
    !parsed ||
    parsed.method !== "ecdsa_nonce" ||
    typeof parsed.wallet !== "string" ||
    !parsed.wallet.trim()
  ) {
    return null;
  }
  return {
    ...parsed,
    wallet: parsed.wallet.trim().toLowerCase(),
  };
}

export function isSecureCookieRequest(req: NextRequest): boolean {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto === "https") return true;
  if (req.nextUrl?.protocol === "https:") return true;
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV === "production");
}

export function buildSecureCookieOptions(
  req: NextRequest,
  maxAgeSec: number
): {
  httpOnly: true;
  sameSite: "lax";
  path: "/";
  maxAge: number;
  secure: boolean;
} {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSec,
    secure: isSecureCookieRequest(req),
  };
}

function sanitizeIpCandidate(raw?: string | null): string | null {
  if (!raw) return null;
  const first = raw.split(",")[0]?.trim() || "";
  if (!first || first.length > 64) return null;
  const unbracketed = first.startsWith("[") && first.endsWith("]") ? first.slice(1, -1) : first;
  return isIP(unbracketed) !== 0 ? unbracketed : null;
}

/**
 * Resolves client IP using strict hosting-provider trust rules and native IP literal validation:
 * - On Vercel (`VERCEL` / `VERCEL_ENV`), trusts ONLY `req.ip`, `x-vercel-forwarded-for`, `x-real-ip`
 * - On Cloudflare (`TRUST_PROXY_PROVIDER=cloudflare`), trusts ONLY `req.ip`, `cf-connecting-ip`, `x-real-ip`
 * - Validates every candidate via `net.isIP` so malformed/injected header text cannot enter rate-limit keys.
 */
export function getClientIp(
  req: NextRequest,
  env: NodeJS.ProcessEnv = process.env
): string {
  const reqWithIp = req as NextRequest & { ip?: string };
  let candidates: Array<string | null | undefined>;
  if (env.VERCEL || env.VERCEL_ENV) {
    candidates = [
      reqWithIp.ip,
      req.headers.get("x-vercel-forwarded-for"),
      req.headers.get("x-real-ip"),
    ];
  } else if (env.TRUST_PROXY_PROVIDER === "cloudflare") {
    candidates = [
      reqWithIp.ip,
      req.headers.get("cf-connecting-ip"),
      req.headers.get("x-real-ip"),
    ];
  } else if (env.NODE_ENV === "production" && env.TRUST_X_FORWARDED_FOR !== "1") {
    // Unknown production proxy environment: never trust client-controllable forwarded headers
    candidates = [reqWithIp.ip];
  } else {
    candidates = [
      reqWithIp.ip,
      req.headers.get("x-vercel-forwarded-for"),
      req.headers.get("cf-connecting-ip"),
      req.headers.get("x-real-ip"),
      req.headers.get("x-forwarded-for"),
    ];
  }
  for (const c of candidates) {
    const valid = sanitizeIpCandidate(c);
    if (valid) return valid;
  }
  return "local";
}

/** Reads and parses JSON request body strictly enforcing a hard raw byte limit (`413 Payload Too Large`). */
export async function readBoundedJson<T = Record<string, unknown>>(
  req: NextRequest,
  maxBytes: number
): Promise<{ ok: true; data: T } | { ok: false; status: 400 | 413; error: string }> {
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Request body too large (${declared} bytes > ${maxBytes} byte limit).`,
      };
    }
  }

  let rawText = "";
  if (req.body && typeof req.body.getReader === "function") {
    const reader = req.body.getReader();
    const decoder = new TextDecoder();
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            return {
              ok: false,
              status: 413,
              error: `Request body exceeded ${maxBytes} byte limit.`,
            };
          }
          rawText += decoder.decode(value, { stream: true });
        }
      }
      rawText += decoder.decode();
    } catch {
      return { ok: false, status: 400, error: "Failed to read request body." };
    }
  } else {
    rawText = await req.text().catch(() => "");
    if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Request body exceeded ${maxBytes} byte limit.`,
      };
    }
  }

  try {
    const parsed = JSON.parse(rawText) as T;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: "JSON object payload expected." };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON payload." };
  }
}

/**
 * Returns the rate-limit client key anchored strictly to trusted network IP or cryptographically
 * authenticated wallet session (NEVER accepts unverified wallet headers).
 */
export function getClientKey(req: NextRequest): string {
  const ip = getClientIp(req);
  const auth = readWalletAuthCookie(req);
  return auth ? `${ip}:${auth.wallet}` : ip;
}

export async function checkSlidingRateLimit(
  key: string,
  maxPerMinute = 15,
  maxPerHour = 90
): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
  assertPersistentStorageReady("rate-limiting");
  if (isRedisConfigured()) {
    const res = await redisEval<[number, number]>(
      LUA_SLIDING_RATE,
      [`rf:rlm:${key}`, `rf:rlh:${key}`],
      [maxPerMinute, maxPerHour]
    );
    if (Array.isArray(res) && Number(res[0]) === 0) {
      return { ok: false, retryAfterSec: Math.max(1, Number(res[1]) || 30) };
    }
    return { ok: true };
  }

  return withLocalAtomicLock((store) => {
    const now = Date.now();
    const minRec = store.rateMin[key];
    const nextMin = !minRec || minRec.expiresAt <= now ? { count: 1, expiresAt: now + 60_000 } : { count: minRec.count + 1, expiresAt: minRec.expiresAt };
    if (nextMin.count > maxPerMinute) {
      return { ok: false as const, retryAfterSec: Math.max(1, Math.ceil((nextMin.expiresAt - now) / 1000)) };
    }

    const hrRec = store.rateHr[key];
    const nextHr = !hrRec || hrRec.expiresAt <= now ? { count: 1, expiresAt: now + 3_600_000 } : { count: hrRec.count + 1, expiresAt: hrRec.expiresAt };
    if (nextHr.count > maxPerHour) {
      return { ok: false as const, retryAfterSec: Math.max(5, Math.ceil((nextHr.expiresAt - now) / 1000)) };
    }

    store.rateMin[key] = nextMin;
    store.rateHr[key] = nextHr;
    return { ok: true as const };
  });
}

/**
 * Enforces an independent IP-based sliding rate limit first (immune to wallet header rotation),
 * and additionally enforces an authenticated-wallet rate limit when an `ecdsa_nonce` session exists.
 */
export async function checkAuthorizedRateLimit(
  req: NextRequest,
  scope: string,
  ipMaxPerMin = 15,
  ipMaxPerHr = 90,
  walletMaxPerMin = ipMaxPerMin,
  walletMaxPerHr = ipMaxPerHr
): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
  const ip = getClientIp(req);
  const ipCheck = await checkSlidingRateLimit(`${scope}:ip:${ip}`, ipMaxPerMin, ipMaxPerHr);
  if (!ipCheck.ok) {
    return ipCheck;
  }
  const auth = readWalletAuthCookie(req);
  if (auth) {
    const walletCheck = await checkSlidingRateLimit(
      `${scope}:w:${auth.wallet}`,
      walletMaxPerMin,
      walletMaxPerHr
    );
    if (!walletCheck.ok) {
      return walletCheck;
    }
  }
  return { ok: true };
}

export const DEFAULT_GLOBAL_DAILY_AI_LIMIT = 1_000;
export const DEFAULT_GLOBAL_DAILY_HACKATHON_LIMIT = 150;
export const DEFAULT_MAX_CONCURRENT_AI = 12;

const LUA_GLOBAL_DAILY_CAP = `
local k   = KEYS[1]
local cap = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
if cap <= 0 then
  return {0, 0}
end
local nextVal = redis.call("INCR", k)
if nextVal == 1 then
  redis.call("EXPIRE", k, ttl)
end
if nextVal > cap then
  redis.call("DECR", k)
  return {0, cap}
end
return {1, nextVal}
`;

export interface GlobalDailyCapResult {
  ok: boolean;
  reason?: "circuit_breaker" | "daily_budget_exhausted";
  used: number;
  limit: number;
  remaining: number;
  retryAfterSec: number;
  utcDay: string;
}

function parseEnvNonNegInt(raw: string | undefined, fallback: number): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.floor(parsed);
}

function secondsUntilUtcMidnight(nowMs = Date.now()): number {
  const d = new Date(nowMs);
  const nextMidnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0);
  return Math.max(60, Math.ceil((nextMidnight - nowMs) / 1000));
}

export function isAiCircuitBreakerTripped(env: Partial<NodeJS.ProcessEnv> = process.env): boolean {
  const flag = (env.REALMFORGE_AI_CIRCUIT_BREAKER || "").trim().toLowerCase();
  if (flag === "1" || flag === "true" || flag === "yes" || flag === "on") {
    return true;
  }
  return parseEnvNonNegInt(env.REALMFORGE_GLOBAL_DAILY_AI_LIMIT, DEFAULT_GLOBAL_DAILY_AI_LIMIT) <= 0;
}

async function consumeGlobalDailyBudget(params: {
  namespace: "ai" | "hackathon";
  limit: number;
  operation: string;
  env?: Partial<NodeJS.ProcessEnv>;
  dayKeyOverride?: string;
}): Promise<GlobalDailyCapResult> {
  const env = params.env || process.env;
  const utcDay = params.dayKeyOverride || new Date().toISOString().slice(0, 10);
  const retryAfterSec = secondsUntilUtcMidnight();

  if (params.limit <= 0) {
    return {
      ok: false,
      reason: "circuit_breaker",
      used: 0,
      limit: 0,
      remaining: 0,
      retryAfterSec: 300,
      utcDay,
    };
  }

  assertPersistentStorageReady(params.operation, env);
  const bucketKey = `${params.namespace}:${utcDay}`;

  if (isRedisConfigured(env)) {
    const res = await redisEval<[number, number]>(
      LUA_GLOBAL_DAILY_CAP,
      [`rf:global:${bucketKey}`],
      [params.limit, 90_000]
    );
    const allowed = Array.isArray(res) && Number(res[0]) === 1;
    const count = Array.isArray(res) ? Number(res[1]) || 0 : params.limit;
    return {
      ok: allowed,
      reason: allowed ? undefined : "daily_budget_exhausted",
      used: count,
      limit: params.limit,
      remaining: Math.max(0, params.limit - count),
      retryAfterSec: allowed ? 0 : retryAfterSec,
      utcDay,
    };
  }

  return withLocalAtomicLock((store) => {
    if (!store.globalDailyCaps) store.globalDailyCaps = {};
    const cur = Number(store.globalDailyCaps[bucketKey] || 0);
    if (cur >= params.limit) {
      return {
        ok: false,
        reason: "daily_budget_exhausted" as const,
        used: cur,
        limit: params.limit,
        remaining: 0,
        retryAfterSec,
        utcDay,
      };
    }
    const nextVal = cur + 1;
    store.globalDailyCaps[bucketKey] = nextVal;
    return {
      ok: true,
      used: nextVal,
      limit: params.limit,
      remaining: Math.max(0, params.limit - nextVal),
      retryAfterSec: 0,
      utcDay,
    };
  });
}

/**
 * Enforces an atomic global daily AI inference cap and emergency kill-switch across all callers
 * (defends upstream Gemini quota even against distributed multi-IP Hackathon Pass farming).
 */
export async function checkAndConsumeGlobalAiBudget(
  env: Partial<NodeJS.ProcessEnv> = process.env,
  dayKeyOverride?: string
): Promise<GlobalDailyCapResult> {
  if (isAiCircuitBreakerTripped(env)) {
    return {
      ok: false,
      reason: "circuit_breaker",
      used: 0,
      limit: 0,
      remaining: 0,
      retryAfterSec: 300,
      utcDay: dayKeyOverride || new Date().toISOString().slice(0, 10),
    };
  }
  const limit = parseEnvNonNegInt(
    env.REALMFORGE_GLOBAL_DAILY_AI_LIMIT,
    DEFAULT_GLOBAL_DAILY_AI_LIMIT
  );
  return consumeGlobalDailyBudget({
    namespace: "ai",
    limit,
    operation: "global-ai-daily-budget",
    env,
    dayKeyOverride,
  });
}

/**
 * Enforces an atomic platform-wide daily Hackathon Test Pass cap in addition to the per-IP cap.
 */
export async function checkAndConsumeGlobalHackathonBudget(
  env: Partial<NodeJS.ProcessEnv> = process.env,
  dayKeyOverride?: string
): Promise<GlobalDailyCapResult> {
  const limit = parseEnvNonNegInt(
    env.REALMFORGE_GLOBAL_DAILY_HACKATHON_LIMIT,
    DEFAULT_GLOBAL_DAILY_HACKATHON_LIMIT
  );
  return consumeGlobalDailyBudget({
    namespace: "hackathon",
    limit,
    operation: "global-hackathon-daily-budget",
    env,
    dayKeyOverride,
  });
}

export async function checkHackathonGrantLimit(ipKey: string, maxPerDay = 2): Promise<boolean> {
  assertPersistentStorageReady("hackathon-grant-limit");
  if (isRedisConfigured()) {
    const dayKey = `rf:hackday:${ipKey}`;
    const count = await redisCommand<number>(["INCR", dayKey]);
    if (count === 1) {
      await redisCommand(["EXPIRE", dayKey, 86_400]);
    }
    return count <= maxPerDay;
  }

  return withLocalAtomicLock((store) => {
    const now = Date.now();
    const dayAgo = now - 86_400_000;
    const list = (store.hackathonGrants[ipKey] || []).filter((ts) => ts > dayAgo);
    if (list.length >= maxPerDay) return false;
    list.push(now);
    store.hackathonGrants[ipKey] = list;
    return true;
  });
}

/**
 * Resolves the authoritative quota ledger key strictly requiring cryptographic wallet session auth
 * before allowing access to any paid `w:<wallet>` balance (blocks header impersonation 100%).
 */
export function resolveAuthenticatedLedgerKey(params: {
  ip: string;
  requestedWallet: string;
  authenticatedWallet: string | null;
}): { ledgerKey: string; ipKey: string; walletAuthenticated: boolean } {
  const ipKey = `ip:${params.ip}`;
  const reqW = params.requestedWallet.trim().toLowerCase();
  const authW = (params.authenticatedWallet || "").trim().toLowerCase();
  const walletAuthenticated = Boolean(reqW && authW && reqW === authW);
  return {
    ledgerKey: walletAuthenticated ? `w:${authW}` : ipKey,
    ipKey,
    walletAuthenticated,
  };
}

/**
 * Atomically checks and deducts `cost` from Redis (or serialized local atomic store) before
 * running AI inference. Uses `realmforge_wallet_auth` to guarantee paid wallets cannot be spoofed.
 */
export async function reserveAuthorizedQuotaSpend(
  req: NextRequest,
  requestedWallet = "",
  cost: number,
  verifiedWalletOverride?: string
): Promise<{
  ok: boolean;
  remaining: number;
  tier: PlanTierId;
  wallet: string;
  walletAuthenticated: boolean;
  ledgerKey: string;
  persistenceMode: "upstash-redis-atomic" | "local-atomic-ledger";
}> {
  const ip = getClientIp(req);
  const authCookie = readWalletAuthCookie(req);
  const authenticatedWallet = verifiedWalletOverride || authCookie?.wallet || null;
  const { ledgerKey, walletAuthenticated } = resolveAuthenticatedLedgerKey({
    ip,
    requestedWallet,
    authenticatedWallet,
  });
  const effectiveWallet = walletAuthenticated && authenticatedWallet ? authenticatedWallet : "";

  assertPersistentStorageReady("quota-reserve");
  if (isRedisConfigured()) {
    const res = await redisEval<[number, number, string]>(
      LUA_ATOMIC_RESERVE_QUOTA,
      [`rf:q:${ledgerKey}`, `rf:t:${ledgerKey}`],
      [DEFAULT_FREE_CREDITS, Math.max(0, Math.floor(cost)), TTL_30_DAYS_SEC]
    );
    const ok = Number(res[0]) === 1;
    const remaining = Math.max(0, Number(res[1]) || 0);
    const tier = res[2] && res[2] in PLAN_TIERS ? (res[2] as PlanTierId) : "free";
    return {
      ok,
      remaining,
      tier,
      wallet: effectiveWallet,
      walletAuthenticated,
      ledgerKey,
      persistenceMode: "upstash-redis-atomic",
    };
  }

  return withLocalAtomicLock((store) => {
    const current =
      typeof store.quotas[ledgerKey] === "number" ? store.quotas[ledgerKey] : DEFAULT_FREE_CREDITS;
    const tier: PlanTierId =
      store.tiers[ledgerKey] && store.tiers[ledgerKey] in PLAN_TIERS
        ? store.tiers[ledgerKey]
        : "free";
    if (current < cost) {
      store.quotas[ledgerKey] = current;
      store.tiers[ledgerKey] = tier;
      return {
        ok: false,
        remaining: current,
        tier,
        wallet: effectiveWallet,
        walletAuthenticated,
        ledgerKey,
        persistenceMode: "local-atomic-ledger" as const,
      };
    }
    const nextRemaining = Math.max(0, current - cost);
    store.quotas[ledgerKey] = nextRemaining;
    store.tiers[ledgerKey] = tier;
    return {
      ok: true,
      remaining: nextRemaining,
      tier,
      wallet: effectiveWallet,
      walletAuthenticated,
      ledgerKey,
      persistenceMode: "local-atomic-ledger" as const,
    };
  });
}

export async function refundAuthorizedQuotaSpend(ledgerKey: string, cost: number): Promise<number> {
  if (cost <= 0) return 0;
  assertPersistentStorageReady("quota-refund");
  if (isRedisConfigured()) {
    return redisCommand<number>(["INCRBY", `rf:q:${ledgerKey}`, Math.floor(cost)]);
  }
  return withLocalAtomicLock((store) => {
    const cur = typeof store.quotas[ledgerKey] === "number" ? store.quotas[ledgerKey] : DEFAULT_FREE_CREDITS;
    const next = cur + Math.floor(cost);
    store.quotas[ledgerKey] = next;
    return next;
  });
}

export async function peekAuthorizedQuota(
  req: NextRequest,
  requestedWallet = "",
  verifiedWalletOverride?: string
): Promise<{
  payload: QuotaTokenPayload;
  walletAuthenticated: boolean;
  persistenceMode: "upstash-redis-atomic" | "local-atomic-ledger";
}> {
  const spendCheck = await reserveAuthorizedQuotaSpend(
    req,
    requestedWallet,
    0,
    verifiedWalletOverride
  );
  return {
    payload: {
      remaining: spendCheck.remaining,
      tier: spendCheck.tier,
      wallet: spendCheck.wallet,
      exp: Date.now() + 7 * 86_400_000,
    },
    walletAuthenticated: spendCheck.walletAuthenticated,
    persistenceMode: spendCheck.persistenceMode,
  };
}

export async function grantVerifiedCreditsInLedger(params: {
  ipKey: string;
  walletAddress?: string;
  tierId: PlanTierId;
  addCredits: number;
  maxCap?: number;
}): Promise<QuotaTokenPayload> {
  assertPersistentStorageReady("credit-grant");
  const cleanWallet = (params.walletAddress || "").trim().toLowerCase();
  const ledgerKey = cleanWallet ? `w:${cleanWallet}` : params.ipKey;
  const maxCap = params.maxCap ?? MAX_WALLET_CREDITS_CAP;
  const addVal = Math.max(0, Math.floor(params.addCredits));
  const syncIp = cleanWallet ? "0" : "1";

  if (isRedisConfigured()) {
    const res = await redisEval<[number, number]>(
      LUA_ATOMIC_GRANT_QUOTA,
      [`rf:q:${ledgerKey}`, `rf:t:${ledgerKey}`, `rf:q:${params.ipKey}`],
      [DEFAULT_FREE_CREDITS, addVal, maxCap, params.tierId, TTL_30_DAYS_SEC, syncIp]
    );
    const status = Array.isArray(res) ? Number(res[0]) : 1;
    const val = Array.isArray(res) ? Number(res[1]) : Number(res);
    if (status < 0) {
      throw new Error(
        `Credit balance cap (${maxCap.toLocaleString()}) would be exceeded (current ${val.toLocaleString()} + ${addVal.toLocaleString()}).`
      );
    }
    return {
      remaining: Math.max(0, val || addVal),
      tier: params.tierId,
      wallet: cleanWallet,
      exp: Date.now() + 7 * 86_400_000,
    };
  }

  return withLocalAtomicLock((store) => {
    const base =
      typeof store.quotas[ledgerKey] === "number"
        ? store.quotas[ledgerKey]
        : DEFAULT_FREE_CREDITS;
    if (base + addVal > maxCap) {
      throw new Error(
        `Credit balance cap (${maxCap.toLocaleString()}) would be exceeded (current ${base.toLocaleString()} + ${addVal.toLocaleString()}).`
      );
    }
    const nextRemaining = base + addVal;
    store.quotas[ledgerKey] = nextRemaining;
    store.tiers[ledgerKey] = params.tierId;
    if (!cleanWallet) {
      store.quotas[params.ipKey] = nextRemaining;
      store.tiers[params.ipKey] = params.tierId;
    }
    return {
      remaining: nextRemaining,
      tier: params.tierId,
      wallet: cleanWallet,
      exp: Date.now() + 7 * 86_400_000,
    };
  });
}

/**
 * Atomic single-use TX claim lock using permanent `SET NX` (no TTL expiration) on Redis.
 * Prevents replay attacks permanently across restarts and serverless instances; fails closed in prod without Redis.
 */
export async function atomicAcquireTxClaimLock(
  hashParam: string,
  record: ClaimRecord
): Promise<{ ok: true } | { ok: false; error: string }> {
  assertPersistentStorageReady("tx-claim-lock");
  if (isRedisConfigured()) {
    try {
      const res = await redisCommand<string | null>([
        "SET",
        `rf:txclaim:${hashParam}`,
        JSON.stringify(record),
        "NX",
      ]);
      if (res !== "OK") {
        return { ok: false, error: "Transaction hash already claimed." };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: `Atomic persistence unavailable (fail-closed): ${
          err instanceof Error ? err.message : "Redis error"
        }`,
      };
    }
  }

  return withLocalAtomicLock((store) => {
    if (store.claimedTxHashes[hashParam]) {
      return { ok: false as const, error: "Transaction hash already claimed." };
    }
    store.claimedTxHashes[hashParam] = record;
    return { ok: true as const };
  });
}

/**
 * Executes TX claim lock (permanent) + credit grant inside a single atomic Redis Lua transaction
 * (or mutex-serialized local ledger). Eliminates split-brain states where a TX is claimed without credits.
 */
export async function atomicClaimTxAndGrantCredits(params: {
  hashParam: string;
  record: ClaimRecord;
  ipKey: string;
  walletAddress: string;
  tierId: PlanTierId;
  addCredits: number;
  maxCap?: number;
}): Promise<
  | { ok: true; payload: QuotaTokenPayload }
  | { ok: false; error: string; capacityExceeded?: boolean }
> {
  assertPersistentStorageReady("atomic-tx-claim-and-grant");
  const cleanWallet = params.walletAddress.trim().toLowerCase();
  if (!cleanWallet) {
    return { ok: false, error: "Authenticated wallet address required for payment credit grant." };
  }
  const ledgerKey = `w:${cleanWallet}`;
  const maxCap = params.maxCap ?? MAX_WALLET_CREDITS_CAP;
  const addVal = Math.max(0, Math.floor(params.addCredits));

  if (isRedisConfigured()) {
    try {
      const res = await redisEval<[number, number]>(
        LUA_ATOMIC_CLAIM_AND_GRANT,
        [`rf:txclaim:${params.hashParam}`, `rf:q:${ledgerKey}`, `rf:t:${ledgerKey}`, `rf:q:${params.ipKey}`],
        [
          JSON.stringify(params.record),
          DEFAULT_FREE_CREDITS,
          addVal,
          maxCap,
          params.tierId,
          TTL_30_DAYS_SEC,
          "0",
        ]
      );
      const code = Array.isArray(res) ? Number(res[0]) : 0;
      if (code === 2) {
        const curBal = Math.max(0, Number(res[1]) || 0);
        return {
          ok: false,
          capacityExceeded: true,
          error: `Wallet credit cap (${maxCap.toLocaleString()}) would be exceeded (current ${curBal.toLocaleString()} + ${addVal.toLocaleString()}). TX was not claimed; spend existing credits first.`,
        };
      }
      if (code !== 1) {
        return { ok: false, error: "Transaction hash already claimed." };
      }
      return {
        ok: true,
        payload: {
          remaining: Math.max(0, Number(res[1]) || addVal),
          tier: params.tierId,
          wallet: cleanWallet,
          exp: Date.now() + 7 * 86_400_000,
        },
      };
    } catch (err) {
      return {
        ok: false,
        error: `Atomic payment claim unavailable (fail-closed): ${
          err instanceof Error ? err.message : "Redis error"
        }`,
      };
    }
  }

  return withLocalAtomicLock((store) => {
    if (store.claimedTxHashes[params.hashParam]) {
      return { ok: false as const, error: "Transaction hash already claimed." };
    }
    const base =
      typeof store.quotas[ledgerKey] === "number"
        ? store.quotas[ledgerKey]
        : DEFAULT_FREE_CREDITS;
    if (base + addVal > maxCap) {
      return {
        ok: false as const,
        capacityExceeded: true,
        error: `Wallet credit cap (${maxCap.toLocaleString()}) would be exceeded (current ${base.toLocaleString()} + ${addVal.toLocaleString()}). TX was not claimed; spend existing credits first.`,
      };
    }
    const nextRemaining = base + addVal;
    store.claimedTxHashes[params.hashParam] = params.record;
    store.quotas[ledgerKey] = nextRemaining;
    store.tiers[ledgerKey] = params.tierId;
    return {
      ok: true as const,
      payload: {
        remaining: nextRemaining,
        tier: params.tierId,
        wallet: cleanWallet,
        exp: Date.now() + 7 * 86_400_000,
      },
    };
  });
}

export async function issueWalletNonceChallenge(
  walletAddress: string,
  ttlMs = 300_000
): Promise<{ nonce: string; expiresAt: number; message: string }> {
  assertPersistentStorageReady("nonce-challenge");
  const cleanWallet = walletAddress.trim().toLowerCase();
  const nonce = crypto.randomBytes(24).toString("hex");
  const expiresAt = Date.now() + ttlMs;
  const message = `RealmForge Wallet Auth Nonce: ${nonce}`;
  const rec: NonceRecord = { wallet: cleanWallet, exp: expiresAt };

  if (isRedisConfigured()) {
    const res = await redisCommand<string | null>([
      "SET",
      `rf:nonce:${nonce}`,
      JSON.stringify(rec),
      "NX",
      "EX",
      Math.ceil(ttlMs / 1000),
    ]);
    if (res !== "OK") {
      throw new Error("Failed to issue unique wallet challenge nonce.");
    }
    return { nonce, expiresAt, message };
  }

  await withLocalAtomicLock((store) => {
    store.nonces[nonce] = rec;
  });
  return { nonce, expiresAt, message };
}

export async function consumeWalletNonceAtomic(
  nonce: string,
  expectedWallet: string
): Promise<boolean> {
  assertPersistentStorageReady("nonce-consume");
  const cleanNonce = nonce.trim();
  const cleanWallet = expectedWallet.trim().toLowerCase();
  if (!cleanNonce || !cleanWallet) return false;

  if (isRedisConfigured()) {
    const raw = await redisCommand<string | null>(["GETDEL", `rf:nonce:${cleanNonce}`]);
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw) as NonceRecord;
      return parsed.wallet === cleanWallet && Date.now() <= parsed.exp;
    } catch {
      return false;
    }
  }

  return withLocalAtomicLock((store) => {
    const rec = store.nonces[cleanNonce];
    delete store.nonces[cleanNonce];
    if (!rec) return false;
    return rec.wallet === cleanWallet && Date.now() <= rec.exp;
  });
}

export function signAuditReportProvenance(params: {
  sourceHash: string;
  reportHash: string;
  score: number;
  model: string;
}): string {
  const message = `${params.sourceHash}|${params.reportHash}|${params.score}|${params.model}`;
  const hex = crypto.createHmac("sha256", getHmacKey()).update(message).digest("hex");
  return `hmac-sha256:${hex.slice(0, 32)}`;
}

export function getCostForMode(mode: string): number {
  if (mode === "audit") return AI_CREDIT_COSTS.audit;
  if (mode === "optimize") return AI_CREDIT_COSTS.optimize;
  if (mode === "generate_tests") return AI_CREDIT_COSTS.generate_tests;
  if (mode === "explain") return AI_CREDIT_COSTS.explain;
  return AI_CREDIT_COSTS.chat;
}

// ============================================================================
// Gno / TM2 Bech32 Address Derivation & Secp256k1 ECDSA Signature Verification
// ============================================================================

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
const SECP256K1_P = BigInt("0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F");
const SPKI_SECP256K1_UNCOMPRESSED_PREFIX = Buffer.from(
  "3056301006072a8648ce3d020106052b8104000a034200",
  "hex"
);

function bech32Polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const b = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((b >> i) & 1) chk ^= BECH32_GEN[i];
    }
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const ret: number[] = [];
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) >> 5);
  ret.push(0);
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) & 31);
  return ret;
}

function convertBits5(data: Uint8Array): number[] {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  for (const v of data) {
    acc = (acc << 8) | v;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out.push((acc >> bits) & 31);
    }
  }
  if (bits > 0) out.push((acc << (5 - bits)) & 31);
  return out;
}

export function pubkeyToGnoAddress(compressedPubKey: Uint8Array, hrp = "g"): string | null {
  if (
    compressedPubKey.length !== 33 ||
    (compressedPubKey[0] !== 0x02 && compressedPubKey[0] !== 0x03)
  ) {
    return null;
  }
  const sha = crypto.createHash("sha256").update(compressedPubKey).digest();
  const ripe = crypto.createHash("ripemd160").update(sha).digest();
  const words = convertBits5(ripe);
  const vals = [...bech32HrpExpand(hrp), ...words, 0, 0, 0, 0, 0, 0];
  const mod = bech32Polymod(vals) ^ 1;
  const checksum: number[] = [];
  for (let i = 0; i < 6; i++) {
    checksum.push((mod >> (5 * (5 - i))) & 31);
  }
  return `${hrp}1${words.concat(checksum).map((d) => BECH32_CHARSET[d]).join("")}`;
}

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = BigInt(1);
  let b = base % mod;
  let e = exp;
  while (e > BigInt(0)) {
    if (e & BigInt(1)) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= BigInt(1);
  }
  return result;
}

function compressedSecp256k1ToSpkiDer(compressed: Uint8Array): Buffer | null {
  if (compressed.length !== 33 || (compressed[0] !== 0x02 && compressed[0] !== 0x03)) {
    return null;
  }
  const xBytes = Buffer.from(compressed.subarray(1, 33));
  const x = BigInt(`0x${xBytes.toString("hex")}`);
  const rhs = (modPow(x, BigInt(3), SECP256K1_P) + BigInt(7)) % SECP256K1_P;
  let y = modPow(rhs, (SECP256K1_P + BigInt(1)) / BigInt(4), SECP256K1_P);
  const wantOdd = (compressed[0] & 1) === 1;
  if ((y & BigInt(1)) !== (wantOdd ? BigInt(1) : BigInt(0))) {
    y = SECP256K1_P - y;
  }
  const yBytes = Buffer.from(y.toString(16).padStart(64, "0"), "hex");
  const uncompressed = Buffer.concat([Buffer.from([0x04]), xBytes, yBytes]);
  return Buffer.concat([SPKI_SECP256K1_UNCOMPRESSED_PREFIX, uncompressed]);
}

export function verifySecp256k1CompactSig(
  messageBytes: Uint8Array,
  signature64: Uint8Array,
  compressedPub33: Uint8Array
): boolean {
  if (signature64.length !== 64 || compressedPub33.length !== 33) return false;
  try {
    const spki = compressedSecp256k1ToSpkiDer(compressedPub33);
    if (!spki) return false;
    const key = crypto.createPublicKey({ key: spki, format: "der", type: "spki" });
    return crypto.verify(
      "sha256",
      messageBytes,
      { key, dsaEncoding: "ieee-p1363" },
      signature64
    );
  } catch {
    return false;
  }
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
    if (/^[0-9a-zA-Z,/._-]+$/.test(asText)) {
      const match = asText.match(/(?:^|,)(\d+)ugnot(?:$|,)/i);
      if (match) {
        total += Number(match[1]);
        continue;
      }
    }
    const coinFields = decodeProtobufFields(chunk);
    const denom = Buffer.from(coinFields.get(1)?.[0] || []).toString("utf8");
    const amount = Buffer.from(coinFields.get(2)?.[0] || []).toString("utf8");
    if (denom === "ugnot" && /^\d+$/.test(amount)) {
      total += Number(amount);
    }
  }
  return Number.isFinite(total) ? total : 0;
}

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

  inspectAnyMessages(topFields.get(1) || []);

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

function extractFirstVarintField(buf: Uint8Array, targetField: number): number | null {
  let pos = 0;
  while (pos < buf.length) {
    const tagRes = readVarint(buf, pos);
    if (!tagRes || tagRes.value === 0) break;
    pos = tagRes.next;
    const fieldNum = Math.floor(tagRes.value / 8);
    const wireType = tagRes.value & 0x07;
    if (wireType === 0) {
      const v = readVarint(buf, pos);
      if (!v) break;
      if (fieldNum === targetField) return v.value;
      pos = v.next;
    } else if (wireType === 1) {
      pos += 8;
    } else if (wireType === 2) {
      const lenRes = readVarint(buf, pos);
      if (!lenRes || lenRes.value < 0 || lenRes.next + lenRes.value > buf.length) break;
      pos = lenRes.next + lenRes.value;
    } else if (wireType === 5) {
      pos += 4;
    } else {
      break;
    }
  }
  return null;
}

/**
 * Canonical `sign/MsgSignData` byte serializer matching Adena `SignArbitrary`:
 * - Modern Adena (`std.SignDataPayload`): raw text `data` + `origin` + `purpose` (keys sorted).
 * - Legacy ADR-036 fallback (no origin/purpose): base64 `data` + `signer`.
 */
export function buildAdenaArbitrarySignBytes(params: {
  chainId: string;
  signer: string;
  message: string;
  origin?: string;
  purpose?: string;
}): Uint8Array {
  const value =
    params.origin && params.purpose
      ? {
          data: params.message,
          origin: params.origin,
          purpose: params.purpose,
          signer: params.signer,
        }
      : {
          data: Buffer.from(params.message, "utf8").toString("base64"),
          signer: params.signer,
        };

  const docJson = JSON.stringify({
    account_number: "0",
    chain_id: params.chainId,
    fee: { amount: [], gas: "0" },
    memo: "",
    msgs: [
      {
        type: "sign/MsgSignData",
        value,
      },
    ],
    sequence: "0",
  });
  const escaped = docJson
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
  return new Uint8Array(Buffer.from(escaped, "utf8"));
}

export interface DecodedTxMessageSummary {
  typeUrl: string;
  summary: string;
  pkgPath?: string;
  func?: string;
  args?: string[];
  from?: string;
  to?: string;
  amountUgnot?: number;
}

/**
 * Decodes TM2 protobuf transaction bytes into human-readable message summaries, memo, fee,
 * and derived Bech32 signer addresses for Deployment Intelligence `/tx` inspection.
 */
export function decodeTxMessagesSummary(txBytes: Uint8Array): {
  messages: DecodedTxMessageSummary[];
  memo: string;
  gasWanted: string;
  gasFee: string;
  signers: string[];
} {
  const topFields = decodeProtobufFields(txBytes);
  const { signatures, memo, gasWanted, gasFee } = extractTxSignaturesAndMemo(txBytes);
  const messages: DecodedTxMessageSummary[] = [];

  const parseAnyList = (anyChunks: Uint8Array[]) => {
    for (const anyBytes of anyChunks) {
      const anyFields = decodeProtobufFields(anyBytes);
      const typeUrl = Buffer.from(anyFields.get(1)?.[0] || []).toString("utf8");
      const valBytes = anyFields.get(2)?.[0];
      if (!typeUrl) continue;
      const val = valBytes ? decodeProtobufFields(valBytes) : new Map<number, Uint8Array[]>();

      if (typeUrl === "/vm.m_addpkg") {
        const creator = Buffer.from(val.get(1)?.[0] || []).toString("utf8").trim();
        const pkgChunk = val.get(2)?.[0];
        const pkgFields = pkgChunk ? decodeProtobufFields(pkgChunk) : new Map<number, Uint8Array[]>();
        const pkgName = Buffer.from(pkgFields.get(1)?.[0] || []).toString("utf8").trim();
        const pkgPath = Buffer.from(pkgFields.get(2)?.[0] || []).toString("utf8").trim();
        messages.push({
          typeUrl,
          pkgPath,
          from: creator,
          summary: `AddPkg ${pkgPath || pkgName || "package"} by ${creator || "creator"}`,
        });
      } else if (typeUrl === "/vm.m_call") {
        const caller = Buffer.from(val.get(1)?.[0] || []).toString("utf8").trim();
        const send = Buffer.from(val.get(2)?.[0] || []).toString("utf8").trim();
        const pkgPath = Buffer.from(val.get(3)?.[0] || []).toString("utf8").trim();
        const func = Buffer.from(val.get(4)?.[0] || []).toString("utf8").trim();
        const args = (val.get(5) || []).map((a) => Buffer.from(a).toString("utf8"));
        messages.push({
          typeUrl,
          pkgPath,
          func,
          args,
          from: caller,
          summary: `Call ${pkgPath}.${func}(${args.slice(0, 3).join(", ")}${args.length > 3 ? ", …" : ""})${
            send ? ` [${send}]` : ""
          }`,
        });
      } else if (typeUrl === "/bank.MsgSend") {
        const from = Buffer.from(val.get(1)?.[0] || []).toString("utf8").trim();
        const to = Buffer.from(val.get(2)?.[0] || []).toString("utf8").trim();
        const amountUgnot = parseUgnotCoinsField(val.get(3) || []);
        messages.push({
          typeUrl,
          from,
          to,
          amountUgnot,
          summary: `Send ${amountUgnot.toLocaleString()} ugnot: ${from} → ${to}`,
        });
      } else {
        messages.push({
          typeUrl,
          summary: `${typeUrl} transaction message`,
        });
      }
    }
  };

  parseAnyList(topFields.get(1) || []);
  if (messages.length === 0) {
    const firstChunk = topFields.get(1)?.[0];
    if (firstChunk) {
      const firstFields = decodeProtobufFields(firstChunk);
      const check = Buffer.from(firstFields.get(1)?.[0] || []).toString("utf8");
      if (!check.startsWith("/")) {
        parseAnyList(firstFields.get(1) || []);
      }
    }
  }

  const signers = Array.from(
    new Set(signatures.map((s) => s.derivedAddress).filter((a): a is string => Boolean(a)))
  );
  return { messages, memo, gasWanted, gasFee, signers };
}

/** Extracts TM2 signatures (field 3), memo (field 4), and fee metadata (field 2). */
export function extractTxSignaturesAndMemo(txBytes: Uint8Array): {
  signatures: DecodedTxSignature[];
  memo: string;
  gasWanted: string;
  gasFee: string;
} {
  const topFields = decodeProtobufFields(txBytes);
  const memo = Buffer.from(topFields.get(4)?.[0] || []).toString("utf8");
  const feeChunk = topFields.get(2)?.[0];
  let gasWanted = "0";
  let gasFee = "0ugnot";
  if (feeChunk) {
    const feeBytes = decodeProtobufFields(feeChunk);
    const gasVarint = extractFirstVarintField(feeChunk, 1);
    if (gasVarint !== null) gasWanted = String(gasVarint);
    const feeStr = Buffer.from(feeBytes.get(2)?.[0] || []).toString("utf8").trim();
    if (feeStr) gasFee = feeStr;
  }
  const signatures: DecodedTxSignature[] = [];

  for (const sigChunk of topFields.get(3) || []) {
    const sigFields = decodeProtobufFields(sigChunk);
    const pubAnyBytes = sigFields.get(1)?.[0];
    const sigRaw = sigFields.get(2)?.[0] || new Uint8Array(0);
    if (!pubAnyBytes) continue;

    const anyFields = decodeProtobufFields(pubAnyBytes);
    const typeUrl = Buffer.from(anyFields.get(1)?.[0] || []).toString("utf8");
    const valBytes = anyFields.get(2)?.[0] || new Uint8Array(0);

    // TM2 wraps compressed 33-byte secp256k1 key inside protobuf field 1 (or stores directly as 33 bytes)
    let pubKeyBytes = valBytes;
    if (valBytes.length !== 33) {
      const nested = decodeProtobufFields(valBytes);
      pubKeyBytes = nested.get(1)?.[0] || valBytes;
    }

    const derivedAddress = pubkeyToGnoAddress(pubKeyBytes);
    signatures.push({
      typeUrl,
      pubKeyBytes,
      signatureBytes: sigRaw,
      derivedAddress,
    });
  }

  return { signatures, memo, gasWanted, gasFee };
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

export interface OnyxRpcTxJson {
  result?: {
    height?: string;
    tx?: string;
    tx_result?: {
      code?: number | string;
      ResponseBase?: {
        Error?: unknown;
        Data?: unknown;
        Events?: unknown;
        Log?: string;
        Info?: unknown;
      };
    };
  };
  error?: { code?: number | string; message?: string; data?: string };
}

function isOnyxTxPendingMessage(msg?: string | null): boolean {
  if (!msg) return false;
  return /could not find tx|not found|still indexing|internal error|unknown tx/i.test(msg);
}

/**
 * Positively confirms an Onyx-1 `/tx` RPC response represents a committed, successful block
 * execution (`height > 0`, non-empty `tx_result.ResponseBase` schema, zero `Error`, and `code == 0`).
 */
export function validateOnyxRpcTxResponse(
  json: OnyxRpcTxJson
): { ok: true; height: string; rawTxBase64: string } | { ok: false; error: string } {
  if (json.error?.message || json.error?.data || !json.result) {
    const combined = [json.error?.message, json.error?.data].filter(Boolean).join(": ");
    if (/could not find tx|not found/i.test(combined)) {
      return { ok: false, error: "Transaction not found yet on Onyx-1 (still indexing block)." };
    }
    return { ok: false, error: combined || "Transaction not found yet on Onyx-1." };
  }
  const heightNum = Number(json.result.height || "0");
  if (!Number.isFinite(heightNum) || heightNum <= 0) {
    return { ok: false, error: "Transaction does not have a committed positive block height." };
  }
  const txResult = json.result.tx_result;
  const rb = txResult?.ResponseBase as Record<string, unknown> | undefined;
  if (!txResult || typeof txResult !== "object" || !rb || typeof rb !== "object" || Array.isArray(rb)) {
    return {
      ok: false,
      error: "Onyx-1 RPC response missing execution confirmation (tx_result.ResponseBase).",
    };
  }
  const hasExpectedRbField =
    "Error" in rb || "Events" in rb || "Log" in rb || "Data" in rb || "Info" in rb;
  if (!hasExpectedRbField) {
    return {
      ok: false,
      error: "Malformed Onyx-1 RPC execution response (empty ResponseBase).",
    };
  }
  if (
    txResult.code !== undefined &&
    txResult.code !== null &&
    String(txResult.code).trim() !== "0"
  ) {
    return { ok: false, error: `On-chain transaction failed with code ${String(txResult.code)}.` };
  }
  const rbError = rb.Error;
  if (rbError !== null && rbError !== undefined && rbError !== "") {
    return { ok: false, error: "On-chain transaction failed execution." };
  }
  if (typeof json.result.tx !== "string" || !json.result.tx.trim()) {
    return { ok: false, error: "Missing raw transaction payload from Onyx-1 RPC." };
  }
  return { ok: true, height: String(Math.floor(heightNum)), rawTxBase64: json.result.tx };
}

export async function verifyOnyxBoostTx(params: {
  txHash: string;
  tierId: PlanTierId;
  walletAddress: string;
}): Promise<
  | { ok: true; height: string; senderAddress: string; hashParam: string }
  | { ok: false; error: string }
> {
  const tier = PLAN_TIERS[params.tierId];
  if (!tier || tier.ugnotCost <= 0) {
    return { ok: false, error: "Invalid paid tier specified." };
  }

  const expectedSender = params.walletAddress.trim().toLowerCase();
  if (!expectedSender) {
    return { ok: false, error: "Authenticated wallet address is required." };
  }

  const hashParam = normalizeOnyxTxHashParam(params.txHash);
  if (!hashParam) {
    return { ok: false, error: "Invalid Onyx-1 transaction hash format." };
  }

  const rpcUrl = process.env.NEXT_PUBLIC_GNO_RPC_URL || "https://rpc.onyx.testnets.gno.land";

  let validated: { ok: true; height: string; rawTxBase64: string } | { ok: false; error: string } = {
    ok: false,
    error: "Transaction not found yet on Onyx-1.",
  };

  // Onyx-1 `broadcast_tx_sync` returns txHash immediately while block commit/indexing takes ~2-6s.
  // Poll cleanly inside verification so paid upgrades settle in one request without false "Internal error".
  const maxPolls = 6;
  for (let poll = 0; poll < maxPolls; poll++) {
    const res = await fetch(`${rpcUrl}/tx?hash=${encodeURIComponent(hashParam)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    const json = (await res.json().catch(() => null)) as OnyxRpcTxJson | null;
    if (!res.ok) {
      const rpcErr = [json?.error?.message, json?.error?.data].filter(Boolean).join(": ");
      const httpMsg = rpcErr || `Onyx-1 RPC /tx lookup failed (HTTP ${res.status}).`;
      if (isOnyxTxPendingMessage(httpMsg) && poll < maxPolls - 1) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      return {
        ok: false,
        error: isOnyxTxPendingMessage(httpMsg)
          ? "Transaction not found yet on Onyx-1 (still indexing block). Please retry in a few seconds."
          : httpMsg,
      };
    }

    validated = validateOnyxRpcTxResponse(json || {});
    if (validated.ok) {
      break;
    }
    if (isOnyxTxPendingMessage(validated.error) && poll < maxPolls - 1) {
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    break;
  }

  if (!validated.ok) {
    return validated;
  }

  const txBytes = new Uint8Array(Buffer.from(validated.rawTxBase64, "base64"));
  const sends = extractBankMsgSendsFromTxBytes(txBytes);
  if (sends.length === 0) {
    return { ok: false, error: "Decoded protobuf transaction contains no /bank.MsgSend message." };
  }

  const expectedRecipient = REALMFORGE_TREASURY_ADDRESS.trim().toLowerCase();

  const matchingSend = sends.find((msg) => {
    const toOk = msg.toAddress.toLowerCase() === expectedRecipient;
    const amountOk = msg.ugnotAmount >= tier.ugnotCost;
    const fromOk = msg.fromAddress.toLowerCase() === expectedSender;
    return toOk && amountOk && fromOk;
  });

  if (!matchingSend) {
    return {
      ok: false,
      error: `Structured MsgSend check failed: expected >=${tier.ugnotCost}ugnot from authenticated ${expectedSender} to ${REALMFORGE_TREASURY_ADDRESS}.`,
    };
  }

  // Verify embedded secp256k1 public key derives directly to authenticated sender
  const { signatures } = extractTxSignaturesAndMemo(txBytes);
  const signerMatch = signatures.some(
    (s) =>
      s.signatureBytes.length === 64 &&
      s.derivedAddress?.toLowerCase() === expectedSender
  );
  if (!signerMatch) {
    return {
      ok: false,
      error: "Transaction Secp256k1 signature public key does not match authenticated Bech32 address.",
    };
  }

  return {
    ok: true,
    height: validated.height,
    senderAddress: matchingSend.fromAddress.toLowerCase(),
    hashParam,
  };
}

export type AllowedGnoNetwork = "onyx-1" | "gnoland-1";

export function isValidGnoNetworkParam(val: unknown): boolean {
  if (val === undefined || val === null || val === "") return true;
  if (typeof val !== "string") return false;
  const norm = val.trim().toLowerCase();
  return norm === "onyx-1" || norm === "gnoland-1";
}

/**
 * Resolves only strictly allowlisted Gno network RPC endpoints to prevent SSRF via /api/gno.
 */
export function resolveAllowedGnoRpc(networkInput?: unknown): {
  network: AllowedGnoNetwork;
  rpcUrl: string;
  label: string;
} {
  if (typeof networkInput === "string" && networkInput.trim().toLowerCase() === "gnoland-1") {
    return {
      network: "gnoland-1",
      rpcUrl: (process.env.NEXT_PUBLIC_GNO_MAINNET_RPC_URL || "https://rpc.gno.land").replace(
        /\/$/,
        ""
      ),
      label: "gnoland-1",
    };
  }
  return {
    network: "onyx-1",
    rpcUrl: (
      process.env.NEXT_PUBLIC_GNO_RPC_URL || "https://rpc.onyx.testnets.gno.land"
    ).replace(/\/$/, ""),
    label: "Onyx-1",
  };
}
