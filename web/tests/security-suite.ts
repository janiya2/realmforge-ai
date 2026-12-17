import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { NextRequest } from "next/server";
import {
  analyzeGnoGasAndStorage,
  deriveSelfAttestedBadge,
  isValidSha256Digest,
  normalizePackageHeader,
  runStaticGnoAudit,
  sha256SyncHex,
  verifySha256SelfTest,
} from "../src/lib/gno-analyzer";
import {
  WALLET_AUTH_COOKIE_NAME,
  atomicAcquireTxClaimLock,
  atomicClaimTxAndGrantCredits,
  buildAdenaArbitrarySignBytes,
  buildSecureCookieOptions,
  checkAndConsumeGlobalAiBudget,
  checkAndConsumeGlobalHackathonBudget,
  checkAuthorizedRateLimit,
  consumeWalletNonceAtomic,
  decodeTxMessagesSummary,
  extractBankMsgSendsFromTxBytes,
  extractTxSignaturesAndMemo,
  getClientIp,
  getClientKey,
  grantVerifiedCreditsInLedger,
  hasDedicatedHmacSecret,
  isAiCircuitBreakerTripped,
  isValidGnoNetworkParam,
  issueWalletNonceChallenge,
  pubkeyToGnoAddress,
  readBoundedJson,
  readWalletAuthCookie,
  reserveAuthorizedQuotaSpend,
  resolveAllowedGnoRpc,
  resolveAuthenticatedLedgerKey,
  signAuditReportProvenance,
  signWalletAuthCookie,
  validateOnyxRpcTxResponse,
  validateProductionSecurityEnv,
  verifySecp256k1CompactSig,
} from "../src/lib/server-guard";
import { REALMFORGE_TREASURY_ADDRESS } from "../src/lib/wallet-vault";

function encodeVarint(n: number): number[] {
  const bytes: number[] = [];
  let v = n >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return bytes;
}

function encodeLengthField(fieldNum: number, payload: Uint8Array): Uint8Array {
  const tag = encodeVarint((fieldNum << 3) | 2);
  const len = encodeVarint(payload.length);
  const out = new Uint8Array(tag.length + len.length + payload.length);
  out.set(tag, 0);
  out.set(len, tag.length);
  out.set(payload, tag.length + len.length);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function resolveRepoFile(relPath: string): string {
  const candidates = [
    path.resolve(process.cwd(), "..", relPath),
    path.resolve(process.cwd(), relPath),
    path.resolve(__dirname, "../../..", relPath),
    path.resolve(__dirname, "../../../..", relPath),
  ];
  const hit = candidates.find((p) => fs.existsSync(p));
  if (!hit) {
    throw new Error(`Could not locate ${relPath} from cwd=${process.cwd()}`);
  }
  return hit;
}

function generateCompressedKeyPair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "secp256k1",
  });
  const pubDer = publicKey.export({ type: "spki", format: "der" });
  const rawUncompressed = pubDer.subarray(pubDer.length - 65);
  const prefixByte = rawUncompressed[64] & 1 ? 0x03 : 0x02;
  const compressed = new Uint8Array(
    Buffer.concat([Buffer.from([prefixByte]), rawUncompressed.subarray(1, 33)])
  );
  const address = pubkeyToGnoAddress(compressed);
  assert.ok(address && address.startsWith("g1"), "Expected valid g1 Bech32 address");
  return { privateKey, compressed, address };
}

test("Issue #07: pure TS FIPS 180-4 SHA-256 matches Node crypto across vectors", () => {
  assert.equal(verifySha256SelfTest(), true);
  for (const sample of [
    "",
    "abc",
    "The quick brown fox jumps over the lazy dog",
    "package realmforge\nfunc Render(path string) string { return \"ok\" }\n",
  ]) {
    const expected = `sha256:${crypto.createHash("sha256").update(sample, "utf8").digest("hex")}`;
    assert.equal(sha256SyncHex(sample), expected);
    assert.equal(isValidSha256Digest(expected), true);
  }
  assert.equal(isValidSha256Digest("fnv32:deadbeef"), false);
  assert.equal(isValidSha256Digest("sha256:tooshort"), false);
});

test("Issue #04: function-scoped analyzer flags unprotected function even when sibling is guarded", async () => {
  const mixedContract = `package mixed_test

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"gno.land/p/nt/avl/v0"
)

var store avl.Tree

func SafeAction(cur realm, key string) {
	runtime.AssertOriginCall()
	caller := cur.Previous().Address()
	store.Set(key, caller.String())
}

func UnprotectedDrain(cur realm, to address, amount int64) {
	stdBanker := banker.NewBanker(banker.BankerTypeRealmSend, cur)
	stdBanker.SendCoins(cur.Address(), to, chain.Coins{{"ugnot", amount}})
}

func Render(path string) string { return "ok" }
`;

  const report = await runStaticGnoAudit(mixedContract, "mixed.gno");
  const authFinding = report.findings.find(
    (f) => f.rule === "GNO-AUTH-01" && f.message.includes("UnprotectedDrain")
  );
  const boundsFinding = report.findings.find(
    (f) => f.rule === "GNO-INPUT-BOUNDS" && f.message.includes("UnprotectedDrain")
  );

  assert.ok(authFinding, "Expected GNO-AUTH-01 on UnprotectedDrain despite SafeAction having AssertOriginCall");
  assert.equal(authFinding.line, 18);
  assert.ok(boundsFinding, "Expected GNO-INPUT-BOUNDS on UnprotectedDrain for unvalidated int64 amount");
  assert.equal(deriveSelfAttestedBadge(95), "SELF_ATTESTED_PASS");
  assert.equal(deriveSelfAttestedBadge(72), "REVIEW_RECOMMENDED");
  assert.equal(deriveSelfAttestedBadge(40), "HIGH_RISK");
});

test("Issue #03 & Overflow Fix: realmforge.gno enforces MaxSafeFaucetDrip & passes with SELF_ATTESTED_PASS", async () => {
  const realmPath = resolveRepoFile("realms/realmforge/realmforge.gno");
  const src = fs.readFileSync(realmPath, "utf8");
  assert.match(src, /MaxSafeFaucetDrip\s+int64\s*=\s*MaxInt64\s*\/\s*DefaultMaxFaucetClaims/);
  assert.match(src, /faucet\s*>\s*MaxSafeFaucetDrip/);

  const report = await runStaticGnoAudit(src, "realmforge.gno");
  assert.equal(
    report.findings.some((f) => f.severity === "critical"),
    false,
    `Unexpected critical findings: ${JSON.stringify(report.findings)}`
  );
  assert.equal(report.badge, "SELF_ATTESTED_PASS");
  assert.ok(report.score >= 85, `Expected score >= 85, got ${report.score}`);
  assert.ok(report.exportedFuncs.includes("PublishAuditAttested"));
  assert.ok(report.exportedFuncs.includes("GetAuditHistoryPage"));
  assert.ok(report.exportedFuncs.includes("SetFaucetCap"));
});

test("Real Onyx-1 Fixture & Protobuf Decoder: derives sender Bech32 from embedded pubkey & blocks memo spoofing", () => {
  const enc = (s: string) => new TextEncoder().encode(s);

  // 1. Live Onyx-1 Block #1555865 secp256k1 compressed pubkey extracted from TX 7B0F915A...
  const realOnyxPub = new Uint8Array(
    Buffer.from("026fe67078247abf43fb42bdaceb457eeaccc6e7ba56210d4d273ba1da45ca2ba5", "hex")
  );
  assert.equal(
    pubkeyToGnoAddress(realOnyxPub),
    "g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp",
    "Onyx-1 compressed secp256k1 pubkey must derive exact deployer address"
  );

  // 2. Signed Onyx-1 /bank.MsgSend TX fixture + forged /vm.m_call memo spoof check
  const signer = generateCompressedKeyPair();
  const fakeMemo = `Fake /bank.MsgSend ${signer.address} ${REALMFORGE_TREASURY_ADDRESS} 250000ugnot`;
  const vmCallAny = concatBytes([
    encodeLengthField(1, enc("/vm.m_call")),
    encodeLengthField(2, encodeLengthField(1, enc(signer.address))),
  ]);
  const spoofTxBytes = concatBytes([
    encodeLengthField(1, vmCallAny),
    encodeLengthField(4, enc(fakeMemo)),
  ]);
  assert.equal(extractBankMsgSendsFromTxBytes(spoofTxBytes).length, 0);

  const msgSendValue = concatBytes([
    encodeLengthField(1, enc(signer.address)),
    encodeLengthField(2, enc(REALMFORGE_TREASURY_ADDRESS)),
    encodeLengthField(3, enc("250000ugnot")),
  ]);
  const msgSendAny = concatBytes([
    encodeLengthField(1, enc("/bank.MsgSend")),
    encodeLengthField(2, msgSendValue),
  ]);
  const pubAny = concatBytes([
    encodeLengthField(1, enc("/tm.PubKeySecp256k1")),
    encodeLengthField(2, encodeLengthField(1, signer.compressed)),
  ]);
  const dummySigBytes = new Uint8Array(64).fill(0xab);
  const sigEntry = concatBytes([
    encodeLengthField(1, pubAny),
    encodeLengthField(2, dummySigBytes),
  ]);
  const fullOnyxStyleTx = concatBytes([
    encodeLengthField(1, msgSendAny),
    encodeLengthField(3, sigEntry),
    encodeLengthField(4, enc("RealmForge Pro Upgrade")),
  ]);

  const decodedSends = extractBankMsgSendsFromTxBytes(fullOnyxStyleTx);
  const { signatures, memo } = extractTxSignaturesAndMemo(fullOnyxStyleTx);
  assert.equal(decodedSends.length, 1);
  assert.equal(decodedSends[0].fromAddress, signer.address);
  assert.equal(decodedSends[0].toAddress, REALMFORGE_TREASURY_ADDRESS);
  assert.equal(decodedSends[0].ugnotAmount, 250_000);
  assert.equal(signatures[0]?.derivedAddress, signer.address);
  assert.equal(memo, "RealmForge Pro Upgrade");
});

test("Issue #06 Crypto Auth & Impersonation Block: nonce challenges & paid wallets enforce ownership", async () => {
  const owner = generateCompressedKeyPair();
  const challenge = await issueWalletNonceChallenge(owner.address);

  // Sign canonical challenge string with secp256k1 compact signature
  const msgBytes = new TextEncoder().encode(challenge.message);
  const sig64 = new Uint8Array(
    crypto.sign("sha256", msgBytes, { key: owner.privateKey, dsaEncoding: "ieee-p1363" })
  );

  // Verify signature + consume single-use nonce atomically
  assert.equal(verifySecp256k1CompactSig(msgBytes, sig64, owner.compressed), true);
  assert.equal(await consumeWalletNonceAtomic(challenge.nonce, owner.address), true);
  // Single-use nonce replay MUST fail
  assert.equal(await consumeWalletNonceAtomic(challenge.nonce, owner.address), false);

  // Verify Adena SignArbitrary (modern std.SignDataPayload + legacy ADR-036) byte serialization & ECDSA check
  const pinnedModernVector = Buffer.from(
    buildAdenaArbitrarySignBytes({
      chainId: "gnoland-1",
      signer: "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5",
      message: 'Sign in to <gno.land> & "Gnoland"\npath: C:\\gno\nnonce: 9UQVko4o',
      origin: "https://gno.land",
      purpose: "auth/SignIn",
    })
  ).toString("utf8");
  assert.equal(
    pinnedModernVector,
    '{"account_number":"0","chain_id":"gnoland-1","fee":{"amount":[],"gas":"0"},"memo":"",' +
      '"msgs":[{"type":"sign/MsgSignData","value":{"data":"Sign in to \\u003cgno.land\\u003e \\u0026 \\"Gnoland\\"\\npath: C:\\\\gno\\nnonce: 9UQVko4o",' +
      '"origin":"https://gno.land","purpose":"auth/SignIn","signer":"g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"}}],"sequence":"0"}'
  );
  const pinnedVector = Buffer.from(
    buildAdenaArbitrarySignBytes({
      chainId: "gnoland-1",
      signer: "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5",
      message: "hello",
    })
  ).toString("utf8");
  assert.equal(
    pinnedVector,
    '{"account_number":"0","chain_id":"gnoland-1","fee":{"amount":[],"gas":"0"},"memo":"","msgs":[{"type":"sign/MsgSignData","value":{"data":"aGVsbG8=","signer":"g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"}}],"sequence":"0"}'
  );
  const arbSignBytes = buildAdenaArbitrarySignBytes({
    chainId: "onyx-1",
    signer: owner.address,
    message: challenge.message,
    origin: "https://realmforge-ai-two.vercel.app",
    purpose: "auth/SignIn",
  });
  const arbSig64 = new Uint8Array(
    crypto.sign("sha256", arbSignBytes, { key: owner.privateKey, dsaEncoding: "ieee-p1363" })
  );
  assert.equal(verifySecp256k1CompactSig(arbSignBytes, arbSig64, owner.compressed), true);

  // Grant paid credits to owner wallet
  await grantVerifiedCreditsInLedger({
    ipKey: "ip:198.51.100.1",
    walletAddress: owner.address,
    tierId: "pro",
    addCredits: 200_000,
  });

  // Attackers sending x-realmforge-wallet header WITHOUT matching signed auth cookie CANNOT access owner's paid ledger!
  const unauthResolution = resolveAuthenticatedLedgerKey({
    ip: "198.51.100.99",
    requestedWallet: owner.address,
    authenticatedWallet: null,
  });
  assert.equal(unauthResolution.walletAuthenticated, false);
  assert.equal(unauthResolution.ledgerKey, "ip:198.51.100.99");

  const fakeReq = {
    headers: new Headers({
      "x-forwarded-for": "198.51.100.99",
      "x-realmforge-wallet": owner.address,
    }),
    cookies: { get: () => undefined },
  } as unknown as NextRequest;

  const attackerReserve = await reserveAuthorizedQuotaSpend(fakeReq, owner.address, 350);
  assert.equal(attackerReserve.walletAuthenticated, false);
  assert.equal(attackerReserve.tier, "free");
  assert.ok(attackerReserve.remaining <= 10_000, "Attacker must only spend free IP credits, not 200K Pro credits");

  // Legitimate owner WITH valid signed auth cookie accesses authenticated Pro wallet credits
  const validCookie = signWalletAuthCookie({
    wallet: owner.address,
    method: "ecdsa_nonce",
    nonceId: challenge.nonce,
    iat: Date.now(),
    exp: Date.now() + 60_000,
  });
  const authedReq = {
    headers: new Headers({
      "x-forwarded-for": "198.51.100.99",
      "x-realmforge-wallet": owner.address,
    }),
    cookies: {
      get: (name: string) =>
        name === WALLET_AUTH_COOKIE_NAME ? { value: validCookie } : undefined,
    },
  } as unknown as NextRequest;

  const ownerReserve = await reserveAuthorizedQuotaSpend(authedReq, owner.address, 350);
  assert.equal(ownerReserve.walletAuthenticated, true);
  assert.equal(ownerReserve.tier, "pro");
  assert.ok(ownerReserve.remaining > 150_000);
});

test("Issue #06 Concurrent Replay Protection: strictly 1 concurrent claim succeeds for same TX hash", async () => {
  const uniqueHash = `0x${crypto.randomBytes(32).toString("hex").toUpperCase()}`;
  const attempts = await Promise.all([
    atomicAcquireTxClaimLock(uniqueHash, {
      wallet: "g1test",
      tier: "pro",
      height: "1559000",
      claimedAt: Date.now(),
    }),
    atomicAcquireTxClaimLock(uniqueHash, {
      wallet: "g1test",
      tier: "pro",
      height: "1559000",
      claimedAt: Date.now(),
    }),
    atomicAcquireTxClaimLock(uniqueHash, {
      wallet: "g1test",
      tier: "pro",
      height: "1559000",
      claimedAt: Date.now(),
    }),
  ]);
  const successes = attempts.filter((r) => r.ok).length;
  assert.equal(successes, 1, "Exactly 1 concurrent TX claim must succeed");
});

test("Issue #03 provenance: signAuditReportProvenance generates deterministic HMAC digest", () => {
  const sig = signAuditReportProvenance({
    sourceHash: sha256SyncHex("package demo"),
    reportHash: sha256SyncHex("{\"score\":95}"),
    score: 95,
    model: "gemini-2.5-flash",
  });
  assert.match(sig, /^hmac-sha256:[0-9a-f]{32}$/);
});

test("Deployment Intel: normalizePackageHeader matches re-namespaced deploys & decodeTxMessagesSummary parses /vm.m_addpkg", () => {
  const srcA = "package realmforge\n\nimport \"chain\"\n\nfunc Hello() string { return \"hi\" }\n";
  const srcB = "package realmforge_v803\n\nimport \"chain\"\n\nfunc Hello() string { return \"hi\" }\n";
  assert.equal(sha256SyncHex(normalizePackageHeader(srcA)), sha256SyncHex(normalizePackageHeader(srcB)));
  assert.notEqual(sha256SyncHex(normalizePackageHeader(srcA)), sha256SyncHex(normalizePackageHeader(srcA + "// diff")));

  const enc = (s: string) => new TextEncoder().encode(s);
  const signer = generateCompressedKeyPair();
  const memPkg = concatBytes([
    encodeLengthField(1, enc("realmforge_v803")),
    encodeLengthField(2, enc("gno.land/r/test/realmforge_v803")),
  ]);
  const addPkgVal = concatBytes([
    encodeLengthField(1, enc(signer.address)),
    encodeLengthField(2, memPkg),
  ]);
  const addPkgAny = concatBytes([
    encodeLengthField(1, enc("/vm.m_addpkg")),
    encodeLengthField(2, addPkgVal),
  ]);
  const feeObj = encodeLengthField(2, enc("1000000ugnot"));
  const pubAny = concatBytes([
    encodeLengthField(1, enc("/tm.PubKeySecp256k1")),
    encodeLengthField(2, encodeLengthField(1, signer.compressed)),
  ]);
  const sigEntry = concatBytes([
    encodeLengthField(1, pubAny),
    encodeLengthField(2, new Uint8Array(64).fill(0x22)),
  ]);
  const txBytes = concatBytes([
    encodeLengthField(1, addPkgAny),
    encodeLengthField(2, feeObj),
    encodeLengthField(3, sigEntry),
    encodeLengthField(4, enc("Deploy realmforge_v803")),
  ]);

  const decoded = decodeTxMessagesSummary(txBytes);
  assert.equal(decoded.messages.length, 1);
  assert.equal(decoded.messages[0].typeUrl, "/vm.m_addpkg");
  assert.equal(decoded.messages[0].from, signer.address);
  assert.equal(decoded.messages[0].pkgPath, "gno.land/r/test/realmforge_v803");
  assert.equal(decoded.memo, "Deploy realmforge_v803");
  assert.equal(decoded.gasFee, "1000000ugnot");
  assert.deepEqual(decoded.signers, [signer.address]);
});

test("GnoVM Optimizer: detects gas/storage bottlenecks & evaluates clean realmforge.gno", () => {
  const noisyGno = `package slowrealm
var balances = map[string]int64{}
var entries []string
func BuildReport(items []string) string {
  out := ""
  for i := 0; i < len(entries); i++ {
    out += ufmt.Sprintf("%d:%s,", i, items[i])
  }
  a := tree.Get("alpha")
  b := tree.Get("alpha")
  _ = balances
  _, _ = a, b
  return out
}`;
  const noisyReport = analyzeGnoGasAndStorage(noisyGno);
  assert.ok(noisyReport.efficiencyScore < 85, `Expected penalty on noisy Gno code, got ${noisyReport.efficiencyScore}`);
  assert.ok(noisyReport.findings.some((f) => f.category === "Memory"), "Expected string += loop finding");
  assert.ok(noisyReport.findings.some((f) => f.category === "Storage"), "Expected avl.Tree/pagination finding");

  const optimalGno = `package fastrealm
import (
  "strings"
  "gno.land/p/nt/avl/v0"
)
var ledger = avl.NewTree()
func SumAndFormat(items []string) string {
  var sb strings.Builder
  total := int64(0)
  for _, item := range items {
    total += 1
    sb.WriteString(item)
  }
  return sb.String()
}`;
  const optimalReport = analyzeGnoGasAndStorage(optimalGno);
  assert.ok(optimalReport.efficiencyScore >= 90, `Expected Grade A score >= 90, got ${optimalReport.efficiencyScore}`);
  assert.equal(optimalReport.maintainabilityGrade, "A");

  const realmPath = resolveRepoFile("realms/realmforge/realmforge.gno");
  const cleanSrc = fs.readFileSync(realmPath, "utf8");
  const cleanReport = analyzeGnoGasAndStorage(cleanSrc);
  assert.ok(cleanReport.metrics.avlTrees > 0, "Expected avl.Tree detection in realmforge.gno");
  assert.ok(cleanReport.metrics.stringBuilders > 0, "Expected strings.Builder detection in realmforge.gno");
  assert.ok(cleanReport.findings.some((f) => f.id === "OPT-STR-LOOP"), "Expected genuine Render loop concat finding in realmforge.gno");
});

test("Hardening Issues #01, #03 & #06: rejects onchain_tx auth cookies, requires dedicated HMAC secret & Redis in prod", () => {
  // 1. Legacy onchain_tx session cookie MUST be rejected even if validly signed with HMAC
  const forgedLegacyCookie = signWalletAuthCookie({
    wallet: "g1victimwallet0000000000000000000000000000",
    method: "onchain_tx" as never,
    nonceId: "0xdeadbeef",
    iat: Date.now(),
    exp: Date.now() + 60_000,
  });
  const legacyReq = {
    headers: new Headers({ "x-forwarded-for": "198.51.100.44" }),
    cookies: {
      get: (name: string) =>
        name === WALLET_AUTH_COOKIE_NAME ? { value: forgedLegacyCookie } : undefined,
    },
  } as unknown as NextRequest;
  assert.equal(readWalletAuthCookie(legacyReq), null, "Must reject legacy onchain_tx cookies");

  // Valid ecdsa_nonce cookie succeeds
  const validNonceCookie = signWalletAuthCookie({
    wallet: "g1validowner000000000000000000000000000000",
    method: "ecdsa_nonce",
    nonceId: "nonce-123",
    iat: Date.now(),
    exp: Date.now() + 60_000,
  });
  const validReq = {
    headers: new Headers({ "x-forwarded-for": "198.51.100.44" }),
    cookies: {
      get: (name: string) =>
        name === WALLET_AUTH_COOKIE_NAME ? { value: validNonceCookie } : undefined,
    },
  } as unknown as NextRequest;
  assert.equal(
    readWalletAuthCookie(validReq)?.wallet,
    "g1validowner000000000000000000000000000000"
  );

  // 2. GEMINI_API_KEY alone does NOT count as a dedicated HMAC secret
  assert.equal(
    hasDedicatedHmacSecret({ NODE_ENV: "production", GEMINI_API_KEY: "AIzaSyFakeKey1234567890" }),
    false
  );
  assert.equal(
    hasDedicatedHmacSecret({
      NODE_ENV: "production",
      REALMFORGE_QUOTA_SECRET: "0123456789abcdef0123456789abcdef",
    }),
    true
  );

  // 3. Production fail-closed checks reject missing HMAC secret and missing Upstash Redis
  const missingSecret = validateProductionSecurityEnv({
    NODE_ENV: "production",
    UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "tok",
    GEMINI_API_KEY: "should-never-fallback",
  });
  assert.equal(missingSecret.ok, false);

  const missingRedis = validateProductionSecurityEnv({
    NODE_ENV: "production",
    REALMFORGE_QUOTA_SECRET: "0123456789abcdef0123456789abcdef",
  });
  assert.equal(missingRedis.ok, false);

  const validProd = validateProductionSecurityEnv({
    NODE_ENV: "production",
    REALMFORGE_QUOTA_SECRET: "0123456789abcdef0123456789abcdef",
    UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
    UPSTASH_REDIS_REST_TOKEN: "tok",
  });
  assert.equal(validProd.ok, true);
});

test("Hardening Issues #04 & #05: atomic claim+grant prevents split-brain & header rotation cannot bypass IP rate limit", async () => {
  // 1. Issue #04: 3 concurrent claim+grant attempts for one txHash grant credits strictly ONCE
  const owner = generateCompressedKeyPair();
  const uniqueTx = `0x${crypto.randomBytes(32).toString("hex").toUpperCase()}`;
  const results = await Promise.all([
    atomicClaimTxAndGrantCredits({
      hashParam: uniqueTx,
      record: { wallet: owner.address, tier: "pro", height: "1590001", claimedAt: Date.now() },
      ipKey: "ip:198.51.100.88",
      walletAddress: owner.address,
      tierId: "pro",
      addCredits: 250_000,
    }),
    atomicClaimTxAndGrantCredits({
      hashParam: uniqueTx,
      record: { wallet: owner.address, tier: "pro", height: "1590001", claimedAt: Date.now() },
      ipKey: "ip:198.51.100.88",
      walletAddress: owner.address,
      tierId: "pro",
      addCredits: 250_000,
    }),
    atomicClaimTxAndGrantCredits({
      hashParam: uniqueTx,
      record: { wallet: owner.address, tier: "pro", height: "1590001", claimedAt: Date.now() },
      ipKey: "ip:198.51.100.88",
      walletAddress: owner.address,
      tierId: "pro",
      addCredits: 250_000,
    }),
  ]);
  const wins = results.filter((r) => r.ok);
  assert.equal(wins.length, 1, "Atomic claim+grant must succeed strictly once");
  if (wins[0].ok) {
    assert.ok(wins[0].payload.remaining >= 250_000 && wins[0].payload.remaining <= 260_000);
  }

  // 2. Issue #05: Spoofing different x-realmforge-wallet headers from same IP still hits IP limit
  const testIp = `198.51.100.${Math.floor(Math.random() * 200) + 10}`;
  const spoofReq = (hdrWallet: string) =>
    ({
      headers: new Headers({
        "x-forwarded-for": testIp,
        "x-realmforge-wallet": hdrWallet,
      }),
      cookies: { get: () => undefined },
    }) as unknown as NextRequest;

  // Verify getClientKey ignores unauthenticated header completely
  assert.equal(getClientKey(spoofReq("g1spoof000000000000000000000000000000000")), testIp);

  const r1 = await checkAuthorizedRateLimit(spoofReq("g1fakeA"), "testscope", 3, 20);
  const r2 = await checkAuthorizedRateLimit(spoofReq("g1fakeB"), "testscope", 3, 20);
  const r3 = await checkAuthorizedRateLimit(spoofReq("g1fakeC"), "testscope", 3, 20);
  const r4 = await checkAuthorizedRateLimit(spoofReq("g1fakeD"), "testscope", 3, 20);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r3.ok, true);
  assert.equal(r4.ok, false, "Header rotation must NOT bypass IP-based sliding rate limiter");
});

test("Hardening Polish: trusted IP priority, HTTPS secure cookies, and non-expiring paid wallet credits", () => {
  // 1. Platform-verified headers take strict priority over spoofable x-forwarded-for
  const vercelSpoofedReq = {
    headers: new Headers({
      "x-forwarded-for": "1.2.3.4, 5.6.7.8",
      "x-vercel-forwarded-for": "203.0.113.99",
    }),
    nextUrl: { protocol: "https:" },
  } as unknown as NextRequest;
  assert.equal(getClientIp(vercelSpoofedReq), "203.0.113.99");

  const cfReq = {
    headers: new Headers({
      "x-forwarded-for": "1.2.3.4",
      "cf-connecting-ip": "203.0.113.55",
      "x-forwarded-proto": "https",
    }),
  } as unknown as NextRequest;
  assert.equal(getClientIp(cfReq), "203.0.113.55");
  assert.equal(buildSecureCookieOptions(cfReq, 3600).secure, true);

  // Local HTTP development safely clears secure flag so curl/HTTP testing works cleanly
  const localHttpReq = {
    headers: new Headers({ host: "localhost:3006" }),
    nextUrl: { protocol: "http:" },
  } as unknown as NextRequest;
  if (!process.env.VERCEL && process.env.VERCEL_ENV !== "production") {
    assert.equal(buildSecureCookieOptions(localHttpReq, 3600).secure, false);
  }

  // 2. Verify Lua ledger keeps rf:q:w:<wallet> permanent via PERSIST (no 30-day expiry on paid credits)
  const guardSrc = fs.readFileSync(
    resolveRepoFile("web/src/lib/server-guard.ts"),
    "utf8"
  );
  assert.match(guardSrc, /local isWallet = string\.sub\(qKey, 1, 7\) == "rf:q:w:"/);
  assert.match(guardSrc, /redis\.call\("PERSIST", qKey\)/);
});

test("Final Backend Hardening: tx_result schema confirmation, provider-strict IP validation, and 413 body cap", async () => {
  // 1. Positive Onyx-1 /tx execution confirmation (accepts complete ResponseBase, rejects missing/failed)
  const validTxResp = validateOnyxRpcTxResponse({
    result: {
      height: "1578620",
      tx: "Cg==",
      tx_result: { ResponseBase: { Error: null, Log: "ok" } },
    },
  });
  assert.equal(validTxResp.ok, true);

  const missingTxResult = validateOnyxRpcTxResponse({
    result: { height: "1578620", tx: "Cg==" },
  });
  assert.equal(missingTxResult.ok, false);

  const failedRbError = validateOnyxRpcTxResponse({
    result: {
      height: "1578620",
      tx: "Cg==",
      tx_result: { ResponseBase: { Error: "insufficient funds", Log: "err" } },
    },
  });
  assert.equal(failedRbError.ok, false);

  const zeroHeight = validateOnyxRpcTxResponse({
    result: {
      height: "0",
      tx: "Cg==",
      tx_result: { ResponseBase: { Error: null } },
    },
  });
  assert.equal(zeroHeight.ok, false);

  const stringNonZeroCode = validateOnyxRpcTxResponse({
    result: {
      height: "1578620",
      tx: "Cg==",
      tx_result: { code: "1", ResponseBase: { Error: null } },
    },
  });
  assert.equal(stringNonZeroCode.ok, false);

  const emptyRb = validateOnyxRpcTxResponse({
    result: {
      height: "1578620",
      tx: "Cg==",
      tx_result: { ResponseBase: {} },
    },
  });
  assert.equal(emptyRb.ok, false);

  // Tendermint /tm2 /tx indexing miss wraps "Could not find tx result" inside "Internal error"
  const pendingTxResp = validateOnyxRpcTxResponse({
    error: {
      code: -32603,
      message: "Internal error",
      data: "Could not find tx result for hash #ABCD",
    },
  });
  assert.equal(pendingTxResp.ok, false);
  assert.ok(pendingTxResp.error.toLowerCase().includes("not found"));

  // 2. Vercel env ignores forged cf-connecting-ip / x-forwarded-for & unknown prod ignores untrusted forwarded headers
  const spoofedVercel = {
    headers: new Headers({
      "cf-connecting-ip": "198.51.100.250",
      "x-forwarded-for": "bad-injected-value",
      "x-vercel-forwarded-for": "203.0.113.77",
    }),
  } as unknown as NextRequest;
  assert.equal(getClientIp(spoofedVercel, { NODE_ENV: "production", VERCEL: "1" }), "203.0.113.77");

  const unknownProdHost = {
    headers: new Headers({
      "x-forwarded-for": "198.51.100.222",
      "cf-connecting-ip": "198.51.100.223",
    }),
  } as unknown as NextRequest;
  assert.equal(getClientIp(unknownProdHost, { NODE_ENV: "production" }), "local");

  const garbageHeader = {
    headers: new Headers({
      "x-forwarded-for": "not_an_ip_address_attack_key",
    }),
  } as unknown as NextRequest;
  assert.equal(getClientIp(garbageHeader, { NODE_ENV: "test" }), "local");

  // 3. Bounded JSON parser enforces hard byte cap (413 Payload Too Large)
  const oversizedBody = JSON.stringify({ code: "A".repeat(2048) });
  const oversizeReq = new Request("http://localhost/api/gno", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: oversizedBody,
  }) as unknown as NextRequest;
  const boundedRes = await readBoundedJson(oversizeReq, 1024);
  assert.equal(boundedRes.ok, false);
  if (!boundedRes.ok) {
    assert.equal(boundedRes.status, 413);
  }
});

test("Ledger Isolation & Cap Guard: anonymous IP credits never duplicate into wallets & cap overflow preserves TX", async () => {
  // 1. Anonymous IP receives large Hackathon credits; new wallets MUST stay strictly isolated from ipKey
  const sharedIpKey = `ip:198.51.100.${Math.floor(Math.random() * 150) + 20}`;
  await grantVerifiedCreditsInLedger({
    ipKey: sharedIpKey,
    tierId: "pro",
    addCredits: 500_000,
  });

  const walletA = generateCompressedKeyPair();
  const walletB = generateCompressedKeyPair();
  const txA = `0x${crypto.randomBytes(32).toString("hex").toUpperCase()}`;
  const txB = `0x${crypto.randomBytes(32).toString("hex").toUpperCase()}`;

  const grantA = await atomicClaimTxAndGrantCredits({
    hashParam: txA,
    record: { wallet: walletA.address, tier: "lite", height: "1595001", claimedAt: Date.now() },
    ipKey: sharedIpKey,
    walletAddress: walletA.address,
    tierId: "lite",
    addCredits: 40_000,
  });
  assert.equal(grantA.ok, true);
  if (grantA.ok) {
    // Starts cleanly at DEFAULT_FREE_CREDITS (10,000) + 40,000 = 50,000 (NOT 550,000 from sharedIpKey!)
    assert.equal(grantA.payload.remaining, 50_000);
  }

  const grantB = await atomicClaimTxAndGrantCredits({
    hashParam: txB,
    record: { wallet: walletB.address, tier: "lite", height: "1595002", claimedAt: Date.now() },
    ipKey: sharedIpKey,
    walletAddress: walletB.address,
    tierId: "lite",
    addCredits: 40_000,
  });
  assert.equal(grantB.ok, true);
  if (grantB.ok) {
    assert.equal(grantB.payload.remaining, 50_000);
  }

  // 2. Balance cap (2,000,000) MUST reject excess credit grants BEFORE locking TX hash
  const cappedWallet = generateCompressedKeyPair();
  await grantVerifiedCreditsInLedger({
    ipKey: sharedIpKey,
    walletAddress: cappedWallet.address,
    tierId: "pro",
    addCredits: 1_940_000, // 10_000 default + 1_940_000 = 1_950_000
  });

  const capTx = `0x${crypto.randomBytes(32).toString("hex").toUpperCase()}`;
  const overCapAttempt = await atomicClaimTxAndGrantCredits({
    hashParam: capTx,
    record: { wallet: cappedWallet.address, tier: "pro", height: "1595003", claimedAt: Date.now() },
    ipKey: sharedIpKey,
    walletAddress: cappedWallet.address,
    tierId: "pro",
    addCredits: 200_000, // 1_950_000 + 200_000 = 2_150_000 > 2_000_000
  });
  assert.equal(overCapAttempt.ok, false);
  if (!overCapAttempt.ok) {
    assert.equal(overCapAttempt.capacityExceeded, true);
  }

  // Because overCapAttempt did NOT lock capTx, a smaller tier fitting inside 2_000_000 succeeds cleanly
  const fitsAttempt = await atomicClaimTxAndGrantCredits({
    hashParam: capTx,
    record: { wallet: cappedWallet.address, tier: "lite", height: "1595003", claimedAt: Date.now() },
    ipKey: sharedIpKey,
    walletAddress: cappedWallet.address,
    tierId: "lite",
    addCredits: 40_000, // 1_950_000 + 40_000 = 1_990_000 <= 2_000_000
  });
  assert.equal(fitsAttempt.ok, true);
  if (fitsAttempt.ok) {
    assert.equal(fitsAttempt.payload.remaining, 1_990_000);
  }
});

test("Global AI & Hackathon Circuit Breaker: platform-wide daily caps and emergency kill-switch enforce strict bounds", async () => {
  // 1. Explicit emergency kill-switch or limit=0 MUST trip immediately
  assert.equal(isAiCircuitBreakerTripped({ REALMFORGE_AI_CIRCUIT_BREAKER: "1" }), true);
  assert.equal(isAiCircuitBreakerTripped({ REALMFORGE_GLOBAL_DAILY_AI_LIMIT: "0" }), true);
  assert.equal(isAiCircuitBreakerTripped({ REALMFORGE_GLOBAL_DAILY_AI_LIMIT: "1000" }), false);

  const tripped = await checkAndConsumeGlobalAiBudget(
    { REALMFORGE_AI_CIRCUIT_BREAKER: "true" },
    "2099-01-01-kill"
  );
  assert.equal(tripped.ok, false);
  assert.equal(tripped.reason, "circuit_breaker");

  // 2. Platform-wide daily Gemini inference cap blocks distributed abuse beyond configured limit
  const testDay = `test-${crypto.randomBytes(4).toString("hex")}`;
  const aiEnv: Partial<NodeJS.ProcessEnv> = { REALMFORGE_GLOBAL_DAILY_AI_LIMIT: "3" };
  for (let i = 1; i <= 3; i++) {
    const slot = await checkAndConsumeGlobalAiBudget(aiEnv, testDay);
    assert.equal(slot.ok, true);
    assert.equal(slot.used, i);
  }
  const aiExhausted = await checkAndConsumeGlobalAiBudget(aiEnv, testDay);
  assert.equal(aiExhausted.ok, false);
  assert.equal(aiExhausted.reason, "daily_budget_exhausted");
  assert.equal(aiExhausted.remaining, 0);

  // 3. Global daily Hackathon Pass cap blocks unbounded multi-IP Pro pass farming
  const hackEnv: Partial<NodeJS.ProcessEnv> = { REALMFORGE_GLOBAL_DAILY_HACKATHON_LIMIT: "2" };
  assert.equal((await checkAndConsumeGlobalHackathonBudget(hackEnv, testDay)).ok, true);
  assert.equal((await checkAndConsumeGlobalHackathonBudget(hackEnv, testDay)).ok, true);
  const hackExhausted = await checkAndConsumeGlobalHackathonBudget(hackEnv, testDay);
  assert.equal(hackExhausted.ok, false);
  assert.equal(hackExhausted.reason, "daily_budget_exhausted");
});

test("Dual-Network RPC Allowlist: permits onyx-1 & gnoland-1 only and blocks SSRF parameters", () => {
  assert.equal(isValidGnoNetworkParam(undefined), true);
  assert.equal(isValidGnoNetworkParam(""), true);
  assert.equal(isValidGnoNetworkParam("onyx-1"), true);
  assert.equal(isValidGnoNetworkParam("gnoland-1"), true);
  assert.equal(isValidGnoNetworkParam("https://evil.attacker.invalid"), false);
  assert.equal(isValidGnoNetworkParam("http://169.254.169.254/latest/meta-data"), false);
  assert.equal(isValidGnoNetworkParam("local-dev"), false);

  const onyxCfg = resolveAllowedGnoRpc("onyx-1");
  assert.equal(onyxCfg.network, "onyx-1");
  assert.match(onyxCfg.rpcUrl, /^https:\/\//);

  const mainnetCfg = resolveAllowedGnoRpc("gnoland-1");
  assert.equal(mainnetCfg.network, "gnoland-1");
  assert.equal(mainnetCfg.rpcUrl, "https://rpc.gno.land");

  const fallbackCfg = resolveAllowedGnoRpc("https://evil.example");
  assert.equal(fallbackCfg.network, "onyx-1");
});
