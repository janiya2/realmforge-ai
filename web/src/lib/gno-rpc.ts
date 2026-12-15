export const DEFAULT_GNO_RPC =
  process.env.NEXT_PUBLIC_GNO_RPC_URL || "https://rpc.onyx.testnets.gno.land";
export const DEFAULT_GNO_CHAIN_ID =
  process.env.NEXT_PUBLIC_GNO_CHAIN_ID || "onyx-1";
export const DEFAULT_FACTORY_REALM =
  process.env.NEXT_PUBLIC_GNO_FACTORY_REALM || "gno.land/r/demo/defi/grc20factory";
export const DEFAULT_REGISTRY_REALM =
  process.env.NEXT_PUBLIC_REALMFORGE_REGISTRY_REALM ||
  process.env.NEXT_PUBLIC_GNOFORGE_REGISTRY_REALM ||
  "gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge_v446";
export const LEGACY_DEFAULT_REGISTRY_REALM =
  "gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/gnoforge";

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

export async function fetchGnoChainStatus(): Promise<GnoChainStatus> {
  const res = await fetch("/api/gno?action=status", { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to query Onyx RPC status");
  return res.json();
}

export async function fetchGnoBalance(address: string): Promise<{ ugnot: number; gnotFormatted: string }> {
  const res = await fetch(`/api/gno?action=balance&address=${encodeURIComponent(address)}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Failed to fetch balance");
  return res.json();
}

export async function inspectGnoRealm(realmPath: string): Promise<GnoRealmInspection> {
  const res = await fetch(`/api/gno?action=inspect&path=${encodeURIComponent(realmPath)}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to inspect realm on Onyx-1");
  }
  return res.json();
}

export async function fetchGnoFileContent(filePath: string): Promise<string> {
  const res = await fetch(`/api/gno?action=file&path=${encodeURIComponent(filePath)}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Failed to read file from Onyx-1");
  const data = await res.json();
  return data.content || "";
}

export async function fetchGnoRender(renderPath: string): Promise<string> {
  const res = await fetch(`/api/gno?action=render&path=${encodeURIComponent(renderPath)}`, {
    cache: "no-store",
  });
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

export async function fetchGnoTxBreakdown(txHash: string): Promise<GnoTxBreakdown> {
  const res = await fetch(`/api/gno?action=tx&hash=${encodeURIComponent(txHash.trim())}`, {
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Failed to fetch Onyx-1 transaction breakdown");
  return data;
}

export async function fetchAuditHistoryPage(
  registryRealm: string,
  targetRealm: string,
  offset = 0,
  limit = 20
): Promise<OnChainAuditHistoryResponse> {
  const cleanTarget = targetRealm.trim();
  try {
    const [pageRaw, countRaw] = await Promise.all([
      evaluateGnoExpression(
        registryRealm,
        `GetAuditHistoryPage(${JSON.stringify(cleanTarget)}, ${Math.max(0, offset)}, ${Math.max(1, limit)})`,
        { allowNotFound: true }
      ),
      evaluateGnoExpression(
        registryRealm,
        `GetAuditCountForTarget(${JSON.stringify(cleanTarget)})`,
        { allowNotFound: true }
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
    const regRaw = await evaluateGnoExpression(registryRealm, "GetRegistryJSON()");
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
  options?: { allowNotFound?: boolean }
): Promise<string> {
  const res = await fetch("/api/gno", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "qeval",
      path: pkgPath,
      expr,
      ...(options?.allowNotFound ? { allowNotFound: true } : {}),
    }),
  });
  const data = await res.json();
  if (!res.ok || data.missing) throw new Error(data.error || "qeval failed");
  return data.result || "";
}
