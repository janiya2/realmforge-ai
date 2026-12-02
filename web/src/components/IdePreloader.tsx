"use client";

import React from "react";
import Image from "next/image";

interface IdePreloaderProps {
  ready: boolean;
  statusText?: string;
}

export default function IdePreloader({ ready, statusText }: IdePreloaderProps) {
  const [minElapsed, setMinElapsed] = React.useState(false);
  const [forceReady, setForceReady] = React.useState(false);
  const [fading, setFading] = React.useState(false);
  const [unmounted, setUnmounted] = React.useState(false);

  React.useEffect(() => {
    const minTimer = setTimeout(() => setMinElapsed(true), 650);
    const maxTimer = setTimeout(() => setForceReady(true), 1500);
    return () => {
      clearTimeout(minTimer);
      clearTimeout(maxTimer);
    };
  }, []);

  React.useEffect(() => {
    if (!unmounted && !fading && ((minElapsed && ready) || forceReady)) {
      setFading(true);
      const hideTimer = setTimeout(() => setUnmounted(true), 450);
      return () => clearTimeout(hideTimer);
    }
  }, [minElapsed, ready, forceReady, fading, unmounted]);

  if (unmounted) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-50 bg-[#0B0F17] flex flex-col items-center justify-center select-none transition-opacity duration-500 ${
        fading ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
    >
      <div className="relative flex flex-col items-center gap-3.5 text-center px-6">
        <div className="pointer-events-none absolute -inset-16 rounded-full bg-cyan-500/10 blur-3xl" />

        <div className="relative w-16 h-16 rounded-2xl overflow-hidden border border-cyan-400/40 shadow-[0_0_32px_rgba(34,211,238,0.22)] bg-[#0D1322]">
          <Image
            src="/realmforge-logo.png"
            alt="RealmForge AI IDE"
            width={64}
            height={64}
            priority
            className="w-full h-full object-cover"
          />
        </div>

        <div className="space-y-1">
          <div className="text-lg font-bold tracking-tight bg-gradient-to-r from-white via-cyan-100 to-cyan-300 bg-clip-text text-transparent">
            RealmForge Web3
          </div>
          <div className="text-xs text-slate-400 font-medium">
            {statusText || "Loading..."}
          </div>
        </div>

        <div
          className="w-6 h-6 rounded-full border-2 border-slate-700/80 border-t-cyan-400 animate-spin mt-1"
          aria-label="Loading IDE"
        />
      </div>
    </div>
  );
}
