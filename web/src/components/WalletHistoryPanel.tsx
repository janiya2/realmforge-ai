"use client";

import React from "react";
import {
  History,
  RefreshCw,
  Download,
  Upload,
  Coins,
  ShieldCheck,
  Rocket,
  MessageSquare,
  ExternalLink,
  Sparkles,
  Trash2,
  Wallet,
  Zap,
  BarChart3,
} from "lucide-react";
import type { ChatMessage } from "./AiAssistantPanel";
import {
  formatCredits,
  formatTokenUnits,
  getCreditProgressMetrics,
  PLAN_TIERS,
  type AiChatSession,
  type OnChainPortfolio,
  type PlanTierId,
  type WalletActivityEntry,
} from "@/lib/wallet-vault";
import { getGnoscanTxUrl, getGnowebUrl, type GnoNetworkId } from "@/lib/gno-rpc";

interface WalletHistoryPanelProps {
  walletAddress: string | null;
  activeNetwork?: GnoNetworkId;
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
  onInspectRealm: (realmPath: string) => void;
  onOpenAiChat: () => void;
  onSelectAiChat: (chatId: string) => void;
  onDeleteAiChat: (chatId: string) => void;
  onClearAiChats: () => void;
  onExportVault: () => void;
  onImportVaultFile: (file: File) => void;
  onClearActivities: () => void;
  onOpenUsageModal: () => void;
}

function formatTs(ts: number): string {
  if (!ts) return "";
  const ms = ts < 1e12 ? ts * 1000 : ts;
  return new Date(ms).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const KIND_BADGE: Record<WalletActivityEntry["kind"], string> = {
  token: "bg-amber-500/20 text-amber-300 border-amber-500/35",
  deploy: "bg-indigo-500/20 text-indigo-300 border-indigo-500/35",
  audit: "bg-emerald-500/20 text-emerald-300 border-emerald-500/35",
  faucet: "bg-cyan-500/20 text-cyan-300 border-cyan-500/35",
  mint: "bg-violet-500/20 text-violet-300 border-violet-500/35",
  call: "bg-sky-500/20 text-sky-300 border-sky-500/35",
  plan: "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/35",
};

export default function WalletHistoryPanel({
  walletAddress,
  activeNetwork = "onyx-1",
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
  onInspectRealm,
  onOpenAiChat,
  onSelectAiChat,
  onDeleteAiChat,
  onClearAiChats,
  onExportVault,
  onImportVaultFile,
  onClearActivities,
  onOpenUsageModal,
}: WalletHistoryPanelProps) {
  const [subView, setSubView] = React.useState<"onchain" | "timeline" | "chats">("onchain");
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const totalAiMessages =
    chatSessions.reduce((acc, s) => acc + s.messages.length, 0) || messages.length;
  const creditMetrics = getCreditProgressMetrics(aiCredits, creditBudget);

  return (
    <div className="flex flex-col h-full">
      <div className="h-10 px-3.5 border-b border-slate-800/80 flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-violet-300 flex items-center gap-1.5">
          <History className="w-3.5 h-3.5" /> Wallet Vault & History
        </span>
        {walletAddress && (
          <button
            type="button"
            onClick={onSyncPortfolio}
            disabled={portfolioLoading}
            title="Sync Live On-Chain Tokens & Audits"
            className="px-2 py-0.5 rounded bg-violet-500/15 hover:bg-violet-500/25 text-[10.5px] text-violet-200 border border-violet-500/30 flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${portfolioLoading ? "animate-spin" : ""}`} />
            Sync
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
        {!walletAddress ? (
          <div className="p-4 rounded-xl bg-gradient-to-br from-violet-500/15 via-indigo-500/10 to-[#0D1117] border border-violet-500/35 space-y-3 text-center">
            <div className="w-10 h-10 rounded-xl bg-violet-500/20 border border-violet-400/35 flex items-center justify-center mx-auto text-violet-300">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="font-bold text-white text-xs">Per-Wallet Web3 Memory</div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Connect your Adena wallet to auto-load your on-chain tokens, audit certificates, deployments, and saved RealmAI chat history.
              </p>
            </div>
            <button
              type="button"
              onClick={onConnectWallet}
              className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 hover:brightness-110 text-white font-bold text-xs cursor-pointer transition"
            >
              Connect Adena Wallet
            </button>
          </div>
        ) : (
          <>
            {/* Connected Wallet Vault Card + Backup Controls */}
            <div className="p-3 rounded-xl bg-gradient-to-br from-violet-500/15 via-cyan-500/5 to-[#0D1117] border border-violet-500/35 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-bold text-white truncate">
                  {walletAddress.slice(0, 10)}…{walletAddress.slice(-6)}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9.5px] font-bold border border-emerald-500/35 shrink-0">
                  Vault Active
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="p-1.5 rounded-lg bg-[#0D1117]/90 border border-slate-800">
                  <div className="text-sm font-extrabold text-amber-300">
                    {portfolio?.tokens.length ?? 0}
                  </div>
                  <div className="text-[9.5px] text-slate-400">On-Chain Tokens</div>
                </div>
                <div className="p-1.5 rounded-lg bg-[#0D1117]/90 border border-slate-800">
                  <div className="text-sm font-extrabold text-emerald-300">
                    {portfolio?.audits.length ?? 0}
                  </div>
                  <div className="text-[9.5px] text-slate-400">Audits</div>
                </div>
                <div className="p-1.5 rounded-lg bg-[#0D1117]/90 border border-slate-800">
                  <div className="text-sm font-extrabold text-cyan-300">{totalAiMessages}</div>
                  <div className="text-[9.5px] text-slate-400">AI Messages</div>
                </div>
              </div>

              {/* AI Credits Leftover Meter */}
              <div className="p-2 rounded-lg bg-[#0D1117]/95 border border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300 font-semibold flex items-center gap-1">
                    <Zap className="w-3 h-3 text-amber-300" />
                    {PLAN_TIERS[planTier].badge} Credits
                  </span>
                  <button
                    type="button"
                    onClick={onOpenUsageModal}
                    className="text-cyan-400 hover:underline flex items-center gap-1 font-medium cursor-pointer"
                  >
                    <BarChart3 className="w-3 h-3" /> Usage Log ({creditHistoryCount})
                  </button>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r ${creditMetrics.barGradient} transition-all duration-500`}
                    style={{ width: `${creditMetrics.pctLeft}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400">
                  <span>{formatCredits(aiCredits)} / {formatCredits(creditMetrics.safeBudget)} left</span>
                  <span>Used: {creditMetrics.used.toLocaleString()} ({creditMetrics.pctLeft.toFixed(0)}%)</span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={onExportVault}
                  className="flex-1 py-1 px-2 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3 text-cyan-400" /> Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 py-1 px-2 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3 text-violet-400" /> Import JSON
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onImportVaultFile(f);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>

            {/* Sub-Tabs */}
            <div className="grid grid-cols-3 gap-1 bg-[#0D1117] p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                onClick={() => setSubView("onchain")}
                className={`py-1 rounded-lg text-[10.5px] font-semibold cursor-pointer transition ${
                  subView === "onchain" ? "bg-violet-500/20 text-violet-200 border border-violet-500/35" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                On-Chain
              </button>
              <button
                type="button"
                onClick={() => setSubView("timeline")}
                className={`py-1 rounded-lg text-[10.5px] font-semibold cursor-pointer transition ${
                  subView === "timeline" ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/35" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Tx Log ({activities.length})
              </button>
              <button
                type="button"
                onClick={() => setSubView("chats")}
                className={`py-1 rounded-lg text-[10.5px] font-semibold cursor-pointer transition ${
                  subView === "chats" ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/35" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                AI Chats ({chatSessions.length})
              </button>
            </div>

            {/* ON-CHAIN TOKENS & AUDITS */}
            {subView === "onchain" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
                    <Coins className="w-3.5 h-3.5" /> Live Onyx-1 Tokens
                  </div>
                  {!portfolio?.tokens.length ? (
                    <div className="p-2.5 rounded-lg bg-[#0D1117] border border-slate-800 text-[11px] text-slate-400">
                      {portfolioLoading
                        ? "Scanning Onyx-1 RealmForge & GRC20Factory realms…"
                        : "No tokens found yet for this address. Launch one in Token Studio!"}
                    </div>
                  ) : (
                    portfolio.tokens.map((tok, idx) => (
                      <div
                        key={`${tok.sourceRealm}-${tok.symbol}-${idx}`}
                        className="p-2.5 rounded-xl bg-[#0D1117] border border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white truncate">
                            {tok.name}{" "}
                            <span className="text-amber-300 font-mono text-[10.5px]">${tok.symbol}</span>
                          </span>
                          <span className="font-mono text-[11px] font-bold text-emerald-300 shrink-0">
                            {formatTokenUnits(tok.balanceRaw, tok.decimals)} {tok.symbol}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                          <span>Supply: {formatTokenUnits(tok.supplyRaw, tok.decimals)}</span>
                          <span>Dec: {tok.decimals}</span>
                        </div>
                        <div className="flex items-center justify-between pt-0.5">
                          <button
                            type="button"
                            onClick={() => onInspectRealm(tok.sourceRealm)}
                            className="text-[10px] text-sky-400 hover:underline font-mono truncate max-w-[205px] cursor-pointer text-left"
                          >
                            {tok.sourceRealm.replace(/^gno\.land\//, "")}
                          </button>
                          <a
                            href={getGnowebUrl(
                              tok.sourceRealm.includes("grc20factory")
                                ? `${tok.sourceRealm}:${tok.symbol}`
                                : tok.sourceRealm,
                              activeNetwork
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[10px] text-cyan-400 hover:underline flex items-center gap-0.5 shrink-0"
                          >
                            Gnoweb <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" /> Stamped Audit Certificates
                  </div>
                  {!portfolio?.audits.length ? (
                    <div className="p-2.5 rounded-lg bg-[#0D1117] border border-slate-800 text-[11px] text-slate-400">
                      No on-chain audit certificates stamped by this wallet yet.
                    </div>
                  ) : (
                    portfolio.audits.map((aud, idx) => (
                      <div
                        key={`${aud.sourceRealm}-${aud.id}-${idx}`}
                        className="p-2.5 rounded-xl bg-[#0D1117] border border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10.5px] font-bold text-cyan-300 truncate">
                            {aud.targetRealm.split("/").slice(-1)[0]}
                            {aud.revision ? ` · rev #${aud.revision}` : ""}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px] shrink-0">
                            {aud.score}/100 · {aud.badge}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          Src: {aud.auditHash}
                        </div>
                        {aud.reportHash && aud.reportHash !== aud.auditHash && (
                          <div className="text-[9.5px] font-mono text-emerald-300/80 truncate">
                            Rpt: {aud.reportHash}
                          </div>
                        )}
                        {(aud.engine || aud.attestation) && (
                          <div className="text-[9.5px] font-mono text-slate-500 truncate">
                            {aud.attestation || "WALLET_SELF_ATTESTED"} · {aud.engine || "realmforge"}
                          </div>
                        )}
                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                          <span>{formatTs(aud.timestamp)}</span>
                          <a
                            href={`${getGnowebUrl(aud.sourceRealm, activeNetwork)}:audit/${aud.targetRealm}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-cyan-400 hover:underline flex items-center gap-0.5"
                          >
                            Certificate <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* WALLET TRANSACTION & DEPLOY TIMELINE */}
            {subView === "timeline" && (
              <div className="space-y-2">
                {activities.length > 0 && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={onClearActivities}
                      className="text-[10px] text-slate-500 hover:text-rose-400 flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Clear Local Timeline
                    </button>
                  </div>
                )}
                {activities.length === 0 ? (
                  <div className="p-3 rounded-xl bg-[#0D1117] border border-slate-800 text-[11px] text-slate-400">
                    Deploys, token mints, faucet claims, and audit stamps signed by this wallet will automatically log here.
                  </div>
                ) : (
                  activities.map((act) => (
                    <div
                      key={act.id}
                      className="p-2.5 rounded-xl bg-[#0D1117] border border-slate-800 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold uppercase ${KIND_BADGE[act.kind]}`}
                        >
                          {act.kind}
                        </span>
                        <span className="text-[10px] text-slate-500">{formatTs(act.timestamp)}</span>
                      </div>
                      <div className="font-semibold text-white text-[11.5px]">{act.title}</div>
                      <p className="text-[10.5px] text-slate-400 break-words">{act.subtitle}</p>
                      <div className="flex items-center justify-between pt-0.5">
                        {act.realmPath ? (
                          <button
                            type="button"
                            onClick={() => onInspectRealm(act.realmPath!)}
                            className="text-[10px] text-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Rocket className="w-2.5 h-2.5" /> Inspect Realm
                          </button>
                        ) : (
                          <span />
                        )}
                        {act.txHash && (
                          <a
                            href={getGnoscanTxUrl(act.txHash, activeNetwork)}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[10px] text-cyan-400 hover:underline flex items-center gap-0.5"
                          >
                            GnoScan <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* SAVED REALMAI CHAT SESSIONS */}
            {subView === "chats" && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={onOpenAiChat}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" /> Open RealmAI Panel
                  </button>
                  {chatSessions.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearAiChats}
                      className="text-[10px] text-slate-500 hover:text-rose-400 flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Clear All
                    </button>
                  )}
                </div>

                {chatSessions.length === 0 ? (
                  <div className="p-3 rounded-xl bg-[#0D1117] border border-slate-800 text-[11px] text-slate-400">
                    No RealmAI conversations saved for this wallet yet. Every chat thread auto-saves per wallet address!
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {chatSessions
                      .slice()
                      .sort((a, b) => b.updatedAt - a.updatedAt)
                      .map((session) => (
                        <div
                          key={session.id}
                          onClick={() => onSelectAiChat(session.id)}
                          className="group p-2.5 rounded-xl bg-[#0D1117] hover:bg-slate-800/80 border border-slate-800 space-y-1 cursor-pointer transition"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-[10px] font-bold text-cyan-400 uppercase min-w-0">
                              <MessageSquare className="w-3 h-3 shrink-0" />
                              <span className="truncate">{session.fileName || "Chat Thread"}</span>
                              <span className="text-slate-500 font-mono lowercase">
                                · {session.messages.length} msgs
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteAiChat(session.id);
                              }}
                              title="Delete chat thread"
                              className="p-0.5 rounded text-slate-500 hover:text-rose-400 opacity-70 group-hover:opacity-100 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="text-[11px] font-medium text-slate-200 line-clamp-2">
                            {session.title}
                          </div>
                          <div className="text-[9.5px] font-mono text-slate-500">
                            {formatTs(session.updatedAt)}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
