import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getErrorMessage } from "@/lib/gno-analyzer";
import {
  DEFAULT_MAX_CONCURRENT_AI,
  QUOTA_COOKIE_NAME,
  buildSecureCookieOptions,
  checkAndConsumeGlobalAiBudget,
  checkAuthorizedRateLimit,
  getCostForMode,
  isAiCircuitBreakerTripped,
  readBoundedJson,
  refundAuthorizedQuotaSpend,
  reserveAuthorizedQuotaSpend,
  signAuditReportProvenance,
  signQuotaCookie,
} from "@/lib/server-guard";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const MAX_AI_BODY_BYTES = 64 * 1024;
const ALLOWED_AI_MODES = new Set(["chat", "audit", "optimize", "generate_tests", "explain"]);
const MAX_AUDIT_CHARS = 24_000;
const MAX_PROMPT_CHARS = 4_000;
const MAX_CONCURRENT_GEMINI = (() => {
  const raw = Number(process.env.REALMFORGE_MAX_CONCURRENT_AI);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : DEFAULT_MAX_CONCURRENT_AI;
})();
let activeGeminiRequests = 0;

const GNO_SYSTEM_PROMPT = `You are RealmAI Assistant inside RealmForge AI — an independent AI-powered Remix IDE & Custom GRC20 Token Studio built for the Gno.land blockchain (Onyx-1 Testnet, GnoVM v0.9).

STRICT MODERN GNO v0.9 SYNTAX RULES (ALWAYS FOLLOW THESE):
1. Valid stdlib imports ONLY (NEVER invent paths like "std", "chain/coins", or "gno.land/r/gnolang/std/..."):
   - Native imports: "chain", "chain/banker", "chain/runtime", "chain/runtime/unsafe", "strings", "time"
   - Package imports: "gno.land/p/nt/avl/v0", "gno.land/p/nt/ufmt/v0", "gno.land/p/nt/grc20/v0", "gno.land/p/nt/ownable/v0", "gno.land/p/nt/seqid/v0", "gno.land/p/moul/md/v0", "gno.land/r/nt/grc20reg/v0"
   - Test imports: "testing", "gno.land/p/nt/testutils/v0", "gno.land/p/nt/uassert/v0"
2. GRC20 Token standard in Gno v0.9:
   - Init: \`Token, ledger = grc20.NewToken("Name", "SYM", 6, 0, cur)\`; \`userTeller = ledger.CallerTeller()\`; \`grc20reg.Register(cross(cur), Token, "")\`
   - Calls: \`userTeller.Transfer(0, cur, to, amount)\`, \`userTeller.Approve(0, cur, spender, amount)\`, \`userTeller.TransferFrom(0, cur, from, to, amount)\`
3. Exported crossing functions take \`cur realm\` first (\`func Mint(cur realm, ...)\`).
   - Caller: \`cur.Previous().Address()\`; origin guard: \`runtime.AssertOriginCall()\`.
   - Attached GNOT sent: \`unsafe.OriginSend().AmountOf("ugnot")\` (1 GNOT = 1000000 ugnot).
   - Coins & Banker in \`"chain"\` / \`"chain/banker"\`: \`bank := banker.NewBanker(banker.BankerTypeRealmSend, cur)\` then \`bank.SendCoins(cur.Address(), toAddr, chain.Coins{{"ugnot", amount}})\`. CRITICAL: \`SendCoins\` takes 3 arguments \`(from, to, coins)\` and returns NOTHING (void — NEVER wrap in \`checkErr\`!).
   - Persist per-user state with \`avl.Tree\` rather than unbounded \`map[address]...\`; never both forward fees immediately in Mint AND accumulate them for Withdraw.
4. Never use goroutines, channels, or \`math/rand\`. Prefer integer \`int64\` over floats.
5. Always return ONE COMPLETE, compilable Gno v0.9 contract inside \`\`\`go ... \`\`\` so the user can copy or 1-click apply it without truncation.`;

async function callGemini(promptText: string, jsonMode = false): Promise<string | null> {
  if (!GEMINI_API_KEY) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
    GEMINI_API_KEY
  )}`;

  const generationConfig: {
    temperature: number;
    maxOutputTokens: number;
    thinkingConfig: { thinkingBudget: number };
    responseMimeType?: string;
  } = {
    temperature: 0.25,
    maxOutputTokens: 8192,
    thinkingConfig: { thinkingBudget: 256 },
  };
  if (jsonMode) {
    generationConfig.responseMimeType = "application/json";
  }

  const payload = {
    systemInstruction: { parts: [{ text: GNO_SYSTEM_PROMPT }] },
    contents: [{ role: "user", parts: [{ text: promptText }] }],
    generationConfig,
  };

  activeGeminiRequests += 1;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(25_000),
    });

    if (!res.ok) {
      return null;
    }
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
  } finally {
    activeGeminiRequests = Math.max(0, activeGeminiRequests - 1);
  }
}

function sha256Prefixed(input: string): string {
  return `sha256:${crypto.createHash("sha256").update(input, "utf8").digest("hex")}`;
}

export async function POST(req: NextRequest) {
  let reservedLedgerKey: string | null = null;
  let reservedCost = 0;

  try {
    const parsedReq = await readBoundedJson<{
      mode?: unknown;
      prompt?: unknown;
      code?: unknown;
      fileName?: unknown;
    }>(req, MAX_AI_BODY_BYTES);
    if (!parsedReq.ok) {
      return NextResponse.json(
        { error: parsedReq.error, aiAvailable: false },
        { status: parsedReq.status }
      );
    }
    const body = parsedReq.data;
    const rawMode = body.mode === undefined ? "chat" : body.mode;
    if (typeof rawMode !== "string" || !ALLOWED_AI_MODES.has(rawMode)) {
      return NextResponse.json(
        { error: "Invalid AI mode specified.", aiAvailable: false },
        { status: 400 }
      );
    }
    const mode = rawMode;
    const prompt = typeof body.prompt === "string" ? body.prompt : "";
    const code = typeof body.code === "string" ? body.code : "";
    const fileName = typeof body.fileName === "string" ? body.fileName : "contract.gno";
    const walletHeader =
      req.headers.get("x-realmforge-wallet") || req.headers.get("x-gnoforge-wallet") || "";

    // 1. Atomic IP-first + verified-wallet rate limiter (immune to header rotation)
    const rate = await checkAuthorizedRateLimit(req, "ai", 15, 90);
    if (!rate.ok) {
      return NextResponse.json(
        {
          error: `Rate limit exceeded. Retry in ${rate.retryAfterSec}s.`,
          aiAvailable: false,
        },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }

    // 1b. Emergency circuit breaker + read-only concurrency guard (before credit mutation)
    if (isAiCircuitBreakerTripped()) {
      return NextResponse.json(
        {
          error:
            "RealmAI inference circuit breaker is temporarily active. Static deterministic Gno checks and Token Studio remain free & available.",
          aiAvailable: false,
          circuitBreakerOpen: true,
        },
        { status: 503, headers: { "Retry-After": "300" } }
      );
    }
    if (GEMINI_API_KEY && activeGeminiRequests >= MAX_CONCURRENT_GEMINI) {
      return NextResponse.json(
        {
          error: "RealmAI upstream capacity is temporarily busy. Please retry in a few seconds.",
          aiAvailable: false,
        },
        { status: 503, headers: { "Retry-After": "5" } }
      );
    }

    // 2. Atomic credit reservation strictly keyed to authenticated wallet OR IP fallback
    const safeMode = typeof mode === "string" ? mode : "chat";
    const cost = getCostForMode(safeMode);
    const reservation = await reserveAuthorizedQuotaSpend(req, walletHeader, cost);

    if (!reservation.ok) {
      return NextResponse.json(
        {
          error: `Server credit quota exhausted (${reservation.remaining} left, need ${cost}). Boost via Plan & Credits or verify wallet session!`,
          aiAvailable: false,
          serverRemaining: reservation.remaining,
          walletAuthenticated: reservation.walletAuthenticated,
        },
        { status: 402 }
      );
    }

    reservedLedgerKey = reservation.ledgerKey;
    reservedCost = cost;

    // 3. Enforce platform-wide global daily Gemini inference budget only after user quota validates
    if (GEMINI_API_KEY) {
      const globalBudget = await checkAndConsumeGlobalAiBudget();
      if (!globalBudget.ok) {
        await refundAuthorizedQuotaSpend(reservedLedgerKey, reservedCost);
        reservedLedgerKey = null;
        return NextResponse.json(
          {
            error:
              "Global daily RealmAI inference budget reached. Static deterministic Gno checks and Token Studio remain available.",
            aiAvailable: false,
            circuitBreakerOpen: true,
          },
          { status: 503, headers: { "Retry-After": String(globalBudget.retryAfterSec) } }
        );
      }
    }

    const rawCodeStr = String(code ?? "");
    const safeFileName = String(fileName).slice(0, 120);
    const safePrompt = String(prompt).slice(0, MAX_PROMPT_CHARS);
    const analyzedCode = rawCodeStr.slice(0, MAX_AUDIT_CHARS);
    const totalChars = rawCodeStr.length;
    const analyzedChars = analyzedCode.length;
    const truncated = totalChars > MAX_AUDIT_CHARS;

    const finalizeResponse = async (
      payload: Record<string, unknown>,
      keepDeduction: boolean
    ) => {
      let finalRemaining = reservation.remaining;
      if (!keepDeduction && reservedLedgerKey) {
        finalRemaining = await refundAuthorizedQuotaSpend(reservedLedgerKey, reservedCost);
      }
      reservedLedgerKey = null;

      const res = NextResponse.json({
        ...payload,
        serverRemaining: finalRemaining,
        walletAuthenticated: reservation.walletAuthenticated,
        persistenceMode: reservation.persistenceMode,
      });
      res.cookies.set(
        QUOTA_COOKIE_NAME,
        signQuotaCookie({
          remaining: finalRemaining,
          tier: reservation.tier,
          wallet: reservation.wallet,
          exp: Date.now() + 7 * 86_400_000,
        }),
        buildSecureCookieOptions(req, 7 * 86400)
      );
      return res;
    };

    if (safeMode === "audit") {
      const auditPrompt = `Audit the following Gno.land v0.9 smart contract (${safeFileName}${
        truncated ? `, PARTIAL SCAN: first ${analyzedChars} of ${totalChars} characters` : ""
      }) for security vulnerabilities, access control flaws, crossing-realm risks, overflow/panic vectors, and determinism rules.
Return ONLY valid JSON matching:
{
  "score": <number 0-100>,
  "summary": "<concise 2-sentence engineering summary>",
  "highlights": [
    {"severity": "critical"|"warning"|"info"|"pass", "rule": "<short id>", "message": "<specific observation>", "fixHint": "<actionable fix>"}
  ],
  "improvedSnippet": "<optional short fixed function snippet>"
}

SOURCE CODE:
${analyzedCode}`;

      const aiText = await callGemini(auditPrompt, true);
      if (aiText) {
        try {
          const parsed = JSON.parse(aiText);
          if (
            parsed &&
            typeof parsed.score === "number" &&
            Number.isFinite(parsed.score) &&
            typeof parsed.summary === "string"
          ) {
            const boundedScore = Math.max(0, Math.min(100, Math.round(parsed.score)));
            const highlights = Array.isArray(parsed.highlights) ? parsed.highlights : [];
            const summaryText = truncated
              ? `[Partial AI Scan: ${analyzedChars}/${totalChars} chars] ${parsed.summary}`
              : parsed.summary;

            const sourceHash = sha256Prefixed(rawCodeStr);
            const canonicalReport = JSON.stringify({
              fileName: safeFileName,
              sourceHash,
              score: boundedScore,
              summary: summaryText,
              highlights,
              truncated,
            });
            const reportHash = sha256Prefixed(canonicalReport);
            const reportSig = signAuditReportProvenance({
              sourceHash,
              reportHash,
              score: boundedScore,
              model: "gemini-2.5-flash",
            });

            return await finalizeResponse(
              {
                provider: "gemini-2.5-flash",
                aiAvailable: true,
                audit: {
                  score: boundedScore,
                  summary: summaryText,
                  highlights,
                  improvedSnippet:
                    typeof parsed.improvedSnippet === "string" ? parsed.improvedSnippet : undefined,
                  sourceHash,
                  reportHash,
                  reportSig,
                  truncated,
                  analyzedChars,
                  totalChars,
                },
              },
              true
            );
          }
        } catch {
          // Fall through cleanly without fabricating a fake score
        }
      }
      return await finalizeResponse(
        {
          provider: "ai-unavailable",
          aiAvailable: false,
          audit: null,
          error:
            "Gemini AI audit could not be completed (missing API key, quota, or invalid JSON). Showing real local static determinism report instead.",
        },
        false
      );
    }

    if (safeMode === "optimize") {
      const optPrompt = `Optimize the following Gno.land v0.9 smart contract (${safeFileName}${
        truncated ? `, PARTIAL SCAN: first ${analyzedChars} of ${totalChars} characters` : ""
      }) specifically for GnoVM gas efficiency, memory allocation reduction (\`strings.Builder\`, single \`avl.Tree.Get\`), bounded storage pagination, and maintainability WITHOUT weakening any security or bounds checks.
Return ONLY valid JSON matching:
{
  "efficiencyScore": <number 0-100>,
  "summary": "<concise 2-sentence gas/storage optimization summary>",
  "recommendations": [
    {"category": "Storage"|"Memory"|"Gas"|"Maintainability", "impact": "High"|"Medium"|"Low", "title": "<short optimization title>", "explanation": "<specific Gno v0.9 improvement>"}
  ],
  "optimizedCode": "<optional full Gno v0.9 file text with optimizations applied>"
}

SOURCE CODE:
${analyzedCode}`;

      const aiText = await callGemini(optPrompt, true);
      if (aiText) {
        try {
          const parsed = JSON.parse(aiText);
          if (
            parsed &&
            typeof parsed.efficiencyScore === "number" &&
            Number.isFinite(parsed.efficiencyScore) &&
            typeof parsed.summary === "string"
          ) {
            const boundedScore = Math.max(0, Math.min(100, Math.round(parsed.efficiencyScore)));
            const recommendations = Array.isArray(parsed.recommendations) ? parsed.recommendations : [];
            return await finalizeResponse(
              {
                provider: "gemini-2.5-flash",
                aiAvailable: true,
                optimization: {
                  efficiencyScore: boundedScore,
                  summary: parsed.summary,
                  recommendations,
                  optimizedCode:
                    typeof parsed.optimizedCode === "string" && parsed.optimizedCode.includes("package ")
                      ? parsed.optimizedCode
                      : undefined,
                  truncated,
                  analyzedChars,
                  totalChars,
                },
              },
              true
            );
          }
        } catch {
          // Honest fallback without fabricated score
        }
      }
      return await finalizeResponse(
        {
          provider: "ai-unavailable",
          aiAvailable: false,
          optimization: null,
          error:
            "Gemini AI optimizer could not be completed. Showing deterministic GnoVM gas & storage analysis instead.",
        },
        false
      );
    }

    if (safeMode === "generate_tests") {
      const testPrompt = `Generate a complete, clean Gno unit test file (\`*_test.gno\`) for ${safeFileName} using Gno v0.9 (\`testing\`, \`gno.land/p/nt/testutils/v0\`, \`gno.land/p/nt/uassert/v0\`). Remember to pass \`cross(cur)\` when calling crossing functions taking \`cur realm\`, and set callers via \`testing.SetOriginCaller(addr)\`.

SOURCE CODE:
${analyzedCode}`;

      const aiText = await callGemini(testPrompt, false);
      return await finalizeResponse(
        {
          provider: aiText ? "gemini-2.5-flash" : "template-generator",
          aiAvailable: Boolean(aiText),
          truncated,
          reply:
            aiText ||
            `Here is a starter \`_test.gno\` template for \`${safeFileName}\`:\n\n\`\`\`go\npackage main\n\nimport (\n\t"testing"\n\t"gno.land/p/nt/testutils/v0"\n\t"gno.land/p/nt/uassert/v0"\n)\n\nfunc TestSmoke(cur realm, t *testing.T) {\n\tcaller := testutils.TestAddress("dev")\n\ttesting.SetOriginCaller(caller)\n\tuassert.True(t, caller.String() != "")\n}\n\`\`\``,
        },
        Boolean(aiText)
      );
    }

    if (safeMode === "explain") {
      const explainPrompt = `Explain cleanly how ${safeFileName} works on Gno.land: summarize its storage layout, exported functions, wallet interaction flows (\`/vm.m_call\`), and security checks in crisp bullet points.

SOURCE CODE:
${analyzedCode}`;
      const aiText = await callGemini(explainPrompt, false);
      return await finalizeResponse(
        {
          provider: aiText ? "gemini-2.5-flash" : "static-explainer",
          aiAvailable: Boolean(aiText),
          truncated,
          reply:
            aiText ||
            `Contract \`${safeFileName}\` runs inside the GnoVM state machine on Onyx-1. Exported functions accepting \`cur realm\` can be invoked directly from Adena Wallet via \`/vm.m_call\`, while \`Render(path string)\` serves Markdown UI natively on gno.land.`,
        },
        Boolean(aiText)
      );
    }

    const chatPrompt = `User request: "${safePrompt}"

Currently open editor file (${safeFileName}):
\`\`\`go
${analyzedCode}
\`\`\`

Respond concisely as RealmAI Assistant. If the user asks to write, modify, or fix a smart contract or custom token, return complete valid Gno v0.9 code in a \`\`\`go block ready to apply.`;

    const aiText = await callGemini(chatPrompt, false);
    return await finalizeResponse(
      {
        provider: aiText ? "gemini-2.5-flash" : "ai-unavailable",
        aiAvailable: Boolean(aiText),
        truncated,
        reply:
          aiText ||
          "RealmAI rate limit or connectivity check triggered. Use the No-Code Token Wizard on the left rail or verify your `.gno` syntax with the Static Audit runner!",
      },
      Boolean(aiText)
    );
  } catch (err: unknown) {
    if (reservedLedgerKey && reservedCost > 0) {
      await refundAuthorizedQuotaSpend(reservedLedgerKey, reservedCost).catch(() => {});
    }
    return NextResponse.json({ error: getErrorMessage(err, "AI request failed") }, { status: 500 });
  }
}
