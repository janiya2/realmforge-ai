"use client";

import React from "react";
import { Files, Coins, SearchCode, ShieldCheck, Gauge, Rocket, History, Sparkles } from "lucide-react";
import type { RailTab } from "./TopBar";

interface ActivityRailProps {
  activeTab: RailTab;
  showLeft: boolean;
  onSelectTab: (tab: RailTab) => void;
  onToggleAi: () => void;
  showRight: boolean;
  vaultBadgeCount?: number;
}

const ITEMS: { id: RailTab; label: string; icon: React.ComponentType<{ className?: string }>; accent: string }[] = [
  { id: "files", label: "Files", icon: Files, accent: "text-cyan-400" },
  { id: "token", label: "Tokens", icon: Coins, accent: "text-amber-400" },
  { id: "explore", label: "Explore", icon: SearchCode, accent: "text-sky-400" },
  { id: "audit", label: "Audit", icon: ShieldCheck, accent: "text-emerald-400" },
  { id: "optimize", label: "Optimize", icon: Gauge, accent: "text-teal-400" },
  { id: "deploy", label: "Deploy", icon: Rocket, accent: "text-indigo-400" },
  { id: "history", label: "Vault", icon: History, accent: "text-violet-400" },
];

export default function ActivityRail({
  activeTab,
  showLeft,
  onSelectTab,
  onToggleAi,
  showRight,
  vaultBadgeCount = 0,
}: ActivityRailProps) {
  return (
    <aside className="w-14 bg-[#111622] border-r border-slate-800/90 flex flex-col items-center justify-between py-3 shrink-0 select-none">
      <div className="flex flex-col items-center gap-2 w-full">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = showLeft && activeTab === item.id;
          return (
            <button
              key={item.id}
              data-tour-id={`rail-${item.id}`}
              onClick={() => onSelectTab(item.id)}
              title={item.label}
              className={`relative w-11 py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                isActive
                  ? "bg-slate-800/95 text-white shadow-inner ring-1 ring-white/10"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/40"
              }`}
            >
              {isActive && (
                <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r bg-gradient-to-b from-cyan-400 to-indigo-400" />
              )}
              {item.id === "history" && vaultBadgeCount > 0 && (
                <span
                  title={`${vaultBadgeCount} live on-chain token(s) in Wallet Vault`}
                  className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-violet-500 text-white text-[9px] font-bold flex items-center justify-center shadow"
                >
                  {vaultBadgeCount > 99 ? "99+" : vaultBadgeCount}
                </span>
              )}
              <Icon className={`w-4 h-4 ${isActive ? item.accent : ""}`} />
              <span className="text-[9.5px] font-medium tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-2">
        <button
          data-tour-id="rail-ai"
          onClick={onToggleAi}
          title="Toggle RealmAI Copilot"
          className={`w-11 py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
            showRight
              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 shadow-[0_0_14px_rgba(16,185,129,0.2)]"
              : "text-slate-400 hover:text-emerald-300 hover:bg-slate-800/50"
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span className="text-[9.5px] font-medium">RealmAI</span>
        </button>
      </div>
    </aside>
  );
}
