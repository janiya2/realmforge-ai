import { NextRequest, NextResponse } from "next/server";
import {
  QUOTA_COOKIE_NAME,
  WALLET_AUTH_COOKIE_NAME,
  checkSlidingRateLimit,
  consumeWalletNonceAtomic,
  extractTxSignaturesAndMemo,
  getClientIp,
  issueWalletNonceChallenge,
  peekAuthorizedQuota,
  pubkeyToGnoAddress,
  signQuotaCookie,
  signWalletAuthCookie,
  verifySecp256k1CompactSig,
} from "@/lib/server-guard";

const GNO_ADDR_RE = /^g1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/i;

function buildCandidateTm2SignDocs(params: {
  address: string;
  nonce: string;
  chainId: string;
  accountNumber: string;
  sequence: string;
}): string[] {
  const msg = {
    type: "/bank.MsgSend",
    value: {
      amount: "0ugnot",
      from_address: params.address,
      to_address: params.address,
    },
  };
  const memo = `RealmForge Wallet Auth Nonce: ${params.nonce}`;

  // Canonical TM2 / Cosmos Amino sorted JSON sign docs across Adena extension variants
  const docCosmosFee = JSON.stringify({
    account_number: params.accountNumber,
    chain_id: params.chainId,
    fee: { amount: [{ amount: "0", denom: "ugnot" }], gas: "0" },
    memo,
    msgs: [msg],
    sequence: params.sequence,
  });

  const docTm2Fee = JSON.stringify({
    account_number: params.accountNumber,
    chain_id: params.chainId,
    fee: { gas_fee: "0ugnot", gas_wanted: "0" },
    memo,
    msgs: [msg],
    sequence: params.sequence,
  });

  return [docCosmosFee, docTm2Fee];
}

export async function GET(req: NextRequest) {
  try {
    const address = (req.nextUrl.searchParams.get("address") || "").trim();
    if (!GNO_ADDR_RE.test(address)) {
      return NextResponse.json({ error: "Valid Gno bech32 address (g1...) required." }, { status: 400 });
    }
    const ip = getClientIp(req);
    const rate = await checkSlidingRateLimit(`authget:${ip}`, 15, 60);
    if (!rate.ok) {
      return NextResponse.json(
        { error: "Too many auth challenge requests." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }

    const challenge = await issueWalletNonceChallenge(address);
    return NextResponse.json({
      address: address.toLowerCase(),
      ...challenge,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to issue nonce challenge" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      address?: string;
      nonce?: string;
      pubKeyBase64?: string;
      signatureHex?: string;
      encodedTransaction?: string;
      chainId?: string;
      accountNumber?: string;
      sequence?: string;
    };

    const address = (body.address || "").trim();
    const nonce = (body.nonce || "").trim();
    if (!GNO_ADDR_RE.test(address) || !nonce) {
      return NextResponse.json({ error: "address and nonce are required." }, { status: 400 });
    }

    const ip = getClientIp(req);
    const rate = await checkSlidingRateLimit(`authpost:${ip}:${address.toLowerCase()}`, 10, 40);
    if (!rate.ok) {
      return NextResponse.json(
        { error: "Too many wallet auth attempts." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }

    const consumed = await consumeWalletNonceAtomic(nonce, address);
    if (!consumed) {
      return NextResponse.json(
        { verified: false, error: "Challenge nonce expired, unknown, or already consumed." },
        { status: 401 }
      );
    }

    let sigVerified = false;

    // Path 1: Direct secp256k1 compact 64-byte signature over canonical nonce challenge string
    if (body.pubKeyBase64 && body.signatureHex) {
      const pubBytes = new Uint8Array(Buffer.from(body.pubKeyBase64, "base64"));
      const sigBytes = new Uint8Array(
        Buffer.from(body.signatureHex.replace(/^0x/i, ""), "hex")
      );
      const derived = pubkeyToGnoAddress(pubBytes);
      const msgBytes = new TextEncoder().encode(`RealmForge Wallet Auth Nonce: ${nonce}`);
      if (
        derived &&
        derived.toLowerCase() === address.toLowerCase() &&
        verifySecp256k1CompactSig(msgBytes, sigBytes, pubBytes)
      ) {
        sigVerified = true;
      }
    }

    // Path 2: TM2 Adena SignTx encodedTransaction protobuf proof
    if (!sigVerified && body.encodedTransaction) {
      const txBytes = new Uint8Array(Buffer.from(body.encodedTransaction, "base64"));
      const { signatures, memo } = extractTxSignaturesAndMemo(txBytes);
      const memoContainsNonce = memo.includes(nonce);
      const matchingSig = signatures.find(
        (s) =>
          s.signatureBytes.length === 64 &&
          s.derivedAddress?.toLowerCase() === address.toLowerCase()
      );
      if (memoContainsNonce && matchingSig) {
        const docs = buildCandidateTm2SignDocs({
          address,
          nonce,
          chainId: body.chainId || "onyx-1",
          accountNumber: String(body.accountNumber ?? "0"),
          sequence: String(body.sequence ?? "0"),
        });
        sigVerified = docs.some((doc) =>
          verifySecp256k1CompactSig(
            new TextEncoder().encode(doc),
            matchingSig.signatureBytes,
            matchingSig.pubKeyBytes
          )
        );
      }
    }

    if (!sigVerified) {
      return NextResponse.json(
        {
          verified: false,
          error: "Invalid cryptographic secp256k1 signature or mismatched Bech32 address.",
        },
        { status: 401 }
      );
    }

    const authToken = signWalletAuthCookie({
      wallet: address.toLowerCase(),
      method: "ecdsa_nonce",
      nonceId: nonce,
      iat: Date.now(),
      exp: Date.now() + 86_400_000,
    });

    // Build response first and peek quota using a synthetic verified cookie check
    const peekReq = req;
    const quota = await peekAuthorizedQuota(peekReq, address.toLowerCase());
    const res = NextResponse.json({
      verified: true,
      wallet: address.toLowerCase(),
      tier: quota.payload.tier,
      serverRemaining: quota.payload.remaining,
    });

    res.cookies.set(WALLET_AUTH_COOKIE_NAME, authToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 86_400,
    });
    res.cookies.set(
      QUOTA_COOKIE_NAME,
      signQuotaCookie({
        ...quota.payload,
        wallet: address.toLowerCase(),
      }),
      {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 86_400,
      }
    );
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Wallet authentication failed" },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ cleared: true });
  res.cookies.delete(WALLET_AUTH_COOKIE_NAME);
  return res;
}
