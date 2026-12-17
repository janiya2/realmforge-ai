import {
  DEFAULT_FACTORY_REALM,
  DEFAULT_MAINNET_REGISTRY_REALM,
  DEFAULT_REGISTRY_REALM,
  evaluateGnoExpression,
  getActiveClientNetwork,
  type GnoNetworkId,
} from "./gno-rpc";
import type { WorkspaceFile } from "./templates";
import type { ChatMessage } from "@/components/AiAssistantPanel";

export type WalletActivityKind = "token" | "deploy" | "audit" | "faucet" | "mint" | "call" | "plan";

export type PlanTierId = "free" | "lite" | "starter" | "pro";

export interface PlanTierMeta {
  id: PlanTierId;
  name: string;
  tagline: string;
  gnotCost: number;
  ugnotCost: number;
  credits: number;
  badge: string;
  estimate: string;
}

export const REALMFORGE_TREASURY_ADDRESS =
  process.env.NEXT_PUBLIC_REALMFORGE_TREASURY_ADDRESS ||
  process.env.NEXT_PUBLIC_GNOFORGE_TREASURY_ADDRESS ||
  "g19k7j3ukvsmu3jm8wqre6xm5z3ewdzef6pz7pgh";
export const DEFAULT_FREE_CREDITS = 10_000;
export const MAX_WALLET_CREDITS_CAP = 2_000_000;

export type CreditSpendKind =
  | "chat"
  | "audit"
  | "optimize"
  | "generate_tests"
  | "explain"
  | "token_launch"
  | "deploy";

export const AI_CREDIT_COSTS: Record<CreditSpendKind, number> = {
  chat: 250,
  audit: 350,
  optimize: 300,
  generate_tests: 200,
  explain: 150,
  token_launch: 300,
  deploy: 400,
};

export const PLAN_TIERS: Record<PlanTierId, PlanTierMeta> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "Forever Builder Pass",
    gnotCost: 0,
    ugnotCost: 0,
    credits: DEFAULT_FREE_CREDITS,
    badge: "FREE",
    estimate: "40 AI chats · 25 security audits · 50 tests",
  },
  lite: {
    id: "lite",
    name: "Lite",
    tagline: "Quick Builder",
    gnotCost: 0.05,
    ugnotCost: 50_000,
    credits: 40_000,
    badge: "LITE",
    estimate: "≈ 120 AI chats + 65 security audits + 80 test builds + 115 explanations",
  },
  pro: {
    id: "pro",
    name: "Pro",
    tagline: "Full Tavern Studio",
    gnotCost: 0.25,
    ugnotCost: 250_000,
    credits: 200_000,
    badge: "PRO",
    estimate: "≈ 510 AI chats + 175 security audits + 360 contract builds + 570 explanations",
  },
  starter: {
    id: "starter",
    name: "Starter",
    tagline: "Daily Buidler",
    gnotCost: 0.1,
    ugnotCost: 100_000,
    credits: 100_000,
    badge: "STARTER",
    estimate: "≈ 260 AI chats + 130 security audits + 180 test builds + 280 explanations",
  },
};

export function formatCredits(credits: number): string {
  if (credits >= 1000 && credits % 1000 === 0) {
    return `${credits / 1000}K`;
  }
  if (credits >= 10_000) {
    return `${(credits / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return credits.toLocaleString();
}

export type CreditActionKind = CreditSpendKind | "boost";

export interface CreditUsageEntry {
  id: string;
  action: CreditActionKind;
  label: string;
  fileName?: string;
  delta: number;
  balanceAfter: number;
  budgetAfter: number;
  timestamp: number;
}

export function getCreditProgressMetrics(remaining: number, budget: number) {
  const safeBudget = Math.max(budget, remaining, DEFAULT_FREE_CREDITS);
  const pctLeft = Math.max(0, Math.min(100, (remaining / safeBudget) * 100));
  const used = Math.max(0, safeBudget - remaining);
  const barGradient =
    pctLeft > 50
      ? "from-emerald-400 via-cyan-400 to-sky-400"
      : pctLeft > 20
      ? "from-amber-400 to-orange-500"
      : "from-rose-500 to-red-500";
  return { safeBudget, used, pctLeft, barGradient };
}

export interface WalletActivityEntry {
  id: string;
  kind: WalletActivityKind;
  title: string;
  subtitle: string;
  realmPath?: string;
  symbol?: string;
  txHash?: string;
  score?: number;
  timestamp: number;
}

export interface AiChatSession {
  id: string;
  title: string;
  fileName?: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export function deriveChatTitle(messages: ChatMessage[], fallbackFile?: string): string {
  const firstUser = messages.find((m) => m.role === "user")?.text.trim();
  if (!firstUser) return fallbackFile ? `RealmAI · ${fallbackFile}` : "New RealmAI Chat";
  const singleLine = firstUser.replace(/\s+/g, " ");
  return singleLine.length > 44 ? `${singleLine.slice(0, 44)}…` : singleLine;
}

export interface WalletVaultData {
  version: 1;
  walletAddress: string;
  updatedAt: number;
  planTier?: PlanTierId;
  aiCredits?: number;
  creditBudget?: number;
  creditHistory?: CreditUsageEntry[];
  files: WorkspaceFile[];
  customFolders: string[];
  openTabIds: string[];
  activeFileId: string;
  registryRealm: string;
  messages: ChatMessage[];
  chatSessions?: AiChatSession[];
  activeChatId?: string | null;
  activities: WalletActivityEntry[];
}

export interface OnChainWalletToken {
  name: string;
  symbol: string;
  decimals: number;
  supplyRaw: string;
  faucetRaw: string;
  faucetHits: number;
  creator: string;
  sourceRealm: string;
  balanceRaw: string;
  createdAt?: number;
}

export interface OnChainWalletAudit {
  id: number;
  revision?: number;
  targetRealm: string;
  auditHash: string;
  reportHash?: string;
  reportSig?: string;
  attestation?: string;
  score: number;
  badge: string;
  summary: string;
  engine?: string;
  auditor: string;
  stampUgnot: number;
  timestamp: number;
  sourceRealm: string;
}

export interface OnChainPortfolio {
  tokens: OnChainWalletToken[];
  audits: OnChainWalletAudit[];
  discoveredRegistryPaths: string[];
  syncedAt: number;
}

const VAULT_STORAGE_PREFIX = "realmforge_wallet_vault_v1:";
const LEGACY_VAULT_STORAGE_PREFIX = "gnoforge_wallet_vault_v1:";

export function getWalletVaultKey(address: string): string {
  return `${VAULT_STORAGE_PREFIX}${address.trim().toLowerCase()}`;
}

export function formatTokenUnits(rawAmount: string | number, decimals: number): string {
  const digits = String(rawAmount).replace(/[^\d]/g, "") || "0";
  const value = BigInt(digits);
  if (decimals <= 0) {
    return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  const safeDec = Math.min(Math.max(decimals, 0), 24);
  const divisor = BigInt(10) ** BigInt(safeDec);
  const whole = value / divisor;
  const rem = value % divisor;
  const wholeFmt = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (rem === BigInt(0)) return wholeFmt;
  const frac = rem.toString().padStart(safeDec, "0").replace(/0+$/, "");
  return frac ? `${wholeFmt}.${frac}` : wholeFmt;
}

function normalizeVaultPayload(parsed: Partial<WalletVaultData>, targetWallet: string): WalletVaultData {
  const validTier: PlanTierId =
    parsed.planTier === "lite" ||
    parsed.planTier === "starter" ||
    parsed.planTier === "pro" ||
    parsed.planTier === "free"
      ? parsed.planTier
      : "free";
  const credits =
    typeof parsed.aiCredits === "number" && parsed.aiCredits >= 0
      ? parsed.aiCredits
      : DEFAULT_FREE_CREDITS;
  const budget =
    typeof parsed.creditBudget === "number" && parsed.creditBudget >= credits
      ? parsed.creditBudget
      : Math.max(DEFAULT_FREE_CREDITS, credits);
  const normalizedMessages = Array.isArray(parsed.messages) ? parsed.messages.slice(-60) : [];
  let normalizedSessions: AiChatSession[] = Array.isArray(parsed.chatSessions)
    ? parsed.chatSessions
        .filter(
          (s): s is AiChatSession =>
            Boolean(s && typeof s.id === "string" && Array.isArray(s.messages) && s.messages.length > 0)
        )
        .slice(0, 30)
        .map((s) => ({
          id: s.id,
          title: typeof s.title === "string" && s.title.trim() ? s.title : deriveChatTitle(s.messages),
          fileName: typeof s.fileName === "string" ? s.fileName : undefined,
          messages: s.messages.slice(-60),
          createdAt: Number(s.createdAt) || Date.now(),
          updatedAt: Number(s.updatedAt) || Date.now(),
        }))
    : [];

  if (normalizedSessions.length === 0 && normalizedMessages.length > 0) {
    const ts = Number(parsed.updatedAt) || Date.now();
    normalizedSessions = [
      {
        id: `chat-migrated-${ts}`,
        title: deriveChatTitle(normalizedMessages),
        messages: normalizedMessages,
        createdAt: ts,
        updatedAt: ts,
      },
    ];
  }

  const activeChatId =
    parsed.activeChatId === null
      ? null
      : typeof parsed.activeChatId === "string" &&
        normalizedSessions.some((s) => s.id === parsed.activeChatId)
      ? parsed.activeChatId
      : normalizedSessions[0]?.id || null;

  const activeMessages = activeChatId
    ? normalizedSessions.find((s) => s.id === activeChatId)?.messages || normalizedMessages
    : normalizedMessages;

  return {
    version: 1,
    walletAddress: parsed.walletAddress || targetWallet,
    updatedAt: Number(parsed.updatedAt) || Date.now(),
    planTier: validTier,
    aiCredits: credits,
    creditBudget: budget,
    creditHistory: Array.isArray(parsed.creditHistory) ? parsed.creditHistory : [],
    files: parsed.files || [],
    customFolders: Array.isArray(parsed.customFolders) ? parsed.customFolders : [],
    openTabIds: Array.isArray(parsed.openTabIds) ? parsed.openTabIds : [],
    activeFileId: typeof parsed.activeFileId === "string" ? parsed.activeFileId : parsed.files?.[0]?.id || "",
    registryRealm:
      typeof parsed.registryRealm === "string" && parsed.registryRealm.trim()
        ? parsed.registryRealm.trim()
        : DEFAULT_REGISTRY_REALM,
    messages: activeMessages,
    chatSessions: normalizedSessions,
    activeChatId,
    activities: Array.isArray(parsed.activities) ? parsed.activities : [],
  };
}

export function loadWalletVault(walletAddress: string): WalletVaultData | null {
  if (typeof window === "undefined" || !walletAddress.trim()) return null;
  try {
    const raw =
      localStorage.getItem(getWalletVaultKey(walletAddress)) ||
      localStorage.getItem(`${LEGACY_VAULT_STORAGE_PREFIX}${walletAddress.trim().toLowerCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WalletVaultData>;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.files)) {
      return null;
    }
    return normalizeVaultPayload(parsed, walletAddress);
  } catch {
    return null;
  }
}

export function saveWalletVault(vault: WalletVaultData): void {
  if (typeof window === "undefined" || !vault.walletAddress.trim()) return;
  try {
    const trimmed: WalletVaultData = {
      ...vault,
      version: 1,
      updatedAt: Date.now(),
      creditHistory: Array.isArray(vault.creditHistory) ? vault.creditHistory.slice(0, 120) : [],
      messages: vault.messages.slice(-60),
      chatSessions: Array.isArray(vault.chatSessions)
        ? vault.chatSessions.slice(0, 30).map((s) => ({
            ...s,
            messages: s.messages.slice(-60),
          }))
        : [],
      activities: vault.activities.slice(0, 100),
    };
    localStorage.setItem(getWalletVaultKey(vault.walletAddress), JSON.stringify(trimmed));
  } catch {
    // ignore browser quota limits gracefully
  }
}

export function clearWalletVault(walletAddress: string): void {
  if (typeof window === "undefined" || !walletAddress.trim()) return;
  try {
    localStorage.removeItem(getWalletVaultKey(walletAddress));
  } catch {
    // ignore storage errors
  }
}

export function parseImportedWalletVault(jsonText: string, targetWallet: string): WalletVaultData {
  const parsed = JSON.parse(jsonText) as Partial<WalletVaultData>;
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.files)) {
    throw new Error("Invalid RealmForge Vault JSON file.");
  }
  return {
    ...normalizeVaultPayload(parsed, targetWallet),
    walletAddress: targetWallet,
    updatedAt: Date.now(),
  };
}

function parseQevalString(raw: string): string | null {
  const m = raw.trim().match(/^\(("[\s\S]*")\s+string\)$/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]) as string;
  } catch {
    return null;
  }
}

function parseQevalIntString(raw: string): string {
  const m = raw.trim().match(/^\((\d+)\s+int64\)$/);
  return m ? m[1] : "0";
}

interface RawRegistryPayload {
  tokens?: Array<{
    name?: string;
    symbol?: string;
    decimals?: number;
    supply?: number | string;
    faucet?: number | string;
    faucetHits?: number;
    creator?: string;
    createdAt?: number;
  }>;
  audits?: Array<{
    id?: number;
    revision?: number;
    targetRealm?: string;
    auditHash?: string;
    reportHash?: string;
    reportSig?: string;
    attestation?: string;
    score?: number;
    badge?: string;
    summary?: string;
    engine?: string;
    auditor?: string;
    stampUgnot?: number;
    timestamp?: number;
  }>;
}

export async function syncOnChainPortfolio(
  walletAddress: string,
  extraRealmPaths: string[] = [],
  network?: GnoNetworkId
): Promise<OnChainPortfolio> {
  const net = network ?? getActiveClientNetwork();
  const cleanAddr = walletAddress.trim();
  const candidates = Array.from(
    new Set(
      [
        net === "gnoland-1" ? DEFAULT_MAINNET_REGISTRY_REALM : DEFAULT_REGISTRY_REALM,
        ...(net === "onyx-1"
          ? [
              "gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge_v803",
              "gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/gnoforge",
            ]
          : []),
        `gno.land/r/${cleanAddr}/realmforge`,
        `gno.land/r/${cleanAddr}/realmforge_v2`,
        `gno.land/r/${cleanAddr}/realmforge_v3`,
        `gno.land/r/${cleanAddr}/gnoforge`,
        `gno.land/r/${cleanAddr}/gnoforge_v2`,
        `gno.land/r/${cleanAddr}/gnoforge_v3`,
        ...extraRealmPaths.filter((p) => p.startsWith("gno.land/r/")),
      ].filter(Boolean)
    )
  );

  const tokens: OnChainWalletToken[] = [];
  const audits: OnChainWalletAudit[] = [];
  const discoveredRegistryPaths: string[] = [];

  // 1. Query all candidate RealmForge (+ legacy) Token & Audit Registries in parallel
  const regResults = await Promise.allSettled(
    candidates.map(async (realmPath) => {
      const raw = await evaluateGnoExpression(realmPath, "GetRegistryJSON()", {
        allowNotFound: true,
        network: net,
      });
      return { realmPath, raw };
    })
  );

  for (const res of regResults) {
    if (res.status !== "fulfilled") continue;
    const inner = parseQevalString(res.value.raw);
    if (!inner) continue;
    discoveredRegistryPaths.push(res.value.realmPath);
    try {
      const parsed = JSON.parse(inner) as RawRegistryPayload;
      for (const a of parsed.audits || []) {
        if (!a.targetRealm) continue;
        if (a.auditor?.toLowerCase() !== cleanAddr.toLowerCase()) continue;
        audits.push({
          id: Number(a.id) || 0,
          revision: a.revision ? Number(a.revision) : undefined,
          targetRealm: a.targetRealm,
          auditHash: a.auditHash || "",
          reportHash: a.reportHash,
          reportSig: a.reportSig,
          attestation: a.attestation,
          score: Number(a.score) || 0,
          badge: a.badge || "SELF_ATTESTED_PASS",
          summary: a.summary || "",
          engine: a.engine,
          auditor: a.auditor || cleanAddr,
          stampUgnot: Number(a.stampUgnot) || 0,
          timestamp: Number(a.timestamp) || 0,
          sourceRealm: res.value.realmPath,
        });
      }

      const launchedByOrForUser = (parsed.tokens || []).filter(
        (t) => t.symbol && t.creator?.toLowerCase() === cleanAddr.toLowerCase()
      );
      const balChecks = await Promise.allSettled(
        launchedByOrForUser.map(async (t) => {
          const balRaw = await evaluateGnoExpression(
            res.value.realmPath,
            `TokenBalanceOf("${t.symbol}", "${cleanAddr}")`,
            { network: net }
          );
          return parseQevalIntString(balRaw);
        })
      );

      launchedByOrForUser.forEach((t, idx) => {
        const balRes = balChecks[idx];
        const balanceRaw = balRes.status === "fulfilled" ? balRes.value : "0";
        tokens.push({
          name: t.name || t.symbol || "Token",
          symbol: (t.symbol || "").toUpperCase(),
          decimals: Number(t.decimals) || 0,
          supplyRaw: String(t.supply ?? "0"),
          faucetRaw: String(t.faucet ?? "0"),
          faucetHits: Number(t.faucetHits) || 0,
          creator: t.creator || cleanAddr,
          sourceRealm: res.value.realmPath,
          createdAt: Number(t.createdAt) || undefined,
          balanceRaw,
        });
      });
    } catch {
      // ignore malformed JSON entry
    }
  }

  // 2. Query official grc20factory tokens and keep tokens held by this wallet (> 0 balance)
  try {
    const listRaw = await evaluateGnoExpression(DEFAULT_FACTORY_REALM, "ListTokens(1, 50)", {
      allowNotFound: true,
      network: net,
    });
    const entryRegex =
      /struct\{\("[^"]+"\s+string\),\("([^"]+)"\s+string\),\("([^"]+)"\s+string\),\((\d+)\s+int\)/g;
    const factoryMeta: Array<{ name: string; symbol: string; decimals: number }> = [];
    let match: RegExpExecArray | null;
    while ((match = entryRegex.exec(listRaw)) !== null) {
      factoryMeta.push({
        name: match[1],
        symbol: match[2].toUpperCase(),
        decimals: Number(match[3]) || 0,
      });
    }

    const factoryChecks = await Promise.allSettled(
      factoryMeta.map(async (tok) => {
        const [balRaw, supRaw] = await Promise.all([
          evaluateGnoExpression(
            DEFAULT_FACTORY_REALM,
            `BalanceOf("${tok.symbol}", "${cleanAddr}")`,
            { network: net }
          ),
          evaluateGnoExpression(DEFAULT_FACTORY_REALM, `TotalSupply("${tok.symbol}")`, {
            network: net,
          }),
        ]);
        return {
          ...tok,
          balanceRaw: parseQevalIntString(balRaw),
          supplyRaw: parseQevalIntString(supRaw),
        };
      })
    );

    for (const fc of factoryChecks) {
      if (fc.status !== "fulfilled") continue;
      if (BigInt(fc.value.balanceRaw || "0") <= BigInt(0)) continue;
      tokens.push({
        name: fc.value.name,
        symbol: fc.value.symbol,
        decimals: fc.value.decimals,
        supplyRaw: fc.value.supplyRaw,
        faucetRaw: "0",
        faucetHits: 0,
        creator: "grc20factory",
        sourceRealm: DEFAULT_FACTORY_REALM,
        balanceRaw: fc.value.balanceRaw,
      });
    }
  } catch {
    // ignore factory scan errors if RPC throttles
  }

  return {
    tokens,
    audits: audits.sort((a, b) => b.timestamp - a.timestamp),
    discoveredRegistryPaths,
    syncedAt: Date.now(),
  };
}
