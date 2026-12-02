export interface AuditFinding {
  severity: "critical" | "warning" | "info" | "pass";
  rule: string;
  line?: number;
  message: string;
  fixHint?: string;
}

export type AuditBadge = "SELF_ATTESTED_PASS" | "REVIEW_RECOMMENDED" | "HIGH_RISK";

export interface StaticAuditReport {
  score: number;
  badge: AuditBadge;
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
  sourceHash?: string;
  reportHash?: string;
  reportSig?: string;
  truncated?: boolean;
  analyzedChars?: number;
  totalChars?: number;
}

export interface ExtractedGnoFunc {
  name: string;
  params: string;
  startLine: number;
  body: string;
  exported: boolean;
}

export interface OptimizationFinding {
  id: string;
  severity: "high" | "medium" | "low" | "optimal";
  category: "Storage" | "Memory" | "Gas" | "Maintainability";
  line?: number;
  title: string;
  detail: string;
  recommendation: string;
  estimatedImpact: string;
}

export interface StaticOptimizationReport {
  efficiencyScore: number;
  maintainabilityGrade: "A" | "B" | "C" | "D";
  summary: string;
  metrics: {
    lines: number;
    exportedFuncs: number;
    avlTrees: number;
    slices: number;
    stringBuilders: number;
  };
  findings: OptimizationFinding[];
}

export interface AiOptimizationRecommendation {
  category: string;
  impact: string;
  title: string;
  explanation: string;
}

export interface AiOptimizationResult {
  efficiencyScore: number;
  summary: string;
  recommendations: AiOptimizationRecommendation[];
  optimizedCode?: string;
  truncated?: boolean;
  analyzedChars?: number;
  totalChars?: number;
}

/** Strips the package header line so SHA-256 compares contract logic identically across version suffixes. */
export function normalizePackageHeader(source: string): string {
  return source
    .replace(/\r\n/g, "\n")
    .replace(/^\s*package\s+[a-zA-Z_][a-zA-Z0-9_]*\s*\n?/m, "package _normalized_\n")
    .trimEnd();
}

export function getErrorMessage(err: unknown, fallback = "Unexpected error"): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.length > 0) return err;
  return fallback;
}

export function isValidSha256Digest(hash: string): boolean {
  return /^sha256:[0-9a-f]{64}$/i.test(hash.trim());
}

export function deriveSelfAttestedBadge(score: number): AuditBadge {
  if (score >= 85) return "SELF_ATTESTED_PASS";
  if (score >= 65) return "REVIEW_RECOMMENDED";
  return "HIGH_RISK";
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

/** Pure TypeScript FIPS 180-4 SHA-256 implementation for SSR, tests, and non-HTTPS origins. */
export function sha256SyncHex(input: string): string {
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

/** Verifies FIPS 180-4 test vectors against sha256SyncHex at runtime. */
export function verifySha256SelfTest(): boolean {
  return (
    sha256SyncHex("") === "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" &&
    sha256SyncHex("abc") === "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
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

/**
 * Strips comments/string contents safely while scanning braces so every top-level Gno
 * function declaration is extracted with its exact brace-delimited body and startLine.
 */
export function extractGnoFunctions(source: string): {
  functions: ExtractedGnoFunc[];
  unbalancedBraces: boolean;
} {
  const functions: ExtractedGnoFunc[] = [];
  const headerRegex = /\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/g;

  const findBalancedEnd = (openBraceIdx: number): number => {
    let depth = 0;
    let inDouble = false;
    let inRaw = false;
    let inLineComment = false;
    let inBlockComment = false;

    for (let i = openBraceIdx; i < source.length; i++) {
      const ch = source[i];
      const next = source[i + 1] || "";

      if (inLineComment) {
        if (ch === "\n") inLineComment = false;
        continue;
      }
      if (inBlockComment) {
        if (ch === "*" && next === "/") {
          inBlockComment = false;
          i++;
        }
        continue;
      }
      if (inRaw) {
        if (ch === "`") inRaw = false;
        continue;
      }
      if (inDouble) {
        if (ch === "\\") {
          i++;
        } else if (ch === '"') {
          inDouble = false;
        }
        continue;
      }

      if (ch === "/" && next === "/") {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === "/" && next === "*") {
        inBlockComment = true;
        i++;
        continue;
      }
      if (ch === "`") {
        inRaw = true;
        continue;
      }
      if (ch === '"') {
        inDouble = true;
        continue;
      }

      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  };

  let unbalancedBraces = false;
  let match: RegExpExecArray | null;
  while ((match = headerRegex.exec(source)) !== null) {
    const lineStart = source.lastIndexOf("\n", match.index) + 1;
    const prefix = source.slice(lineStart, match.index).trim();
    // Skip inline closures (`fn := func(...)`) and comments
    if (prefix.length > 0) continue;

    const afterParamsIdx = match.index + match[0].length;
    const braceRelIdx = source.slice(afterParamsIdx).indexOf("{");
    if (braceRelIdx === -1) continue;

    const sigBetween = source.slice(afterParamsIdx, afterParamsIdx + braceRelIdx);
    if (sigBetween.includes(";")) continue;

    const openIdx = afterParamsIdx + braceRelIdx;
    const closeIdx = findBalancedEnd(openIdx);
    const startLine = source.slice(0, match.index).split(/\r?\n/).length;

    if (closeIdx === -1) {
      unbalancedBraces = true;
      functions.push({
        name: match[1],
        params: match[2],
        startLine,
        body: source.slice(openIdx),
        exported: /^[A-Z]/.test(match[1]),
      });
      break;
    }

    functions.push({
      name: match[1],
      params: match[2],
      startLine,
      body: source.slice(openIdx + 1, closeIdx),
      exported: /^[A-Z]/.test(match[1]),
    });
    headerRegex.lastIndex = closeIdx + 1;
  }

  return { functions, unbalancedBraces };
}

/** Replaces comment & string literal bodies with spaces so semantic checks never hit text inside strings. */
function stripCommentsAndStrings(src: string): string {
  const chars = src.split("");
  let inDouble = false;
  let inRaw = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1] || "";

    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      else chars[i] = " ";
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        chars[i] = " ";
        chars[i + 1] = " ";
        inBlockComment = false;
        i++;
      } else if (ch !== "\n") {
        chars[i] = " ";
      }
      continue;
    }
    if (inRaw) {
      if (ch === "`") inRaw = false;
      else if (ch !== "\n") chars[i] = " ";
      continue;
    }
    if (inDouble) {
      if (ch === "\\") {
        chars[i] = " ";
        if (i + 1 < chars.length && chars[i + 1] !== "\n") chars[i + 1] = " ";
        i++;
      } else if (ch === '"') {
        inDouble = false;
      } else if (ch !== "\n") {
        chars[i] = " ";
      }
      continue;
    }

    if (ch === "/" && next === "/") {
      chars[i] = " ";
      chars[i + 1] = " ";
      inLineComment = true;
      i++;
    } else if (ch === "/" && next === "*") {
      chars[i] = " ";
      chars[i + 1] = " ";
      inBlockComment = true;
      i++;
    } else if (ch === "`") {
      inRaw = true;
    } else if (ch === '"') {
      inDouble = true;
    }
  }
  return chars.join("");
}

function findForLoopBlocks(codeOnly: string): Array<{ startLine: number; body: string }> {
  const blocks: Array<{ startLine: number; body: string }> = [];
  const forRegex = /(?:^|[\s;}])for\b/gm;
  let match: RegExpExecArray | null;
  while ((match = forRegex.exec(codeOnly)) !== null) {
    const afterFor = codeOnly.indexOf("{", match.index);
    const semiOrNewline = codeOnly.indexOf("\n", match.index);
    if (afterFor === -1 || (semiOrNewline !== -1 && afterFor > semiOrNewline + 120)) continue;
    let depth = 0;
    let end = -1;
    for (let i = afterFor; i < codeOnly.length; i++) {
      if (codeOnly[i] === "{") depth++;
      else if (codeOnly[i] === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    const body = end === -1 ? codeOnly.slice(afterFor, afterFor + 300) : codeOnly.slice(afterFor, end + 1);
    const startLine = codeOnly.slice(0, match.index).split(/\r?\n/).length;
    blocks.push({ startLine, body });
  }
  return blocks;
}

function hasLoopCoinMutation(codeOnly: string): boolean {
  return findForLoopBlocks(codeOnly).some((b) => /(?:SendCoins|\.Mint\s*\()/.test(b.body));
}

/** Deterministic GnoVM Gas, Storage, Memory & Maintainability Analyzer (runs offline with zero AI cost). */
export function analyzeGnoGasAndStorage(source: string): StaticOptimizationReport {
  const lines = source.split(/\r?\n/);
  const codeOnly = stripCommentsAndStrings(source);
  const { functions } = extractGnoFunctions(codeOnly);
  const exportedFuncs = functions.filter((f) => f.exported);
  const loopBlocks = findForLoopBlocks(codeOnly);

  const avlTrees = (codeOnly.match(/\bavl\.Tree\b/g) || []).length;
  const slices = (codeOnly.match(/\[\s*\]\s*[a-zA-Z0-9_.*]+/g) || []).length;
  const stringBuilders = (codeOnly.match(/\bstrings\.Builder\b/g) || []).length;

  let score = 100;
  const findings: OptimizationFinding[] = [];

  // 1. String concatenation inside loops instead of strings.Builder (ignores pure integer sums)
  const concatLoop = loopBlocks.find((b) =>
    /\b[a-zA-Z_][a-zA-Z0-9_]*\s*\+=\s*(?:"|`|ufmt\.Sprintf|md\.|strconv\.|[a-zA-Z_][a-zA-Z0-9_.]*\s*\+)/.test(
      b.body
    )
  );
  if (concatLoop) {
    score -= 14;
    findings.push({
      id: "OPT-STR-LOOP",
      severity: "high",
      category: "Memory",
      line: concatLoop.startLine,
      title: "String / Slice Concatenation Inside Loop",
      detail: "Repeated `+=` allocations inside a `for` loop allocate O(N²) heap bytes in GnoVM.",
      recommendation: "Replace `out += ...` inside loops with `var sb strings.Builder` + `sb.WriteString(...)`.",
      estimatedImpact: "Up to 40-70% lower loop heap & gas cost",
    });
  } else if (stringBuilders > 0) {
    findings.push({
      id: "OPT-STR-BUILDER-OK",
      severity: "optimal",
      category: "Memory",
      title: "Uses `strings.Builder` for Buffer Construction",
      detail: `Detected ${stringBuilders} \`strings.Builder\` allocation(s) instead of Quadratic \`+=\` string loops.`,
      recommendation: "Keep batching dynamic Markdown/JSON renders via `strings.Builder`.",
      estimatedImpact: "Optimal O(N) heap growth",
    });
  }

  // 2. avl.Tree indexed storage vs Go maps & unbounded linear scans
  if (/\bmap\s*\[[^\]]+\]/.test(codeOnly)) {
    score -= 18;
    findings.push({
      id: "OPT-AVL-MAP",
      severity: "high",
      category: "Storage",
      title: "Native Go `map[...]` Used for Realm State",
      detail: "Go maps lack deterministic iteration order and scale worse across GnoVM Merkle IAVL checkpoints.",
      recommendation: "Migrate persistent key-value mappings to `avl.Tree` (`gno.land/p/nt/avl/v0`).",
      estimatedImpact: "Predictable O(log N) Merkle state lookups",
    });
  } else if (avlTrees > 0) {
    findings.push({
      id: "OPT-AVL-OK",
      severity: "optimal",
      category: "Storage",
      title: "AVL Merkle Tree State Partitioning",
      detail: `Uses ${avlTrees} \`avl.Tree\` index structure(s) for deterministic O(log N) reads & writes.`,
      recommendation: "Combine `avl.Tree` with bounded pagination offsets for history views.",
      estimatedImpact: "Scales cleanly across 10k+ records",
    });
  }

  // 3. Unbounded slice iteration without pagination limit
  const hasLoopOverSlice = /for\s+[^;{]*\brange\b/.test(codeOnly);
  const hasPaginationGuard = /\boffset\b|\blimit\b|PageSize|pageSize/i.test(codeOnly);
  if (hasLoopOverSlice && slices > 1 && !hasPaginationGuard) {
    score -= 10;
    findings.push({
      id: "OPT-PAGINATION",
      severity: "medium",
      category: "Gas",
      title: "Unbounded Slice Iteration Without Pagination",
      detail: "Iterating full history slices in a single query or Render() risks exceeding block gas limits over time.",
      recommendation: "Add `offset, limit` bounds (e.g. `MaxPageSize = 50`) to slice traversal functions.",
      estimatedImpact: "Prevents gas OOG as state grows",
    });
  }

  // 4. Repeated .Get(...) lookups inside a single function
  for (const fn of functions) {
    const gets = fn.body.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\.Get\s*\([^)]+\)/g) || [];
    const seenGets = new Set<string>();
    const dupGet = gets.find((expr) => {
      const normalized = expr.replace(/\s+/g, "");
      if (seenGets.has(normalized)) return true;
      seenGets.add(normalized);
      return false;
    });
    if (dupGet) {
      score -= 8;
      findings.push({
        id: `OPT-DUP-GET-${fn.name}`,
        severity: "medium",
        category: "Gas",
        line: fn.startLine,
        title: `Duplicate \`avl.Tree.Get\` in \`${fn.name}\``,
        detail: `Function \`${fn.name}\` evaluates \`${dupGet}\` multiple times on the same key.`,
        recommendation: "Store the first lookup result in a local variable and reuse it.",
        estimatedImpact: "Cuts redundant tree traversal gas by ~50%",
      });
    }

    const fnLines = fn.body.split(/\r?\n/).length;
    if (fnLines > 75) {
      score -= 6;
      findings.push({
        id: `OPT-MODULARITY-${fn.name}`,
        severity: "low",
        category: "Maintainability",
        line: fn.startLine,
        title: `Long Function Body (\`${fn.name}\`: ${fnLines} lines)`,
        detail: "Monolithic crossing functions are harder to audit, test, and maintain safely across v0.9 helpers.",
        recommendation: "Extract validation and storage writes into private helper functions.",
        estimatedImpact: "Higher audit clarity & modularity",
      });
    }
  }

  // 5. Loop ufmt.Sprintf check
  const sprintfLoop = loopBlocks.find((b) => /\bufmt\.Sprintf\b|\bfmt\.Sprintf\b/.test(b.body));
  if (sprintfLoop) {
    score -= 6;
    findings.push({
      id: "OPT-SPRINTF-LOOP",
      severity: "low",
      category: "Gas",
      line: sprintfLoop.startLine,
      title: "Format Allocation Inside Loop",
      detail: "`ufmt.Sprintf` inside loops allocates temporary formatted strings on every iteration.",
      recommendation: "Write static separators/fields directly to `strings.Builder` or cap iteration counts (`MaxAuditPageSize`).",
      estimatedImpact: "10-25% lower allocation overhead in batch renders",
    });
  }

  // 6. Floating-point gas/determinism check
  if (/\bint64\b/.test(codeOnly) && !/\bfloat(?:32|64)\b/.test(codeOnly)) {
    findings.push({
      id: "OPT-INT64-OK",
      severity: "optimal",
      category: "Gas",
      title: "Pure Fixed-Point `int64` Math",
      detail: "Zero floating-point instructions detected — all token/fee calculations use deterministic `int64` units.",
      recommendation: "Continue using explicit bounds checks before multiplications.",
      estimatedImpact: "Deterministic cross-validator execution",
    });
  }

  score = Math.max(0, Math.min(100, score));
  const maintainabilityGrade: StaticOptimizationReport["maintainabilityGrade"] =
    score >= 90 ? "A" : score >= 78 ? "B" : score >= 62 ? "C" : "D";
  const hotspots = findings.filter((f) => f.severity !== "optimal").length;

  return {
    efficiencyScore: score,
    maintainabilityGrade,
    summary:
      hotspots === 0
        ? `Optimal GnoVM efficiency across ${lines.length} lines and ${exportedFuncs.length} entrypoints.`
        : `Identified ${hotspots} gas/storage optimization opportunity(s) across ${lines.length} lines (${avlTrees} AVL trees, ${stringBuilders} builders).`,
    metrics: {
      lines: lines.length,
      exportedFuncs: exportedFuncs.length,
      avlTrees,
      slices,
      stringBuilders,
    },
    findings,
  };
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
      badge: deriveSelfAttestedBadge(score),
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

  // Line-by-line determinism and v0.9 import compatibility checks
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    const ln = idx + 1;

    if (/^"std"$/.test(trimmed) || (/\bimport\b|"std"/.test(trimmed) && !trimmed.startsWith("//") && trimmed.includes('"std"'))) {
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

  // Per-function brace-scoped analysis (never lets one safe function hide another unsafe function)
  const { functions: parsedFuncs, unbalancedBraces } = extractGnoFunctions(source);
  if (unbalancedBraces) {
    score -= 25;
    findings.push({
      severity: "critical",
      rule: "GNO-SYNTAX-BRACES",
      message: "Unbalanced `{` / `}` braces detected in Gno source file.",
      fixHint: "Ensure every function and control block closes properly.",
    });
  }

  const exportedFuncs = parsedFuncs.filter((f) => f.exported).map((f) => f.name);
  let unsafeCrossCount = 0;
  let unsafeBoundsCount = 0;

  for (const fn of parsedFuncs) {
    if (!fn.exported || fn.name === "Render" || fn.name === "init") continue;

    // 1. Per-function authorization / origin guard check
    if (/\bcur\s+realm\b/.test(fn.params)) {
      const mutatesState =
        /\.(?:Set|Remove|Mint|Burn|SendCoins)\s*\(/.test(fn.body) ||
        /\bappend\s*\(/.test(fn.body) ||
        /\b[A-Za-z_]\w*\s*(?:\+=|-=|\+\+|--)\s*/.test(fn.body);

      const hasOwnCallerCheck =
        fn.body.includes("Previous().Address()") ||
        fn.body.includes("AssertOriginCall") ||
        fn.body.includes("AssertOwnedBy") ||
        fn.body.includes("CallerTeller") ||
        fn.body.includes("ImpersonateTeller");

      if (mutatesState && !hasOwnCallerCheck) {
        unsafeCrossCount++;
        score -= 14;
        findings.push({
          severity: "warning",
          rule: "GNO-AUTH-01",
          line: fn.startLine,
          message: `Exported crossing method \`${fn.name}(cur realm...)\` mutates state without explicit caller/origin validation inside its own body.`,
          fixHint: `Validate \`cur.Previous().Address()\` or enforce \`runtime.AssertOriginCall()\` / \`ownable.AssertOwnedBy(...)\` inside \`${fn.name}\`.`,
        });
      }
    }

    // 2. Per-function signed int64 input bounds check (skip thin grc20 teller forwarders)
    if (/(?:amount|initialMint|faucet|newCap)\s+int64\b/.test(fn.params)) {
      const delegatesToTeller = fn.body.includes("userTeller.") || fn.body.includes("ImpersonateTeller");
      const checksBoundsInBody =
        /<=\s*0|<\s*0|>\s*0|>=\s*0/.test(fn.body);
      if (!delegatesToTeller && !checksBoundsInBody) {
        unsafeBoundsCount++;
        score -= 10;
        findings.push({
          severity: "warning",
          rule: "GNO-INPUT-BOUNDS",
          line: fn.startLine,
          message: `Function \`${fn.name}\` accepts signed \`int64\` numeric arguments without validating bounds (\`<= 0\` or \`< 0\`) inside its body.`,
          fixHint: `Add an early \`panic(...)\` guard if numeric args in \`${fn.name}\` are negative or zero.`,
        });
      }
    }
  }

  if (unsafeCrossCount === 0 && exportedFuncs.length > 0) {
    findings.push({
      severity: "pass",
      rule: "GNO-AUTH-PASS",
      message: `Verified per-function caller/origin guards across all ${exportedFuncs.length} exported functions.`,
    });
  }
  if (unsafeBoundsCount === 0 && /(?:amount|initialMint|faucet)\s+int64\b/.test(source)) {
    findings.push({
      severity: "pass",
      rule: "GNO-BOUNDS-PASS",
      message: "Signed int64 parameters validate positive/non-negative bounds per function.",
    });
  }

  // Deep Gno v0.9 semantic state & accounting checks (comment & string literal safe)
  const nonCommentSource = stripCommentsAndStrings(source);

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

  if (hasLoopCoinMutation(nonCommentSource)) {
    score -= 12;
    findings.push({
      severity: "warning",
      rule: "GNO-LOOP-MUTATION",
      message: "State-mutating coin transfer or mint detected inside a `for` loop.",
      fixHint: "Bound iteration counts strictly and update accounting state before external coin transfers.",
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
  const badge = deriveSelfAttestedBadge(score);
  const sha256 = await computeSha256Hex(source);
  const criticalCount = findings.filter((f) => f.severity === "critical").length;
  const warnCount = findings.filter((f) => f.severity === "warning").length;

  const summary =
    criticalCount === 0 && warnCount === 0
      ? `Passed function-scoped GnoVM v0.9 checks (${exportedFuncs.length} exported functions).`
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
