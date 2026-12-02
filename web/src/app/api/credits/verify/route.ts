import { NextRequest, NextResponse } from "next/server";
import { PLAN_TIERS, type PlanTierId } from "@/lib/wallet-vault";
import {
  QUOTA_COOKIE_NAME,
  checkHackathonGrantLimit,
  checkSlidingRateLimit,
  getClientKey,
  readQuotaCookie,
  signQuotaCookie,
  verifyOnyxBoostTx,
} from "@/lib/server-guard";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      mode?: "onchain" | "hackathon";
      tierId?: PlanTierId;
      txHash?: string;
      walletAddress?: string;
    };

    const tierId = body?.tierId;
    if (!tierId || !(tierId in PLAN_TIERS) || tierId === "free") {
      return NextResponse.json({ error: "Select Lite, Starter, or Pro tier." }, { status: 400 });
    }

    const clientKey = getClientKey(req, body.walletAddress);
    const rate = checkSlidingRateLimit(`verify:${clientKey}`, 10, 40);
    if (!rate.ok) {
      return NextResponse.json(
        { error: "Too many verification requests. Please retry shortly." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }

    const tier = PLAN_TIERS[tierId];
    const { payload } = readQuotaCookie(req, body.walletAddress || "");

    if (body.mode === "hackathon") {
      const ipOnly = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
      if (!checkHackathonGrantLimit(ipOnly, 2)) {
        return NextResponse.json(
          { error: "Daily free Hackathon Pass limit reached for this client. Use an Onyx-1 GNOT pass!" },
          { status: 429 }
        );
      }

      const nextPayload = {
        remaining: payload.remaining + tier.credits,
        tier: tierId,
        wallet: body.walletAddress || payload.wallet,
        exp: Date.now() + 7 * 86_400_000,
      };
      const res = NextResponse.json({
        verified: true,
        mode: "hackathon",
        tier: tierId,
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
      return NextResponse.json({ error: "txHash required for on-chain boost verification." }, { status: 400 });
    }

    const check = await verifyOnyxBoostTx({
      txHash: body.txHash,
      tierId,
      walletAddress: body.walletAddress,
    });

    if (!check.ok) {
      return NextResponse.json({ verified: false, error: check.error }, { status: 400 });
    }

    const nextPayload = {
      remaining: payload.remaining + tier.credits,
      tier: tierId,
      wallet: body.walletAddress || payload.wallet,
      exp: Date.now() + 7 * 86_400_000,
    };
    const res = NextResponse.json({
      verified: true,
      mode: "onchain",
      height: check.height,
      tier: tierId,
      serverRemaining: nextPayload.remaining,
    });
    res.cookies.set(QUOTA_COOKIE_NAME, signQuotaCookie(nextPayload), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 86400,
    });
    return res;
  } catch {
    return NextResponse.json({ error: "Failed to verify credit boost." }, { status: 500 });
  }
}
