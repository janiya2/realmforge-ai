"use client";

import React from "react";
import Image from "next/image";
import { X, Check, ShieldCheck, ExternalLink, Loader2, Compass } from "lucide-react";
import { isAdenaInstalled } from "@/lib/adena";

interface Web3LoginModalProps {
  open: boolean;
  loading: boolean;
  onClose: () => void;
  onConnectAdena: () => Promise<void>;
  onStartTour?: () => void;
}

const PERKS = [
  "Full Agentic RealmAI & Determinism Security Audits",
  "Per-Wallet Vault, Custom Files & Saved Chat Memory",
  "No-Code GRC20 Token Studio & 1-Click Onyx-1 Deploys",
];

export default function Web3LoginModal({
  open,
  loading,
  onClose,
  onConnectAdena,
  onStartTour,
}: Web3LoginModalProps) {
  if (!open) return null;

  const hasAdena = isAdenaInstalled();

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[660px] rounded-2xl bg-[#131928] border border-slate-700/80 shadow-2xl shadow-cyan-500/10 overflow-hidden flex flex-col sm:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Feature Column with Geometric Web3 Mesh */}
        <div className="sm:w-[270px] bg-gradient-to-br from-[#0F172A] via-[#101D38] to-[#0A1120] border-b sm:border-b-0 sm:border-r border-slate-800/90 p-6 relative overflow-hidden flex flex-col justify-between gap-6">
          <svg
            viewBox="0 0 260 320"
            className="pointer-events-none absolute inset-0 w-full h-full opacity-20"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="40" cy="280" r="110" stroke="#38BDF8" strokeWidth="1" />
            <circle cx="40" cy="280" r="160" stroke="#6366F1" strokeWidth="1" />
            <circle cx="40" cy="280" r="210" stroke="#22D3EE" strokeWidth="0.8" />
            <circle cx="40" cy="280" r="260" stroke="#38BDF8" strokeWidth="0.6" />
          </svg>

          <div className="relative flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl overflow-hidden border border-cyan-400/40 shadow-md shadow-cyan-500/20 bg-[#0B101D] shrink-0">
              <Image src="/realmforge-logo.png" alt="RealmForge AI" width={36} height={36} className="w-full h-full object-cover" />
            </div>
            <div>
              <div className="text-sm font-bold text-white leading-tight">RealmForge Web3</div>
              <div className="text-[10.5px] text-cyan-300 font-medium">Independent Onyx-1 Studio</div>
            </div>
          </div>

          <div className="relative space-y-4">
            {PERKS.map((perk) => (
              <div key={perk} className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-sky-500/25 border border-sky-400/40 flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-3 h-3 text-sky-300" />
                </span>
                <span className="text-xs text-slate-200 leading-relaxed">{perk}</span>
              </div>
            ))}
          </div>

          <div className="relative text-[10px] font-mono text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Pure Web3 Auth · Zero Web2 DB</span>
          </div>
        </div>

        {/* Right Wallet Sign-In Column */}
        <div className="flex-1 p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-white">Sign in with Gno Wallet</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Connect your Adena wallet to unlock your personal vault, RealmAI credits, and live deployments.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Close login modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={async () => {
                  await onConnectAdena();
                  onClose();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-400 to-cyan-400 hover:brightness-110 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2.5 shadow-lg shadow-cyan-500/20 transition cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" aria-hidden="true">
                    <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#0057FF" />
                    <path d="M12 6.8L6.8 16.5H9.9L12 12.4L14.1 16.5H17.2L12 6.8Z" fill="#FFFFFF" />
                  </svg>
                )}
                <span>{loading ? "Connecting Adena…" : "Connect Adena Wallet"}</span>
              </button>

              {!hasAdena ? (
                <a
                  href="https://adena.app"
                  target="_blank"
                  rel="noreferrer"
                  className="w-full py-2.5 px-4 rounded-xl bg-[#1C2742] hover:bg-[#233152] text-cyan-200 border border-indigo-400/35 text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                >
                  Install Adena Wallet Extension <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#1B2336] hover:bg-slate-800 text-slate-300 border border-slate-700/80 text-xs font-semibold transition cursor-pointer"
                >
                  Continue Free in Guest Mode (10K Credits)
                </button>
              )}

              {onStartTour && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartTour();
                  }}
                  className="w-full py-2 px-4 rounded-xl bg-gradient-to-r from-violet-600/25 to-indigo-600/25 hover:brightness-125 text-violet-200 border border-violet-400/40 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5 text-cyan-300" />
                  Take 60s Judge Interactive Tour
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-[10.5px] text-slate-500">
              <span className="flex-1 h-px bg-slate-800" />
              <span>100% Web3 Native Identity</span>
              <span className="flex-1 h-px bg-slate-800" />
            </div>
            <p className="text-[11px] text-slate-400 text-center leading-relaxed">
              No email, password, Google, or centralized server required. Your{" "}
              <span className="font-mono text-cyan-300">g1…</span> address isolates your personal vault & credits.
            </p>
            <p className="text-[11px] text-slate-400 text-center">
              By continuing, you agree to our{" "}
              <a
                href="/terms"
                target="_blank"
                rel="noreferrer"
                className="text-sky-400 hover:underline font-medium"
              >
                Terms and Conditions
              </a>{" "}
              &{" "}
              <a
                href="/terms#information-we-collect"
                target="_blank"
                rel="noreferrer"
                className="text-sky-400 hover:underline font-medium"
              >
                Privacy Notice
              </a>
              .
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
