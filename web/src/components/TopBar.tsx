"use client";

import React from "react";
import Image from "next/image";
import {
  Sparkles,
  Copy,
  Check,
  RefreshCw,
  LogOut,
  PanelLeft,
  PanelBottom,
  PanelRight,
  ExternalLink,
  Coins,
  Code2,
  Rocket,
  Zap,
  Compass,
} from "lucide-react";
import { PLAN_TIERS, formatCredits, type PlanTierId } from "@/lib/wallet-vault";
import type { GnoNetworkId } from "@/lib/gno-rpc";

export type RailTab = "files" | "token" | "explore" | "audit" | "optimize" | "deploy" | "history";

function GnotLogoSvg({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#0D1726" stroke="#10B981" strokeWidth="1.5" />
      <path
        d="M12 4.5L7 12.5H17L12 4.5Z"
        fill="#E2E8F0"
      />
      <circle cx="12" cy="15.7" r="3.1" fill="#10B981" />
    </svg>
  );
}

function AdenaLogoSvg({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#0057FF" />
      <path
        d="M12 6.8L6.8 16.5H9.9L12 12.4L14.1 16.5H17.2L12 6.8Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

interface TopBarProps {
  chainNetwork: string;
  activeNetwork?: GnoNetworkId;
  onSwitchNetwork?: (net: GnoNetworkId) => void;
  blockHeight: string;
  walletAddress: string | null;
  walletGnot: string;
  walletLoading: boolean;
  planTier: PlanTierId;
  aiCredits: number;
  onOpenLoginModal: () => void;
  onOpenPlanModal: () => void;
  onDisconnectWallet: () => void;
  onRefreshWallet: () => void;
  activeTab: RailTab;
  onSelectTab: (tab: RailTab) => void;
  showLeft: boolean;
  onToggleLeft: () => void;
  showBottom: boolean;
  onToggleBottom: () => void;
  showRight: boolean;
  onToggleRight: () => void;
  onTriggerStaticCheck: () => void;
  onStartTour: () => void;
  tourActive?: boolean;
}

export default function TopBar({
  chainNetwork,
  activeNetwork = "onyx-1",
  onSwitchNetwork,
  blockHeight,
  walletAddress,
  walletGnot,
  walletLoading,
  planTier,
  aiCredits,
  onOpenLoginModal,
  onOpenPlanModal,
  onDisconnectWallet,
  onRefreshWallet,
  activeTab,
  onSelectTab,
  showLeft,
  onToggleLeft,
  showBottom,
  onToggleBottom,
  showRight,
  onToggleRight,
  onTriggerStaticCheck,
  onStartTour,
  tourActive,
}: TopBarProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = () => {
    if (!walletAddress) return;
    navigator.clipboard.writeText(walletAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <header className="h-12 bg-[#0E131F]/95 backdrop-blur-md border-b border-slate-800/90 shadow-[0_1px_0_rgba(34,211,238,0.08)] px-3 flex items-center justify-between gap-3 shrink-0 select-none">
      {/* Brand + Live Onyx Telemetry Pill */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2.5">
          <div className="relative w-8 h-8 rounded-xl overflow-hidden border border-cyan-400/40 shadow-[0_0_16px_rgba(34,211,238,0.24)] shrink-0 bg-[#0B101D]">
            <Image
              src="/realmforge-logo.png"
              alt="RealmForge AI"
              width={32}
              height={32}
              className="w-full h-full object-cover"
              priority
            />
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-[15px] tracking-tight bg-gradient-to-r from-white via-cyan-100 to-cyan-300 bg-clip-text text-transparent">
                RealmForge
              </span>
              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/35">
                AI IDE
              </span>
            </div>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-1.5 bg-[#0B0F17] p-0.5 rounded-full border border-slate-800 text-[11px] font-medium">
          {(["onyx-1", "gnoland-1"] as GnoNetworkId[]).map((net) => {
            const active = activeNetwork === net;
            return (
              <button
                key={net}
                type="button"
                onClick={() => onSwitchNetwork?.(net)}
                title={
                  net === "gnoland-1"
                    ? "Switch to Gno.land Mainnet (gnoland-1 · rpc.gno.land)"
                    : "Switch to Onyx-1 Testnet (onyx-1)"
                }
                className={`px-2 py-0.5 rounded-full flex items-center gap-1 transition cursor-pointer ${
                  active
                    ? net === "gnoland-1"
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold"
                      : "bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 font-bold"
                    : "text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                {active && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                      net === "gnoland-1" ? "bg-emerald-400" : "bg-cyan-400"
                    }`}
                  />
                )}
                <span>{net === "gnoland-1" ? "gnoland-1" : chainNetwork || "onyx-1"}</span>
              </button>
            );
          })}
          {blockHeight && blockHeight !== "0" && (
            <span className="text-slate-400 font-mono pr-2 pl-0.5">
              #{Number(blockHeight).toLocaleString()}
            </span>
          )}
        </div>
      </div>

      {/* Center Quick Mode Switcher & Layout Toggles (Remix style) */}
      <div className="flex items-center gap-2">
        <div
          data-tour-id="topbar-modes"
          className="hidden lg:flex items-center bg-[#0B0F17] p-0.5 rounded-lg border border-slate-800"
        >
          <button
            onClick={() => onSelectTab("files")}
            className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === "files" || activeTab === "explore"
                ? "bg-slate-800 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Code2 className="w-3.5 h-3.5 text-cyan-400" />
            Code IDE
          </button>
          <button
            onClick={() => onSelectTab("token")}
            className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === "token"
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Coins className="w-3.5 h-3.5 text-amber-400" />
            Token Studio
          </button>
          <button
            onClick={() => onSelectTab("deploy")}
            className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === "deploy"
                ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Rocket className="w-3.5 h-3.5 text-indigo-400" />
            Deploy & Run
          </button>
        </div>

        <button
          data-tour-id="topbar-check"
          onClick={onTriggerStaticCheck}
          className="px-2.5 py-1 rounded-md bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-300 border border-cyan-500/40 text-xs font-semibold transition cursor-pointer"
          title="Run Browser Static Determinism & Security Check + SHA-256 Digest (Real 'gno test' compiler runs in GitHub CI)"
        >
          ✓ Static Check
        </button>

        <button
          type="button"
          onClick={onStartTour}
          title="Launch Full 14-Step System Tour for Judges & Builders"
          className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
            tourActive
              ? "bg-violet-500/30 text-violet-100 border-violet-400 shadow-md shadow-violet-500/25"
              : "bg-gradient-to-r from-violet-600/25 to-cyan-500/20 hover:brightness-125 text-violet-200 border-violet-400/40"
          }`}
        >
          <Compass className="w-3.5 h-3.5 text-cyan-300" />
          <span className="hidden sm:inline">Judge Tour</span>
        </button>

        {/* Layout Panel Toggles */}
        <div className="flex items-center gap-1 bg-[#0B0F17] p-0.5 rounded-lg border border-slate-800">
          <button
            onClick={onToggleLeft}
            title="Toggle Left Drawer"
            className={`p-1.5 rounded transition ${
              showLeft ? "bg-slate-800 text-cyan-300" : "text-slate-500 hover:text-slate-300"
            }`}
          >
            <PanelLeft className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onToggleBottom}
            title="Toggle Bottom Terminal"
            className={`p-1.5 rounded transition ${
              showBottom ? "bg-slate-800 text-cyan-300" : "text-slate-500 hover:text-slate-300"
            }`}
          >
            <PanelBottom className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onToggleRight}
            title="Toggle RealmAI Assistant"
            className={`p-1.5 rounded transition ${
              showRight ? "bg-slate-800 text-emerald-300" : "text-slate-500 hover:text-slate-300"
            }`}
          >
            <PanelRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Right Side: Faucet + Adena Wallet + AI Assistant reopen */}
      <div data-tour-id="topbar-wallet" className="flex items-center gap-1.5 shrink-0">
        {activeNetwork === "onyx-1" && (
          <a
            href="https://onyx.testnets.gno.land/faucet"
            target="_blank"
            rel="noreferrer"
            className="hidden xl:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-300 text-[11px] font-medium border border-slate-700/80 transition"
          >
            Free GNOT <ExternalLink className="w-3 h-3" />
          </a>
        )}

        <button
          type="button"
          onClick={onOpenPlanModal}
          title="Account / Plan & RealmAI Credits"
          className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
            planTier === "free"
              ? "bg-slate-800/90 hover:bg-slate-700 text-amber-200 border-amber-500/30"
              : "bg-gradient-to-r from-indigo-500/25 via-violet-500/25 to-cyan-500/25 hover:brightness-110 text-cyan-200 border-cyan-400/45 shadow-sm shadow-cyan-500/15"
          }`}
        >
          <Zap className="w-3 h-3 text-amber-300 shrink-0" />
          <span>{formatCredits(aiCredits)}</span>
          <span className="px-1 py-0.2 rounded bg-black/30 text-[9.5px] tracking-wider uppercase text-cyan-300">
            {PLAN_TIERS[planTier].badge}
          </span>
        </button>

        {!walletAddress ? (
          <button
            onClick={onOpenLoginModal}
            disabled={walletLoading}
            className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#0057FF] via-indigo-600 to-cyan-500 hover:brightness-110 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-blue-500/25 border border-blue-400/30 transition cursor-pointer disabled:opacity-60"
          >
            <AdenaLogoSvg className="w-4 h-4 shrink-0" />
            <span>{walletLoading ? "Connecting…" : "Connect Adena"}</span>
          </button>
        ) : (
          <div className="flex items-center gap-1.5 bg-[#0B0F17] border border-emerald-500/40 rounded-lg px-2 py-1 shadow-sm shadow-emerald-500/10">
            <GnotLogoSvg className="w-4 h-4 shrink-0" />
            <span className="text-xs font-extrabold text-emerald-300 whitespace-nowrap">
              {walletGnot} <span className="text-[10px] font-bold text-emerald-400/90">GNOT</span>
            </span>
            <span className="text-slate-700">|</span>
            <span className="text-[11px] font-mono text-slate-300 whitespace-nowrap">
              {walletAddress.slice(0, 6)}…{walletAddress.slice(-4)}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              title="Copy Wallet Address"
              className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={onRefreshWallet}
              title="Refresh GNOT Balance"
              className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-cyan-300 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${walletLoading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onDisconnectWallet}
              title="Logout / Disconnect Wallet"
              className="p-0.5 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
            </button>
          </div>
        )}

        {!showRight && (
          <button
            onClick={onToggleRight}
            className="px-2 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            RealmAI
          </button>
        )}
      </div>
    </header>
  );
}
