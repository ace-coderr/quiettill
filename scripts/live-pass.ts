// Prints the testnet balances of the wallets a live pass will use (read-only). Keys are never printed.
//   npx tsx --env-file=.env scripts/live-pass.ts
import { readFileSync } from "node:fs";
import { createPublicClient, formatEther, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
const keys = JSON.parse(readFileSync(".demo-wallets.json", "utf8")) as Record<string, string>;
const pub = createPublicClient({ chain: bscTestnet, transport: http(process.env.BSC_TESTNET_RPC) });
for (const who of ["merchant", "payer1", "payer2", "payer3", "verifier", "auditor"]) {
  const a = privateKeyToAccount(keys[who] as `0x${string}`).address;
  console.log(who.padEnd(10), a, formatEther(await pub.getBalance({ address: a })), "tBNB");
}
