export interface AuditFinding {
  severity: "critical" | "warning" | "info" | "pass";
  rule: string;
  line?: number;
  message: string;
  fixHint?: string;
}

export interface StaticAuditReport {
  score: number;
  badge: "VERIFIED_SECURE" | "REVIEW_RECOMMENDED" | "HIGH_RISK";
  sha256: string;
  summary: string;
  findings: AuditFinding[];
  exportedFuncs: string[];
  lineCount: number;
}

export interface AiAuditResult {
  score: number;
  summary: string;
  highlights?: AuditFinding[];
  improvedSnippet?: string;
}

export function getErrorMessage(err: unknown, fallback = "Unexpected error"): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.length > 0) return err;
  return fallback;
}

export async function computeSha256Hex(input: string): Promise<string> {
  if (typeof window !== "undefined" && window.crypto?.subtle) {
    const bytes = new TextEncoder().encode(input);
    const digest = await window.crypto.subtle.digest("SHA-256", bytes);
    return (
      "sha256:" +
      Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")
    );
  }
  // Simple deterministic fallback for SSR contexts
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv32:${(h >>> 0).toString(16).padStart(8, "0")}`;
}

export async function runStaticGnoAudit(
  source: string,
  fileName = "contract.gno"
): Promise<StaticAuditReport> {
  const lines = source.split(/\r?\n/);
  const findings: AuditFinding[] = [];
  let score = 100;

  if (fileName.endsWith(".toml")) {
    const hasMod = /^\s*module\s*=\s*"gno\.land\//m.test(source);
    const hasV09 = /^\s*gno\s*=\s*"0\.9"/m.test(source);
    if (!hasMod) {
      score -= 30;
      findings.push({
        severity: "critical",
        rule: "GNO-MOD-01",
        line: 1,
        message: 'Missing `module = "gno.land/..."` path in gnomod.toml.',
        fixHint: 'Set module = "gno.land/r/<your_address>/<pkg>".',
      });
    } else {
      findings.push({
        severity: "pass",
        rule: "GNO-MOD-01",
        message: "Valid gno.land module path configured.",
      });
    }
    if (!hasV09) {
      score -= 15;
      findings.push({
        severity: "warning",
        rule: "GNO-MOD-02",
        message: 'Target version `gno = "0.9"` recommended for Onyx-1 compatibility.',
        fixHint: 'Add `gno = "0.9"` inside gnomod.toml.',
      });
    } else {
      findings.push({
        severity: "pass",
        rule: "GNO-MOD-02",
        message: 'Targets modern GnoVM `"0.9"` for Onyx-1 deployment.',
      });
    }
    const sha256 = await computeSha256Hex(source);
    return {
      score: Math.max(0, score),
      badge: score >= 85 ? "VERIFIED_SECURE" : "REVIEW_RECOMMENDED",
      sha256,
      summary: `Manifest audit (${fileName}): ${hasMod && hasV09 ? "Ready for Onyx-1 /vm.m_addpkg." : "Check manifest fields."}`,
      findings,
      exportedFuncs: [],
      lineCount: lines.length,
    };
  }

  const hasPackage = /^\s*package\s+[a-zA-Z_][a-zA-Z0-9_]*/m.test(source);
  if (!hasPackage) {
    score -= 25;
    findings.push({
      severity: "critical",
      rule: "GNO-STRUCT-01",
      line: 1,
      message: "Missing `package <name>` declaration at top of .gno file.",
      fixHint: "Add `package myrealm` on line 1.",
    });
  } else {
    findings.push({
      severity: "pass",
      rule: "GNO-STRUCT-01",
      message: "Valid Gno package declaration detected.",
    });
  }

  // Legacy std import warning (onyx-1 uses chain/runtime & chain/banker)
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    const ln = idx + 1;

    if (/^"std"$/.test(trimmed) || trimmed.includes('"std"')) {
      score -= 10;
      findings.push({
        severity: "warning",
        rule: "GNO-V09-COMPAT",
        line: ln,
        message: 'Legacy `"std"` import detected; Onyx-1 v0.9 uses `"chain/runtime"` & `"chain/banker"`.',
        fixHint: 'Replace `std` helpers with `"chain/runtime"` and `"chain/banker"`.',
      });
    }

    if (trimmed.includes('"chain/coins"')) {
      score -= 25;
      findings.push({
        severity: "critical",
        rule: "GNO-IMPORT-COINS",
        line: ln,
        message: 'Non-existent `"chain/coins"` import detected; `chain.Coins` lives in `"chain"`.',
        fixHint: 'Replace `"chain/coins"` with `"chain"`.',
      });
    }

    if (/check(Err)?\s*\([^)]*\.SendCoins\s*\(/i.test(trimmed)) {
      score -= 25;
      findings.push({
        severity: "critical",
        rule: "GNO-BANKER-SIG",
        line: ln,
        message: "`banker.SendCoins(from, to, coins)` returns void (no error) and panics on failure.",
        fixHint: "Call `bank.SendCoins(cur.Address(), toAddr, coins)` directly without wrapping in `checkErr`.",
      });
    }

    if (/\bgo\s+[a-zA-Z_(]/.test(trimmed) && !trimmed.startsWith("//")) {
      score -= 30;
      findings.push({
        severity: "critical",
        rule: "GNO-DETERMINISM-01",
        line: ln,
        message: "Goroutines (`go func`) are strictly forbidden in deterministic GnoVM contracts.",
        fixHint: "Execute logic synchronously without goroutines or channels.",
      });
    }

    if (/\bmath\/rand\b/.test(trimmed)) {
      score -= 20;
      findings.push({
        severity: "critical",
        rule: "GNO-DETERMINISM-02",
        line: ln,
        message: "Non-deterministic `math/rand` detected in realm code.",
        fixHint: "Use deterministic `gno.land/p/nt/entropy` or block-state hashing.",
      });
    }

    if (/\bfloat32\b|\bfloat64\b/.test(trimmed) && !trimmed.startsWith("//")) {
      score -= 8;
      findings.push({
        severity: "warning",
        rule: "GNO-FLOAT-01",
        line: ln,
        message: "Floating-point types inside state accounting can cause rounding inconsistencies.",
        fixHint: "Prefer scaled `int64` / `uint64` micro-units (e.g., 1 GNOT = 1_000_000 ugnot).",
      });
    }
  });

  // Extract exported functions
  const funcRegex = /^func\s+([A-Z][A-Za-z0-9_]*)\s*\(([^)]*)\)/gm;
  const exportedFuncs: string[] = [];
  let m: RegExpExecArray | null;
  let hasUnsafeCrossCheck = false;

  while ((m = funcRegex.exec(source)) !== null) {
    const fname = m[1];
    const params = m[2];
    exportedFuncs.push(fname);
    if (fname !== "Render" && /\bcur\s+realm\b/.test(params)) {
      // Check if AssertOriginCall or Previous().Address() / CallerTeller exists
      const hasCallerCheck =
        source.includes("Previous().Address()") ||
        source.includes("AssertOriginCall") ||
        source.includes("AssertOwnedBy") ||
        source.includes("CallerTeller");
      if (!hasCallerCheck && !hasUnsafeCrossCheck) {
        hasUnsafeCrossCheck = true;
        score -= 12;
        findings.push({
          severity: "warning",
          rule: "GNO-AUTH-01",
          message: `Exported crossing method \`${fname}(cur realm...)\` found without explicit caller/owner validation.`,
          fixHint: "Inspect `cur.Previous().Address()` or enforce `runtime.AssertOriginCall()` / `ownable`.",
        });
      }
    }
  }

  if (!hasUnsafeCrossCheck && exportedFuncs.length > 0) {
    findings.push({
      severity: "pass",
      rule: "GNO-AUTH-PASS",
      message: "Caller context / crossing realm patterns look properly guarded.",
    });
  }

  if (/\bRender\s*\(\s*path\s+string\s*\)\s*string/.test(source)) {
    findings.push({
      severity: "pass",
      rule: "GNO-RENDER-01",
      message: "Implements `Render(path string) string` for native Gno.land web rendering.",
    });
  } else {
    score -= 5;
    findings.push({
      severity: "info",
      rule: "GNO-RENDER-01",
      message: "No `Render(path string) string` entrypoint found (optional, improves gno.land explorer UX).",
      fixHint: "Add `func Render(path string) string` returning Markdown status.",
    });
  }

  score = Math.max(0, Math.min(100, score));
  const badge: StaticAuditReport["badge"] =
    score >= 85 ? "VERIFIED_SECURE" : score >= 65 ? "REVIEW_RECOMMENDED" : "HIGH_RISK";

  const sha256 = await computeSha256Hex(source);
  const criticalCount = findings.filter((f) => f.severity === "critical").length;
  const warnCount = findings.filter((f) => f.severity === "warning").length;

  const summary =
    criticalCount === 0 && warnCount === 0
      ? `Passed GnoVM v0.9 determinism & access checks (${exportedFuncs.length} exported functions).`
      : `Scanned ${lines.length} lines (${exportedFuncs.length} exported funcs): ${criticalCount} critical, ${warnCount} warnings.`;

  return {
    score,
    badge,
    sha256,
    summary,
    findings,
    exportedFuncs,
    lineCount: lines.length,
  };
}
