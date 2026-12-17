export type GnoNetworkId = "onyx-1" | "gnoland-1";

export const DEFAULT_GNO_RPC =
  process.env.NEXT_PUBLIC_GNO_RPC_URL || "https://rpc.onyx.testnets.gno.land";
export const DEFAULT_MAINNET_GNO_RPC =
  process.env.NEXT_PUBLIC_GNO_MAINNET_RPC_URL || "https://rpc.gno.land";
export const DEFAULT_GNO_CHAIN_ID: GnoNetworkId =
  process.env.NEXT_PUBLIC_GNO_CHAIN_ID === "gnoland-1" ? "gnoland-1" : "onyx-1";
export const DEFAULT_FACTORY_REALM =
  process.env.NEXT_PUBLIC_GNO_FACTORY_REALM || "gno.land/r/demo/defi/grc20factory";
export const DEFAULT_REGISTRY_REALM =
  process.env.NEXT_PUBLIC_REALMFORGE_REGISTRY_REALM ||
  process.env.NEXT_PUBLIC_GNOFORGE_REGISTRY_REALM ||
  "gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge_v446";
export const DEFAULT_MAINNET_REGISTRY_REALM =
  process.env.NEXT_PUBLIC_REALMFORGE_MAINNET_REGISTRY_REALM ||
  "gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge";
export const LEGACY_DEFAULT_REGISTRY_REALM =
  "gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/gnoforge";

export interface GnoNetworkConfig {
  id: GnoNetworkId;
  label: string;
  shortLabel: string;
  rpcUrl: string;
  gnowebBase: string;
  gnoscanChainId: GnoNetworkId;
  registryRealm: string;
  isMainnet: boolean;
}

export const GNO_NETWORKS: Record<GnoNetworkId, GnoNetworkConfig> = {
  "onyx-1": {
    id: "onyx-1",
    label: "Onyx-1 Testnet",
    shortLabel: "onyx-1",
    rpcUrl: DEFAULT_GNO_RPC,
    gnowebBase: "https://onyx.testnets.gno.land",
    gnoscanChainId: "onyx-1",
    registryRealm: DEFAULT_REGISTRY_REALM,
    isMainnet: false,
  },
  "gnoland-1": {
    id: "gnoland-1",
    label: "Gno.land Mainnet",
    shortLabel: "gnoland-1",
    rpcUrl: DEFAULT_MAINNET_GNO_RPC,
    gnowebBase: "https://gno.land",
    gnoscanChainId: "gnoland-1",
    registryRealm: DEFAULT_MAINNET_REGISTRY_REALM,
    isMainnet: true,
  },
};

export function normalizeGnoNetwork(val?: unknown): GnoNetworkId {
  return typeof val === "string" && val.trim().toLowerCase() === "gnoland-1"
    ? "gnoland-1"
    : "onyx-1";
}

export function getGnoNetworkConfig(network?: GnoNetworkId): GnoNetworkConfig {
  return GNO_NETWORKS[normalizeGnoNetwork(network ?? activeClientNetwork)];
}

export function getGnowebUrl(realmPath: string, network?: GnoNetworkId): string {
  const cfg = getGnoNetworkConfig(network);
  return `${cfg.gnowebBase}/${realmPath.replace(/^gno\.land\//, "")}`;
}

export function getGnoscanTxUrl(txHash: string, network?: GnoNetworkId): string {
  const cfg = getGnoNetworkConfig(network);
  return `https://gnoscan.io/transactions/details?chainId=${cfg.gnoscanChainId}&txhash=${encodeURIComponent(
    txHash
  )}`;
}

let activeClientNetwork: GnoNetworkId = DEFAULT_GNO_CHAIN_ID;

export function setActiveClientNetwork(network: GnoNetworkId): void {
  activeClientNetwork = normalizeGnoNetwork(network);
}

export function getActiveClientNetwork(): GnoNetworkId {
  return activeClientNetwork;
}

export interface GnoParamDef {
  Name: string;
  Type: string;
}

export interface GnoFuncDef {
  FuncName: string;
  Params?: GnoParamDef[];
  Results?: GnoParamDef[];
}

export interface GnoChainStatus {
  network: string;
  latestBlockHeight: string;
  moniker: string;
}

export interface GnoRealmInspection {
  realmPath: string;
  files: string[];
  primarySource: string;
  primaryFileName: string;
  funcs: GnoFuncDef[];
  rendered: string;
  error?: string;
}

export async function fetchGnoChainStatus(network?: GnoNetworkId): Promise<GnoChainStatus> {
  const net = normalizeGnoNetwork(network ?? activeClientNetwork);
  const res = await fetch(`/api/gno?action=status&network=${net}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to query ${net} RPC status`);
  return res.json();
}

export async function fetchGnoBalance(
  address: string,
  network?: GnoNetworkId
): Promise<{ ugnot: number; gnotFormatted: string }> {
  const net = normalizeGnoNetwork(network ?? activeClientNetwork);
  const res = await fetch(
    `/api/gno?action=balance&network=${net}&address=${encodeURIComponent(address)}`,
    {
      cache: "no-store",
    }
  );
  if (!res.ok) throw new Error("Failed to fetch balance");
  return res.json();
}

export async function inspectGnoRealm(
  realmPath: string,
  network?: GnoNetworkId
): Promise<GnoRealmInspection> {
  const net = normalizeGnoNetwork(network ?? activeClientNetwork);
  const res = await fetch(
    `/api/gno?action=inspect&network=${net}&path=${encodeURIComponent(realmPath)}`,
    {
      cache: "no-store",
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to inspect realm on ${net}`);
  }
  return res.json();
}

export async function fetchGnoFileContent(
  filePath: string,
  network?: GnoNetworkId
): Promise<string> {
  const net = normalizeGnoNetwork(network ?? activeClientNetwork);
  const res = await fetch(
    `/api/gno?action=file&network=${net}&path=${encodeURIComponent(filePath)}`,
    {
      cache: "no-store",
    }
  );
  if (!res.ok) throw new Error(`Failed to read file from ${net}`);
  const data = await res.json();
  return data.content || "";
}

export async function fetchGnoRender(renderPath: string, network?: GnoNetworkId): Promise<string> {
  const net = normalizeGnoNetwork(network ?? activeClientNetwork);
  const res = await fetch(
    `/api/gno?action=render&network=${net}&path=${encodeURIComponent(renderPath)}`,
    {
      cache: "no-store",
    }
  );
  if (!res.ok) return "";
  const data = await res.json();
  return data.rendered || "";
}

export interface GnoDecodedMessageSummary {
  typeUrl: string;
  summary: string;
  pkgPath?: string;
  func?: string;
  args?: string[];
  from?: string;
  to?: string;
  amountUgnot?: number;
}

export interface GnoTxBreakdown {
  txHash: string;
  height: string;
  index: number;
  success: boolean;
  error: string | null;
  log: string;
  data: string;
  gasWanted: number;
  gasUsed: number;
  gasEfficiencyPct: number;
  events: Array<Record<string, unknown>>;
  messages: GnoDecodedMessageSummary[];
  memo: string;
  gasFee: string;
  signers: string[];
}

export interface OnChainAuditRecord {
  id: number;
  revision: number;
  targetRealm: string;
  auditHash: string;
  reportHash: string;
  reportSig?: string;
  attestation: string;
  score: number;
  badge: string;
  summary: string;
  engine: string;
  auditor: string;
  stampUgnot: number;
  timestamp: number;
}

export interface OnChainAuditHistoryResponse {
  total: number;
  offset: number;
  limit: number;
  items: OnChainAuditRecord[];
  registryRealm: string;
  targetRealm: string;
}

export function parseGnoEvalString(rawResult: string): string {
  const trimmed = rawResult.trim();
  const strMatch = trimmed.match(/^\(("[\s\S]*")\s+string\)$/);
  if (strMatch?.[1]) {
    try {
      return String(JSON.parse(strMatch[1]));
    } catch {
      return strMatch[1];
    }
  }
  return trimmed;
}

export function parseGnoEvalInt(rawResult: string): number {
  const m = rawResult.trim().match(/^\((-?\d+)\s+int(?:64)?\)$/);
  return m ? Number(m[1]) : 0;
}

export async function fetchGnoTxBreakdown(
  txHash: string,
  network?: GnoNetworkId
): Promise<GnoTxBreakdown> {
  const net = normalizeGnoNetwork(network ?? activeClientNetwork);
  const res = await fetch(
    `/api/gno?action=tx&network=${net}&hash=${encodeURIComponent(txHash.trim())}`,
    {
      cache: "no-store",
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Failed to fetch ${net} transaction breakdown`);
  return data;
}

export async function fetchAuditHistoryPage(
  registryRealm: string,
  targetRealm: string,
  offset = 0,
  limit = 20,
  network?: GnoNetworkId
): Promise<OnChainAuditHistoryResponse> {
  const net = normalizeGnoNetwork(network ?? activeClientNetwork);
  const cleanTarget = targetRealm.trim();
  try {
    const [pageRaw, countRaw] = await Promise.all([
      evaluateGnoExpression(
        registryRealm,
        `GetAuditHistoryPage(${JSON.stringify(cleanTarget)}, ${Math.max(0, offset)}, ${Math.max(1, limit)})`,
        { allowNotFound: true, network: net }
      ),
      evaluateGnoExpression(
        registryRealm,
        `GetAuditCountForTarget(${JSON.stringify(cleanTarget)})`,
        { allowNotFound: true, network: net }
      ).catch(() => "(0 int)"),
    ]);

    const jsonStr = parseGnoEvalString(pageRaw);
    const parsed = JSON.parse(jsonStr) as Partial<OnChainAuditHistoryResponse>;
    const countNum = parseGnoEvalInt(countRaw);
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    return {
      total: typeof parsed.total === "number" ? parsed.total : Math.max(countNum, items.length),
      offset: typeof parsed.offset === "number" ? parsed.offset : offset,
      limit: typeof parsed.limit === "number" ? parsed.limit : limit,
      items,
      registryRealm,
      targetRealm: cleanTarget,
    };
  } catch {
    // Graceful fallback for legacy registry deployments without GetAuditHistoryPage
    const regRaw = await evaluateGnoExpression(registryRealm, "GetRegistryJSON()", { network: net });
    const parsed = JSON.parse(parseGnoEvalString(regRaw)) as { audits?: OnChainAuditRecord[] };
    const filtered = (Array.isArray(parsed.audits) ? parsed.audits : []).filter(
      (a) => !cleanTarget || a.targetRealm === cleanTarget
    );
    return {
      total: filtered.length,
      offset: 0,
      limit,
      items: filtered.slice(offset, offset + limit),
      registryRealm,
      targetRealm: cleanTarget,
    };
  }
}

export async function evaluateGnoExpression(
  pkgPath: string,
  expr: string,
  options?: { allowNotFound?: boolean; network?: GnoNetworkId }
): Promise<string> {
  const net = normalizeGnoNetwork(options?.network ?? activeClientNetwork);
  const res = await fetch("/api/gno", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "qeval",
      network: net,
      path: pkgPath,
      expr,
      ...(options?.allowNotFound ? { allowNotFound: true } : {}),
    }),
  });
  const data = await res.json();
  if (!res.ok || data.missing) throw new Error(data.error || "qeval failed");
  return data.result || "";
}
