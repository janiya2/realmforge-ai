export const DEFAULT_GNO_RPC =
  process.env.NEXT_PUBLIC_GNO_RPC_URL || "https://rpc.onyx.testnets.gno.land";
export const DEFAULT_GNO_CHAIN_ID =
  process.env.NEXT_PUBLIC_GNO_CHAIN_ID || "onyx-1";
export const DEFAULT_FACTORY_REALM =
  process.env.NEXT_PUBLIC_GNO_FACTORY_REALM || "gno.land/r/demo/defi/grc20factory";
export const DEFAULT_REGISTRY_REALM =
  process.env.NEXT_PUBLIC_REALMFORGE_REGISTRY_REALM ||
  process.env.NEXT_PUBLIC_GNOFORGE_REGISTRY_REALM ||
  "gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge_v803";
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

export async function evaluateGnoExpression(pkgPath: string, expr: string): Promise<string> {
  const res = await fetch("/api/gno", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "qeval", path: pkgPath, expr }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "qeval failed");
  return data.result || "";
}
