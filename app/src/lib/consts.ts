/** Plain constants with no library behind them, so the page shell can use them without loading viem. */

/** Public, key-less BSC testnet RPCs (browser-callable, CORS enabled). publicnode answers wide getLogs ranges. */
export const RPC_PRIMARY = "https://bsc-testnet-rpc.publicnode.com";
/** Archival endpoint used only for reading event logs (full history, 5,000 blocks per request). */
export const RPC_LOGS = "https://bsc-prebsc-dataseed.bnbchain.org";
export const RPC_FALLBACK = "https://data-seed-prebsc-2-s1.bnbchain.org:8545";

export const GWEI = 1_000_000_000n;
export const FAUCET_URL = "https://www.bnbchain.org/en/testnet-faucet";
export const EXPLORER = "https://testnet.bscscan.com";
export const SOURCIFY = "https://sourcify.dev/#/lookup";
export const REPO_URL = "https://github.com/ace-coderr/quiettill";

export const BSC_CHAIN_ID = 97;
/** What a wallet needs to add the network; also what the by-hand steps show. */
export const CHAIN_PARAMS = {
  chainId: "0x61",
  chainName: "BNB Smart Chain Testnet",
  nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
  rpcUrls: [RPC_PRIMARY],
  blockExplorerUrls: [EXPLORER],
};
