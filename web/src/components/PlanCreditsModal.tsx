"use client";

import React from "react";
import {
  X,
  Sparkles,
  Check,
  Zap,
  Gift,
  LogIn,
  Loader2,
  ShieldCheck,
  BarChart3,
  Trash2,
  Wallet,
  ExternalLink,
  PartyPopper,
  CheckCircle2,
  Rocket,
  ArrowUpRight,
  ArrowDownRight,
  AlertTriangle,
} from "lucide-react";
import { fetchGnoBalance } from "@/lib/gno-rpc";
import {
  AI_CREDIT_COSTS,
  REALMFORGE_TREASURY_ADDRESS,
  PLAN_TIERS,
  formatCredits,
  getCreditProgressMetrics,
  type CreditActionKind,
  type CreditUsageEntry,
  type PlanTierId,
} from "@/lib/wallet-vault";

export interface PlanUpgradeReceipt {
  tierId: PlanTierId;
  tierName: string;
  creditsAdded: number;
  newBalance: number;
  newBudget: number;
  gnotPaid: number;
  txHash?: string;
  isHackathonPass?: boolean;
}

interface PlanCreditsModalProps {
  open: boolean;
  walletAddress: string | null;
  currentTier: PlanTierId;
  aiCredits: number;
  creditBudget: number;
  creditHistory: CreditUsageEntry[];
  upgrading: boolean;
  checkoutError?: string | null;
  checkoutStep?: string | null;
  initialView?: "plans" | "usage";
  upgradeReceipt: PlanUpgradeReceipt | null;
  onDismissReceipt: () => void;
  onDismissError?: () => void;
  onClose: () => void;
  onOpenLogin: () => void;
  onSwitchTier: (tierId: PlanTierId) => void;
  onUpgradeOnChain: (tierId: PlanTierId) => Promise<void>;
  onClaimFreeBoost: (tierId: PlanTierId) => void;
  onClearCreditHistory: () => void;
}

const PAID_ORDER: Array<"lite" | "starter" | "pro"> = ["lite", "starter", "pro"];

const TIER_RANK: Record<PlanTierId, number> = {
  free: 0,
  lite: 1,
  starter: 2,
  pro: 3,
};

type TierRelation = "current" | "upgrade" | "downgrade";

function getTierRelation(target: PlanTierId, current: PlanTierId): TierRelation {
  if (target === current) return "current";
  return TIER_RANK[target] > TIER_RANK[current] ? "upgrade" : "downgrade";
}

const RELATION_META: Record<
  TierRelation,
  { badge: string; badgeStyle: string; pillStyle: string }
> = {
  current: {
    badge: "✓ CURRENT",
    badgeStyle: "bg-emerald-500/20 text-emerald-300 border border-emerald-400/45",
    pillStyle: "bg-emerald-500/15 text-emerald-300 border border-emerald-400/40",
  },
  upgrade: {
    badge: "↑ UPGRADE",
    badgeStyle: "bg-sky-500/20 text-sky-300 border border-sky-400/45",
    pillStyle: "bg-sky-500/15 text-sky-300 border border-sky-400/35",
  },
  downgrade: {
    badge: "↓ DOWNGRADE",
    badgeStyle: "bg-amber-500/15 text-amber-300 border border-amber-400/40",
    pillStyle: "bg-amber-500/15 text-amber-300 border border-amber-400/35",
  },
};

const INCLUDED_FEATURES = [
  "Agentic RealmAI Smart Contract Builder & Reviewer",
  "AI Security Auditor & Determinism Checker",
  "Automated _test.gno Unit Test Suite Generator",
  "Immutable SHA-256 Audit Certificates (PublishAudit)",
  "1-Click Custom GRC20 Factory & Standalone Deploys",
  "Per-Wallet Vault, AI Chat Memory & JSON Export",
];

const ACTION_BADGES: Record<CreditActionKind, { label: string; style: string }> = {
  chat: { label: "AI CHAT", style: "bg-cyan-500/20 text-cyan-300 border-cyan-500/35" },
  audit: { label: "AI AUDIT", style: "bg-emerald-500/20 text-emerald-300 border-emerald-500/35" },
  optimize: { label: "OPTIMIZER", style: "bg-teal-500/20 text-teal-300 border-teal-500/35" },
  generate_tests: { label: "TEST GEN", style: "bg-indigo-500/20 text-indigo-300 border-indigo-500/35" },
  explain: { label: "EXPLAIN", style: "bg-sky-500/20 text-sky-300 border-sky-500/35" },
  token_launch: { label: "TOKEN STUDIO", style: "bg-amber-500/20 text-amber-300 border-amber-500/35" },
  deploy: { label: "DEPLOY", style: "bg-violet-500/20 text-violet-300 border-violet-500/35" },
  boost: { label: "BOOST", style: "bg-lime-500/20 text-lime-300 border-lime-500/35" },
};

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function PlanCreditsModal({
  open,
  walletAddress,
  currentTier,
  aiCredits,
  creditBudget,
  creditHistory,
  upgrading,
  checkoutError,
  checkoutStep,
  initialView = "plans",
  upgradeReceipt,
  onDismissReceipt,
  onDismissError,
  onClose,
  onOpenLogin,
  onSwitchTier,
  onUpgradeOnChain,
  onClaimFreeBoost,
  onClearCreditHistory,
}: PlanCreditsModalProps) {
  const [selectedTier, setSelectedTier] = React.useState<"lite" | "starter" | "pro">("pro");
  const [modalView, setModalView] = React.useState<"plans" | "usage">(initialView);
  const [treasuryGnot, setTreasuryGnot] = React.useState<string | null>(null);
  const [switchNotice, setSwitchNotice] = React.useState<string | null>(null);
  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSelectedTier(currentTier === "free" ? "pro" : currentTier);
      setModalView(initialView);
      setSwitchNotice(null);
    }
    wasOpenRef.current = open;
    if (open) {
      fetchGnoBalance(REALMFORGE_TREASURY_ADDRESS)
        .then((res) => setTreasuryGnot(res.gnotFormatted))
        .catch(() => {});
    }
  }, [open, initialView, aiCredits, upgradeReceipt, currentTier]);

  if (!open) return null;

  const activePaid = PLAN_TIERS[selectedTier];
  const freeRelation = getTierRelation("free", currentTier);
  const selectedRelation = getTierRelation(activePaid.id, currentTier);

  const handleDowngradeTo = (targetTier: PlanTierId) => {
    if (targetTier === currentTier) return;
    const prevName = PLAN_TIERS[currentTier].name;
    const nextName = PLAN_TIERS[targetTier].name;
    onSwitchTier(targetTier);
    setSwitchNotice(
      `Plan downgraded from ${prevName} to ${nextName}. Your remaining ${aiCredits.toLocaleString()} credits are safely preserved in your Vault.`
    );
  };
  const { safeBudget, used, pctLeft, barGradient } = getCreditProgressMetrics(aiCredits, creditBudget);
  const pctUsed = Math.max(0, 100 - pctLeft);

  const usageByKind = (
    ["chat", "audit", "generate_tests", "explain", "token_launch", "deploy"] as const
  ).map((kind) => {
    const matching = creditHistory.filter((e) => e.action === kind && e.delta < 0);
    const spent = matching.reduce((acc, e) => acc + Math.abs(e.delta), 0);
    const labels: Record<typeof kind, string> = {
      chat: "AI Chats",
      audit: "Security Audits",
      generate_tests: "Unit Test Gens",
      explain: "Explanations",
      token_launch: "Token Studio",
      deploy: "Contract Deploys",
    };
    return {
      kind,
      label: labels[kind],
      count: matching.length,
      spent,
      cost: AI_CREDIT_COSTS[kind],
    };
  });

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[940px] rounded-2xl bg-[#131926] border border-slate-700/80 shadow-2xl shadow-indigo-500/10 overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Window Breadcrumb Header + View Toggle */}
        <div className="h-11 px-4 bg-[#192030] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-300 font-medium">
            <span className="w-2 h-2 rounded-full bg-sky-400" />
            <span>Account</span>
            <span className="text-slate-600">/</span>
            <span className="text-white font-semibold">Plan & Credits</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-[#0F1422] p-0.5 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  onDismissReceipt();
                  setModalView("plans");
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition ${
                  !upgradeReceipt && modalView === "plans"
                    ? "bg-sky-500/20 text-sky-200 border border-sky-400/35"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Zap className="w-3 h-3 text-amber-300" /> Plans & Boost
              </button>
              <button
                type="button"
                onClick={() => {
                  onDismissReceipt();
                  setModalView("usage");
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition ${
                  !upgradeReceipt && modalView === "usage"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/35"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <BarChart3 className="w-3 h-3 text-emerald-400" />
                Usage & Leftover ({creditHistory.length})
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close Plan & Credits"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Welcome / Wallet Strip */}
        <div className="px-5 py-2.5 bg-[#111726] border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-200">
            <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
            <span>
              RealmAI & Studio Credits power <strong className="text-white">Token Studio Launches, Contract Deploys, AI Builds, Audits & Tests</strong>. Explorer, Faucet & Static Checks are always free!
            </span>
          </div>
          {walletAddress ? (
            <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#1A2235] border border-slate-700 text-[11px]">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span className="font-mono text-slate-300">
                {walletAddress.slice(0, 6)}…{walletAddress.slice(-4)}
              </span>
              <span className="text-slate-600">|</span>
              <span className="font-bold text-cyan-300">{PLAN_TIERS[currentTier].badge}</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenLogin}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 text-sky-400" /> Connect Adena Wallet
            </button>
          )}
        </div>

        {/* Always-Visible Live Credit Progress Meter */}
        <div className="px-5 py-3 bg-[#0F1524] border-b border-slate-800/80 space-y-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-300 shrink-0" />
              <span className="font-bold text-white">Remaining RealmAI Credits:</span>
              <span className="font-mono font-extrabold text-cyan-300">
                {aiCredits.toLocaleString()}
              </span>
              <span className="text-slate-400 font-mono text-[11px]">
                / {safeBudget.toLocaleString()} ({pctLeft.toFixed(1)}% left)
              </span>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              Used: <strong className="text-slate-200">{used.toLocaleString()}</strong> ({pctUsed.toFixed(1)}%)
            </span>
          </div>

          <div className="h-2.5 w-full rounded-full bg-slate-800/90 overflow-hidden border border-slate-700/60">
            <div
              className={`h-full rounded-full bg-gradient-to-r ${barGradient} transition-all duration-500`}
              style={{ width: `${pctLeft}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px] font-mono">
            <span className="px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/25">
              AI Chat/Build: -{AI_CREDIT_COSTS.chat}
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
              AI Security Audit: -{AI_CREDIT_COSTS.audit}
            </span>
            <span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/25">
              _test.gno Suite: -{AI_CREDIT_COSTS.generate_tests}
            </span>
            <span className="px-2 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/25">
              Explain Contract: -{AI_CREDIT_COSTS.explain}
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/25">
              Token Studio: -{AI_CREDIT_COSTS.token_launch}
            </span>
            <span className="px-2 py-0.5 rounded bg-violet-500/10 text-violet-300 border border-violet-500/25">
              Realm Deploy: -{AI_CREDIT_COSTS.deploy}
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
              Static Audit · Explorer · Faucet: FREE
            </span>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {upgradeReceipt ? (
            <div className="rounded-2xl border border-emerald-400/40 bg-gradient-to-br from-[#102925] via-[#131C30] to-[#111E36] p-6 sm:p-8 text-center space-y-6 relative overflow-hidden shadow-xl shadow-emerald-500/10">
              <div className="relative mx-auto w-20 h-20 rounded-2xl bg-emerald-500/15 border border-emerald-400/50 flex items-center justify-center shadow-lg shadow-emerald-500/25">
                <PartyPopper className="w-9 h-9 text-emerald-300 animate-bounce" />
                <span className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-cyan-500 text-slate-950 flex items-center justify-center shadow">
                  <CheckCircle2 className="w-4 h-4" />
                </span>
              </div>

              <div className="space-y-2 max-w-xl mx-auto">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                  <Sparkles className="w-3.5 h-3.5" />
                  {upgradeReceipt.isHackathonPass
                    ? "Instant Testnet Pass Activated"
                    : "On-Chain Payment Confirmed"}
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                  Congratulations! {upgradeReceipt.tierName} Pass Unlocked!
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {upgradeReceipt.isHackathonPass
                    ? `Your ${upgradeReceipt.tierName} Hackathon Pass is active! +${upgradeReceipt.creditsAdded.toLocaleString()} RealmAI credits are loaded directly into your Wallet Vault.`
                    : `Your transfer of ${upgradeReceipt.gnotPaid} GNOT to Platform Owner Treasury (${REALMFORGE_TREASURY_ADDRESS.slice(0, 8)}…${REALMFORGE_TREASURY_ADDRESS.slice(-5)}) settled on Onyx-1 and unlocked +${upgradeReceipt.creditsAdded.toLocaleString()} RealmAI credits.`}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left max-w-2xl mx-auto">
                <div className="rounded-xl bg-[#0F1626]/90 border border-slate-700/70 p-4 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Active Package
                  </div>
                  <div className="text-lg font-extrabold text-white">
                    {upgradeReceipt.tierName} Pass
                  </div>
                  <div className="text-[11px] font-mono text-sky-300">
                    {upgradeReceipt.isHackathonPass
                      ? "0 GNOT · Testnet Pass"
                      : `${upgradeReceipt.gnotPaid} GNOT → Owner Treasury`}
                  </div>
                </div>

                <div className="rounded-xl bg-[#0F1626]/90 border border-emerald-500/30 p-4 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Credits Boosted
                  </div>
                  <div className="text-lg font-extrabold font-mono text-emerald-300">
                    +{upgradeReceipt.creditsAdded.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-emerald-400/90">
                    Added to Wallet Vault
                  </div>
                </div>

                <div className="rounded-xl bg-[#0F1626]/90 border border-cyan-500/30 p-4 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    New Credit Balance
                  </div>
                  <div className="text-lg font-extrabold font-mono text-cyan-300">
                    {upgradeReceipt.newBalance.toLocaleString()}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    of {upgradeReceipt.newBudget.toLocaleString()} total budget
                  </div>
                </div>
              </div>

              {upgradeReceipt.txHash && (
                <div className="max-w-2xl mx-auto rounded-xl bg-[#0C1220] border border-emerald-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-left">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      Verified Onyx-1 Receipt · Treasury Balance:{" "}
                      <span className="font-mono text-cyan-200">{treasuryGnot || "Confirmed"}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate max-w-[420px]">
                      TxHash: {upgradeReceipt.txHash}
                    </div>
                  </div>
                  <a
                    href={`https://gnoscan.io/transactions/details?chainId=onyx-1&txhash=${encodeURIComponent(upgradeReceipt.txHash)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-xs font-semibold text-emerald-200 flex items-center gap-1.5 shrink-0"
                  >
                    View TX on GnoScan <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 via-sky-400 to-emerald-400 hover:brightness-105 text-slate-950 font-bold text-sm flex items-center gap-2 shadow-lg shadow-cyan-500/20 cursor-pointer"
                >
                  <Rocket className="w-4 h-4" /> Start Building in IDE
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDismissReceipt();
                    setModalView("usage");
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[#1A2338] hover:bg-[#232F4A] border border-slate-700 text-slate-200 font-semibold text-sm flex items-center gap-2 cursor-pointer"
                >
                  <BarChart3 className="w-4 h-4 text-emerald-400" /> View Usage & Leftover
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDismissReceipt();
                    setModalView("plans");
                  }}
                  className="px-4 py-2.5 rounded-xl bg-transparent hover:bg-slate-800/70 border border-slate-700/80 text-slate-400 hover:text-slate-200 font-semibold text-sm cursor-pointer"
                >
                  Back to Plans
                </button>
              </div>
            </div>
          ) : modalView === "plans" ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-white">Choose your RealmAI Plan & Credits</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Your active plan is highlighted in green. Select any higher tier to <strong className="text-sky-300">Upgrade</strong> or lower tier to <strong className="text-amber-300">Downgrade</strong>.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-bold text-emerald-300 shrink-0">
                  Current Plan: {PLAN_TIERS[currentTier].name}
                </span>
              </div>

              {switchNotice && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-200">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>{switchNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSwitchNotice(null)}
                    className="text-amber-300 hover:text-white p-0.5 cursor-pointer"
                    aria-label="Dismiss notice"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                {/* FREE $0 FOREVER CARD */}
                <div
                  className={`lg:col-span-4 rounded-2xl p-5 flex flex-col justify-between gap-5 border transition ${
                    currentTier === "free"
                      ? "bg-[#122625] border-emerald-400/60 ring-1 ring-emerald-400/30 shadow-lg shadow-emerald-500/10"
                      : "bg-[#161D2E] border-slate-700/75"
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        FREE
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide ${RELATION_META[freeRelation].badgeStyle}`}
                      >
                        {RELATION_META[freeRelation].badge}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-extrabold text-white">$0</span>
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        FOREVER
                      </span>
                    </div>

                    <div className="space-y-2.5 pt-1 text-xs text-slate-200">
                      <div className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>10K Starting RealmAI Credits</span>
                      </div>
                      <div className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>Gno.land Onyx-1 IDE & Token Studio</span>
                      </div>
                      <div className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>Static Security Checker & Explorer</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={currentTier === "free"}
                    onClick={() => handleDowngradeTo("free")}
                    className={`w-full py-2 px-3 rounded-xl text-xs font-semibold border transition flex items-center justify-center gap-1.5 ${
                      currentTier === "free"
                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40 cursor-default"
                        : "bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 border-amber-400/35 cursor-pointer"
                    }`}
                  >
                    {currentTier === "free" ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                        <span>Current Active Plan</span>
                      </>
                    ) : (
                      <>
                        <ArrowDownRight className="w-3.5 h-3.5 text-amber-300" />
                        <span>Downgrade to Free</span>
                      </>
                    )}
                  </button>
                </div>

                {/* TESTNET ON-CHAIN PASSES */}
                <div className="lg:col-span-8 rounded-2xl bg-[#161D2E] border border-slate-700/75 p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-white">Onyx-1 Testnet Passes</div>
                        <div className="text-[11px] text-slate-400">
                          Direct <code className="text-cyan-300">/bank.MsgSend</code> GNOT payment to Platform Owner Treasury.
                        </div>
                      </div>
                      <a
                        href={`https://gnoscan.io/accounts/${REALMFORGE_TREASURY_ADDRESS}?chainId=onyx-1`}
                        target="_blank"
                        rel="noreferrer"
                        title={`Owner Treasury Address: ${REALMFORGE_TREASURY_ADDRESS}`}
                        className="px-2.5 py-1 rounded-lg bg-[#0D1322] hover:bg-slate-800 border border-slate-700/90 text-[10.5px] font-mono text-emerald-300 flex items-center gap-1.5 transition"
                      >
                        <Wallet className="w-3 h-3 text-cyan-400 shrink-0" />
                        <span>
                          Treasury: {REALMFORGE_TREASURY_ADDRESS.slice(0, 7)}…{REALMFORGE_TREASURY_ADDRESS.slice(-5)}
                        </span>
                        {treasuryGnot !== null && (
                          <span className="text-amber-300 font-bold">({treasuryGnot} GNOT)</span>
                        )}
                        <ExternalLink className="w-2.5 h-2.5 text-slate-400" />
                      </a>
                    </div>

                    {/* Tier Picker Grid (Ascending: Lite -> Starter -> Pro) */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {PAID_ORDER.map((tid) => {
                        const t = PLAN_TIERS[tid];
                        const active = selectedTier === tid;
                        const rel = getTierRelation(tid, currentTier);
                        const relMeta = RELATION_META[rel];
                        const cardStyle =
                          rel === "current"
                            ? active
                              ? "bg-[#122B29] border-emerald-400 ring-1 ring-emerald-400/50 shadow-lg shadow-emerald-500/10"
                              : "bg-[#102221] border-emerald-500/50 hover:border-emerald-400"
                            : active
                            ? rel === "downgrade"
                              ? "bg-[#261E14] border-amber-400 ring-1 ring-amber-400/45 shadow-lg shadow-amber-500/10"
                              : "bg-[#1C2942] border-sky-400 ring-1 ring-sky-400/50 shadow-lg shadow-sky-500/10"
                            : "bg-[#121826] border-slate-800 hover:border-slate-700";

                        return (
                          <button
                            key={tid}
                            type="button"
                            onClick={() => {
                              setSelectedTier(tid);
                              onDismissError?.();
                            }}
                            className={`p-3 rounded-xl border text-left transition cursor-pointer ${cardStyle}`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-xs font-bold text-white">{t.name}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wide shrink-0 ${relMeta.badgeStyle}`}
                              >
                                {relMeta.badge}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between gap-1">
                              <span>
                                {t.gnotCost} GNOT <span className="text-[9.5px]">(testnet)</span>
                              </span>
                              {tid === "pro" && rel !== "current" && (
                                <span className="text-[9px] font-bold text-sky-300">★ POPULAR</span>
                              )}
                            </div>
                            <div className="text-[10.5px] font-bold text-sky-300 mt-1.5 flex items-center gap-1">
                              <Zap className="w-3 h-3 text-amber-300 shrink-0" />
                              +{formatCredits(t.credits)} credits
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Selected Tier Showcase */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-2xl font-extrabold text-white">
                            {activePaid.gnotCost} GNOT
                          </span>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            ONYX TESTNET
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${RELATION_META[selectedRelation].pillStyle}`}
                          >
                            {selectedRelation === "current"
                              ? `✓ Current Plan`
                              : selectedRelation === "upgrade"
                              ? `↑ Upgrade from ${PLAN_TIERS[currentTier].name}`
                              : `↓ Downgrade from ${PLAN_TIERS[currentTier].name}`}
                          </span>
                        </div>

                        <div className="p-4 rounded-xl bg-gradient-to-br from-[#1C2A4D] via-[#282154] to-[#17253E] border border-indigo-400/35 shadow-inner space-y-2">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
                            <Zap className="w-3 h-3" /> REALMAI CREDITS BOOST
                          </div>
                          <div className="text-3xl font-extrabold bg-gradient-to-r from-sky-300 via-indigo-300 to-violet-300 bg-clip-text text-transparent">
                            +{formatCredits(activePaid.credits)}
                          </div>
                          <div className="text-[11px] text-slate-200 font-semibold">
                            = 100% Testnet Boost · Per Wallet Vault
                          </div>
                          <div className="text-[10.5px] text-sky-200/80 leading-relaxed">
                            {activePaid.estimate}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                          <span>INCLUDED</span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9.5px]">
                            FREE
                          </span>
                          <span>ON ONYX-1</span>
                        </div>
                        <div className="space-y-2 pt-1 text-[11.5px] text-slate-200">
                          {INCLUDED_FEATURES.map((feat) => (
                            <div key={feat} className="flex items-start gap-2">
                              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                              <span>{feat}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    {upgrading && checkoutStep && (
                      <div className="rounded-xl bg-sky-500/10 border border-sky-400/35 px-3 py-2.5 text-[11px] text-sky-200 flex items-start gap-2">
                        <Loader2 className="w-3.5 h-3.5 text-sky-300 animate-spin shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <div className="font-semibold text-white">{checkoutStep}</div>
                          <div className="text-[10.5px] text-sky-200/80">
                            If Adena doesn&apos;t pop up automatically, close Chrome&apos;s open Adena Side Panel (×) on the right or click the Adena extension icon.
                          </div>
                        </div>
                      </div>
                    )}
                    {!upgrading && checkoutError && (
                      <div className="rounded-xl bg-rose-500/10 border border-rose-400/40 px-3 py-2.5 text-[11px] text-rose-200 flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <div className="font-semibold text-rose-100">{checkoutError}</div>
                            <div className="text-[10.5px] text-rose-200/80">
                              {checkoutError.includes("TxHash:")
                                ? "Your Onyx-1 transfer was submitted; block indexing can take a few seconds. You can inspect this TxHash in Deployment Intel or wait a moment before retrying."
                                : "Tip: If Chrome's Adena Side Panel is open on the right, close it (×), make sure Adena is unlocked on Onyx-1, and click Upgrade again."}
                            </div>
                          </div>
                        </div>
                        {onDismissError && (
                          <button
                            type="button"
                            onClick={onDismissError}
                            className="p-0.5 rounded text-rose-300 hover:text-white hover:bg-rose-500/20 cursor-pointer shrink-0"
                            aria-label="Dismiss checkout error"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                    {selectedRelation === "downgrade" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDowngradeTo(activePaid.id)}
                          className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 hover:brightness-105 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg shadow-amber-500/15 transition cursor-pointer"
                        >
                          <ArrowDownRight className="w-4 h-4" />
                          <span>
                            Downgrade Plan to {activePaid.name} (Switch Tier · Keep Existing Credits)
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={upgrading}
                          onClick={() =>
                            walletAddress ? onUpgradeOnChain(activePaid.id) : onOpenLogin()
                          }
                          className="w-full py-1.5 px-3 rounded-lg bg-transparent hover:bg-slate-800/70 text-[11px] text-cyan-300 font-medium flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                        >
                          <Zap className="w-3.5 h-3.5 text-amber-300" />
                          {walletAddress
                            ? `Or add +${formatCredits(activePaid.credits)} ${activePaid.name} Credit Pack via Adena (${activePaid.gnotCost} GNOT)`
                            : `Connect Adena to buy +${formatCredits(activePaid.credits)} Credit Pack`}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={upgrading}
                          onClick={() =>
                            walletAddress ? onUpgradeOnChain(activePaid.id) : onOpenLogin()
                          }
                          className={`w-full py-2.5 px-4 rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg transition cursor-pointer disabled:opacity-60 ${
                            selectedRelation === "current"
                              ? "bg-gradient-to-r from-emerald-400 to-cyan-400 hover:brightness-105 text-slate-950 shadow-emerald-500/20"
                              : "bg-gradient-to-r from-sky-400 to-cyan-400 hover:brightness-110 text-slate-950 shadow-cyan-500/20"
                          }`}
                        >
                          {upgrading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : selectedRelation === "current" ? (
                            <Zap className="w-4 h-4" />
                          ) : (
                            <ArrowUpRight className="w-4 h-4" />
                          )}
                          <span>
                            {walletAddress
                              ? upgrading
                                ? `Confirming ${activePaid.name} Pass in Adena…`
                                : selectedRelation === "current"
                                ? `Current Plan (${activePaid.name}) · Top Up +${formatCredits(activePaid.credits)} (${activePaid.gnotCost} Testnet GNOT)`
                                : `Upgrade to ${activePaid.name} via Adena (${activePaid.gnotCost} Testnet GNOT)`
                              : `Connect Adena & ${selectedRelation === "current" ? "Top Up" : "Upgrade to"} ${activePaid.name}`}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={upgrading}
                          onClick={() => onClaimFreeBoost(activePaid.id)}
                          className="w-full py-1.5 px-3 rounded-lg bg-transparent hover:bg-slate-800/70 text-[11px] text-cyan-300 font-medium flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                        >
                          <Gift className="w-3.5 h-3.5 text-emerald-400" />
                          {selectedRelation === "current"
                            ? `Add Extra +${formatCredits(activePaid.credits)} Hackathon Boost (+0 GNOT)`
                            : `Claim Instant Free ${activePaid.name} Upgrade Pass (+${formatCredits(activePaid.credits)} Test Credits · 0 GNOT)`}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            /* USAGE & LEFTOVER HISTORY PANEL */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-white">Credit Usage Breakdown & History</h2>
                  <p className="text-xs text-slate-400">
                    Real-time consumption ledger showing every AI action and leftover balance progress.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {creditHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearCreditHistory}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 border border-slate-700 text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Clear History
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setModalView("plans")}
                    className="px-3 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 text-[11px] font-bold cursor-pointer"
                  >
                    + Boost Credits
                  </button>
                </div>
              </div>

              {/* Category Breakdown Cards with Mini Progress Bars */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {usageByKind.map((cat) => {
                  const sharePct = used > 0 ? Math.round((cat.spent / used) * 100) : 0;
                  return (
                    <div
                      key={cat.kind}
                      className="p-3 rounded-xl bg-[#161D2E] border border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-200">{cat.label}</span>
                        <span className="text-[10px] font-mono text-slate-400">{cat.count}x</span>
                      </div>
                      <div className="text-sm font-extrabold font-mono text-cyan-300">
                        -{cat.spent.toLocaleString()}
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-indigo-400 transition-all"
                          style={{ width: `${sharePct}%` }}
                        />
                      </div>
                      <div className="text-[9.5px] text-slate-500 font-mono">
                        {sharePct}% of usage · -{cat.cost}/run
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Usage Ledger Timeline */}
              <div className="rounded-2xl bg-[#0F1422] border border-slate-800 overflow-hidden">
                <div className="px-4 py-2.5 bg-[#151C2D] border-b border-slate-800 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <span>Activity & Leftover Progress Log</span>
                  <span>Remaining / Budget</span>
                </div>

                {creditHistory.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400 space-y-1.5">
                    <div>No AI credit usage logged yet for this session.</div>
                    <div className="text-[11px] text-slate-500">
                      Run a RealmAI prompt, AI Security Audit, Token Studio launch, or Realm Deploy to see live deductions & progress bars here!
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/80 max-h-[280px] overflow-y-auto">
                    {creditHistory.map((item) => {
                      const badge = ACTION_BADGES[item.action];
                      const itemMetrics = getCreditProgressMetrics(item.balanceAfter, item.budgetAfter);
                      const isBoost = item.delta > 0;
                      return (
                        <div
                          key={item.id}
                          className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-800/30"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${badge.style}`}
                              >
                                {badge.label}
                              </span>
                              <span className="text-xs font-semibold text-white truncate">
                                {item.label}
                              </span>
                              {item.fileName && (
                                <span className="text-[10.5px] font-mono text-cyan-300 bg-slate-800/90 px-1.5 py-0.5 rounded">
                                  {item.fileName}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              {formatTime(item.timestamp)}
                            </div>
                          </div>

                          <div className="sm:w-56 shrink-0 space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-mono">
                              <span
                                className={`font-extrabold ${
                                  isBoost ? "text-emerald-400" : "text-rose-400"
                                }`}
                              >
                                {isBoost ? `+${item.delta.toLocaleString()}` : item.delta.toLocaleString()}
                              </span>
                              <span className="text-slate-300">
                                {item.balanceAfter.toLocaleString()}{" "}
                                <span className="text-slate-500">({itemMetrics.pctLeft.toFixed(0)}%)</span>
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full bg-gradient-to-r ${itemMetrics.barGradient}`}
                                style={{ width: `${itemMetrics.pctLeft}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-2.5 bg-[#0F1420] border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Pure Web3 Auth · Zero Web2 Checkout
            </span>
            <span className="text-slate-700">·</span>
            <a href="/terms" target="_blank" rel="noreferrer" className="text-sky-400 hover:underline">
              Terms & Conditions
            </a>
            <span className="text-slate-700">·</span>
            <a href="/terms#testnet-policy" target="_blank" rel="noreferrer" className="text-sky-400 hover:underline">
              Testnet Policy
            </a>
          </div>
          <span className="font-mono text-cyan-300">
            Active Vault: {PLAN_TIERS[currentTier].badge} · {aiCredits.toLocaleString()} / {safeBudget.toLocaleString()} Left
          </span>
        </div>
      </div>
    </div>
  );
}
