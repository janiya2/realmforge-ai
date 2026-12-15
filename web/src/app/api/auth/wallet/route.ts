import { NextRequest, NextResponse } from "next/server";
import type { AdenaSignArbitraryData } from "@/lib/adena";
import {
  QUOTA_COOKIE_NAME,
  WALLET_AUTH_COOKIE_NAME,
  buildAdenaArbitrarySignBytes,
  buildSecureCookieOptions,
  checkAuthorizedRateLimit,
  consumeWalletNonceAtomic,
  extractBankMsgSendsFromTxBytes,
  extractTxSignaturesAndMemo,
  issueWalletNonceChallenge,
  peekAuthorizedQuota,
  pubkeyToGnoAddress,
  readBoundedJson,
  signQuotaCookie,
  signWalletAuthCookie,
  verifySecp256k1CompactSig,
} from "@/lib/server-guard";

const MAX_WALLET_AUTH_BYTES = 32 * 1024;

const GNO_ADDR_RE = /^g1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/i;

function buildCandidateTm2SignDocs(params: {
  address: string;
  nonce: string;
  amountStr: string;
  gasFee: string;
  gasWanted: string;
  chainId: string;
  accountNumber: string;
  sequence: string;
}): string[] {
  const msg = {
    type: "/bank.MsgSend",
    value: {
      amount: params.amountStr,
      from_address: params.address,
      to_address: params.address,
    },
  };
  const memo = `RealmForge Wallet Auth Nonce: ${params.nonce}`;
  const feeNumeric = params.gasFee.match(/^(\d+)([a-zA-Z]+)$/);
  const cosmosFeeAmount = feeNumeric
    ? [{ amount: feeNumeric[1], denom: feeNumeric[2] }]
    : [{ amount: "0", denom: "ugnot" }];

  // Canonical TM2 / Cosmos Amino sorted JSON sign docs across Adena extension variants
  const docCosmosFee = JSON.stringify({
    account_number: params.accountNumber,
    chain_id: params.chainId,
    fee: { amount: cosmosFeeAmount, gas: params.gasWanted },
    memo,
    msgs: [msg],
    sequence: params.sequence,
  });

  const docTm2Fee = JSON.stringify({
    account_number: params.accountNumber,
    chain_id: params.chainId,
    fee: { gas_fee: params.gasFee, gas_wanted: params.gasWanted },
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
    const rate = await checkAuthorizedRateLimit(req, "authget", 15, 60);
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
    const parsedReq = await readBoundedJson<{
      address?: string;
      nonce?: string;
      pubKeyBase64?: string;
      signatureHex?: string;
      encodedTransaction?: string;
      arbitraryProof?: AdenaSignArbitraryData;
      chainId?: string;
      accountNumber?: string;
      sequence?: string;
    }>(req, MAX_WALLET_AUTH_BYTES);
    if (!parsedReq.ok) {
      return NextResponse.json({ error: parsedReq.error }, { status: parsedReq.status });
    }
    const body = parsedReq.data;

    const address = (body.address || "").trim();
    const nonce = (body.nonce || "").trim();
    if (!GNO_ADDR_RE.test(address) || !nonce) {
      return NextResponse.json({ error: "address and nonce are required." }, { status: 400 });
    }

    const rate = await checkAuthorizedRateLimit(req, "authpost", 10, 40);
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
    const challengeMsg = `RealmForge Wallet Auth Nonce: ${nonce}`;

    // Path 0: Adena SignArbitrary (modern std.SignDataPayload with origin+purpose, or legacy ADR-036, Fee: None)
    if (body.arbitraryProof) {
      const proof = body.arbitraryProof;
      const pubB64 = proof.signature?.pubKey?.value?.trim() || "";
      const sigB64 = proof.signature?.signature?.trim() || "";
      const chainIdSigned = proof.signed?.chain_id?.trim() || "";
      const msgs = proof.signed?.msgs;
      const msg0 = Array.isArray(msgs) && msgs.length === 1 ? msgs[0] : undefined;
      const msgSigner = (msg0?.value?.signer || "").trim();
      const rawDataField = typeof msg0?.value?.data === "string" ? msg0.value.data : "";
      const msgOrigin = (msg0?.value?.origin || "").trim();
      const msgPurpose = (msg0?.value?.purpose || "").trim();

      const isModernAdena = msgOrigin.length > 0 && msgPurpose.length > 0;
      let originBound = !isModernAdena;
      if (isModernAdena) {
        try {
          const parsedOrigin = new URL(msgOrigin);
          const reqOrigin = req.headers.get("origin")?.trim();
          const reqHost =
            req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
            req.headers.get("host")?.trim();
          originBound =
            (parsedOrigin.protocol === "https:" || parsedOrigin.protocol === "http:") &&
            (!reqOrigin || reqOrigin === msgOrigin) &&
            (!reqHost || parsedOrigin.host === reqHost);
        } catch {
          originBound = false;
        }
      }

      const dataMatches = isModernAdena
        ? rawDataField === challengeMsg && msgPurpose === "auth/SignIn"
        : rawDataField.length > 0 && Buffer.from(rawDataField, "base64").toString("utf8") === challengeMsg;

      if (
        pubB64 &&
        sigB64 &&
        chainIdSigned.length > 0 &&
        msg0?.type === "sign/MsgSignData" &&
        msgSigner.toLowerCase() === address.toLowerCase() &&
        originBound &&
        dataMatches
      ) {
        const pubBytes = new Uint8Array(Buffer.from(pubB64, "base64"));
        const sigBytes = new Uint8Array(Buffer.from(sigB64, "base64"));
        const derived = pubkeyToGnoAddress(pubBytes);
        const signBytes = buildAdenaArbitrarySignBytes({
          chainId: chainIdSigned,
          signer: msgSigner,
          message: challengeMsg,
          ...(isModernAdena ? { origin: msgOrigin, purpose: msgPurpose } : {}),
        });
        if (
          derived &&
          derived.toLowerCase() === address.toLowerCase() &&
          verifySecp256k1CompactSig(signBytes, sigBytes, pubBytes)
        ) {
          sigVerified = true;
        }
      }
    }

    // Path 1: Direct secp256k1 compact 64-byte signature over canonical nonce challenge string
    if (!sigVerified && body.pubKeyBase64 && body.signatureHex) {
      const pubBytes = new Uint8Array(Buffer.from(body.pubKeyBase64, "base64"));
      const sigBytes = new Uint8Array(
        Buffer.from(body.signatureHex.replace(/^0x/i, ""), "hex")
      );
      const derived = pubkeyToGnoAddress(pubBytes);
      const msgBytes = new TextEncoder().encode(challengeMsg);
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
      const { signatures, memo, gasWanted, gasFee } = extractTxSignaturesAndMemo(txBytes);
      const sends = extractBankMsgSendsFromTxBytes(txBytes);
      const memoContainsNonce = memo.includes(nonce);
      const matchingSig = signatures.find(
        (s) =>
          s.signatureBytes.length === 64 &&
          s.derivedAddress?.toLowerCase() === address.toLowerCase()
      );
      if (memoContainsNonce && matchingSig) {
        const amountCandidates = Array.from(
          new Set([
            ...sends.map((s) => `${s.ugnotAmount}ugnot`),
            "1ugnot",
            "0ugnot",
          ])
        );
        const feeCandidates = Array.from(new Set([gasFee, "100000ugnot", "0ugnot"]));
        const docs = amountCandidates.flatMap((amountStr) =>
          feeCandidates.flatMap((candidateGasFee) =>
            buildCandidateTm2SignDocs({
              address,
              nonce,
              amountStr,
              gasFee: candidateGasFee,
              gasWanted,
              chainId: body.chainId || "onyx-1",
              accountNumber: String(body.accountNumber ?? "0"),
              sequence: String(body.sequence ?? "0"),
            })
          )
        );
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

    const quota = await peekAuthorizedQuota(req, address.toLowerCase(), address.toLowerCase());
    const res = NextResponse.json({
      verified: true,
      wallet: address.toLowerCase(),
      tier: quota.payload.tier,
      serverRemaining: quota.payload.remaining,
    });

    res.cookies.set(WALLET_AUTH_COOKIE_NAME, authToken, buildSecureCookieOptions(req, 86_400));
    res.cookies.set(
      QUOTA_COOKIE_NAME,
      signQuotaCookie({
        ...quota.payload,
        wallet: address.toLowerCase(),
      }),
      buildSecureCookieOptions(req, 7 * 86_400)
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
