import { defineChain } from "viem";
import { bscTestnet as base } from "viem/chains";
import { GWEI, RPC_FALLBACK, RPC_PRIMARY } from "./consts";

export * from "./consts";

/** Some public RPCs estimate a 1 wei fee that validators never include, so every write pins 1 gwei. */
export const bscTestnet = defineChain({
  ...base,
  rpcUrls: { default: { http: [RPC_PRIMARY, RPC_FALLBACK] } },
  fees: { estimateFeesPerGas: async () => ({ maxFeePerGas: GWEI, maxPriorityFeePerGas: GWEI }) },
});

export const FEES = { maxFeePerGas: GWEI, maxPriorityFeePerGas: GWEI } as const;
