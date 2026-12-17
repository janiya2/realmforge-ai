import { NextRequest, NextResponse } from "next/server";
import {
  checkAuthorizedRateLimit,
  decodeTxMessagesSummary,
  isValidGnoNetworkParam,
  readBoundedJson,
  resolveAllowedGnoRpc,
} from "@/lib/server-guard";

const MAX_RPC_POST_BYTES = 8 * 1024;
const MAX_EXPR_LEN = 512;
const GNO_PATH_RE = /^gno\.land\/[rp]\/[a-zA-Z0-9_./:-]{1,220}$/;

function decodeBase64(b64?: string | null): string {
  if (!b64) return "";
  return Buffer.from(b64, "base64").toString("utf-8");
}

function encodeHexData(str: string): string {
  return "0x" + Buffer.from(str, "utf-8").toString("hex");
}

async function abciQuery(
  rpcUrl: string,
  abciPath: string,
  dataStr: string
): Promise<{ data: string; error: string | null }> {
  const url = `${rpcUrl}/abci_query?path=${encodeURIComponent(`"${abciPath}"`)}&data=${encodeHexData(dataStr)}`;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!res.ok) {
    throw new Error(`RPC HTTP ${res.status}`);
  }
  const json = await res.json();
  const rb = json?.result?.response?.ResponseBase;
  if (!rb) {
    throw new Error("Malformed ABCI response");
  }
  const errObj = rb.Error;
  const errMsg = errObj
    ? typeof errObj === "string"
      ? errObj
      : rb.Log || errObj["@type"] || JSON.stringify(errObj)
    : null;
  return {
    data: decodeBase64(rb.Data),
    error: errMsg,
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const action = searchParams.get("action") || "status";
  const rawNetwork = searchParams.get("network");
  if (!isValidGnoNetworkParam(rawNetwork)) {
    return NextResponse.json(
      { error: "Unsupported Gno network (allowed: onyx-1, gnoland-1)." },
      { status: 400 }
    );
  }
  const { network, rpcUrl, label } = resolveAllowedGnoRpc(rawNetwork);

  try {
    const rate = await checkAuthorizedRateLimit(req, "gno-rpc", 60, 900);
    if (!rate.ok) {
      return NextResponse.json(
        { error: `RPC rate limit exceeded. Retry in ${rate.retryAfterSec}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }
    if (action === "status") {
      const res = await fetch(`${rpcUrl}/status`, {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`Status HTTP ${res.status}`);
      const json = await res.json();
      return NextResponse.json({
        network: json?.result?.node_info?.network || network,
        moniker: json?.result?.node_info?.moniker || `${network}-rpc`,
        latestBlockHeight: json?.result?.sync_info?.latest_block_height || "0",
      });
    }

    if (action === "balance") {
      const address = (searchParams.get("address") || "").trim();
      if (!/^g1[a-z0-9]{20,}$/i.test(address)) {
        return NextResponse.json({ error: "Invalid Gno address format" }, { status: 400 });
      }
      const { data, error } = await abciQuery(rpcUrl, `bank/balances/${address}`, "");
      if (error) {
        return NextResponse.json({ ugnot: 0, gnotFormatted: "0.00", raw: error });
      }
      const match = data.match(/(\d+)\s*ugnot/i);
      const ugnot = match ? Number(match[1]) : 0;
      const gnotFormatted = (ugnot / 1_000_000).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      });
      return NextResponse.json({ ugnot, gnotFormatted, raw: data });
    }

    if (action === "file") {
      const filePath = (searchParams.get("path") || "").trim();
      if (!filePath.startsWith("gno.land/")) {
        return NextResponse.json({ error: "Path must start with gno.land/" }, { status: 400 });
      }
      const res = await abciQuery(rpcUrl, "vm/qfile", filePath);
      if (res.error) {
        return NextResponse.json({ error: res.error, content: "" }, { status: 404 });
      }
      return NextResponse.json({ content: res.data });
    }

    if (action === "render") {
      const renderPath = (searchParams.get("path") || "").trim();
      if (!renderPath.startsWith("gno.land/")) {
        return NextResponse.json({ error: "Path must start with gno.land/" }, { status: 400 });
      }
      const normalized = renderPath.includes(":") ? renderPath : `${renderPath}:`;
      const res = await abciQuery(rpcUrl, "vm/qrender", normalized);
      return NextResponse.json({ rendered: res.data, error: res.error });
    }

    if (action === "inspect") {
      const rawPath = (searchParams.get("path") || "").trim().replace(/\/+$/, "");
      const [pkgPath, subRender = ""] = rawPath.split(":");
      if (!pkgPath.startsWith("gno.land/")) {
        return NextResponse.json({ error: "Realm path must start with gno.land/r/ or gno.land/p/" }, { status: 400 });
      }

      const [fileListRes, funcsRes, renderRes] = await Promise.all([
        abciQuery(rpcUrl, "vm/qfile", pkgPath),
        abciQuery(rpcUrl, "vm/qfuncs", pkgPath),
        abciQuery(rpcUrl, "vm/qrender", `${pkgPath}:${subRender}`),
      ]);

      if (fileListRes.error) {
        return NextResponse.json(
          { error: `Realm not found on ${label} (${fileListRes.error})` },
          { status: 404 }
        );
      }

      const files = fileListRes.data
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

      const primaryFileName =
        files.find((f) => f.endsWith(".gno") && !f.endsWith("_test.gno") && !f.endsWith("_filetest.gno")) ||
        files[0] ||
        "";

      let primarySource = "";
      if (primaryFileName) {
        const srcRes = await abciQuery(rpcUrl, "vm/qfile", `${pkgPath}/${primaryFileName}`);
        primarySource = srcRes.data;
      }

      let funcs = [];
      try {
        funcs = funcsRes.data ? JSON.parse(funcsRes.data) : [];
      } catch {
        funcs = [];
      }

      return NextResponse.json({
        realmPath: pkgPath,
        files,
        primaryFileName,
        primarySource,
        funcs,
        rendered: renderRes.data || "",
      });
    }

    if (action === "tx") {
      const rawHash = (searchParams.get("hash") || "").trim();
      const noPrefix = rawHash.replace(/^0x/i, "");
      let hashHex = "";
      if (/^[0-9a-f]{64}$/i.test(noPrefix)) {
        hashHex = noPrefix.toUpperCase();
      } else {
        try {
          const decodedHash = Buffer.from(rawHash, "base64");
          if (decodedHash.length === 32) {
            hashHex = decodedHash.toString("hex").toUpperCase();
          }
        } catch {
          // ignore
        }
      }
      if (!hashHex) {
        return NextResponse.json({ error: `Valid 64-hex ${label} TxHash is required.` }, { status: 400 });
      }

      const rpcRes = await fetch(`${rpcUrl}/tx?hash=${encodeURIComponent(`0x${hashHex}`)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      if (!rpcRes.ok) {
        return NextResponse.json({ error: `${label} /tx lookup failed (HTTP ${rpcRes.status})` }, { status: 404 });
      }
      const txJson = await rpcRes.json();
      const txResult = txJson?.result;
      if (!txResult || !txResult.tx_result) {
        return NextResponse.json({ error: `Transaction not found on ${label}.` }, { status: 404 });
      }

      const rb = txResult.tx_result.ResponseBase || {};
      const errObj = rb.Error;
      const errMsg = errObj
        ? typeof errObj === "string"
          ? errObj
          : rb.Log || errObj["@type"] || JSON.stringify(errObj)
        : null;
      const logStr = String(rb.Log || "");
      const gasWanted = Number(txResult.tx_result.GasWanted || 0);
      const gasUsed = Number(txResult.tx_result.GasUsed || 0);
      const gasEfficiencyPct =
        gasWanted > 0 ? Math.round((gasUsed / gasWanted) * 1000) / 10 : 0;
      const rawEvents = Array.isArray(rb.Events) ? rb.Events : [];

      let decodedTx: ReturnType<typeof decodeTxMessagesSummary> = {
        messages: [],
        memo: "",
        gasWanted: String(gasWanted),
        gasFee: "",
        signers: [],
      };
      if (typeof txResult.tx === "string" && txResult.tx.length > 0) {
        const txBytes = new Uint8Array(Buffer.from(txResult.tx, "base64"));
        decodedTx = decodeTxMessagesSummary(txBytes);
      }

      return NextResponse.json({
        txHash: hashHex,
        height: String(txResult.height || "0"),
        index: Number(txResult.index ?? 0),
        success: !errMsg && !/success:false/i.test(logStr),
        error: errMsg,
        log: logStr,
        data: decodeBase64(rb.Data),
        gasWanted,
        gasUsed,
        gasEfficiencyPct,
        events: rawEvents,
        messages: decodedTx.messages,
        memo: decodedTx.memo,
        gasFee: decodedTx.gasFee,
        signers: decodedTx.signers,
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Gno RPC request failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const rate = await checkAuthorizedRateLimit(req, "gno-rpc-eval", 30, 450);
    if (!rate.ok) {
      return NextResponse.json(
        { error: `RPC eval rate limit exceeded. Retry in ${rate.retryAfterSec}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }
    const parsedReq = await readBoundedJson<{
      action?: unknown;
      network?: unknown;
      path?: unknown;
      expr?: unknown;
      allowNotFound?: unknown;
    }>(req, MAX_RPC_POST_BYTES);
    if (!parsedReq.ok) {
      return NextResponse.json({ error: parsedReq.error }, { status: parsedReq.status });
    }
    const { action, network: reqNetwork, path, expr, allowNotFound } = parsedReq.data;
    if (!isValidGnoNetworkParam(reqNetwork)) {
      return NextResponse.json(
        { error: "Unsupported Gno network (allowed: onyx-1, gnoland-1)." },
        { status: 400 }
      );
    }
    const { rpcUrl } = resolveAllowedGnoRpc(reqNetwork);
    if (action !== "qeval" || typeof path !== "string" || typeof expr !== "string") {
      return NextResponse.json({ error: "Provide action='qeval', path, and expr strings" }, { status: 400 });
    }
    const cleanPath = path.trim();
    const cleanExpr = expr.trim();
    if (!GNO_PATH_RE.test(cleanPath)) {
      return NextResponse.json({ error: "Invalid Gno realm or package path" }, { status: 400 });
    }
    if (!cleanExpr || cleanExpr.length > MAX_EXPR_LEN) {
      return NextResponse.json(
        { error: `Expression must be 1..${MAX_EXPR_LEN} characters` },
        { status: 400 }
      );
    }
    const payload = `${cleanPath}.${cleanExpr}`;
    const res = await abciQuery(rpcUrl, "vm/qeval", payload);
    if (res.error) {
      if (allowNotFound === true) {
        return NextResponse.json({ result: "", missing: true, error: res.error });
      }
      return NextResponse.json({ error: res.error }, { status: 400 });
    }
    return NextResponse.json({ result: res.data });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "qeval failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
