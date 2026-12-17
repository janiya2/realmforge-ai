"use client";

import React from "react";
import {
  Terminal,
  Eye,
  ShieldCheck,
  Trash2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Code2,
} from "lucide-react";
import MarkdownRenderer from "./MarkdownRenderer";
import DeploymentIntelPanel, { type IntelSection } from "./DeploymentIntelPanel";
import {
  getGnoscanTxUrl,
  getGnowebUrl,
  type GnoNetworkId,
  type GnoRealmInspection,
} from "@/lib/gno-rpc";
import type { WalletActivityEntry } from "@/lib/wallet-vault";

export type BottomSubTab = "logs" | "render" | "intel";

export interface TerminalEntry {
  id: string;
  time: string;
  level: "info" | "success" | "warn" | "error" | "tx";
  message: string;
  txHash?: string;
}

interface BottomTerminalProps {
  logs: TerminalEntry[];
  onClearLogs: () => void;
  renderedMarkdown: string;
  renderedTitle: string;
  onRefreshRender: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  heightPx?: number;
  isResizing?: boolean;
  activeSubTab?: BottomSubTab;
  onSelectSubTab?: (tab: BottomSubTab) => void;
  activeFileName: string;
  activeFileContent: string;
  registryRealm: string;
  inspectPath: string;
  inspection: GnoRealmInspection | null;
  activities: WalletActivityEntry[];
  onInspectRealm: (path: string) => Promise<void>;
  onJumpToAuditTab: () => void;
  intelSection?: IntelSection;
  onSelectIntelSection?: (section: IntelSection) => void;
  activeNetwork?: GnoNetworkId;
}

const LEVEL_STYLES: Record<TerminalEntry["level"], { badge: string; label: string; text: string }> = {
  info: {
    badge: "bg-slate-800 text-slate-300 border-slate-700",
    label: "INFO",
    text: "text-slate-300",
  },
  success: {
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    label: "OK",
    text: "text-emerald-300",
  },
  tx: {
    badge: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
    label: "TX",
    text: "text-cyan-200",
  },
  warn: {
    badge: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    label: "WARN",
    text: "text-amber-300",
  },
  error: {
    badge: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    label: "ERR",
    text: "text-rose-300",
  },
};

export default function BottomTerminal({
  logs,
  onClearLogs,
  renderedMarkdown,
  renderedTitle,
  onRefreshRender,
  collapsed,
  onToggleCollapse,
  heightPx,
  isResizing,
  activeSubTab,
  onSelectSubTab,
  activeFileName,
  activeFileContent,
  registryRealm,
  inspectPath,
  inspection,
  activities,
  onInspectRealm,
  onJumpToAuditTab,
  intelSection,
  onSelectIntelSection,
  activeNetwork = "onyx-1",
}: BottomTerminalProps) {
  const [internalSubTab, setInternalSubTab] = React.useState<BottomSubTab>("logs");
  const subTab = activeSubTab ?? internalSubTab;
  const setSubTab = onSelectSubTab ?? setInternalSubTab;
  const [rawMode, setRawMode] = React.useState(false);
  const bodyRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (subTab === "logs" && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [logs, subTab]);

  const gnowebUrl = renderedTitle?.startsWith("gno.land/")
    ? getGnowebUrl(renderedTitle, activeNetwork)
    : null;

  return (
    <div
      data-tour-id="bottom-terminal"
      style={collapsed ? undefined : { height: `${heightPx || 208}px` }}
      className={`bg-[#0D1117] border-t border-slate-800/90 flex flex-col shrink-0 ${
        collapsed ? "h-9" : "min-h-[100px] max-h-[62vh]"
      } ${isResizing ? "" : "transition-[height] duration-150"}`}
    >
      {/* Header bar */}
      <div className="h-9 px-3 bg-[#111622] border-b border-slate-800/80 flex items-center justify-between select-none">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            onClick={() => {
              setSubTab("logs");
              if (collapsed) onToggleCollapse();
            }}
            className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
              subTab === "logs" ? "bg-slate-800 text-cyan-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            Terminal &amp; Tx Logs
            <span className="px-1.5 py-0.2 rounded-full bg-slate-700/80 text-[10px] text-slate-300">
              {logs.length}
            </span>
          </button>
          <button
            onClick={() => {
              setSubTab("render");
              if (collapsed) onToggleCollapse();
            }}
            className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
              subTab === "render" ? "bg-slate-800 text-emerald-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Live Chain State (vm/qrender)
          </button>
          <button
            onClick={() => {
              setSubTab("intel");
              if (collapsed) onToggleCollapse();
            }}
            className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
              subTab === "intel"
                ? "bg-indigo-500/20 text-indigo-200 border border-indigo-500/35"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-300" />
            Deployment Intel &amp; Audit Timeline
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === "render" && !collapsed && (
            <>
              <button
                onClick={() => setRawMode((p) => !p)}
                className="px-2 py-0.5 rounded bg-slate-800/90 hover:bg-slate-700 text-[10.5px] text-slate-300 flex items-center gap-1 cursor-pointer"
                title="Toggle Pretty Markdown vs Raw Output"
              >
                <Code2 className="w-3 h-3" />
                {rawMode ? "Pretty UI" : "Raw MD"}
              </button>
              <button
                onClick={onRefreshRender}
                className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-[10.5px] text-emerald-300 border border-emerald-500/30 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </>
          )}
          {subTab === "logs" && !collapsed && logs.length > 0 && (
            <button
              onClick={onClearLogs}
              title="Clear terminal"
              className="p-1 text-slate-400 hover:text-rose-400 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={onToggleCollapse}
            className="p-1 text-slate-400 hover:text-white transition cursor-pointer"
            title={collapsed ? "Expand Terminal" : "Minimize Terminal"}
          >
            {collapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Body */}
      {!collapsed && (
        <div ref={bodyRef} className="flex-1 overflow-y-auto p-3 font-mono text-xs leading-relaxed">
          {subTab === "logs" ? (
            logs.length === 0 ? (
              <div className="text-slate-500">
                RealmForge {activeNetwork === "gnoland-1" ? "gnoland-1 Mainnet" : "Onyx-1"} runtime ready. Connect Adena Wallet or click Check .gno to inspect logs.
              </div>
            ) : (
              <div className="space-y-1.5">
                {logs.map((entry) => {
                  const st = LEVEL_STYLES[entry.level];
                  return (
                    <div key={entry.id} className="flex items-start gap-2">
                      <span className="text-slate-600 shrink-0">[{entry.time}]</span>
                      <span
                        className={`px-1.5 py-0 rounded text-[9.5px] font-bold border shrink-0 mt-0.5 ${st.badge}`}
                      >
                        {st.label}
                      </span>
                      <span className={`${st.text} break-all`}>
                        {entry.message}
                        {entry.txHash && (
                          <a
                            href={getGnoscanTxUrl(entry.txHash, activeNetwork)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 ml-2 text-cyan-400 hover:underline"
                          >
                            Gnoscan <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            )
          ) : subTab === "intel" ? (
            <DeploymentIntelPanel
              activeFileName={activeFileName}
              activeFileContent={activeFileContent}
              registryRealm={registryRealm}
              inspectPath={inspectPath}
              inspection={inspection}
              activities={activities}
              onInspectRealm={onInspectRealm}
              onJumpToAuditTab={onJumpToAuditTab}
              activeSection={intelSection}
              onSelectSection={onSelectIntelSection}
              activeNetwork={activeNetwork}
            />
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="text-[11px] text-emerald-400 font-semibold">
                  On-Chain Render: <span className="text-cyan-300">{renderedTitle || "gno.land/r/demo/defi/grc20factory"}</span>
                </div>
                {gnowebUrl && (
                  <a
                    href={gnowebUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:underline font-sans"
                  >
                    Open in {activeNetwork === "gnoland-1" ? "Gno.land" : "Onyx"} Gnoweb <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              <div className="bg-[#111622] border border-slate-800 rounded-xl p-3">
                {!renderedMarkdown ? (
                  <div className="text-slate-500 font-sans text-xs">
                    No Markdown rendered yet. Inspect any Realm from the Explore or Deploy tab.
                  </div>
                ) : rawMode ? (
                  <pre className="whitespace-pre-wrap text-slate-200 text-[11.5px]">
                    {renderedMarkdown}
                  </pre>
                ) : (
                  <MarkdownRenderer text={renderedMarkdown} className="text-xs" />
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
