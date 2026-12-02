import { NextRequest, NextResponse } from "next/server";

const RPC_URL = (
  process.env.NEXT_PUBLIC_GNO_RPC_URL || "https://rpc.onyx.testnets.gno.land"
).replace(/\/$/, "");

function decodeBase64(b64?: string | null): string {
  if (!b64) return "";
  return Buffer.from(b64, "base64").toString("utf-8");
}

function encodeHexData(str: string): string {
  return "0x" + Buffer.from(str, "utf-8").toString("hex");
}

async function abciQuery(abciPath: string, dataStr: string): Promise<{ data: string; error: string | null }> {
  const url = `${RPC_URL}/abci_query?path=${encodeURIComponent(`"${abciPath}"`)}&data=${encodeHexData(dataStr)}`;
  const res = await fetch(url, { cache: "no-store" });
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

  try {
    if (action === "status") {
      const res = await fetch(`${RPC_URL}/status`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Status HTTP ${res.status}`);
      const json = await res.json();
      return NextResponse.json({
        network: json?.result?.node_info?.network || "onyx-1",
        moniker: json?.result?.node_info?.moniker || "onyx-rpc",
        latestBlockHeight: json?.result?.sync_info?.latest_block_height || "0",
      });
    }

    if (action === "balance") {
      const address = (searchParams.get("address") || "").trim();
      if (!/^g1[a-z0-9]{20,}$/i.test(address)) {
        return NextResponse.json({ error: "Invalid Gno address format" }, { status: 400 });
      }
      const { data, error } = await abciQuery(`bank/balances/${address}`, "");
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
      const res = await abciQuery("vm/qfile", filePath);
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
      const res = await abciQuery("vm/qrender", normalized);
      return NextResponse.json({ rendered: res.data, error: res.error });
    }

    if (action === "inspect") {
      const rawPath = (searchParams.get("path") || "").trim().replace(/\/+$/, "");
      const [pkgPath, subRender = ""] = rawPath.split(":");
      if (!pkgPath.startsWith("gno.land/")) {
        return NextResponse.json({ error: "Realm path must start with gno.land/r/ or gno.land/p/" }, { status: 400 });
      }

      const [fileListRes, funcsRes, renderRes] = await Promise.all([
        abciQuery("vm/qfile", pkgPath),
        abciQuery("vm/qfuncs", pkgPath),
        abciQuery("vm/qrender", `${pkgPath}:${subRender}`),
      ]);

      if (fileListRes.error) {
        return NextResponse.json(
          { error: `Realm not found on onyx-1 (${fileListRes.error})` },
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
        const srcRes = await abciQuery("vm/qfile", `${pkgPath}/${primaryFileName}`);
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

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Gno RPC request failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, path, expr } = body || {};
    if (action !== "qeval" || !path || !expr) {
      return NextResponse.json({ error: "Provide action='qeval', path, and expr" }, { status: 400 });
    }
    const cleanPath = String(path).trim();
    const payload = `${cleanPath}.${String(expr).trim()}`;
    const res = await abciQuery("vm/qeval", payload);
    if (res.error) {
      return NextResponse.json({ error: res.error }, { status: 400 });
    }
    return NextResponse.json({ result: res.data });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "qeval failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
