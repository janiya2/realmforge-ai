"use client";

import React from "react";
import {
  ShieldCheck,
  AlertTriangle,
  Activity,
  History,
  Download,
  ExternalLink,
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Sparkles,
  FileCode2,
} from "lucide-react";
import {
  computeSha256Hex,
  normalizePackageHeader,
} from "@/lib/gno-analyzer";
import {
  DEFAULT_FACTORY_REALM,
  DEFAULT_REGISTRY_REALM,
  fetchAuditHistoryPage,
  fetchGnoTxBreakdown,
  getGnoNetworkConfig,
  getGnoscanTxUrl,
  getGnowebUrl,
  type GnoNetworkId,
  type GnoRealmInspection,
  type GnoTxBreakdown,
  type OnChainAuditHistoryResponse,
  type OnChainAuditRecord,
} from "@/lib/gno-rpc";
import type { WalletActivityEntry } from "@/lib/wallet-vault";

export type IntelSection = "verify" | "tx" | "timeline";

interface DeploymentIntelPanelProps {
  activeFileName: string;
  activeFileContent: string;
  registryRealm: string;
  inspectPath: string;
  inspection: GnoRealmInspection | null;
  activities: WalletActivityEntry[];
  onInspectRealm: (path: string) => Promise<void>;
  onJumpToAuditTab: () => void;
  activeSection?: IntelSection;
  onSelectSection?: (sec: IntelSection) => void;
  activeNetwork?: GnoNetworkId;
}

const SAMPLE_DEPLOY_TX =
  "775a6fd5e4c5c1190b41fe5f719d806819b4e090610b1f3dadf7c425b239daff";

function triggerDownload(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildMarkdownCertificate(record: OnChainAuditRecord, registryRealm: string): string {
  const ts = record.timestamp ? new Date(record.timestamp * 1000).toISOString() : "N/A";
  return [
    "# RealmForge AI — On-Chain Security Audit Certificate",
    "",
    "> **Attestation Notice:** Self-attested / IDE-assisted SHA-256 digest anchored on Gno.land (`onyx-1`). Verify source hash independently; not a third-party human audit.",
    "",
    `- **Registry Realm:** \`${registryRealm}\``,
    `- **Target Realm:** \`${record.targetRealm}\``,
    `- **Audit Record ID / Revision:** #${record.id} (Rev #${record.revision})`,
    `- **Score / On-Chain Derived Badge:** **${record.score}/100** (\`${record.badge}\`)`,
    `- **Attestation Mode:** \`${record.attestation}\``,
    `- **Analyzer Engine:** \`${record.engine}\``,
    `- **Auditor Wallet:** \`${record.auditor}\``,
    `- **Timestamp (UTC):** ${ts}`,
    `- **Source SHA-256:** \`${record.auditHash}\``,
    `- **Report SHA-256:** \`${record.reportHash || record.auditHash}\``,
    record.reportSig ? `- **Server Provenance Digest:** \`${record.reportSig}\`` : "",
    `- **Protocol Fee Stamped:** ${record.stampUgnot} ugnot`,
    "",
    "## Summary",
    record.summary || "On-chain digest published via RealmForge AI.",
  ]
    .filter(Boolean)
    .join("\n");
}

export default function DeploymentIntelPanel({
  activeFileName,
  activeFileContent,
  registryRealm,
  inspectPath,
  inspection,
  activities,
  onInspectRealm,
  onJumpToAuditTab,
  activeSection,
  onSelectSection,
  activeNetwork = "onyx-1",
}: DeploymentIntelPanelProps) {
  const [internalSection, setInternalSection] = React.useState<IntelSection>("verify");
  const section = activeSection ?? internalSection;
  const setSection = React.useCallback(
    (next: IntelSection) => {
      setInternalSection(next);
      onSelectSection?.(next);
    },
    [onSelectSection]
  );

  // 1. Source Verification SHA-256 comparison
  const [localExactHash, setLocalExactHash] = React.useState("");
  const [localNormHash, setLocalNormHash] = React.useState("");
  const [chainExactHash, setChainExactHash] = React.useState("");
  const [chainNormHash, setChainNormHash] = React.useState("");
  const [verifyingSource, setVerifyingSource] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      const [le, ln] = await Promise.all([
        computeSha256Hex(activeFileContent),
        computeSha256Hex(normalizePackageHeader(activeFileContent)),
      ]);
      let ce = "";
      let cn = "";
      if (inspection?.primarySource) {
        [ce, cn] = await Promise.all([
          computeSha256Hex(inspection.primarySource),
          computeSha256Hex(normalizePackageHeader(inspection.primarySource)),
        ]);
      }
      if (!active) return;
      setLocalExactHash(le);
      setLocalNormHash(ln);
      setChainExactHash(ce);
      setChainNormHash(cn);
    })();
    return () => {
      active = false;
    };
  }, [activeFileContent, inspection?.primarySource]);

  const exactVerified = Boolean(localExactHash && chainExactHash && localExactHash === chainExactHash);
  const bodyVerified = Boolean(localNormHash && chainNormHash && localNormHash === chainNormHash);
  const isSourceVerified = exactVerified || bodyVerified;

  // 2. Live /tx Event & Gas Breakdown state
  const recentTxHashes = React.useMemo(() => {
    const fromActivities = activities
      .map((a) => a.txHash)
      .filter((h): h is string => Boolean(h && h.length >= 32));
    return Array.from(new Set([...fromActivities, SAMPLE_DEPLOY_TX])).slice(0, 4);
  }, [activities]);

  const [txInput, setTxInput] = React.useState(SAMPLE_DEPLOY_TX);
  const [txLoading, setTxLoading] = React.useState(false);
  const [txError, setTxError] = React.useState<string | null>(null);
  const [txBreakdown, setTxBreakdown] = React.useState<GnoTxBreakdown | null>(null);

  const handleInspectTx = React.useCallback(async (hashOverride?: string) => {
    const targetHash = (hashOverride ?? txInput).trim();
    if (!targetHash) return;
    if (hashOverride) setTxInput(hashOverride);
    setTxLoading(true);
    setTxError(null);
    try {
      const res = await fetchGnoTxBreakdown(targetHash, activeNetwork);
      setTxBreakdown(res);
    } catch (err) {
      setTxError(err instanceof Error ? err.message : "Failed to inspect Gno transaction");
    } finally {
      setTxLoading(false);
    }
  }, [txInput, activeNetwork]);

  // 3. Visual Audit Revision Timeline (GetAuditHistoryPage)
  const [auditTarget, setAuditTarget] = React.useState(
    inspectPath || registryRealm || getGnoNetworkConfig(activeNetwork).registryRealm
  );
  const [timelineLoading, setTimelineLoading] = React.useState(false);
  const [timelineError, setTimelineError] = React.useState<string | null>(null);
  const [auditHistory, setAuditHistory] = React.useState<OnChainAuditHistoryResponse | null>(null);

  const handleLoadTimeline = React.useCallback(
    async (targetOverride?: string) => {
      const defaultReg = getGnoNetworkConfig(activeNetwork).registryRealm;
      const tgt = (targetOverride ?? auditTarget).trim() || defaultReg;
      const reg = (registryRealm || defaultReg).trim();
      setTimelineLoading(true);
      setTimelineError(null);
      try {
        const res = await fetchAuditHistoryPage(reg, tgt, 0, 20, activeNetwork);
        setAuditHistory(res);
      } catch (err) {
        setTimelineError(err instanceof Error ? err.message : "Failed to query GetAuditHistoryPage()");
      } finally {
        setTimelineLoading(false);
      }
    },
    [auditTarget, registryRealm, activeNetwork]
  );

  // Ordered ascending revisions for progression chart (Rev 1 -> Rev N)
  const orderedRevisions = React.useMemo(() => {
    if (!auditHistory?.items) return [];
    return [...auditHistory.items].sort((a, b) => a.revision - b.revision);
  }, [auditHistory]);

  // Auto-populate live Onyx-1 data when opening a sub-view (runs at most once per empty panel)
  const autoVerifyTriggeredRef = React.useRef(false);
  const autoTxTriggeredRef = React.useRef(false);
  const autoTimelineTriggeredRef = React.useRef(false);

  React.useEffect(() => {
    if (section === "verify" && !inspection?.primarySource && !autoVerifyTriggeredRef.current) {
      autoVerifyTriggeredRef.current = true;
      void onInspectRealm(registryRealm || DEFAULT_REGISTRY_REALM);
    }
  }, [section, inspection?.primarySource, onInspectRealm, registryRealm]);

  React.useEffect(() => {
    if (section !== "tx" || txBreakdown || autoTxTriggeredRef.current) return;
    autoTxTriggeredRef.current = true;
    let active = true;
    void (async () => {
      try {
        const res = await fetchGnoTxBreakdown(txInput.trim() || SAMPLE_DEPLOY_TX);
        if (active) setTxBreakdown(res);
      } catch (err) {
        if (active) setTxError(err instanceof Error ? err.message : "Failed to inspect Onyx-1 transaction");
      }
    })();
    return () => {
      active = false;
    };
  }, [section, txBreakdown, txInput]);

  React.useEffect(() => {
    if (section !== "timeline" || auditHistory || autoTimelineTriggeredRef.current) return;
    autoTimelineTriggeredRef.current = true;
    let active = true;
    void (async () => {
      const tgt = auditTarget.trim() || DEFAULT_REGISTRY_REALM;
      const reg = (registryRealm || DEFAULT_REGISTRY_REALM).trim();
      try {
        const res = await fetchAuditHistoryPage(reg, tgt, 0, 20);
        if (active) setAuditHistory(res);
      } catch (err) {
        if (active) setTimelineError(err instanceof Error ? err.message : "Failed to query GetAuditHistoryPage()");
      }
    })();
    return () => {
      active = false;
    };
  }, [section, auditHistory, auditTarget, registryRealm]);

  return (
    <div className="space-y-2.5 font-sans text-xs">
      {/* Sub-navigation pills inside Deployment Intelligence */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSection("verify")}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              section === "verify"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : "bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Source SHA-256 Verify
          </button>
          <button
            type="button"
            onClick={() => {
              setSection("tx");
              if (!txBreakdown && !txLoading) void handleInspectTx();
            }}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              section === "tx"
                ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                : "bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800"
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Live /tx Events &amp; Gas
          </button>
          <button
            type="button"
            onClick={() => {
              setSection("timeline");
              if (!auditHistory && !timelineLoading) void handleLoadTimeline();
            }}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              section === "timeline"
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                : "bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Audit Revision Timeline
          </button>
        </div>

        <span className="text-[10px] font-mono text-slate-400">
          Registry: <span className="text-cyan-300">{registryRealm || DEFAULT_REGISTRY_REALM}</span>
        </span>
      </div>

      {/* SECTION 1: On-Chain Source Hash Match */}
      {section === "verify" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <div className="p-3 rounded-xl bg-[#111622] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-slate-200 text-[11.5px]">
                <FileCode2 className="w-3.5 h-3.5 text-cyan-400" />
                On-Chain Source Verification
              </div>
              {!inspection?.primarySource ? (
                <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-semibold">
                  Not Loaded
                </span>
              ) : isSourceVerified ? (
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  {exactVerified ? "On-Chain Source Verified" : "Verified Body Match"}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" />
                  Differs Locally
                </span>
              )}
            </div>

            <div className="space-y-1.5 font-mono text-[10px]">
              <div className="p-2 rounded bg-[#090D14] border border-slate-800/90">
                <div className="text-slate-400 mb-0.5">
                  Local Editor ({activeFileName}) Normalized SHA-256:
                </div>
                <div className="text-cyan-300 truncate">{localNormHash || localExactHash || "…"}</div>
              </div>
              <div className="p-2 rounded bg-[#090D14] border border-slate-800/90">
                <div className="text-slate-400 mb-0.5">
                  Onyx-1 On-Chain ({inspection?.realmPath || registryRealm}) SHA-256:
                </div>
                <div className={chainNormHash ? "text-emerald-300 truncate" : "text-slate-500"}>
                  {chainNormHash || "Click button below to fetch vm/qfile source from Onyx-1"}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={verifyingSource}
                onClick={async () => {
                  setVerifyingSource(true);
                  try {
                    await onInspectRealm(registryRealm || DEFAULT_REGISTRY_REALM);
                  } finally {
                    setVerifyingSource(false);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/35 text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${verifyingSource ? "animate-spin" : ""}`} />
                Verify vs Live Core Registry
              </button>
              {inspection?.realmPath && inspection.realmPath !== registryRealm && (
                <button
                  type="button"
                  onClick={() => void onInspectRealm(inspection.realmPath)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-medium cursor-pointer"
                >
                  Re-check {inspection.realmPath.split("/").pop()}
                </button>
              )}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#111622] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-slate-200 text-[11.5px] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                Live Package Telemetry (`vm/qfuncs` + `vm/qfile`)
              </div>
              {inspection?.realmPath && (
                <a
                  href={getGnowebUrl(inspection.realmPath, activeNetwork)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[10.5px] text-cyan-400 hover:underline flex items-center gap-1"
                >
                  Gnoweb <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {inspection ? (
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-1.5 text-[10.5px] font-mono">
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-300">
                    {inspection.files.length} Files
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300">
                    {inspection.funcs.length} Exported ABI Funcs
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 truncate max-w-[260px]">
                    {inspection.realmPath}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pt-1">
                  {inspection.funcs.map((fn) => (
                    <span
                      key={fn.FuncName}
                      className="px-1.5 py-0.5 rounded bg-[#090D14] border border-slate-800 font-mono text-[10px] text-slate-300"
                    >
                      {fn.FuncName}()
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400 leading-relaxed">
                No inspected package cached in view yet. Click{" "}
                <strong className="text-emerald-300">Verify vs Live Core Registry</strong> to compare
                on-chain `vm/qfile` SHA-256 and inspect all exported GnoVM entrypoints live.
              </p>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: Live /tx RPC Breakdown */}
      {section === "tx" && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              value={txInput}
              onChange={(e) => setTxInput(e.target.value)}
              placeholder="Paste Onyx-1 64-hex TxHash..."
              className="flex-1 min-w-[240px] bg-[#111622] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white outline-none focus:border-cyan-400"
            />
            <button
              type="button"
              disabled={txLoading}
              onClick={() => void handleInspectTx()}
              className="px-3 py-1.5 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-200 border border-cyan-500/40 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Search className="w-3.5 h-3.5" />
              {txLoading ? "Querying /tx…" : "Decode Tx"}
            </button>
            <div className="flex flex-wrap gap-1">
              {recentTxHashes.map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => void handleInspectTx(h)}
                  className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-mono text-cyan-300 cursor-pointer"
                  title={`Inspect TX ${h}`}
                >
                  {h === SAMPLE_DEPLOY_TX ? "Live realmforge_v803" : `${h.slice(0, 8)}…`}
                </button>
              ))}
            </div>
          </div>

          {txError && (
            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px]">
              {txError}
            </div>
          )}

          {txBreakdown && (
            <div className="p-3 rounded-xl bg-[#111622] border border-slate-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold border flex items-center gap-1 ${
                      txBreakdown.success
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                        : "bg-rose-500/20 text-rose-300 border-rose-500/40"
                    }`}
                  >
                    {txBreakdown.success ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : (
                      <XCircle className="w-3 h-3" />
                    )}
                    {txBreakdown.success ? "COMMITTED" : "FAILED"}
                  </span>
                  <span className="font-mono text-[11px] text-slate-300">
                    Block #{Number(txBreakdown.height).toLocaleString()}
                  </span>
                  <span className="font-mono text-[11px] text-cyan-300">
                    Gas: {txBreakdown.gasUsed.toLocaleString()} / {txBreakdown.gasWanted.toLocaleString()} (
                    {txBreakdown.gasEfficiencyPct}%)
                  </span>
                  {txBreakdown.gasFee && (
                    <span className="font-mono text-[10.5px] text-amber-300">
                      Fee: {txBreakdown.gasFee}
                    </span>
                  )}
                </div>
                <a
                  href={getGnoscanTxUrl(txBreakdown.txHash, activeNetwork)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[10.5px] text-cyan-400 hover:underline flex items-center gap-1"
                >
                  Gnoscan <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 text-[11px] font-mono">
                <div className="p-2 rounded bg-[#090D14] border border-slate-800 space-y-1">
                  <div className="text-slate-400 text-[10px] uppercase font-sans font-bold">
                    Decoded Protobuf Messages ({txBreakdown.messages.length})
                  </div>
                  {txBreakdown.messages.map((m, i) => (
                    <div key={i} className="text-slate-200 break-all">
                      <span className="text-indigo-300">{m.typeUrl}</span> — {m.summary}
                    </div>
                  ))}
                  {txBreakdown.signers.length > 0 && (
                    <div className="text-emerald-300/90 text-[10px]">
                      Signer: {txBreakdown.signers.join(", ")}
                    </div>
                  )}
                  {txBreakdown.memo && (
                    <div className="text-slate-400 text-[10px]">Memo: {txBreakdown.memo}</div>
                  )}
                </div>

                <div className="p-2 rounded bg-[#090D14] border border-slate-800 space-y-1">
                  <div className="text-slate-400 text-[10px] uppercase font-sans font-bold">
                    Execution Log &amp; On-Chain Events ({txBreakdown.events.length})
                  </div>
                  {txBreakdown.error && (
                    <div className="text-rose-300 break-all">{txBreakdown.error}</div>
                  )}
                  {txBreakdown.log && (
                    <div className="text-slate-300 break-all">{txBreakdown.log}</div>
                  )}
                  {txBreakdown.events.length > 0 && (
                    <pre className="text-[10px] text-cyan-200 whitespace-pre-wrap max-h-24 overflow-y-auto">
                      {JSON.stringify(txBreakdown.events, null, 2)}
                    </pre>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: Visual Audit Revision Timeline (GetAuditHistoryPage) */}
      {section === "timeline" && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              value={auditTarget}
              onChange={(e) => setAuditTarget(e.target.value)}
              placeholder="Target realm path (e.g. gno.land/r/demo/defi/grc20factory)"
              className="flex-1 min-w-[240px] bg-[#111622] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white outline-none focus:border-amber-400"
            />
            <button
              type="button"
              disabled={timelineLoading}
              onClick={() => void handleLoadTimeline()}
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-500/40 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${timelineLoading ? "animate-spin" : ""}`} />
              Query GetAuditHistoryPage()
            </button>
            {[registryRealm || DEFAULT_REGISTRY_REALM, DEFAULT_FACTORY_REALM].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setAuditTarget(preset);
                  void handleLoadTimeline(preset);
                }}
                className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-300 cursor-pointer"
              >
                {preset.split("/").pop()}
              </button>
            ))}
          </div>

          {timelineError && (
            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px]">
              {timelineError}
            </div>
          )}

          {auditHistory && orderedRevisions.length === 0 && (
            <div className="p-3 rounded-xl bg-[#111622] border border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="text-slate-400">
                <strong className="text-slate-200">0 on-chain revisions</strong> recorded yet for{" "}
                <code className="text-cyan-300">{auditHistory.targetRealm}</code> on{" "}
                <code className="text-amber-300">{auditHistory.registryRealm}</code>.
              </div>
              <button
                type="button"
                onClick={onJumpToAuditTab}
                className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-500/40 text-[11px] font-semibold cursor-pointer"
              >
                Go Stamp First Certificate →
              </button>
            </div>
          )}

          {orderedRevisions.length > 0 && (
            <div className="space-y-2">
              {/* Score progression strip */}
              <div className="p-2.5 rounded-xl bg-[#111622] border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-bold text-amber-300">
                    Score Progression ({auditHistory?.total || orderedRevisions.length} Revisions):
                  </span>
                  {orderedRevisions.map((rev, idx) => (
                    <React.Fragment key={rev.id}>
                      {idx > 0 && <span className="text-slate-600">→</span>}
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[10.5px] font-bold border ${
                          rev.score >= 85
                            ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/35"
                            : rev.score >= 65
                            ? "bg-amber-500/20 text-amber-300 border-amber-500/35"
                            : "bg-rose-500/20 text-rose-300 border-rose-500/35"
                        }`}
                      >
                        Rev #{rev.revision}: {rev.score}/100
                      </span>
                    </React.Fragment>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    triggerDownload(
                      `realmforge_audit_history_${Date.now()}.json`,
                      JSON.stringify(auditHistory, null, 2),
                      "application/json"
                    )
                  }
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" /> Export Timeline JSON
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {[...orderedRevisions].reverse().map((rev) => (
                  <div
                    key={rev.id}
                    className="p-2.5 rounded-xl bg-[#111622] border border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white text-[11px]">
                        Rev #{rev.revision} · ID #{rev.id} ·{" "}
                        <span className="text-cyan-300">{rev.score}/100</span>
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[9.5px] font-mono text-emerald-300">
                        {rev.badge}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 space-y-0.5">
                      <div className="truncate">Src: {rev.auditHash}</div>
                      {rev.reportHash && <div className="truncate">Rpt: {rev.reportHash}</div>}
                      <div className="truncate">
                        {rev.attestation} · {rev.engine} · Auditor: {rev.auditor}
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-300 line-clamp-2">{rev.summary}</p>
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            `audit_cert_rev${rev.revision}_id${rev.id}.json`,
                            JSON.stringify(rev, null, 2),
                            "application/json"
                          )
                        }
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-2.5 h-2.5" /> JSON Cert
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerDownload(
                            `audit_cert_rev${rev.revision}_id${rev.id}.md`,
                            buildMarkdownCertificate(
                              rev,
                              auditHistory?.registryRealm || registryRealm || DEFAULT_REGISTRY_REALM
                            ),
                            "text/markdown"
                          )
                        }
                        className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-2.5 h-2.5" /> Markdown Cert
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
