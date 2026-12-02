"use client";

import React from "react";

function normalizeGnoHref(href: string): string {
  // Upstream grc20factory Render() emits legacy /r/demo/grc20factory:... paths without /defi/
  const fixedPath = href.replace(/^\/r\/demo\/grc20factory:/, "/r/demo/defi/grc20factory:");
  if (fixedPath.startsWith("/")) {
    return `https://onyx.testnets.gno.land${fixedPath}`;
  }
  return fixedPath;
}

function unescapeGnoMarkdown(text: string): string {
  // Unescape Gno p/moul/md backslash-escaped symbols like \($GBLD\)
  return text.replace(/\\([()$[\]])/g, "$1");
}

function renderInlineMarkdown(line: string): React.ReactNode {
  const normalized = unescapeGnoMarkdown(line);
  const parts = normalized.split(
    /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/|\/[a-z]+\/)[^)]+\))/g
  );
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-slate-800/90 text-cyan-300 font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\(((?:https?:\/\/|\/[a-z]+\/)[^)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href={normalizeGnoHref(linkMatch[2])}
          target="_blank"
          rel="noreferrer"
          className="text-cyan-400 hover:underline font-medium"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export default function MarkdownRenderer({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  const lines = text.split(/\r?\n/);

  return (
    <div className={`space-y-1.5 break-words font-sans text-slate-200 leading-relaxed ${className}`}>
      {lines.map((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" />;
        }

        const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
          const level = headingMatch[1].length;
          return (
            <div
              key={idx}
              className={`font-bold pt-1 ${
                level === 1
                  ? "text-sm text-white border-b border-slate-800/80 pb-1"
                  : "text-[12.5px] text-cyan-200"
              }`}
            >
              {renderInlineMarkdown(headingMatch[2])}
            </div>
          );
        }

        const bulletMatch = trimmed.match(/^(?:\*|-)\s+(.+)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-2">
              <span className="text-cyan-400 mt-0.5 shrink-0">•</span>
              <span className="flex-1">{renderInlineMarkdown(bulletMatch[1])}</span>
            </div>
          );
        }

        const numberedMatch = trimmed.match(/^(\d+\.)\s+(.+)$/);
        if (numberedMatch) {
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-1">
              <span className="text-cyan-300 font-mono text-[11px] mt-0.5 shrink-0">
                {numberedMatch[1]}
              </span>
              <span className="flex-1">{renderInlineMarkdown(numberedMatch[2])}</span>
            </div>
          );
        }

        return <div key={idx}>{renderInlineMarkdown(trimmed)}</div>;
      })}
    </div>
  );
}
