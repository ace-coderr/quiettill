/** Shared helpers for the QuietTill live scripts (BNB Smart Chain testnet, chain id 97). */
import { readFileSync } from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  http,
  type Account,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { bscTestnet as viemBscTestnet } from "viem/chains";

export const GWEI_1 = 1_000_000_000n;
export const ZERO_HANDLE: Hex = "0x0000000000000000000000000000000000000000000000000000000000000000";

export const USDC_MOCK: Address = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
export const CUSDC_MOCK: Address = "0xbD875FBC6048461f703691793049Da082CeF9e78";

export function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
  return v;
}

export function describeError(e: unknown): string {
  const err = e as { name?: string; code?: string; message?: string; cause?: unknown; shortMessage?: string };
  const parts = [`${err?.name ?? "Error"}${err?.code ? ` [${err.code}]` : ""}: ${err?.shortMessage ?? err?.message ?? String(e)}`];
  if (err?.cause) parts.push(`  caused by: ${describeError(err.cause)}`);
  return parts.join("\n");
}

/** Some public BSC testnet RPCs report a 1 wei fee estimate, which validators never include. Pin the price instead:
 *  1 gwei, or GAS_GWEI to pay less (0.11 is above what testnet asks today). */
const PRICE = process.env.GAS_GWEI ? BigInt(Math.round(Number(process.env.GAS_GWEI) * 1e9)) : GWEI_1;
export const chain = {
  ...viemBscTestnet,
  fees: { estimateFeesPerGas: async () => ({ maxFeePerGas: PRICE, maxPriorityFeePerGas: PRICE }) },
};

export function clients(rpc: string, account: Account): { publicClient: PublicClient; walletClient: WalletClient } {
  const publicClient = createPublicClient({ chain: viemBscTestnet, transport: http(rpc) });
  const walletClient = createWalletClient({ account, chain, transport: http(rpc) });
  return { publicClient: publicClient as PublicClient, walletClient };
}

export function artifact(name: string): { abi: any[]; bytecode: Hex } {
  const j = JSON.parse(readFileSync(`out/${name}.sol/${name}.json`, "utf8"));
  return { abi: j.abi, bytecode: j.bytecode.object as Hex };
}

export async function step<T>(label: string, fn: () => Promise<T>): Promise<T> {
  console.log(`\n=== ${label}`);
  try {
    return await fn();
  } catch (e) {
    console.error(`!! FAILED at "${label}"\n${describeError(e)}`);
    throw e;
  }
}
