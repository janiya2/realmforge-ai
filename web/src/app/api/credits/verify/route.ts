import { NextRequest, NextResponse } from "next/server";
import { MAX_WALLET_CREDITS_CAP, PLAN_TIERS, type PlanTierId } from "@/lib/wallet-vault";
import {
  QUOTA_COOKIE_NAME,
  atomicClaimTxAndGrantCredits,
  buildSecureCookieOptions,
  checkAndConsumeGlobalHackathonBudget,
  checkAuthorizedRateLimit,
  checkHackathonGrantLimit,
  getClientIp,
  grantVerifiedCreditsInLedger,
  peekAuthorizedQuota,
  readBoundedJson,
  readWalletAuthCookie,
  signQuotaCookie,
  verifyOnyxBoostTx,
} from "@/lib/server-guard";

const MAX_VERIFY_BODY_BYTES = 8 * 1024;

export async function POST(req: NextRequest) {
  try {
    const parsedReq = await readBoundedJson<{
      mode?: "onchain" | "hackathon" | "status";
      tierId?: PlanTierId;
      txHash?: string;
      walletAddress?: string;
    }>(req, MAX_VERIFY_BODY_BYTES);
    if (!parsedReq.ok) {
      return NextResponse.json({ error: parsedReq.error }, { status: parsedReq.status });
    }
    const body = parsedReq.data;

    const walletAddress = (
      body.walletAddress ||
      req.headers.get("x-realmforge-wallet") ||
      req.headers.get("x-gnoforge-wallet") ||
      ""
    ).trim();

    if (body.mode === "status") {
      const statusRate = await checkAuthorizedRateLimit(req, "verify-status", 30, 240);
      if (!statusRate.ok) {
        return NextResponse.json(
          { error: "Too many status checks. Retry shortly." },
          { status: 429, headers: { "Retry-After": String(statusRate.retryAfterSec) } }
        );
      }
      const auth = await peekAuthorizedQuota(req, walletAddress);
      const res = NextResponse.json({
        verified: true,
        mode: "status",
        tier: auth.payload.tier,
        serverRemaining: auth.payload.remaining,
        walletAuthenticated: auth.walletAuthenticated,
        persistenceMode: auth.persistenceMode,
      });
      res.cookies.set(
        QUOTA_COOKIE_NAME,
        signQuotaCookie(auth.payload),
        buildSecureCookieOptions(req, 7 * 86400)
      );
      return res;
    }

    const tierId = body?.tierId;
    if (!tierId || !(tierId in PLAN_TIERS) || tierId === "free") {
      return NextResponse.json({ error: "Select Lite, Starter, or Pro tier." }, { status: 400 });
    }

    // Independent IP-first rate limiter (plus authenticated wallet check); never trusts unverified wallet headers
    const rate = await checkAuthorizedRateLimit(req, "verify", 10, 40);
    if (!rate.ok) {
      return NextResponse.json(
        { error: "Too many verification requests. Please retry shortly." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }

    const tier = PLAN_TIERS[tierId];
    const ipKey = `ip:${getClientIp(req)}`;
    const authCookie = readWalletAuthCookie(req);

    if (body.mode === "hackathon") {
      // Only credit a specific wallet ledger if the caller holds cryptographic wallet auth; otherwise credit IP ledger cleanly
      const authedWallet =
        walletAddress && authCookie?.wallet === walletAddress.toLowerCase()
          ? authCookie.wallet
          : "";
      const curQuota = await peekAuthorizedQuota(req, authedWallet, authedWallet || undefined);
      if (curQuota.payload.remaining + tier.credits > MAX_WALLET_CREDITS_CAP) {
        return NextResponse.json(
          {
            verified: false,
            error: `Credit balance cap (${MAX_WALLET_CREDITS_CAP.toLocaleString()}) would be exceeded (${curQuota.payload.remaining.toLocaleString()} + ${tier.credits.toLocaleString()}).`,
          },
          { status: 400 }
        );
      }

      const allowed = await checkHackathonGrantLimit(ipKey, 2);
      if (!allowed) {
        return NextResponse.json(
          {
            error:
              "Daily free Hackathon Pass limit (2/day) reached for this client. Use an Onyx-1 GNOT pass!",
          },
          { status: 429 }
        );
      }

      const globalPassBudget = await checkAndConsumeGlobalHackathonBudget();
      if (!globalPassBudget.ok) {
        return NextResponse.json(
          {
            error:
              "Global daily Hackathon Pass pool is exhausted for today. Verify an Onyx-1 GNOT transfer pass instead!",
          },
          { status: 503, headers: { "Retry-After": String(globalPassBudget.retryAfterSec) } }
        );
      }

      const nextPayload = await grantVerifiedCreditsInLedger({
        ipKey,
        walletAddress: authedWallet,
        tierId,
        addCredits: tier.credits,
      });
      const res = NextResponse.json({
        verified: true,
        mode: "hackathon",
        tier: tierId,
        walletAuthenticated: Boolean(authedWallet),
        serverRemaining: nextPayload.remaining,
      });
      res.cookies.set(
        QUOTA_COOKIE_NAME,
        signQuotaCookie(nextPayload),
        buildSecureCookieOptions(req, 7 * 86400)
      );
      return res;
    }

    if (!body.txHash) {
      return NextResponse.json(
        { error: "txHash required for on-chain boost verification." },
        { status: 400 }
      );
    }

    // Strict security gate (Issue #01 fix): public blockchain txHash alone NEVER authenticates a wallet.
    // Caller MUST already hold a cryptographic Adena challenge session matching the sender address.
    if (!authCookie) {
      return NextResponse.json(
        {
          verified: false,
          error:
            "Cryptographic wallet session required before verifying on-chain payments. Connect Adena and approve the free wallet signature challenge first.",
        },
        { status: 401 }
      );
    }

    if (walletAddress && walletAddress.toLowerCase() !== authCookie.wallet) {
      return NextResponse.json(
        {
          verified: false,
          error: "Authenticated wallet session does not match requested walletAddress.",
        },
        { status: 403 }
      );
    }

    // Pre-validate capacity BEFORE fetching/claiming Onyx TX so users never forfeit excess paid credits
    const preWalletQuota = await peekAuthorizedQuota(req, authCookie.wallet, authCookie.wallet);
    if (preWalletQuota.payload.remaining + tier.credits > MAX_WALLET_CREDITS_CAP) {
      return NextResponse.json(
        {
          verified: false,
          error: `Wallet credit cap (${MAX_WALLET_CREDITS_CAP.toLocaleString()}) would be exceeded (current ${preWalletQuota.payload.remaining.toLocaleString()} + ${tier.credits.toLocaleString()}). Spend credits before purchasing more.`,
        },
        { status: 400 }
      );
    }

    const check = await verifyOnyxBoostTx({
      txHash: body.txHash,
      tierId,
      walletAddress: authCookie.wallet,
    });

    if (!check.ok) {
      return NextResponse.json({ verified: false, error: check.error }, { status: 400 });
    }

    // Single atomic Redis EVAL: permanent TX claim lock + credit grant execute together (zero split-brain risk)
    const claimResult = await atomicClaimTxAndGrantCredits({
      hashParam: check.hashParam,
      record: {
        wallet: check.senderAddress,
        tier: tierId,
        height: check.height,
        claimedAt: Date.now(),
      },
      ipKey,
      walletAddress: check.senderAddress,
      tierId,
      addCredits: tier.credits,
    });

    if (!claimResult.ok) {
      return NextResponse.json(
        { verified: false, error: claimResult.error },
        { status: claimResult.capacityExceeded ? 400 : 409 }
      );
    }

    const res = NextResponse.json({
      verified: true,
      mode: "onchain",
      height: check.height,
      tier: tierId,
      walletAuthenticated: true,
      serverRemaining: claimResult.payload.remaining,
    });
    res.cookies.set(
      QUOTA_COOKIE_NAME,
      signQuotaCookie(claimResult.payload),
      buildSecureCookieOptions(req, 7 * 86400)
    );
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Credit verification failed" },
      { status: 500 }
    );
  }
}
