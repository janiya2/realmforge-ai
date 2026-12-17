export interface AdenaAccountData {
  address: string;
  coins: string;
  publicKey?: {
    type?: string;
    value?: string;
  };
  accountNumber?: string;
  sequence?: string;
  status?: string;
}

export interface AdenaResponse<T = unknown> {
  code?: number;
  status: "success" | "failure";
  type?: string;
  message?: string;
  data?: T;
}

export interface AdenaTxResult {
  hash?: string;
  txHash?: string;
  deliver_tx?: {
    hash?: string;
  };
}

export interface AdenaSignArbitraryData {
  signed?: {
    chain_id?: string;
    account_number?: string;
    sequence?: string;
    fee?: { amount?: unknown[]; gas?: string };
    msgs?: Array<{
      type?: string;
      value?: {
        signer?: string;
        data?: string;
        origin?: string;
        purpose?: string;
      };
    }>;
    memo?: string;
  };
  signature?: {
    pubKey?: { typeUrl?: string; value?: string };
    signature?: string;
  };
}

export interface AdenaProvider {
  AddEstablish: (siteName: string) => Promise<AdenaResponse>;
  SwitchNetwork?: (chainId: string) => Promise<AdenaResponse>;
  GetAccount: () => Promise<AdenaResponse<AdenaAccountData>>;
  SignArbitrary?: (params: {
    signer: string;
    data: string;
    purpose: string;
  }) => Promise<AdenaResponse<AdenaSignArbitraryData>>;
  SignTx?: (payload: {
    messages: Array<{ type: string; value: Record<string, unknown> }>;
    gasFee: number;
    gasWanted: number;
    memo?: string;
  }) => Promise<AdenaResponse<{ encodedTransaction?: string }>>;
  DoContract: (payload: {
    messages: Array<{ type: string; value: Record<string, unknown> }>;
    gasFee: number;
    gasWanted: number;
    memo?: string;
  }) => Promise<AdenaResponse<AdenaTxResult>>;
}

type WindowWithAdena = Window & { adena?: AdenaProvider };

export interface PackageFileEntry {
  name: string;
  body: string;
}

export function isAdenaInstalled(): boolean {
  return typeof window !== "undefined" && Boolean((window as WindowWithAdena).adena);
}

function getAdena(): AdenaProvider {
  const provider = typeof window !== "undefined" ? (window as WindowWithAdena).adena : undefined;
  if (!provider) {
    throw new Error("Adena Wallet extension is not installed.");
  }
  return provider;
}

function withAdenaTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  });
}

function isAdenaUserRejection(msg?: string): boolean {
  const lower = (msg || "").toLowerCase();
  return (
    lower.includes("reject") ||
    lower.includes("denied") ||
    lower.includes("cancel") ||
    lower.includes("declin") ||
    lower.includes("user closed")
  );
}

export async function switchAdenaNetwork(targetNetwork: "onyx-1" | "gnoland-1"): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const adena = (window as WindowWithAdena).adena;
  if (!adena || typeof adena.SwitchNetwork !== "function") return false;
  try {
    const res = await withAdenaTimeout(
      Promise.resolve(adena.SwitchNetwork(targetNetwork)),
      10_000,
      "SwitchNetwork timed out"
    );
    return res?.status === "success";
  } catch {
    return false;
  }
}

export async function connectAdenaWallet(
  targetNetwork: "onyx-1" | "gnoland-1" = "onyx-1"
): Promise<AdenaAccountData> {
  const adena = getAdena();
  const establishRes = await withAdenaTimeout(
    adena.AddEstablish("RealmForge AI — Remix IDE & Token Studio for Gno.land"),
    25_000,
    "Adena connection prompt timed out — close any open Adena Side Panel (×) or pending popup, unlock Adena, and retry."
  );
  if (
    establishRes?.status === "failure" &&
    establishRes.type !== "ALREADY_CONNECTED" &&
    !String(establishRes.message || "").toLowerCase().includes("already connected")
  ) {
    throw new Error(establishRes.message || "Adena connection was rejected.");
  }

  // Best-effort switch to active IDE network if supported by extension
  await switchAdenaNetwork(targetNetwork);

  const res: AdenaResponse<AdenaAccountData> = await withAdenaTimeout(
    adena.GetAccount(),
    15_000,
    "Adena GetAccount timed out — unlock Adena Wallet and retry."
  );
  if (res?.status !== "success" || !res.data?.address) {
    throw new Error(res?.message || "Failed to fetch Adena account.");
  }
  return res.data;
}

export async function tryGetSilentAdenaAccount(
  timeoutMs = 2500
): Promise<AdenaAccountData | null> {
  if (typeof window === "undefined") return null;
  const adena = (window as WindowWithAdena).adena;
  if (!adena || typeof adena.GetAccount !== "function") return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      adena.GetAccount(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (res && res.status === "success" && res.data?.address) {
      return res.data;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function parseUgnotFromCoins(coinsStr?: string): number {
  if (!coinsStr) return 0;
  const match = coinsStr.match(/(\d+)\s*ugnot/i);
  return match ? Number(match[1]) : 0;
}

export function formatGnot(ugnot: number): string {
  return (ugnot / 1_000_000).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

const ADENA_CONTRACT_TIMEOUT_MS = 90_000;

type AdenaContractPayload = Parameters<AdenaProvider["DoContract"]>[0];

async function executeAdenaContract(
  payload: AdenaContractPayload,
  defaultError: string
): Promise<{ txHash: string; raw: AdenaResponse<AdenaTxResult> }> {
  const adena = getAdena();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  // Adena can leave DoContract unresolved if the user clicks "View on GnoScan" without clicking Close.
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        new Error(
          "Adena response timed out — close any open Adena Side Panel (×) or extension popup (or click Unlock UI) and retry."
        )
      );
    }, ADENA_CONTRACT_TIMEOUT_MS);
  });

  try {
    const res = await Promise.race([adena.DoContract(payload), timeoutPromise]);
    if (res?.status !== "success") {
      throw new Error(res?.message || defaultError);
    }
    const txHash =
      res.data?.hash || res.data?.txHash || res.data?.deliver_tx?.hash || JSON.stringify(res.data);
    return { txHash: String(txHash), raw: res };
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

export async function callGnoRealmFunction(params: {
  caller: string;
  pkgPath: string;
  func: string;
  args: string[];
  sendUgnot?: number;
  memo?: string;
}): Promise<{ txHash: string; raw: AdenaResponse<AdenaTxResult> }> {
  const sendStr =
    params.sendUgnot && params.sendUgnot > 0 ? `${Math.floor(params.sendUgnot)}ugnot` : "";

  return executeAdenaContract(
    {
      messages: [
        {
          type: "/vm.m_call",
          value: {
            caller: params.caller,
            send: sendStr,
            pkg_path: params.pkgPath,
            func: params.func,
            args: params.args,
          },
        },
      ],
      gasFee: 1000000,
      gasWanted: 5000000,
      memo: params.memo || "Executed via RealmForge AI",
    },
    "Transaction rejected or failed in Adena."
  );
}

export async function deployGnoPackage(params: {
  creator: string;
  pkgName: string;
  pkgPath: string;
  files: PackageFileEntry[];
  depositUgnot?: number;
  gasFeeUgnot?: number;
  memo?: string;
}): Promise<{ txHash: string; pkgPath: string; raw: AdenaResponse<AdenaTxResult> }> {
  const deposit =
    params.depositUgnot && params.depositUgnot > 0
      ? `${Math.floor(params.depositUgnot)}ugnot`
      : "5000000ugnot";

  const gasFee =
    params.gasFeeUgnot && params.gasFeeUgnot > 0 ? Math.floor(params.gasFeeUgnot) : 500000;

  // GnoVM MemPackage.ValidateBasic requires files sorted strictly by ASCII filename
  const sortedFiles = [...params.files].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  );

  const result = await executeAdenaContract(
    {
      messages: [
        {
          type: "/vm.m_addpkg",
          value: {
            creator: params.creator,
            deposit,
            package: {
              name: params.pkgName,
              path: params.pkgPath,
              files: sortedFiles,
            },
          },
        },
      ],
      gasFee,
      gasWanted: 25000000,
      memo: params.memo || "Deployed with RealmForge AI",
    },
    "Package deployment failed in Adena."
  );

  return { ...result, pkgPath: params.pkgPath };
}

export async function sendUgnotTransfer(params: {
  fromAddress: string;
  toAddress: string;
  amountUgnot: number;
  memo?: string;
}): Promise<{ txHash: string; raw: AdenaResponse<AdenaTxResult> }> {
  const cleanUgnot = Math.max(1, Math.floor(params.amountUgnot));
  return executeAdenaContract(
    {
      messages: [
        {
          type: "/bank.MsgSend",
          value: {
            from_address: params.fromAddress,
            to_address: params.toAddress,
            amount: `${cleanUgnot}ugnot`,
          },
        },
      ],
      gasFee: 100000,
      gasWanted: 2000000,
    memo: params.memo || "RealmForge AI Plan Upgrade (Onyx-1 Testnet)",
    },
    "GNOT transfer rejected or failed in Adena."
  );
}

export type AdenaWalletChallengeProof =
  | {
      kind: "arbitrary";
      arbitraryProof: AdenaSignArbitraryData;
    }
  | {
      kind: "signtx";
      encodedTransaction: string;
    };

export interface AdenaChallengeSignResult {
  proof: AdenaWalletChallengeProof | null;
  error?: string;
  rejected?: boolean;
}

export const ADENA_AUTH_SIGN_PURPOSE = "auth/SignIn";

function isAdenaSignArbitraryUnsupported(type?: string, msg?: string): boolean {
  const lowerType = (type || "").toLowerCase();
  const lowerMsg = (msg || "").toLowerCase();
  return (
    lowerType.includes("unsupported") ||
    lowerMsg.includes("unsupported") ||
    lowerMsg.includes("not supported") ||
    lowerMsg.includes("ledger") ||
    lowerMsg.includes("multisig")
  );
}

/**
 * Requests an off-chain cryptographic signature proving wallet ownership:
 * 1. Prefers Adena `SignArbitrary` (`sign/MsgSignData` with `purpose: "auth/SignIn"`, Fee: None, works even with 0 GNOT).
 * 2. Falls back to non-broadcast `SignTx` ONLY when `SignArbitrary` is unavailable/unsupported
 *    and the account holds >= 0.1 GNOT so Adena's network-fee validator enables Approve.
 */
export async function signWalletChallengeDetailed(
  address: string,
  challengeMessage: string,
  balanceUgnot = 0
): Promise<AdenaChallengeSignResult> {
  if (typeof window === "undefined") {
    return { proof: null, error: "Wallet signing is only available in the browser." };
  }
  const adena = (window as WindowWithAdena).adena;
  if (!adena) {
    return { proof: null, error: "Adena Wallet extension was not detected." };
  }

  let primaryError: string | undefined;
  let shouldFallbackToSignTx = typeof adena.SignArbitrary !== "function";

  if (typeof adena.SignArbitrary === "function") {
    try {
      const res = await withAdenaTimeout(
        adena.SignArbitrary({
          signer: address,
          data: challengeMessage,
          purpose: ADENA_AUTH_SIGN_PURPOSE,
        }),
        45_000,
        "Adena signature prompt timed out — if Adena's Chrome Side Panel is open on the right, close it (×) and click Retry."
      );
      if (res?.status === "success" && res.data?.signature?.signature) {
        return { proof: { kind: "arbitrary", arbitraryProof: res.data } };
      }
      const nestedErr = (res?.data as { error?: string } | undefined)?.error;
      const msg = nestedErr || res?.message || "Adena SignArbitrary did not complete.";
      if (isAdenaUserRejection(msg)) {
        return {
          proof: null,
          rejected: true,
          error: `Wallet authentication rejected in Adena (${msg}). Approve the free signature challenge before checkout.`,
        };
      }
      primaryError = msg;
      shouldFallbackToSignTx = isAdenaSignArbitraryUnsupported(res?.type, msg);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err || "Adena SignArbitrary failed");
      if (isAdenaUserRejection(msg)) {
        return {
          proof: null,
          rejected: true,
          error: `Wallet authentication cancelled in Adena (${msg}).`,
        };
      }
      primaryError = msg;
      shouldFallbackToSignTx = isAdenaSignArbitraryUnsupported(undefined, msg);
    }
  }

  // Fallback ONLY for Adena/Ledger builds lacking SignArbitrary support: requires >= 0.1 GNOT
  if (!shouldFallbackToSignTx || typeof adena.SignTx !== "function" || balanceUgnot < 100_000) {
    return {
      proof: null,
      error:
        primaryError ||
        "Adena could not open the wallet authentication prompt. Close any open Adena Side Panel (×), unlock Adena, and retry.",
    };
  }

  try {
    const res = await withAdenaTimeout(
      adena.SignTx({
        messages: [
          {
            type: "/bank.MsgSend",
            value: {
              from_address: address,
              to_address: address,
              amount: "1ugnot",
            },
          },
        ],
        gasFee: 100_000,
        gasWanted: 2_000_000,
        memo: challengeMessage,
      }),
      45_000,
      "Adena SignTx prompt timed out — close any open Adena Side Panel (×) and retry."
    );
    if (res?.status === "success" && res.data?.encodedTransaction) {
      return { proof: { kind: "signtx", encodedTransaction: res.data.encodedTransaction } };
    }
    const fallbackMsg = res?.message || primaryError || "Adena signature failed.";
    return {
      proof: null,
      rejected: isAdenaUserRejection(fallbackMsg),
      error: fallbackMsg,
    };
  } catch (err: unknown) {
    const fallbackMsg = err instanceof Error ? err.message : String(err || primaryError || "Adena signature failed");
    return {
      proof: null,
      rejected: isAdenaUserRejection(fallbackMsg),
      error: fallbackMsg,
    };
  }
}

export async function signWalletChallengeWithAdena(
  address: string,
  challengeMessage: string,
  balanceUgnot = 0
): Promise<AdenaWalletChallengeProof | null> {
  const res = await signWalletChallengeDetailed(address, challengeMessage, balanceUgnot);
  return res.proof;
}
