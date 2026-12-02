import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  deriveSelfAttestedBadge,
  isValidSha256Digest,
  runStaticGnoAudit,
  sha256SyncHex,
  verifySha256SelfTest,
} from "../src/lib/gno-analyzer";
import {
  extractBankMsgSendsFromTxBytes,
  signAuditReportProvenance,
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

test("Issue #03 & Core Contract: realmforge.gno passes strict static audit with SELF_ATTESTED_PASS", async () => {
  const realmPath = resolveRepoFile("realms/realmforge/realmforge.gno");
  const src = fs.readFileSync(realmPath, "utf8");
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

test("Issue #06: protobuf MsgSend decoder blocks memo spoofing and verifies structured fields", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const attacker = "g1attacker00000000000000000000000000000000";

  // 1. Spoof TX: /vm.m_call with fake "/bank.MsgSend" + treasury + "250000ugnot" placed inside MEMO (field 4)
  const vmCallValue = concatBytes([encodeLengthField(1, enc(attacker))]);
  const vmCallAny = concatBytes([
    encodeLengthField(1, enc("/vm.m_call")),
    encodeLengthField(2, vmCallValue),
  ]);
  const fakeMemo = `Fake /bank.MsgSend ${attacker} ${REALMFORGE_TREASURY_ADDRESS} 250000ugnot`;
  const spoofTxBytes = concatBytes([
    encodeLengthField(1, vmCallAny),
    encodeLengthField(4, enc(fakeMemo)),
  ]);

  const spoofDecoded = extractBankMsgSendsFromTxBytes(spoofTxBytes);
  assert.equal(spoofDecoded.length, 0, "Memo spoofing payload must NEVER parse as a /bank.MsgSend");

  // 2. Authentic TM2 /bank.MsgSend protobuf TX
  const msgSendValue = concatBytes([
    encodeLengthField(1, enc(attacker)),
    encodeLengthField(2, enc(REALMFORGE_TREASURY_ADDRESS)),
    encodeLengthField(3, enc("250000ugnot")),
  ]);
  const msgSendAny = concatBytes([
    encodeLengthField(1, enc("/bank.MsgSend")),
    encodeLengthField(2, msgSendValue),
  ]);
  const realTxBytes = concatBytes([
    encodeLengthField(1, msgSendAny),
    encodeLengthField(4, enc("RealmForge Pro Upgrade")),
  ]);

  const decoded = extractBankMsgSendsFromTxBytes(realTxBytes);
  assert.equal(decoded.length, 1);
  assert.equal(decoded[0].fromAddress, attacker);
  assert.equal(decoded[0].toAddress, REALMFORGE_TREASURY_ADDRESS);
  assert.equal(decoded[0].ugnotAmount, 250_000);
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
