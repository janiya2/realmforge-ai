"use client";

import React from "react";
import {
  Coins,
  Search,
  ShieldCheck,
  Rocket,
  Play,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Info,
  Loader2,
  Sparkles,
  Award,
  ExternalLink,
  Terminal,
  Copy,
  Check,
  Lock,
  Unlock,
  RotateCcw,
  Gauge,
  Wallet,
} from "lucide-react";
import FileExplorerTree from "./FileExplorerTree";
import MarkdownRenderer from "./MarkdownRenderer";
import WalletHistoryPanel from "./WalletHistoryPanel";
import type { ChatMessage } from "./AiAssistantPanel";
import type { RailTab } from "./TopBar";
import type { WorkspaceFile } from "@/lib/templates";
import {
  isValidSha256Digest,
  type AiAuditResult,
  type AiOptimizationResult,
  type AuditFinding,
  type StaticAuditReport,
  type StaticOptimizationReport,
} from "@/lib/gno-analyzer";
import {
  AI_CREDIT_COSTS,
  formatTokenUnits,
  type AiChatSession,
  type OnChainPortfolio,
  type PlanTierId,
  type WalletActivityEntry,
} from "@/lib/wallet-vault";
import {
  getGnoNetworkConfig,
  getGnoscanTxUrl,
  getGnowebUrl,
  inspectGnoRealm,
  type GnoFuncDef,
  type GnoNetworkId,
  type GnoParamDef,
  type GnoRealmInspection,
} from "@/lib/gno-rpc";

function getCallableUserParams(fn: GnoFuncDef): GnoParamDef[] {
  return (fn.Params || []).filter((p) => p.Name !== "cur" && !p.Type.includes("uverse.realm"));
}

function parseFactorySymbols(md: string): string[] {
  const seen = new Set<string>();
  const matches = md.matchAll(/grc20factory:([A-Za-z0-9_]+)/g);
  for (const m of matches) {
    if (m[1]) seen.add(m[1].toUpperCase());
  }
  return seen.size > 0 ? Array.from(seen) : ["GBLD", "GSAI", "INNOX"];
}

function parseRealmForgeSymbols(md: string): string[] {
  const seen = new Set<string>();
  const matches = md.matchAll(/\(\$([A-Za-z0-9_]+)\)/g);
  for (const m of matches) {
    if (m[1]) seen.add(m[1].toUpperCase());
  }
  return Array.from(seen);
}

export interface LaunchedTokenNotice {
  symbol: string;
  name: string;
  decimals: number;
  supplyRaw: string;
  faucetRaw: string;
  target: "realmforge" | "grc20factory" | "standalone";
  realmPath: string;
  txHash: string;
  timestamp: number;
}

interface LeftDrawerProps {
  activeTab: RailTab;
  activeNetwork?: GnoNetworkId;
  files: WorkspaceFile[];
  customFolders: string[];
  activeFileId: string;
  onSelectFile: (id: string) => void;
  onCreateFile: (folderPath: string, fileName: string) => void;
  onCreateFolder: (folderPath: string) => void;
  onRenameFile: (id: string, newName: string) => void;
  onDeleteFile: (id: string) => void;
  onDeleteFolder: (folderPath: string) => void;
  onDownloadActiveFile: () => void;
  onResetWorkspace: () => void;

  // Token Studio
  walletAddress: string | null;
  factoryRealm: string;
  registryRealm: string;
  onSetRegistryRealm: (p: string) => void;
  onLaunchFactoryToken: (opts: {
    name: string;
    symbol: string;
    decimals: number;
    supply: number;
    faucet: number;
    target?: "realmforge" | "grc20factory";
  }) => Promise<void>;
  onGenerateAndDeployToken: (opts: {
    name: string;
    symbol: string;
    decimals: number;
    supply: number;
    faucet: number;
  }) => Promise<void>;
  onClaimFactoryFaucet: (symbol: string, target?: "realmforge" | "grc20factory") => Promise<void>;
  factoryRenderText: string;
  registryRenderText?: string;
  onRefreshFactory: () => void;
  lastLaunchedToken?: LaunchedTokenNotice | null;
  onOpenVault?: () => void;

  // Chain Explorer
  inspectPath: string;
  onChangeInspectPath: (p: string) => void;
  inspectLoading: boolean;
  inspection: GnoRealmInspection | null;
  onRunInspect: (pathOverride?: string) => Promise<void>;
  onImportRemoteFile: (fileName: string, realmPath: string) => Promise<void>;
  onEvalExpression: (pkgPath: string, expr: string) => Promise<string>;

  // Audit
  staticAudit: StaticAuditReport | null;
  aiAuditResult: AiAuditResult | null;
  auditLoading: boolean;
  onRunStaticAudit: () => Promise<void>;
  onRunAiAudit: () => Promise<void>;
  onStampAuditOnChain: (stampUgnot: number) => Promise<void>;

  // Optimizer
  staticOpt: StaticOptimizationReport | null;
  aiOptResult: AiOptimizationResult | null;
  optLoading: boolean;
  onRunStaticOpt: () => Promise<void>;
  onRunAiOpt: () => Promise<void>;
  onApplyOptimizedCode: (code: string) => void;
  onOpenIntelTab: () => void;

  // Deploy & Call
  coreRealmDeployed: boolean;
  onDeployCurrentRealm: (pkgPath: string, pkgName: string) => Promise<void>;
  onDeployCoreRealmForge: (suffix?: string) => Promise<void>;
  onInvokeFunc: (pkgPath: string, funcName: string, args: string[], sendUgnot: number) => Promise<void>;
  busyAction: string | null;
  onClearBusy: () => void;

  // Wallet Vault & History
  widthPx?: number;
  isResizing?: boolean;
  portfolio: OnChainPortfolio | null;
  portfolioLoading: boolean;
  activities: WalletActivityEntry[];
  messages: ChatMessage[];
  chatSessions: AiChatSession[];
  planTier: PlanTierId;
  aiCredits: number;
  creditBudget: number;
  creditHistoryCount: number;
  onConnectWallet: () => void;
  onSyncPortfolio: () => void;
  onOpenAiChat: () => void;
  onSelectAiChat: (chatId: string) => void;
  onDeleteAiChat: (chatId: string) => void;
  onClearAiChats: () => void;
  onExportVault: () => void;
  onImportVaultFile: (file: File) => void;
  onClearActivities: () => void;
  onOpenUsageModal: () => void;
}

export default function LeftDrawer({
  activeTab,
  activeNetwork = "onyx-1",
  files,
  customFolders,
  activeFileId,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onRenameFile,
  onDeleteFile,
  onDeleteFolder,
  onDownloadActiveFile,
  onResetWorkspace,
  walletAddress,
  factoryRealm,
  registryRealm,
  onSetRegistryRealm,
  onLaunchFactoryToken,
  onGenerateAndDeployToken,
  onClaimFactoryFaucet,
  factoryRenderText,
  registryRenderText = "",
  onRefreshFactory,
  lastLaunchedToken,
  onOpenVault,
  inspectPath,
  onChangeInspectPath,
  inspectLoading,
  inspection,
  onRunInspect,
  onImportRemoteFile,
  onEvalExpression,
  staticAudit,
  aiAuditResult,
  auditLoading,
  onRunStaticAudit,
  onRunAiAudit,
  onStampAuditOnChain,
  staticOpt,
  aiOptResult,
  optLoading,
  onRunStaticOpt,
  onRunAiOpt,
  onApplyOptimizedCode,
  onOpenIntelTab,
  coreRealmDeployed,
  onDeployCurrentRealm,
  onDeployCoreRealmForge,
  onInvokeFunc,
  busyAction,
  onClearBusy,
  widthPx,
  isResizing,
  portfolio,
  portfolioLoading,
  activities,
  messages,
  chatSessions,
  planTier,
  aiCredits,
  creditBudget,
  creditHistoryCount,
  onConnectWallet,
  onSyncPortfolio,
  onOpenAiChat,
  onSelectAiChat,
  onDeleteAiChat,
  onClearAiChats,
  onExportVault,
  onImportVaultFile,
  onClearActivities,
  onOpenUsageModal,
}: LeftDrawerProps) {
  // Token wizard state
  const [factoryTarget, setFactoryTarget] = React.useState<"realmforge" | "grc20factory">("realmforge");
  const [tName, setTName] = React.useState("RealmForge Coin");
  const [tSymbol, setTSymbol] = React.useState("RFRG");
  const [tDecimals, setTDecimals] = React.useState(6);
  const [tSupply, setTSupply] = React.useState(1000000);
  const [tFaucet, setTFaucet] = React.useState(500);
  const [claimSym, setClaimSym] = React.useState("RFRG");

  React.useEffect(() => {
    if (!lastLaunchedToken?.symbol) return;
    setClaimSym(lastLaunchedToken.symbol);
    if (
      lastLaunchedToken.target === "realmforge" ||
      lastLaunchedToken.target === "grc20factory"
    ) {
      setFactoryTarget(lastLaunchedToken.target);
    }
  }, [lastLaunchedToken]);

  const factorySymbols = React.useMemo(
    () => parseFactorySymbols(factoryRenderText),
    [factoryRenderText]
  );
  const realmforgeSymbols = React.useMemo(
    () => parseRealmForgeSymbols(registryRenderText),
    [registryRenderText]
  );
  const cleanPreviewSym = tSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const symbolTakenOnFactory =
    Boolean(cleanPreviewSym) &&
    (factoryTarget === "realmforge"
      ? realmforgeSymbols.includes(cleanPreviewSym)
      : factorySymbols.includes(cleanPreviewSym));

  // Deploy & Locked Registry Path state
  const activeFile = files.find((f) => f.id === activeFileId);
  const defaultSlug =
    (activeFile?.name || "myrealm.gno")
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-z0-9_]/gi, "_")
      .toLowerCase() || "myrealm";
  const [deployPkgName, setDeployPkgName] = React.useState(defaultSlug);
  const [registryUnlocked, setRegistryUnlocked] = React.useState(false);

  const canonicalRegistry = getGnoNetworkConfig(activeNetwork).registryRealm;
  const effectiveRegistry = registryRealm.trim() || canonicalRegistry;
  const walletNamespace = `gno.land/r/${walletAddress || "YOUR_GNO_ADDR"}/`;
  const safePkgSlug =
    deployPkgName.trim().replace(/[^a-z0-9_]/gi, "_").toLowerCase() || defaultSlug;
  const versionMatch = safePkgSlug.match(/_v(\d+)$/);
  const nextDeployVer = versionMatch ? Number(versionMatch[1]) + 1 : 2;
  const lockedDeployPath = `${walletNamespace}${safePkgSlug}`;

  // Dynamic function args & live qeval state
  const [funcArgs, setFuncArgs] = React.useState<Record<string, string[]>>({});
  const [sendUgnotStr, setSendUgnotStr] = React.useState("0");
  const [stampFeeStr, setStampFeeStr] = React.useState("10000");
  const [qevalExpr, setQevalExpr] = React.useState("ListTokens(1, 10)");
  const lastAutoExprRef = React.useRef("ListTokens(1, 10)");
  const [qevalOutput, setQevalOutput] = React.useState("");
  const [qevalLoading, setQevalLoading] = React.useState(false);

  React.useEffect(() => {
    const nextPreset = inspectPath.includes("grc20factory")
      ? "ListTokens(1, 10)"
      : inspectPath.includes("wugnot")
      ? "TotalSupply()"
      : inspectPath.includes("grc20reg")
      ? 'Render("")'
      : inspectPath.includes("realmforge") || inspectPath.includes("gnoforge")
      ? "GetRegistryJSON()"
      : null;
    if (!nextPreset) return;
    const prevAuto = lastAutoExprRef.current;
    lastAutoExprRef.current = nextPreset;
    setQevalExpr((cur) => (cur.trim() === "" || cur === prevAuto ? nextPreset : cur));
  }, [inspectPath]);
  const [copiedHash, setCopiedHash] = React.useState(false);
  const [deployPathExists, setDeployPathExists] = React.useState(false);

  React.useEffect(() => {
    const slug =
      (activeFile?.name || "myrealm")
        .replace(/\.[^.]+$/, "")
        .replace(/[^a-z0-9_]/gi, "_")
        .toLowerCase() || "myrealm";
    setDeployPkgName(slug);
  }, [activeFileId, activeFile?.name, walletAddress]);

  React.useEffect(() => {
    if (
      activeTab !== "deploy" ||
      !lockedDeployPath.startsWith("gno.land/") ||
      lockedDeployPath.includes("YOUR_GNO_ADDR")
    ) {
      setDeployPathExists(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      inspectGnoRealm(lockedDeployPath, activeNetwork)
        .then((res) => {
          if (!cancelled) setDeployPathExists(Boolean(res?.files?.length));
        })
        .catch(() => {
          if (!cancelled) setDeployPathExists(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeTab, lockedDeployPath, activeNetwork]);

  const callableFuncs: GnoFuncDef[] = (inspection?.funcs || []).filter(
    (f) => f.FuncName && f.FuncName !== "Render" && f.FuncName !== "init"
  );

  return (
    <aside
      data-tour-id="left-drawer"
      style={{ width: `${widthPx || 320}px` }}
      className={`max-w-[40vw] min-w-[230px] bg-[#111622] border-r border-slate-800/90 flex flex-col shrink-0 overflow-hidden ${
        isResizing ? "" : "transition-[width] duration-150"
      }`}
    >
      {busyAction && (
        <div className="px-3 py-2 bg-amber-500/15 border-b border-amber-500/40 flex items-center justify-between gap-2 text-[10.5px]">
          <span className="text-amber-200 flex items-center gap-1.5 min-w-0 truncate">
            <Loader2 className="w-3 h-3 animate-spin shrink-0 text-amber-300" />
            <span className="truncate">Waiting on Adena ({busyAction})</span>
          </span>
          <button
            type="button"
            onClick={onClearBusy}
            title="Clear pending Adena lock if you already closed or submitted the popup"
            className="px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400/50 text-amber-100 font-bold shrink-0 cursor-pointer"
          >
            Unlock UI
          </button>
        </div>
      )}

      {/* FILES & REAL NESTED FOLDER TREE */}
      {activeTab === "files" && (
        <FileExplorerTree
          files={files}
          customFolders={customFolders}
          activeFileId={activeFileId}
          onSelectFile={onSelectFile}
          onCreateFile={onCreateFile}
          onCreateFolder={onCreateFolder}
          onRenameFile={onRenameFile}
          onDeleteFile={onDeleteFile}
          onDeleteFolder={onDeleteFolder}
          onDownloadActiveFile={onDownloadActiveFile}
          onResetWorkspace={onResetWorkspace}
          onRunInspect={onRunInspect}
        />
      )}

      {/* NO-CODE TOKEN STUDIO */}
      {activeTab === "token" && (
        <div className="flex flex-col h-full">
          <div className="h-10 px-3.5 border-b border-slate-800/80 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Coins className="w-3.5 h-3.5" /> No-Code Token Studio
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            <div className="p-3 rounded-xl bg-gradient-to-br from-amber-500/15 via-orange-500/10 to-[#0D1117] border border-amber-500/30 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  Live GRC20 Token Blueprint
                </span>
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 font-mono text-[10px] font-bold">
                  ${tSymbol || "TKN"}
                </span>
              </div>
              <div className="text-xs font-bold text-white truncate">{tName || "Untitled Token"}</div>
              <div className="text-[10.5px] font-mono text-slate-300 flex items-center justify-between">
                <span>Supply: {Number(tSupply || 0).toLocaleString()}</span>
                <span>Faucet: {Number(tFaucet || 0).toLocaleString()} / claim</span>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block text-slate-400 mb-1 text-[11px]">Factory Registry Target</label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#0D1117] border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setFactoryTarget("realmforge");
                      if (realmforgeSymbols.length > 0) setClaimSym(realmforgeSymbols[0]);
                    }}
                    className={`px-2 py-1 rounded-md text-[10.5px] font-bold transition cursor-pointer ${
                      factoryTarget === "realmforge"
                        ? "bg-amber-500/20 text-amber-200 border border-amber-400/40"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    RealmForge Core
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFactoryTarget("grc20factory");
                      if (factorySymbols.length > 0) setClaimSym(factorySymbols[0]);
                    }}
                    className={`px-2 py-1 rounded-md text-[10.5px] font-bold transition cursor-pointer ${
                      factoryTarget === "grc20factory"
                        ? "bg-cyan-500/20 text-cyan-200 border border-cyan-400/40"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Shared grc20factory
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1 text-[11px]">Token Name</label>
                <input
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                  className="w-full bg-[#0D1117] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white outline-none focus:border-amber-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-400 mb-1 text-[11px]">Symbol</label>
                  <input
                    value={tSymbol}
                    onChange={(e) => setTSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                    maxLength={12}
                    className="w-full bg-[#0D1117] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1 text-[11px]">Decimals</label>
                  <input
                    type="number"
                    min={0}
                    max={18}
                    value={tDecimals}
                    onChange={(e) => setTDecimals(Number(e.target.value))}
                    className="w-full bg-[#0D1117] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white outline-none focus:border-amber-400"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-400 mb-1 text-[11px]">Initial Supply (base units)</label>
                  <input
                    type="number"
                    min={0}
                    value={tSupply}
                    onChange={(e) => setTSupply(Number(e.target.value))}
                    className="w-full bg-[#0D1117] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1 text-[11px]">Faucet Drip (0=off)</label>
                  <input
                    type="number"
                    min={0}
                    value={tFaucet}
                    onChange={(e) => setTFaucet(Number(e.target.value))}
                    className="w-full bg-[#0D1117] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              <button
                onClick={() =>
                  onLaunchFactoryToken({
                    name: tName,
                    symbol: cleanPreviewSym || tSymbol,
                    decimals: tDecimals,
                    supply: tSupply,
                    faucet: tFaucet,
                    target: factoryTarget,
                  })
                }
                disabled={Boolean(busyAction) || symbolTakenOnFactory || !cleanPreviewSym}
                className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                {busyAction === "factory-token" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Coins className="w-4 h-4" />
                )}
                <span>
                  {symbolTakenOnFactory
                    ? `$${cleanPreviewSym} Already Exists (Pick New Symbol)`
                    : factoryTarget === "realmforge"
                    ? `Launch on RealmForge (-${AI_CREDIT_COSTS.token_launch} cr)`
                    : `Launch on grc20factory (-${AI_CREDIT_COSTS.token_launch} cr)`}
                </span>
              </button>

              {symbolTakenOnFactory && (
                <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-400/35 text-[10.5px] text-amber-200 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                  <span>
                    <strong className="font-mono">${cleanPreviewSym}</strong> is already live on{" "}
                    <code className="text-amber-300">
                      {factoryTarget === "realmforge"
                        ? effectiveRegistry.split("/").pop() || "realmforge_v446"
                        : "grc20factory"}
                    </code>
                    . Pick a unique symbol or deploy Standalone below!
                  </span>
                </div>
              )}

              <button
                onClick={() =>
                  onGenerateAndDeployToken({
                    name: tName,
                    symbol: cleanPreviewSym || tSymbol,
                    decimals: tDecimals,
                    supply: tSupply,
                    faucet: tFaucet,
                  })
                }
                disabled={Boolean(busyAction) || !cleanPreviewSym}
                className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/35 font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                {busyAction === "standalone-token" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Rocket className="w-3.5 h-3.5" />
                )}
                Generate .gno &amp; Deploy Standalone (-{AI_CREDIT_COSTS.token_launch} cr)
              </button>

              {lastLaunchedToken && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/40 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-[11px] font-bold text-emerald-200">
                          {lastLaunchedToken.name} (${lastLaunchedToken.symbol}) Minted!
                        </div>
                        <div className="text-[10.5px] font-mono text-white">
                          Wallet Balance: {formatTokenUnits(lastLaunchedToken.supplyRaw, lastLaunchedToken.decimals)}{" "}
                          {lastLaunchedToken.symbol}
                        </div>
                      </div>
                    </div>
                    <a
                      href={getGnoscanTxUrl(lastLaunchedToken.txHash, activeNetwork)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[10px] text-cyan-300 hover:underline flex items-center gap-0.5 shrink-0"
                    >
                      GnoScan <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>
                  <div className="text-[10px] text-emerald-200/85 leading-snug">
                    {lastLaunchedToken.target === "standalone"
                      ? "Standalone GRC20 realm deployed & initial supply minted to your wallet."
                      : `Faucet Claim below auto-selected $${lastLaunchedToken.symbol}. To see new tokens inside Adena, switch/refresh Onyx and check Manage Tokens — or view instant balance in Wallet Vault:`}
                  </div>
                  {onOpenVault && (
                    <button
                      type="button"
                      onClick={onOpenVault}
                      className="w-full py-1.5 px-2.5 rounded-lg bg-violet-500/25 hover:bg-violet-500/35 text-violet-100 border border-violet-400/45 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <Wallet className="w-3.5 h-3.5 text-violet-300" />
                      Open Wallet Vault (${lastLaunchedToken.symbol} Live) →
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Live Factory Tokens + Faucet Claim */}
            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Live Testnet Faucet Claim
                </span>
                <button onClick={onRefreshFactory} className="text-[11px] text-cyan-400 hover:underline cursor-pointer">
                  Refresh
                </button>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {(factoryTarget === "realmforge" ? realmforgeSymbols : factorySymbols).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => setClaimSym(sym)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition ${
                      claimSym === sym
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                        : "bg-[#0D1117] text-slate-400 border-slate-800 hover:text-slate-200"
                    }`}
                  >
                    ${sym}
                  </button>
                ))}
                {factoryTarget === "realmforge" && realmforgeSymbols.length === 0 && (
                  <span className="text-[10px] text-slate-500">
                    No tokens on {effectiveRegistry.split("/").pop() || "realmforge_v446"} yet — launch one above!
                  </span>
                )}
              </div>
              <div className="flex gap-1.5">
                <input
                  value={claimSym}
                  onChange={(e) => setClaimSym(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                  placeholder={factoryTarget === "realmforge" ? "Symbol e.g. RFRG" : "Symbol e.g. GSAI"}
                  className="flex-1 bg-[#0D1117] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() => onClaimFactoryFaucet(claimSym, factoryTarget)}
                  disabled={Boolean(busyAction) || !claimSym.trim()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {busyAction === "claim-faucet" && <Loader2 className="w-3 h-3 animate-spin" />}
                  Claim
                </button>
              </div>
              <div className="p-2.5 rounded-xl bg-[#0D1117] border border-slate-800 text-[11px] max-h-44 overflow-y-auto">
                {(factoryTarget === "realmforge" ? registryRenderText : factoryRenderText) ? (
                  <MarkdownRenderer
                    text={factoryTarget === "realmforge" ? registryRenderText : factoryRenderText}
                    className="text-[11px]"
                  />
                ) : (
                  <span className="text-slate-500 font-mono">
                    {`Querying ${factoryTarget === "realmforge" ? effectiveRegistry : factoryRealm}…`}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ONYX-1 EXPLORER */}
      {activeTab === "explore" && (
        <div className="flex flex-col h-full">
          <div className="h-10 px-3.5 border-b border-slate-800/80 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-sky-300">
              {activeNetwork === "gnoland-1" ? "gnoland-1 Realm Inspector" : "Onyx-1 Realm Inspector"}
            </span>
            {inspectPath.startsWith("gno.land/") && (
              <a
                href={getGnowebUrl(inspectPath, activeNetwork)}
                target="_blank"
                rel="noreferrer"
                className="text-[10.5px] text-cyan-400 hover:underline flex items-center gap-1"
              >
                Gnoweb <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "grc20factory", path: "gno.land/r/demo/defi/grc20factory", expr: "ListTokens(1, 10)" },
                { label: "$wugnot", path: "gno.land/r/gnoland/wugnot", expr: "TotalSupply()" },
                { label: "grc20reg", path: "gno.land/r/nt/grc20reg/v0", expr: 'Render("")' },
                { label: "My RealmForge", path: registryRealm, expr: "GetRegistryJSON()" },
              ].map((p) => (
                <button
                  key={p.path}
                  type="button"
                  onClick={() => {
                    lastAutoExprRef.current = p.expr;
                    setQevalExpr(p.expr);
                    setQevalOutput("");
                    onRunInspect(p.path);
                  }}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono border cursor-pointer transition ${
                    inspectPath === p.path
                      ? "bg-sky-500/20 text-sky-200 border-sky-500/40"
                      : "bg-[#0D1117] text-slate-400 border-slate-800 hover:text-slate-200"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex gap-1.5">
              <input
                value={inspectPath}
                onChange={(e) => onChangeInspectPath(e.target.value)}
                placeholder="gno.land/r/gnoland/wugnot"
                className="flex-1 bg-[#0D1117] border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-white outline-none focus:border-sky-400"
              />
              <button
                onClick={() => onRunInspect()}
                disabled={inspectLoading}
                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                {inspectLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                Fetch
              </button>
            </div>

            {/* Live vm/qeval Read-Only Console */}
            <div className="p-2.5 rounded-xl bg-[#0D1117] border border-slate-800 space-y-2">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1">
                <Terminal className="w-3 h-3" /> Read-Only Query (vm/qeval)
              </div>
              <div className="flex gap-1.5">
                <input
                  value={qevalExpr}
                  onChange={(e) => setQevalExpr(e.target.value)}
                  placeholder='ListTokens(1, 10) or Render("")'
                  className="flex-1 bg-[#161B26] border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  disabled={qevalLoading || !qevalExpr.trim()}
                  onClick={async () => {
                    setQevalLoading(true);
                    const out = await onEvalExpression(inspectPath, qevalExpr);
                    setQevalOutput(out);
                    setQevalLoading(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  {qevalLoading ? "…" : "Eval"}
                </button>
              </div>
              {qevalOutput && (
                <pre className="p-2 rounded bg-[#070B12] border border-slate-800 text-[10.5px] font-mono text-emerald-200 overflow-x-auto max-h-28 whitespace-pre-wrap">
                  {qevalOutput}
                </pre>
              )}
            </div>

            {inspection && (
              <div className="space-y-3">
                <div>
                  <div className="text-[10.5px] font-bold uppercase text-slate-400 mb-1.5">
                    On-Chain Files ({inspection.files.length}) — Click to Open in Editor
                  </div>
                  <div className="space-y-1">
                    {inspection.files.map((fn) => (
                      <button
                        key={fn}
                        onClick={() => onImportRemoteFile(fn, inspection.realmPath)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#0D1117] hover:bg-slate-800 border border-slate-800 text-cyan-300 font-mono text-[11px] flex items-center justify-between cursor-pointer"
                      >
                        <span>{fn}</span>
                        <span className="text-[10px] text-slate-500">Import</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[10.5px] font-bold uppercase text-slate-400 mb-1.5">
                    Detected ABI Functions ({callableFuncs.length})
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto">
                    {callableFuncs.map((f) => (
                      <div
                        key={f.FuncName}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0D1117] border border-slate-800 text-[11px] font-mono text-slate-200"
                      >
                        <span className="text-emerald-400">{f.FuncName}</span>
                        <span className="text-slate-500">
                          ({getCallableUserParams(f).map((p) => p.Name).join(", ")})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECURITY AUDIT & ON-CHAIN REGISTRY */}
      {activeTab === "audit" && (
        <div className="flex flex-col h-full">
          <div className="h-10 px-3.5 border-b border-slate-800/80 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" /> Security Audit & Stamp
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            <div className="flex gap-2">
              <button
                onClick={onRunStaticAudit}
                className="flex-1 py-2 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/35 font-semibold cursor-pointer"
              >
                Static Check
              </button>
              <button
                onClick={onRunAiAudit}
                disabled={auditLoading}
                className="flex-1 py-2 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
              >
                {auditLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                RealmAI Security Audit
              </button>
            </div>

            {/* 1. STATIC DETERMINISM REPORT (Always honest local scan) */}
            {staticAudit && (() => {
              const staticScore = staticAudit.score;
              const ringColor =
                staticScore >= 85 ? "#10b981" : staticScore >= 65 ? "#f59e0b" : "#f43f5e";
              const radius = 22;
              const circumference = 2 * Math.PI * radius;
              const dashOffset = circumference - (staticScore / 100) * circumference;

              return (
                <div className="p-3 rounded-xl bg-gradient-to-br from-[#0D1117] to-[#121927] border border-slate-800 space-y-2.5">
                  <div className="flex items-center gap-3">
                    <div className="relative w-14 h-14 shrink-0 flex items-center justify-center">
                      <svg className="w-14 h-14 -rotate-90" viewBox="0 0 56 56">
                        <circle
                          cx="28"
                          cy="28"
                          r={radius}
                          fill="none"
                          stroke="#1e293b"
                          strokeWidth="5"
                        />
                        <circle
                          cx="28"
                          cy="28"
                          r={radius}
                          fill="none"
                          stroke={ringColor}
                          strokeWidth="5"
                          strokeLinecap="round"
                          strokeDasharray={circumference}
                          strokeDashoffset={dashOffset}
                        />
                      </svg>
                      <span className="absolute text-xs font-extrabold text-white">{staticScore}</span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                          Static Check
                        </span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            staticScore >= 85
                              ? "bg-emerald-500/20 text-emerald-300"
                              : staticScore >= 65
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {staticScore >= 85 ? "PASS" : staticScore >= 65 ? "REVIEW" : "RISK"}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(staticAudit.sha256);
                          setCopiedHash(true);
                          setTimeout(() => setCopiedHash(false), 1400);
                        }}
                        title="Copy verified SHA-256 Digest"
                        className="w-full flex items-center justify-between gap-1 px-2 py-0.5 rounded bg-slate-900/90 border border-slate-800 text-[10px] font-mono text-slate-400 hover:text-cyan-300 cursor-pointer"
                      >
                        <span className="truncate">{staticAudit.sha256}</span>
                        {copiedHash ? (
                          <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                        ) : (
                          <Copy className="w-3 h-3 shrink-0" />
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {staticAudit.summary}
                  </p>
                  <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                    {staticAudit.findings.map((item: AuditFinding, idx: number) => (
                      <div key={`st-${idx}`} className="p-2 rounded-lg bg-[#090D14] border border-slate-800/90 space-y-1">
                        <div className="flex items-center gap-1.5 font-semibold">
                          {item.severity === "critical" ? (
                            <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          ) : item.severity === "warning" ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          ) : item.severity === "pass" ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : (
                            <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          )}
                          <span className="text-slate-200">{item.rule}</span>
                          {item.line && <span className="text-[10px] text-slate-500">Line {item.line}</span>}
                        </div>
                        <p className="text-[11px] text-slate-400">{item.message}</p>
                        {item.fixHint && <p className="text-[10.5px] text-cyan-300">Fix: {item.fixHint}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* 2. REALMAI DEEP SECURITY REVIEW (Shown separately — never hides Static findings) */}
            {aiAuditResult && (
              <div className="p-3 rounded-xl bg-gradient-to-br from-[#0F1B26] to-[#13222A] border border-emerald-500/35 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> RealmAI Deep Review
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[11px] font-extrabold border ${
                      aiAuditResult.score >= 85
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/40"
                        : aiAuditResult.score >= 65
                        ? "bg-amber-500/20 text-amber-300 border-amber-400/40"
                        : "bg-rose-500/20 text-rose-300 border-rose-400/40"
                    }`}
                  >
                    AI: {aiAuditResult.score}/100
                  </span>
                </div>
                {aiAuditResult.truncated && (
                  <div className="px-2 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/40 text-[10px] text-amber-200 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      Partial AI Scan: analyzed first{" "}
                      <strong>{(aiAuditResult.analyzedChars || 24000).toLocaleString()}</strong> of{" "}
                      <strong>{(aiAuditResult.totalChars || 0).toLocaleString()}</strong> chars.
                      Review larger files in modular chunks.
                    </span>
                  </div>
                )}
                {aiAuditResult.reportHash && (
                  <div className="px-2 py-1 rounded bg-slate-950/70 border border-emerald-500/25 text-[9.5px] font-mono text-slate-400 space-y-0.5">
                    <div className="truncate">Report Digest: {aiAuditResult.reportHash}</div>
                    {aiAuditResult.reportSig && (
                      <div className="truncate text-emerald-300/90">
                        Server Attestation: {aiAuditResult.reportSig}
                      </div>
                    )}
                  </div>
                )}
                <p className="text-[11px] text-slate-200 leading-relaxed">{aiAuditResult.summary}</p>
                {Array.isArray(aiAuditResult.highlights) && aiAuditResult.highlights.length > 0 && (
                  <div className="space-y-1.5">
                    {aiAuditResult.highlights.map((item: AuditFinding, idx: number) => (
                      <div key={`ai-${idx}`} className="p-2 rounded-lg bg-[#090D14] border border-slate-800/90 space-y-1">
                        <div className="flex items-center gap-1.5 font-semibold">
                          {item.severity === "critical" ? (
                            <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          ) : item.severity === "warning" ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          ) : item.severity === "pass" ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : (
                            <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          )}
                          <span className="text-slate-200">{item.rule}</span>
                        </div>
                        <p className="text-[11px] text-slate-400">{item.message}</p>
                        {item.fixHint && <p className="text-[10.5px] text-cyan-300">Fix: {item.fixHint}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Stamp Audit On-Chain */}
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
                  <Award className="w-3.5 h-3.5" /> On-Chain Audit Registry Stamp
                </div>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[9px] font-bold flex items-center gap-1 shrink-0">
                  <Lock className="w-2.5 h-2.5" /> {registryUnlocked ? "Unlocked" : "Auto-Locked"}
                </span>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[10.5px] text-slate-400">
                    Registry Realm Path {walletAddress ? "(Linked to Wallet)" : `(${activeNetwork})`}
                  </label>
                  <div className="flex items-center gap-1.5">
                    {effectiveRegistry !== canonicalRegistry && (
                      <button
                        type="button"
                        onClick={() => {
                          onSetRegistryRealm(canonicalRegistry);
                          setRegistryUnlocked(false);
                        }}
                        title="Reset to canonical wallet registry path"
                        className="text-[10px] text-cyan-400 hover:text-cyan-300 flex items-center gap-0.5 cursor-pointer"
                      >
                        <RotateCcw className="w-2.5 h-2.5" /> Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setRegistryUnlocked((p) => !p)}
                      title={registryUnlocked ? "Lock Registry Path" : "Temporarily unlock to enter custom _v2 path"}
                      className="text-[10px] text-slate-400 hover:text-white flex items-center gap-0.5 cursor-pointer"
                    >
                      {registryUnlocked ? (
                        <>
                          <Lock className="w-2.5 h-2.5 text-emerald-300" /> Lock
                        </>
                      ) : (
                        <>
                          <Unlock className="w-2.5 h-2.5" /> Custom
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <input
                    value={registryUnlocked ? registryRealm : effectiveRegistry}
                    readOnly={!registryUnlocked}
                    onChange={(e) => onSetRegistryRealm(e.target.value)}
                    onBlur={() => {
                      if (!registryRealm.trim()) {
                        onSetRegistryRealm(canonicalRegistry);
                      }
                      setRegistryUnlocked(false);
                    }}
                    className={`w-full rounded-lg pl-2.5 pr-7 py-1.5 text-[11px] font-mono outline-none border ${
                      registryUnlocked
                        ? "bg-[#0D1117] border-amber-400/70 text-white"
                        : "bg-[#090D14] border-slate-700/80 text-cyan-300/95 cursor-default select-all"
                    }`}
                  />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500">
                    {registryUnlocked ? (
                      <Unlock className="w-3 h-3 text-amber-300" />
                    ) : (
                      <Lock className="w-3 h-3 text-emerald-400" />
                    )}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[10px]">
                  {coreRealmDeployed || effectiveRegistry === canonicalRegistry ? (
                    <span className="text-emerald-300/90 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      Registry Live on {activeNetwork} · Ready to stamp
                    </span>
                  ) : (
                    <>
                      <span className="text-amber-300/90">Not deployed for this wallet yet</span>
                      <button
                        type="button"
                        onClick={() => onSetRegistryRealm(canonicalRegistry)}
                        className="text-cyan-400 hover:underline cursor-pointer font-semibold shrink-0"
                      >
                        Use Shared Live
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-[10.5px] text-slate-400 mb-1">
                  Optional Stamp Fee (ugnot — e.g. 10000 = 0.01 GNOT)
                </label>
                <input
                  value={stampFeeStr}
                  onChange={(e) => setStampFeeStr(e.target.value)}
                  className="w-full bg-[#0D1117] border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div className="px-2.5 py-2 rounded-lg bg-slate-900/90 border border-slate-800 text-[10px] text-slate-400 leading-relaxed flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                <span>
                  Stamps an <strong className="text-slate-200">IDE-assisted, self-attested SHA-256 digest</strong>. In v3+ contracts, badges (<code className="text-cyan-300">SELF_ATTESTED_PASS</code>) are derived strictly on-chain from score alongside separate source &amp; report hashes.
                </span>
              </div>
              <button
                onClick={() => onStampAuditOnChain(Number(stampFeeStr) || 0)}
                disabled={Boolean(busyAction) || (staticAudit !== null && !isValidSha256Digest(staticAudit.sha256))}
                className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Stamp SHA-256 Certificate On-Chain
              </button>
              <button
                type="button"
                onClick={onOpenIntelTab}
                className="w-full py-1.5 px-3 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-cyan-300 border border-slate-700/80 font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open On-Chain Audit Timeline
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAS, STORAGE & GNOVM OPTIMIZER */}
      {activeTab === "optimize" && (
        <div className="flex flex-col h-full text-xs">
          <div className="px-3.5 py-2.5 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <Gauge className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 truncate">
                GnoVM Optimizer
              </span>
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-semibold shrink-0">
              Gas & Storage
            </span>
          </div>

          <div className="p-3.5 overflow-y-auto space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onRunStaticOpt}
                disabled={optLoading}
                className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-bold text-[11px] cursor-pointer disabled:opacity-50"
              >
                Scan Efficiency (Free)
              </button>
              <button
                type="button"
                onClick={onRunAiOpt}
                disabled={optLoading}
                className="py-2 px-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
              >
                {optLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                AI Optimize (-{AI_CREDIT_COSTS.optimize} cr)
              </button>
            </div>

            {staticOpt && (
              <div className="p-3 rounded-xl bg-[#0D1117] border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[10.5px] text-slate-400 uppercase font-semibold">
                      Static Pattern Score (Heuristic)
                    </div>
                    <div className="text-xl font-black text-cyan-300 tabular-nums">
                      {staticOpt.efficiencyScore}
                      <span className="text-xs font-semibold text-slate-500">/100</span>
                    </div>
                  </div>
                  <div
                    className={`px-2.5 py-1 rounded-lg border text-xs font-black ${
                      staticOpt.maintainabilityGrade === "A"
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                        : staticOpt.maintainabilityGrade === "B"
                        ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-300"
                        : "bg-amber-500/15 border-amber-500/40 text-amber-300"
                    }`}
                  >
                    Grade {staticOpt.maintainabilityGrade}
                  </div>
                </div>

                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      staticOpt.efficiencyScore >= 85
                        ? "bg-emerald-400"
                        : staticOpt.efficiencyScore >= 65
                        ? "bg-cyan-400"
                        : "bg-amber-400"
                    }`}
                    style={{ width: `${Math.max(4, Math.min(100, staticOpt.efficiencyScore))}%` }}
                  />
                </div>

                <p className="text-[11px] text-slate-300 leading-relaxed">{staticOpt.summary}</p>
                <div className="text-[10px] text-slate-500">
                  Note: Pattern-based heuristic score (not a live GnoVM runtime gas benchmark).
                </div>

                <div className="grid grid-cols-4 gap-1.5 text-center pt-1">
                  <div className="p-1.5 rounded-lg bg-[#161B26] border border-slate-800/80">
                    <div className="text-[9.5px] text-slate-500">Lines</div>
                    <div className="text-[11px] font-bold text-slate-200 tabular-nums">
                      {staticOpt.metrics.lines}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-[#161B26] border border-slate-800/80">
                    <div className="text-[9.5px] text-slate-500">Funcs</div>
                    <div className="text-[11px] font-bold text-slate-200 tabular-nums">
                      {staticOpt.metrics.exportedFuncs}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-[#161B26] border border-slate-800/80">
                    <div className="text-[9.5px] text-slate-500">avl.Tree</div>
                    <div className="text-[11px] font-bold text-emerald-300 tabular-nums">
                      {staticOpt.metrics.avlTrees}
                    </div>
                  </div>
                  <div className="p-1.5 rounded-lg bg-[#161B26] border border-slate-800/80">
                    <div className="text-[9.5px] text-slate-500">Builders</div>
                    <div className="text-[11px] font-bold text-cyan-300 tabular-nums">
                      {staticOpt.metrics.stringBuilders}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {staticOpt && staticOpt.findings.length > 0 && (
              <div className="space-y-2">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                  Engine Findings ({staticOpt.findings.length})
                </div>
                {staticOpt.findings.map((f) => {
                  const badgeCls =
                    f.severity === "high"
                      ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                      : f.severity === "medium"
                      ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                      : f.severity === "optimal"
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                      : "bg-cyan-500/15 text-cyan-300 border-cyan-500/30";
                  return (
                    <div
                      key={f.id}
                      className="p-2.5 rounded-xl bg-[#0D1117] border border-slate-800 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold uppercase ${badgeCls}`}>
                          {f.severity} · {f.category}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {f.line ? `L${f.line} · ` : ""}
                          {f.estimatedImpact}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-200">{f.title}</div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">{f.detail}</p>
                      <div className="text-[10.5px] text-cyan-300/90 bg-cyan-500/5 border border-cyan-500/20 rounded-lg px-2 py-1">
                        Fix: {f.recommendation}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {aiOptResult && (
              <div className="p-3 rounded-xl bg-gradient-to-b from-indigo-950/35 to-[#0D1117] border border-indigo-500/30 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-indigo-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    RealmAI Deep Pass ({aiOptResult.efficiencyScore}/100)
                  </span>
                  {aiOptResult.optimizedCode && !aiOptResult.truncated && (
                    <button
                      type="button"
                      onClick={() => onApplyOptimizedCode(aiOptResult.optimizedCode!)}
                      className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-bold cursor-pointer"
                    >
                      Apply &amp; Re-Audit
                    </button>
                  )}
                </div>
                {aiOptResult.truncated && (
                  <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-200 text-[10.5px]">
                    Partial file scan ({aiOptResult.analyzedChars}/{aiOptResult.totalChars} chars) — full-file overwrite blocked to prevent code loss.
                  </div>
                )}
                <p className="text-[11px] text-slate-300 leading-relaxed">{aiOptResult.summary}</p>
                {aiOptResult.recommendations.map((rec, i) => (
                  <div key={`${rec.title}-${i}`} className="p-2 rounded-lg bg-[#0D1117] border border-slate-800 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200 text-[11px]">{rec.title}</span>
                      <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-semibold shrink-0">
                        {rec.category} · {rec.impact}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-slate-400 leading-relaxed">{rec.explanation}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* DEPLOY & DYNAMIC CONTRACT CALLER */}
      {activeTab === "deploy" && (
        <div className="flex flex-col h-full">
          <div className="h-10 px-3.5 border-b border-slate-800/80 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
              <Rocket className="w-3.5 h-3.5" /> Deploy & Run Transactions
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
            {/* 1-Click Core Realm Setup / Live Status */}
            <div
              className={`p-3 rounded-xl border space-y-2 ${
                coreRealmDeployed
                  ? "bg-gradient-to-br from-emerald-500/15 to-cyan-500/5 border-emerald-500/40"
                  : "bg-gradient-to-br from-indigo-500/15 to-cyan-500/5 border-indigo-500/35"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-[11.5px] flex items-center gap-1.5 text-white">
                  {coreRealmDeployed && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                  )}
                  {coreRealmDeployed ? "Core RealmForge LIVE" : "Deploy Core RealmForge Registry"}
                </div>
                <a
                  href={getGnowebUrl(registryRealm, activeNetwork)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[10px] text-cyan-300 hover:underline flex items-center gap-0.5 shrink-0"
                >
                  Gnoweb <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>

              <div className="px-2 py-1 rounded bg-[#0D1117] border border-slate-800 text-[10.5px] font-mono text-cyan-300 flex items-center justify-between gap-2">
                <span className="truncate">{effectiveRegistry}</span>
                <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold flex items-center gap-0.5 shrink-0">
                  <Lock className="w-2.5 h-2.5" /> Locked
                </span>
              </div>

              {coreRealmDeployed ? (
                <>
                  <p className="text-[11px] text-emerald-200/90 leading-relaxed">
                    Already deployed & immutable on <strong>{activeNetwork}</strong>! Load its functions below to launch tokens or stamp audits.
                  </p>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => onRunInspect(effectiveRegistry)}
                      disabled={inspectLoading}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {inspectLoading ? "Loading ABI…" : "Load Live Functions"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeployCoreRealmForge(`_v${Math.floor(Date.now() / 1000).toString().slice(-3)}`)}
                      disabled={Boolean(busyAction)}
                      title={`Deploy an updated new package path on ${activeNetwork} (-${AI_CREDIT_COSTS.deploy} cr)`}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold text-[11px] cursor-pointer disabled:opacity-50"
                    >
                      Deploy v2 (-{AI_CREDIT_COSTS.deploy} cr)
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenIntelTab}
                    className="w-full py-1.5 px-2.5 rounded-lg bg-[#0D1117] hover:bg-slate-800/80 text-cyan-300 border border-cyan-500/30 font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Deployment Intel, Verify & /tx Breakdown
                  </button>
                </>
              ) : (
                <>
                  <p className="text-[11px] text-slate-400">
                    Publish <code className="text-cyan-300">realmforge.gno</code> on{" "}
                    <strong>{activeNetwork}</strong> with 1 click (<code className="text-indigo-300">/vm.m_addpkg</code>).
                  </p>
                  <button
                    onClick={() => onDeployCoreRealmForge()}
                    disabled={Boolean(busyAction)}
                    className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {busyAction === "deploy-core"
                      ? "Deploying in Adena…"
                      : `1-Click Deploy RealmForge Realm (-${AI_CREDIT_COSTS.deploy} cr)`}
                  </button>
                </>
              )}
            </div>

            {/* Active File /vm.m_addpkg Deployer */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Deploy Active File ({activeFile?.name})
                </span>
                {deployPathExists && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9.5px] font-bold">
                    Already Live
                  </span>
                )}
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[10.5px] text-slate-400">
                    Target Package Path (Wallet Namespace)
                  </label>
                  <span className="text-[9px] font-bold text-emerald-300 flex items-center gap-0.5 shrink-0">
                    <Lock className="w-2.5 h-2.5" /> Locked
                  </span>
                </div>
                <div className="relative">
                  <input
                    value={lockedDeployPath}
                    readOnly
                    title="Locked to your connected Adena wallet namespace as required by GnoVM /vm.m_addpkg"
                    className="w-full bg-[#090D14] border border-slate-700/80 rounded-lg pl-2.5 pr-7 py-1.5 text-[11px] font-mono text-cyan-300/95 outline-none cursor-default select-all"
                  />
                  <Lock className="w-3 h-3 text-emerald-400 absolute right-2 top-1/2 -translate-y-1/2" />
                </div>
              </div>
              <div>
                <label className="block text-[10.5px] text-slate-400 mb-1">
                  Package Name (auto-updates path)
                </label>
                <input
                  value={deployPkgName}
                  onChange={(e) =>
                    setDeployPkgName(e.target.value.replace(/[^a-z0-9_]/gi, "_").toLowerCase())
                  }
                  className="w-full bg-[#0D1117] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white outline-none focus:border-indigo-400"
                />
              </div>

              {deployPathExists ? (
                <div className="space-y-1.5">
                  <p className="text-[10.5px] text-amber-300/90 leading-snug">
                    This path already exists on <strong>{activeNetwork}</strong>. Open another file (e.g.{" "}
                    <code className="text-cyan-300">tavern_poll.gno</code>) or deploy a new version below:
                  </p>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => onRunInspect(lockedDeployPath)}
                      className="flex-1 py-2 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] cursor-pointer"
                    >
                      Load Functions
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => {
                        const base = safePkgSlug.replace(/_v\d+$/, "");
                        const nextName = `${base}_v${nextDeployVer}`;
                        const nextPath = `${walletNamespace}${nextName}`;
                        setDeployPkgName(nextName);
                        onDeployCurrentRealm(nextPath, nextName);
                      }}
                      className="flex-1 py-2 px-2.5 rounded-lg bg-gradient-to-r from-cyan-500 to-indigo-600 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                    >
                      Deploy as _v{nextDeployVer} (-{AI_CREDIT_COSTS.deploy} cr)
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => onDeployCurrentRealm(lockedDeployPath, safePkgSlug)}
                  disabled={Boolean(busyAction)}
                  className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:brightness-110 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  Deploy Active Realm via Adena (-{AI_CREDIT_COSTS.deploy} cr)
                </button>
              )}
            </div>

            {/* Dynamic Live ABI Function Runner */}
            <div className="space-y-2.5 pt-3 border-t border-slate-800">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                Live Contract Function Runner
              </div>
              <div className="flex gap-1.5">
                <input
                  value={inspectPath}
                  onChange={(e) => onChangeInspectPath(e.target.value)}
                  className="flex-1 bg-[#0D1117] border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-white outline-none"
                />
                <button
                  onClick={() => onRunInspect()}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-semibold cursor-pointer"
                >
                  Load ABI
                </button>
              </div>

              <div>
                <label className="block text-[10.5px] text-slate-400 mb-1">Attach Coin Send (ugnot)</label>
                <input
                  value={sendUgnotStr}
                  onChange={(e) => setSendUgnotStr(e.target.value)}
                  className="w-full bg-[#0D1117] border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-white outline-none"
                />
              </div>

              <div className="space-y-2">
                {callableFuncs.slice(0, 10).map((fn) => {
                  const userParams = getCallableUserParams(fn);
                  const vals = funcArgs[fn.FuncName] || userParams.map(() => "");
                  return (
                    <div key={fn.FuncName} className="p-2.5 rounded-xl bg-[#0D1117] border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-cyan-300">{fn.FuncName}</span>
                        <button
                          type="button"
                          onClick={() =>
                            onInvokeFunc(
                              inspection?.realmPath || inspectPath,
                              fn.FuncName,
                              userParams.map((_, i) => (vals[i] ?? "").trim()),
                              Number(sendUgnotStr) || 0
                            )
                          }
                          disabled={busyAction === `call-${fn.FuncName}`}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {busyAction === `call-${fn.FuncName}` ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}{" "}
                          Call
                        </button>
                      </div>
                      {userParams.map((p, idx) => (
                        <input
                          key={p.Name + idx}
                          value={vals[idx] || ""}
                          onChange={(e) => {
                            const next = [...vals];
                            next[idx] = e.target.value;
                            setFuncArgs((prev) => ({ ...prev, [fn.FuncName]: next }));
                          }}
                          placeholder={`${p.Name} (${p.Type.includes("int") ? "int" : "string/addr"})`}
                          className="w-full bg-[#161B26] border border-slate-700/80 rounded px-2 py-1 text-[11px] font-mono text-slate-200 outline-none focus:border-cyan-400"
                        />
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WALLET VAULT & HISTORY */}
      {activeTab === "history" && (
        <WalletHistoryPanel
          walletAddress={walletAddress}
          activeNetwork={activeNetwork}
          portfolio={portfolio}
          portfolioLoading={portfolioLoading}
          activities={activities}
          messages={messages}
          chatSessions={chatSessions}
          planTier={planTier}
          aiCredits={aiCredits}
          creditBudget={creditBudget}
          creditHistoryCount={creditHistoryCount}
          onConnectWallet={onConnectWallet}
          onSyncPortfolio={onSyncPortfolio}
          onInspectRealm={onRunInspect}
          onOpenAiChat={onOpenAiChat}
          onSelectAiChat={onSelectAiChat}
          onDeleteAiChat={onDeleteAiChat}
          onClearAiChats={onClearAiChats}
          onExportVault={onExportVault}
          onImportVaultFile={onImportVaultFile}
          onClearActivities={onClearActivities}
          onOpenUsageModal={onOpenUsageModal}
        />
      )}
    </aside>
  );
}
