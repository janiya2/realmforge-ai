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

export function isValidSha256Digest(hash: string): boolean {
  return /^sha256:[0-9a-f]{64}$/i.test(hash.trim());
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Pure TypeScript FIPS 180-4 SHA-256 fallback for SSR or non-HTTPS HTTP origins. */
function sha256SyncHex(input: string): string {
  const utf8 = new TextEncoder().encode(input);
  const bitLen = utf8.length * 8;
  const paddedLen = Math.ceil((utf8.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[utf8.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (v: number, n: number) => (v >>> n) | (v << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  return (
    "sha256:" +
    Array.from(h)
      .map((n) => n.toString(16).padStart(8, "0"))
      .join("")
  );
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
  return sha256SyncHex(input);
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

  // Deep Gno v0.9 semantic state & accounting checks
  const nonCommentSource = lines
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");

  if (/\bmap\s*\[[^\]]+\]/.test(nonCommentSource)) {
    score -= 10;
    findings.push({
      severity: "warning",
      rule: "GNO-STATE-MAP",
      message: "Go `map[...]` detected. In Gno realms, persistent state should prefer `avl.Tree` (`gno.land/p/nt/avl/v0`).",
      fixHint: "Use `avl.Tree` with `.Get()` / `.Set()` for deterministic gas and ordered storage.",
    });
  }

  if (
    nonCommentSource.includes("OriginSend()") &&
    !source.includes('"chain/runtime/unsafe"')
  ) {
    score -= 20;
    findings.push({
      severity: "critical",
      rule: "GNO-UNSAFE-IMPORT",
      message: "`OriginSend()` is called without importing `\"chain/runtime/unsafe\"`.",
      fixHint: "Import `\"chain/runtime/unsafe\"` and call `unsafe.OriginSend().AmountOf(\"ugnot\")`.",
    });
  }

  if (
    nonCommentSource.includes("OriginSend()") &&
    nonCommentSource.includes("SendCoins") &&
    /\bfee|withdraw/i.test(nonCommentSource)
  ) {
    score -= 10;
    findings.push({
      severity: "warning",
      rule: "GNO-FEE-ACCOUNTING",
      message: "Detected both direct `SendCoins` forwarding and fee/withdraw state tracking.",
      fixHint: "Ensure fee coins are either forwarded OR credited to withdrawable balance — never double-spend the same `OriginSend()` coins.",
    });
  }

  if (/\bfor\s+[^{]*\{[\s\S]{0,280}(?:SendCoins|\.Mint\s*\()/m.test(nonCommentSource)) {
    score -= 12;
    findings.push({
      severity: "warning",
      rule: "GNO-LOOP-MUTATION",
      message: "State-mutating coin transfer or mint detected inside a `for` loop.",
      fixHint: "Bound iteration counts strictly and update accounting state before external coin transfers.",
    });
  }

  if (
    /(?:amount|initialMint|faucet)\s+int64\b/.test(nonCommentSource) &&
    !/amount\s*<=\s*0|<\s*0/.test(nonCommentSource)
  ) {
    score -= 10;
    findings.push({
      severity: "warning",
      rule: "GNO-INPUT-BOUNDS",
      message: "Signed `int64` amount parameters detected without explicit `<= 0` / `< 0` validation guard.",
      fixHint: "Reject negative or zero amounts early with `panic(...)` to block underflow/no-op calls.",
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
