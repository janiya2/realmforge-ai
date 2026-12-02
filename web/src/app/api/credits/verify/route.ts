import { NextRequest, NextResponse } from "next/server";
import { PLAN_TIERS, type PlanTierId } from "@/lib/wallet-vault";
import {
  QUOTA_COOKIE_NAME,
  WALLET_AUTH_COOKIE_NAME,
  checkHackathonGrantLimit,
  checkSlidingRateLimit,
  getClientIp,
  getClientKey,
  grantVerifiedCreditsInLedger,
  peekAuthorizedQuota,
  readWalletAuthCookie,
  signQuotaCookie,
  signWalletAuthCookie,
  verifyOnyxBoostTx,
} from "@/lib/server-guard";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      mode?: "onchain" | "hackathon" | "status";
      tierId?: PlanTierId;
      txHash?: string;
      walletAddress?: string;
    };

    const walletAddress = (
      body.walletAddress ||
      req.headers.get("x-realmforge-wallet") ||
      req.headers.get("x-gnoforge-wallet") ||
      ""
    ).trim();

    if (body.mode === "status") {
      const auth = await peekAuthorizedQuota(req, walletAddress);
      const res = NextResponse.json({
        verified: true,
        mode: "status",
        tier: auth.payload.tier,
        serverRemaining: auth.payload.remaining,
        walletAuthenticated: auth.walletAuthenticated,
        persistenceMode: auth.persistenceMode,
      });
      res.cookies.set(QUOTA_COOKIE_NAME, signQuotaCookie(auth.payload), {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 86400,
      });
      return res;
    }

    const tierId = body?.tierId;
    if (!tierId || !(tierId in PLAN_TIERS) || tierId === "free") {
      return NextResponse.json({ error: "Select Lite, Starter, or Pro tier." }, { status: 400 });
    }

    const clientKey = getClientKey(req, walletAddress);
    const rate = await checkSlidingRateLimit(`verify:${clientKey}`, 10, 40);
    if (!rate.ok) {
      return NextResponse.json(
        { error: "Too many verification requests. Please retry shortly." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }

    const tier = PLAN_TIERS[tierId];
    const ipKey = `ip:${getClientIp(req)}`;

    if (body.mode === "hackathon") {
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

      // Only credit a specific wallet ledger if the caller holds cryptographic wallet auth; otherwise credit IP ledger cleanly
      const authCookie = readWalletAuthCookie(req);
      const authedWallet =
        walletAddress && authCookie?.wallet === walletAddress.toLowerCase()
          ? authCookie.wallet
          : "";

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
      res.cookies.set(QUOTA_COOKIE_NAME, signQuotaCookie(nextPayload), {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 86400,
      });
      return res;
    }

    if (!body.txHash) {
      return NextResponse.json(
        { error: "txHash required for on-chain boost verification." },
        { status: 400 }
      );
    }

    const check = await verifyOnyxBoostTx({
      txHash: body.txHash,
      tierId,
      walletAddress,
    });

    if (!check.ok) {
      return NextResponse.json({ verified: false, error: check.error }, { status: 400 });
    }

    const nextPayload = await grantVerifiedCreditsInLedger({
      ipKey,
      walletAddress: check.senderAddress,
      tierId,
      addCredits: tier.credits,
    });

    const walletAuthToken = signWalletAuthCookie({
      wallet: check.senderAddress.toLowerCase(),
      method: "onchain_tx",
      nonceId: body.txHash,
      iat: Date.now(),
      exp: Date.now() + 7 * 86_400_000,
    });

    const res = NextResponse.json({
      verified: true,
      mode: "onchain",
      height: check.height,
      tier: tierId,
      walletAuthenticated: true,
      serverRemaining: nextPayload.remaining,
    });
    res.cookies.set(WALLET_AUTH_COOKIE_NAME, walletAuthToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 86400,
    });
    res.cookies.set(QUOTA_COOKIE_NAME, signQuotaCookie(nextPayload), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 86400,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Credit verification failed" },
      { status: 500 }
    );
  }
}
