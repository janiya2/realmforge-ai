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
      value?: { signer?: string; data?: string };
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

export async function connectAdenaWallet(): Promise<AdenaAccountData> {
  const adena = getAdena();
  await adena.AddEstablish("RealmForge AI — Remix IDE & Token Studio for Gno.land");

  // Best-effort switch to onyx-1 testnet if supported by extension
  try {
    if (typeof adena.SwitchNetwork === "function") {
      await adena.SwitchNetwork("onyx-1");
    }
  } catch {
    // Ignore if already on onyx-1 or user manually manages network
  }

  const res: AdenaResponse<AdenaAccountData> = await adena.GetAccount();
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
          "Adena response timed out — close any open Adena popup (or click Unlock UI) and retry."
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
  memo?: string;
}): Promise<{ txHash: string; pkgPath: string; raw: AdenaResponse<AdenaTxResult> }> {
  const deposit =
    params.depositUgnot && params.depositUgnot > 0
      ? `${Math.floor(params.depositUgnot)}ugnot`
      : "5000000ugnot";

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
      gasFee: 2000000,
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

/**
 * Requests an off-chain cryptographic signature proving wallet ownership:
 * 1. Prefers Adena `SignArbitrary` (ADR-036 `sign/MsgSignData`, Fee: None, works even with 0 GNOT).
 * 2. Falls back to non-broadcast `SignTx` ONLY when the account holds >= 0.1 GNOT so Adena's
 *    network-fee validator enables Approve (with 0-fee SignTx disabled by Adena UI).
 */
export async function signWalletChallengeWithAdena(
  address: string,
  challengeMessage: string,
  balanceUgnot = 0
): Promise<AdenaWalletChallengeProof | null> {
  if (typeof window === "undefined") return null;
  const adena = (window as WindowWithAdena).adena;
  if (!adena) return null;

  if (typeof adena.SignArbitrary === "function") {
    try {
      const res = await adena.SignArbitrary({
        signer: address,
        data: challengeMessage,
      });
      if (res?.status === "success" && res.data?.signature?.signature) {
        return { kind: "arbitrary", arbitraryProof: res.data };
      }
      return null;
    } catch {
      return null;
    }
  }

  // Fallback for Adena builds lacking SignArbitrary: requires non-zero gasFee/amount for Approve UI
  if (typeof adena.SignTx !== "function" || balanceUgnot < 100_000) {
    return null;
  }

  try {
    const res = await adena.SignTx({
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
    });
    if (res?.status === "success" && res.data?.encodedTransaction) {
      return { kind: "signtx", encodedTransaction: res.data.encodedTransaction };
    }
    return null;
  } catch {
    return null;
  }
}
