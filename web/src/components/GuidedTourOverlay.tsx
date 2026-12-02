"use client";

import React from "react";
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Sparkles,
  X,
  CheckCircle2,
} from "lucide-react";

export interface GuidedTourStep {
  id: string;
  targetId: string;
  title: string;
  badge: string;
  description: string;
  highlights: string[];
}

interface GuidedTourOverlayProps {
  open: boolean;
  stepIndex: number;
  steps: GuidedTourStep[];
  onNext: () => void;
  onPrev: () => void;
  onGoToStep: (idx: number) => void;
  onClose: () => void;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export default function GuidedTourOverlay({
  open,
  stepIndex,
  steps,
  onNext,
  onPrev,
  onGoToStep,
  onClose,
}: GuidedTourOverlayProps) {
  const [rect, setRect] = React.useState<SpotlightRect | null>(null);
  const current = steps[stepIndex];

  const measureTarget = React.useCallback(() => {
    if (!open || !current) return;
    const el = document.querySelector(`[data-tour-id="${current.targetId}"]`);
    if (!el) {
      setRect(null);
      return;
    }
    el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    const r = el.getBoundingClientRect();
    const pad = 6;
    setRect({
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: Math.min(window.innerWidth - 8, r.width + pad * 2),
      height: Math.min(window.innerHeight - 8, r.height + pad * 2),
    });
  }, [open, current]);

  React.useEffect(() => {
    if (!open) return;
    const t1 = setTimeout(measureTarget, 80);
    const t2 = setTimeout(measureTarget, 260);
    window.addEventListener("resize", measureTarget);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", measureTarget);
    };
  }, [open, stepIndex, measureTarget]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") {
        if (stepIndex >= steps.length - 1) onClose();
        else onNext();
      } else if (e.key === "ArrowLeft" && stepIndex > 0) {
        onPrev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, stepIndex, steps.length, onClose, onNext, onPrev]);

  if (!open || !current) return null;

  const isLast = stepIndex >= steps.length - 1;

  // Smart card placement so it sits cleanly next to spotlight without overflowing viewport
  const cardWidth = 370;
  const cardMaxHeight = 330;
  let cardLeft = 24;
  let cardTop = 72;
  if (typeof window !== "undefined") {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect) {
      if (rect.left + rect.width + 18 + cardWidth < vw) {
        cardLeft = rect.left + rect.width + 16;
        cardTop = Math.min(vh - cardMaxHeight, Math.max(58, rect.top));
      } else if (rect.left - 18 - cardWidth > 8) {
        cardLeft = rect.left - cardWidth - 16;
        cardTop = Math.min(vh - cardMaxHeight, Math.max(58, rect.top));
      } else if (rect.top > cardMaxHeight + 28) {
        cardLeft = Math.min(vw - cardWidth - 16, Math.max(16, rect.left));
        cardTop = Math.max(58, rect.top - cardMaxHeight + 24);
      } else {
        cardLeft = Math.min(vw - cardWidth - 16, Math.max(16, rect.left));
        cardTop = Math.min(vh - cardMaxHeight, rect.top + rect.height + 16);
      }
    } else {
      cardLeft = Math.max(16, Math.round((vw - cardWidth) / 2));
      cardTop = Math.max(72, Math.round((vh - cardMaxHeight) / 2));
    }
  }

  return (
    <div className="fixed inset-0 z-[70] pointer-events-auto">
      {/* SVG Backdrop Cutout */}
      <svg className="fixed inset-0 w-full h-full pointer-events-none" aria-hidden="true">
        <defs>
          <mask id="realmforge-tour-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {rect && (
              <rect
                x={rect.left}
                y={rect.top}
                width={rect.width}
                height={rect.height}
                rx="12"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(5, 9, 18, 0.72)"
          mask="url(#realmforge-tour-mask)"
        />
      </svg>

      {/* Clicking outside closes safely only via Skip button so users don't lose step by accident */}
      {rect && (
        <div
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          }}
          className="fixed rounded-xl border-2 border-cyan-400 shadow-[0_0_28px_rgba(34,211,238,0.45)] pointer-events-none transition-all duration-200"
        />
      )}

      {/* Floating Tour Card */}
      <div
        style={{ top: cardTop, left: cardLeft, width: `min(${cardWidth}px, calc(100vw - 24px))` }}
        className="fixed rounded-2xl bg-[#111726]/98 border border-cyan-400/45 shadow-2xl shadow-cyan-500/20 p-4 space-y-3 transition-all duration-200"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 text-[10px] font-bold flex items-center gap-1">
                <Compass className="w-3 h-3" />
                Step {stepIndex + 1} / {steps.length}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 text-[10px] font-semibold">
                {current.badge}
              </span>
            </div>
            <h3 className="text-sm font-bold text-white leading-snug">{current.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            title="Exit Guided Tour (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">{current.description}</p>

        <div className="space-y-1.5 bg-[#0A0F1A] border border-slate-800 rounded-xl p-2.5">
          {current.highlights.map((h) => (
            <div key={h} className="flex items-start gap-1.5 text-[11px] text-slate-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
              <span>{h}</span>
            </div>
          ))}
        </div>

        {/* Step dots */}
        <div className="flex items-center justify-center gap-1.5 pt-0.5">
          {steps.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onGoToStep(idx)}
              title={`${idx + 1}. ${s.title}`}
              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                idx === stepIndex
                  ? "w-5 bg-cyan-400"
                  : idx < stepIndex
                  ? "w-2 bg-emerald-400/70"
                  : "w-2 bg-slate-700 hover:bg-slate-500"
              }`}
            />
          ))}
        </div>

        {/* Navigation controls */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
          <button
            type="button"
            onClick={onPrev}
            disabled={stepIndex === 0}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Back
          </button>
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            Skip Tour
          </button>
          <button
            type="button"
            onClick={isLast ? onClose : onNext}
            className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-indigo-600 hover:brightness-110 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shadow-md shadow-cyan-500/20"
          >
            {isLast ? (
              <>
                <Sparkles className="w-3.5 h-3.5" /> Finish
              </>
            ) : (
              <>
                Next <ChevronRight className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
