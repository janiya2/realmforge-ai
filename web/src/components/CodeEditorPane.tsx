"use client";

import React from "react";
import Editor from "@monaco-editor/react";
import {
  X,
  FileCode2,
  FileText,
  Settings2,
  Sparkles,
  ShieldCheck,
  Gauge,
  FlaskConical,
  BookOpen,
  Coins,
  Rocket,
  ChevronRight,
  Copy,
  Check,
  ExternalLink,
} from "lucide-react";
import type { WorkspaceFile } from "@/lib/templates";
import { getGnowebUrl, type GnoNetworkId } from "@/lib/gno-rpc";

interface CodeEditorPaneProps {
  files: WorkspaceFile[];
  openTabIds: string[];
  activeFileId: string;
  activeNetwork?: GnoNetworkId;
  onSelectFile: (id: string) => void;
  onCloseTab: (id: string) => void;
  onUpdateCode: (id: string, nextContent: string) => void;
  onQuickAction: (action: "ai_edit" | "explain" | "audit" | "optimize" | "tests" | "token" | "deploy") => void;
}

export default function CodeEditorPane({
  files,
  openTabIds,
  activeFileId,
  activeNetwork = "onyx-1",
  onSelectFile,
  onCloseTab,
  onUpdateCode,
  onQuickAction,
}: CodeEditorPaneProps) {
  const activeFile = files.find((f) => f.id === activeFileId) || files[0];
  const openTabs = openTabIds
    .map((id) => files.find((f) => f.id === id))
    .filter((f): f is WorkspaceFile => Boolean(f));

  const monacoLanguage =
    activeFile?.language === "toml"
      ? "ini"
      : activeFile?.language === "markdown"
      ? "markdown"
      : "go";

  const [copiedCode, setCopiedCode] = React.useState(false);

  const handleCopyEditor = () => {
    if (!activeFile) return;
    navigator.clipboard.writeText(activeFile.content);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1500);
  };

  const activeLines = activeFile ? activeFile.content.split(/\r?\n/).length : 0;
  const pathSegments = activeFile
    ? [activeFile.folder, activeFile.name].filter(Boolean).join("/").split("/")
    : [];

  return (
    <div data-tour-id="code-editor" className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0D1117]">
      {/* Multi-file Editor Tab Strip */}
      <div className="h-9 bg-[#111622] border-b border-slate-800/90 flex items-center overflow-x-auto select-none">
        {openTabs.map((tab) => {
          const active = tab.id === activeFile?.id;
          return (
            <div
              key={tab.id}
              onClick={() => onSelectFile(tab.id)}
              className={`group h-full px-3 flex items-center gap-2 border-r border-slate-800/80 text-xs cursor-pointer shrink-0 transition ${
                active
                  ? "bg-[#0D1117] text-white border-t-2 border-t-cyan-400 font-medium"
                  : "bg-[#111622] text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
              }`}
            >
              {tab.name.endsWith(".toml") ? (
                <Settings2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : tab.name.endsWith("_test.gno") ? (
                <FlaskConical className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : tab.name.endsWith(".md") ? (
                <FileText className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              ) : (
                <FileCode2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              )}
              <span className="font-mono text-[11.5px]">{tab.name}</span>
              {openTabs.length > 1 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  className="p-0.5 rounded hover:bg-slate-700 text-slate-500 hover:text-white opacity-70 group-hover:opacity-100"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Breadcrumb & Telemetry Bar */}
      {activeFile && (
        <div className="h-7 px-3 bg-[#0B0F17] border-b border-slate-800/70 flex items-center justify-between text-[11px] select-none">
          <div className="flex items-center gap-1 min-w-0 overflow-hidden text-slate-500">
            <span className="text-slate-400 font-medium">realmforge_workspace</span>
            {pathSegments.map((seg, i) => (
              <React.Fragment key={i}>
                <ChevronRight className="w-3 h-3 shrink-0 text-slate-600" />
                <span
                  className={
                    i === pathSegments.length - 1
                      ? "text-cyan-300 font-mono truncate"
                      : "text-slate-400 truncate"
                  }
                >
                  {seg}
                </span>
              </React.Fragment>
            ))}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-[10px] font-mono text-slate-500">
              {activeLines} lines · {activeFile.content.length} chars
            </span>
            {activeFile.pkgPath && (
              <a
                href={getGnowebUrl(activeFile.pkgPath, activeNetwork)}
                target="_blank"
                rel="noreferrer"
                className="text-[10.5px] text-emerald-400 hover:underline flex items-center gap-1"
              >
                Gnoweb <ExternalLink className="w-2.5 h-2.5" />
              </a>
            )}
            <button
              type="button"
              onClick={handleCopyEditor}
              className="px-1.5 py-0.5 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white text-[10px] flex items-center gap-1 cursor-pointer"
            >
              {copiedCode ? (
                <>
                  <Check className="w-2.5 h-2.5 text-emerald-400" /> Copied
                </>
              ) : (
                <>
                  <Copy className="w-2.5 h-2.5" /> Copy
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Monaco Editor Canvas */}
      <div className="flex-1 min-h-0">
        {activeFile && (
          <Editor
            height="100%"
            language={monacoLanguage}
            value={activeFile.content}
            theme="vs-dark"
            onChange={(val) => onUpdateCode(activeFile.id, val ?? "")}
            options={{
              minimap: { enabled: false },
              fontSize: 13.5,
              lineHeight: 21,
              fontFamily: "var(--font-geist-mono), Consolas, monospace",
              scrollBeyondLastLine: false,
              smoothScrolling: true,
              automaticLayout: true,
              padding: { top: 14, bottom: 14 },
              tabSize: 4,
              insertSpaces: false,
              renderWhitespace: "none",
            }}
          />
        )}
      </div>

      {/* Bottom Remix-Style Quick Action Toolbar */}
      <div className="h-10 px-3 bg-[#111622] border-t border-slate-800/80 flex items-center justify-between gap-2 overflow-x-auto shrink-0 select-none">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onQuickAction("ai_edit")}
            className="px-2.5 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3 h-3" /> Edit Contract
          </button>
          <button
            onClick={() => onQuickAction("explain")}
            className="px-2.5 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <BookOpen className="w-3 h-3 text-indigo-400" /> Explain Contract
          </button>
          <button
            onClick={() => onQuickAction("audit")}
            className="px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <ShieldCheck className="w-3 h-3" /> Security Audit
          </button>
          <button
            onClick={() => onQuickAction("optimize")}
            className="px-2.5 py-1 rounded-md bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 border border-teal-500/30 text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Gauge className="w-3 h-3" /> Optimize Gas
          </button>
          <button
            onClick={() => onQuickAction("tests")}
            className="px-2.5 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FlaskConical className="w-3 h-3 text-cyan-400" /> Generate _test.gno
          </button>
          <button
            onClick={() => onQuickAction("token")}
            className="px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Coins className="w-3 h-3" /> Token Wizard
          </button>
        </div>

        <button
          onClick={() => onQuickAction("deploy")}
          className="px-3.5 py-1 rounded-md bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 hover:brightness-110 text-white text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0 shadow-md shadow-indigo-500/20 border border-indigo-400/30 transition"
        >
          <Rocket className="w-3 h-3" /> {activeNetwork === "gnoland-1" ? "Deploy to Mainnet" : "Deploy to Onyx-1"}
        </button>
      </div>
    </div>
  );
}
