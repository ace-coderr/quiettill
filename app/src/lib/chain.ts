import { defineChain } from "viem";
import { bscTestnet as base } from "viem/chains";

/** Public, key-less BSC testnet RPCs (browser-callable, CORS enabled). publicnode answers wide getLogs ranges. */
export const RPC_PRIMARY = "https://bsc-testnet-rpc.publicnode.com";
/** Archival endpoint used only for reading event logs (full history, 5,000 blocks per request). */
export const RPC_LOGS = "https://bsc-prebsc-dataseed.bnbchain.org";
export const RPC_FALLBACK = "https://data-seed-prebsc-2-s1.bnbchain.org:8545";

export const GWEI = 1_000_000_000n;

/** Some public RPCs estimate a 1 wei fee that validators never include, so every write pins 1 gwei. */
export const bscTestnet = defineChain({
  ...base,
  rpcUrls: { default: { http: [RPC_PRIMARY, RPC_FALLBACK] } },
  fees: { estimateFeesPerGas: async () => ({ maxFeePerGas: GWEI, maxPriorityFeePerGas: GWEI }) },
});

export const FEES = { maxFeePerGas: GWEI, maxPriorityFeePerGas: GWEI } as const;
export const FAUCET_URL = "https://www.bnbchain.org/en/testnet-faucet";
export const EXPLORER = "https://testnet.bscscan.com";
export const SOURCIFY = "https://sourcify.dev/#/lookup";
export const REPO_URL = "https://github.com/ace-coderr/quiettill";
