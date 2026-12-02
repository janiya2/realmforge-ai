"use client";

import React from "react";
import Image from "next/image";
import {
  Sparkles,
  Send,
  X,
  Maximize2,
  Minimize2,
  Plus,
  Check,
  Copy,
  FilePlus2,
  ShieldAlert,
  FlaskConical,
  Coins,
  BookOpen,
  Loader2,
  Zap,
  History,
  Trash2,
  MessageSquare,
  Search,
  ChevronLeft,
} from "lucide-react";
import MarkdownRenderer from "./MarkdownRenderer";
import {
  PLAN_TIERS,
  formatCredits,
  getCreditProgressMetrics,
  type AiChatSession,
  type PlanTierId,
} from "@/lib/wallet-vault";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  provider?: string;
}

interface AiAssistantPanelProps {
  activeFileName: string;
  activeCode: string;
  messages: ChatMessage[];
  chatSessions: AiChatSession[];
  activeChatId: string | null;
  loading: boolean;
  planTier: PlanTierId;
  aiCredits: number;
  creditBudget: number;
  widthPx?: number;
  isResizing?: boolean;
  onOpenPlanModal: (view?: "plans" | "usage") => void;
  onSendPrompt: (prompt: string, mode?: "chat" | "audit" | "generate_tests" | "explain") => void;
  onNewChat: () => void;
  onSelectChat: (chatId: string) => void;
  onDeleteChat: (chatId: string) => void;
  onClearAllChats: () => void;
  onClose: () => void;
  onApplyCode: (code: string, asNewFile?: boolean) => void;
}

interface MessageSegment {
  kind: "text" | "code";
  lang?: string;
  content: string;
}

function parseMessageSegments(text: string): MessageSegment[] {
  const segments: MessageSegment[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)(?:```|$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const before = text.slice(lastIndex, match.index).trim();
      if (before) segments.push({ kind: "text", content: before });
    }
    const lang = (match[1] || "go").toLowerCase();
    const code = (match[2] || "").replace(/\r?\n$/, "");
    if (code) {
      segments.push({ kind: "code", lang, content: code });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    const rest = text.slice(lastIndex).trim();
    if (rest) segments.push({ kind: "text", content: rest });
  }

  if (segments.length === 0 && text.trim()) {
    segments.push({ kind: "text", content: text.trim() });
  }
  return segments;
}

export default function AiAssistantPanel({
  activeFileName,
  messages,
  chatSessions,
  activeChatId,
  loading,
  planTier,
  aiCredits,
  creditBudget,
  widthPx,
  isResizing,
  onOpenPlanModal,
  onSendPrompt,
  onNewChat,
  onSelectChat,
  onDeleteChat,
  onClearAllChats,
  onClose,
  onApplyCode,
}: AiAssistantPanelProps) {
  const [input, setInput] = React.useState("");
  const [expanded, setExpanded] = React.useState(false);
  const [showHistory, setShowHistory] = React.useState(false);
  const [historyQuery, setHistoryQuery] = React.useState("");
  const [appliedId, setAppliedId] = React.useState<string | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  const filteredSessions = React.useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    const sorted = [...chatSessions].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return sorted;
    return sorted.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.fileName && s.fileName.toLowerCase().includes(q)) ||
        s.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  }, [chatSessions, historyQuery]);

  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;
    onSendPrompt(input.trim(), "chat");
    setInput("");
  };

  const handleApply = (key: string, codeBlock: string, newFile: boolean) => {
    onApplyCode(codeBlock, newFile);
    setAppliedId(`${key}-${newFile ? "new" : "cur"}`);
    setTimeout(() => setAppliedId(null), 1800);
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Fallback clipboard method for non-HTTPS contexts
      const el = document.createElement("textarea");
      el.value = value;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 1800);
    }
  };

  return (
    <aside
      data-tour-id="right-ai-panel"
      style={{ width: `${expanded ? Math.max(widthPx || 370, 520) : widthPx || 370}px` }}
      className={`max-w-[48vw] min-w-[260px] bg-[#111622] border-l border-slate-800/90 flex flex-col shrink-0 overflow-hidden ${
        isResizing ? "" : "transition-[width] duration-150"
      }`}
    >
      {/* Header matching RemixAI */}
      <div className="h-10 px-3 border-b border-slate-800/80 flex items-center justify-between gap-1.5 select-none">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="text-xs font-bold tracking-wider uppercase text-slate-200 truncate">
            RealmAI Assistant
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowHistory((p) => !p)}
            title="View Saved Chat History"
            className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 cursor-pointer transition ${
              showHistory
                ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 font-semibold"
                : "hover:bg-slate-800 text-slate-400 hover:text-white"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>History</span>
            {chatSessions.length > 0 && (
              <span className="px-1 rounded-full bg-slate-800 text-[9.5px] font-mono text-cyan-300">
                {chatSessions.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowHistory(false);
              onNewChat();
            }}
            title="Save current chat & start a new conversation"
            className="px-2 py-1 rounded hover:bg-slate-800 text-[11px] text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> New
          </button>
          <button
            type="button"
            onClick={() => setExpanded((p) => !p)}
            title={expanded ? "Restore width" : "Expand panel"}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Minimize / Close RealmAI"
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-rose-400 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Context & Live Credits Progress Strip */}
      <div className="px-3.5 py-2 bg-[#0D1117]/70 border-b border-slate-800/60 space-y-1.5 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400 truncate">
            Context: <span className="text-cyan-300 font-mono">{activeFileName}</span>
          </span>
          <button
            type="button"
            onClick={() => onOpenPlanModal("usage")}
            className="text-emerald-400 hover:text-cyan-300 font-medium flex items-center gap-1 shrink-0 cursor-pointer transition"
            title="View RealmAI Credit Usage & Progress History"
          >
            <Zap className="w-3 h-3 text-amber-300" />
            <span>{formatCredits(aiCredits)} · {PLAN_TIERS[planTier].badge}</span>
          </button>
        </div>
        {(() => {
          const m = getCreditProgressMetrics(aiCredits, creditBudget);
          return (
            <button
              type="button"
              onClick={() => onOpenPlanModal("usage")}
              title="Click to open Credit Usage History & Progress"
              className="w-full text-left space-y-1 group cursor-pointer"
            >
              <div className="h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full bg-gradient-to-r ${m.barGradient} transition-all duration-500`}
                  style={{ width: `${m.pctLeft}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-500 group-hover:text-slate-300">
                <span>{aiCredits.toLocaleString()} / {m.safeBudget.toLocaleString()} credits left</span>
                <span>{m.pctLeft.toFixed(0)}%</span>
              </div>
            </button>
          );
        })()}
      </div>

      {/* Chat Messages OR Saved Conversation History */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {showHistory ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Back to Chat
              </button>
              <div className="flex items-center gap-2">
                {chatSessions.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearAllChats}
                    className="text-[11px] text-slate-400 hover:text-rose-400 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" /> Clear All
                  </button>
                )}
              </div>
            </div>

            {chatSessions.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Search saved chats…"
                  className="w-full bg-[#0D1117] border border-slate-700/80 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-cyan-400"
                />
              </div>
            )}

            {filteredSessions.length === 0 ? (
              <div className="p-5 rounded-xl bg-[#0D1117] border border-slate-800 text-center space-y-2 text-xs text-slate-400">
                <MessageSquare className="w-6 h-6 text-slate-600 mx-auto" />
                <div>
                  {chatSessions.length === 0
                    ? "No saved RealmAI conversations yet."
                    : "No chats match your search."}
                </div>
                <div className="text-[11px] text-slate-500">
                  Every prompt auto-saves here cleanly — even when you click + New!
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredSessions.map((session) => {
                  const isActive = session.id === activeChatId;
                  const lastMsg = session.messages[session.messages.length - 1];
                  return (
                    <div
                      key={session.id}
                      onClick={() => {
                        onSelectChat(session.id);
                        setShowHistory(false);
                      }}
                      className={`group p-3 rounded-xl border cursor-pointer transition space-y-1.5 ${
                        isActive
                          ? "bg-[#15243A] border-cyan-400/60 ring-1 ring-cyan-400/25"
                          : "bg-[#0D1117] border-slate-800 hover:border-slate-600 hover:bg-slate-800/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {isActive && (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 text-[9px] font-bold uppercase">
                                Active
                              </span>
                            )}
                            <span className="text-xs font-bold text-white truncate">
                              {session.title}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteChat(session.id);
                          }}
                          title="Delete conversation"
                          className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      {lastMsg && (
                        <p className="text-[11px] text-slate-400 line-clamp-1">
                          {lastMsg.role === "user" ? "You: " : "RealmAI: "}
                          {lastMsg.text.replace(/```[\s\S]*?```/g, "[code snippet]")}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-500">
                        <span className="truncate text-cyan-300/80">
                          {session.fileName || "workspace"} · {session.messages.length} msgs
                        </span>
                        <span className="shrink-0">
                          {new Date(session.updatedAt).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-3 space-y-5">
            <div className="flex flex-col items-center gap-2.5">
              <div className="relative w-16 h-16 rounded-2xl p-[1.5px] bg-gradient-to-br from-cyan-400/70 via-indigo-500/60 to-emerald-400/60 shadow-[0_0_26px_rgba(34,211,238,0.22)]">
                <Image
                  src="/realmforge-logo.png"
                  alt="RealmForge AI Copilot"
                  width={64}
                  height={64}
                  className="w-full h-full rounded-[14px] object-cover"
                />
              </div>
              <span className="px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                Powered by RealmAI · v0.9
              </span>
            </div>
            <div>
              <p className="text-sm font-semibold text-white">What do you want to build on Gno.land?</p>
              <p className="text-xs text-slate-400 mt-1">
                Ask me to generate custom GRC20 tokens, audit <code className="text-cyan-300">.gno</code> realms,
                or write unit tests.
              </p>
            </div>
            <div className="w-full space-y-2 text-left">
              <button
                onClick={() =>
                  onSendPrompt(
                    "Create a custom GRC20 Loyalty Token smart contract in Gno v0.9 with a daily Faucet and GNOT mint fee.",
                    "chat"
                  )
                }
                className="w-full p-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-800/95 border border-slate-700/70 hover:border-amber-400/45 text-xs text-slate-200 flex items-center gap-2 transition cursor-pointer"
              >
                <Coins className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Write a Custom GRC20 Token + Faucet (.gno)</span>
              </button>
              <button
                onClick={() => onSendPrompt("Perform a security audit on the active file.", "audit")}
                className="w-full p-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-800/95 border border-slate-700/70 hover:border-emerald-400/45 text-xs text-slate-200 flex items-center gap-2 transition cursor-pointer"
              >
                <ShieldAlert className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>AI Security Audit on {activeFileName}</span>
              </button>
              <button
                onClick={() => onSendPrompt("Generate unit tests for the active file.", "generate_tests")}
                className="w-full p-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-800/95 border border-slate-700/70 hover:border-cyan-400/45 text-xs text-slate-200 flex items-center gap-2 transition cursor-pointer"
              >
                <FlaskConical className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>Generate <code className="text-cyan-300">_test.gno</code> Unit Tests</span>
              </button>
              <button
                onClick={() => onSendPrompt("Explain the active smart contract.", "explain")}
                className="w-full p-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-800/95 border border-slate-700/70 hover:border-indigo-400/45 text-xs text-slate-200 flex items-center gap-2 transition cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>Explain Architecture & Adena Calls</span>
              </button>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const segments =
              msg.role === "assistant"
                ? parseMessageSegments(msg.text)
                : [{ kind: "text" as const, content: msg.text }];
            return (
              <div
                key={msg.id}
                className={`rounded-xl p-3 text-xs leading-relaxed ${
                  msg.role === "user"
                    ? "bg-indigo-600/25 border border-indigo-500/35 text-slate-100 ml-4"
                    : "bg-[#0D1117] border border-slate-800 text-slate-200"
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-bold text-[10px] uppercase tracking-wider text-cyan-400">
                    {msg.role === "user" ? "You" : msg.provider ? `RealmAI · ${msg.provider}` : "RealmAI"}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {segments.map((seg, idx) => {
                    if (seg.kind === "text") {
                      return <MarkdownRenderer key={idx} text={seg.content} />;
                    }

                    const blockKey = `${msg.id}-code-${idx}`;
                    return (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-700/80 bg-[#070B12] overflow-hidden"
                      >
                        {/* Code block action bar with Copy, Apply & New File */}
                        <div className="px-2.5 py-1.5 bg-[#111827] border-b border-slate-800 flex items-center justify-between gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-cyan-300 font-bold">
                            {seg.lang || "go"}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleCopy(blockKey, seg.content)}
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              {copiedId === blockKey ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" /> Copied!
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" /> Copy
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApply(blockKey, seg.content, false)}
                              className="px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              {appliedId === `${blockKey}-cur` ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" /> Applied!
                                </>
                              ) : (
                                <>Apply</>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApply(blockKey, seg.content, true)}
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                              title="Save code into a brand-new .gno file"
                            >
                              {appliedId === `${blockKey}-new` ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" /> Created!
                                </>
                              ) : (
                                <>
                                  <FilePlus2 className="w-3 h-3" /> New File
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                        <pre className="p-2.5 text-[11px] leading-relaxed font-mono text-emerald-200/95 overflow-x-auto max-h-80">
                          <code>{seg.content}</code>
                        </pre>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}

        {loading && (
          <div className="rounded-xl p-3 bg-[#0D1117] border border-slate-800 text-xs text-cyan-300 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Synthesizing Gno v0.9 code with RealmAI…</span>
          </div>
        )}
      </div>

      {/* Prompt Box */}
      <form onSubmit={handleSubmit} className="p-3 border-t border-slate-800/80 bg-[#0D1117]/60">
        <div className="flex items-end gap-2 bg-[#0B0F17] border border-slate-700/80 focus-within:border-cyan-500/70 rounded-xl p-2 transition">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            rows={2}
            placeholder="Ask RealmAI to write a token, escrow, or fix bugs…"
            className="flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 outline-none resize-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="p-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-40 transition cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    </aside>
  );
}
