/**
 * Deploys ProofDesk next to the existing Phase 1/2 contracts (nothing else is touched, no state is lost) and records
 * it in deployments/bscTestnet.json.
 *
 *   npx tsx --env-file=.env scripts/deploy-proofdesk.ts
 *
 * Settings (optional): PROOF_EPOCH seconds (default 86400), PROOF_MAX_PER_EPOCH (default 3), PROOF_TTL seconds (default 172800), PROOF_NOTE (why the previous desk was replaced).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { encodeDeployData, formatEther, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { artifact, clients, describeError, need, step } from "./lib.js";

const FILE = "deployments/bscTestnet.json";

async function main() {
  const rpc = need("BSC_TESTNET_RPC");
  const account = privateKeyToAccount(need("PRIVATE_KEY") as Hex);
  const { publicClient, walletClient } = clients(rpc, account);
  if ((await publicClient.getChainId()) !== 97) throw new Error("BSC_TESTNET_RPC is not chain 97");
  const rec = JSON.parse(readFileSync(FILE, "utf8"));
  if (rec.ProofDesk && process.env.TILL_REDEPLOY !== "1") throw new Error(`ProofDesk already deployed at ${rec.ProofDesk}`);

  const epoch = BigInt(process.env.PROOF_EPOCH ?? 86_400);
  const maxPerEpoch = BigInt(process.env.PROOF_MAX_PER_EPOCH ?? 3);
  const ttl = BigInt(process.env.PROOF_TTL ?? 172_800);
  const before = await publicClient.getBalance({ address: account.address });
  console.log(`deployer ${account.address} balance ${formatEther(before)} tBNB; epoch ${epoch}s, max ${maxPerEpoch}/epoch, ttl ${ttl}s`);

  const { abi, bytecode } = artifact("ProofDesk");
  const args = [rec.TillRegistry as Address, rec.TillBooks as Address, epoch, Number(maxPerEpoch), ttl];
  const out = await step("deploy ProofDesk", async () => {
    const gas = await publicClient.estimateGas({ account, data: encodeDeployData({ abi, bytecode, args }) });
    const tx = await walletClient.deployContract({ abi, bytecode, args, account, chain: null, gas: (gas * 12n) / 10n });
    const r = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 180_000 });
    if (r.status !== "success" || !r.contractAddress) throw new Error(`deploy failed ${tx}`);
    console.log(`ProofDesk ${r.contractAddress} block ${r.blockNumber} gas ${r.gasUsed} tx ${tx}`);
    return { address: r.contractAddress, tx, block: r.blockNumber };
  });

  if (rec.ProofDesk) {
    rec.previousProofDesk = [
      ...(rec.previousProofDesk ?? []),
      { address: rec.ProofDesk, deployTx: rec.deployTxs.ProofDesk, block: rec.blocks.ProofDesk, note: process.env.PROOF_NOTE ?? "replaced by a newer version" },
    ];
  }
  rec.ProofDesk = out.address;
  rec.deployTxs.ProofDesk = out.tx;
  rec.blocks.ProofDesk = Number(out.block);
  rec.params.proofDesk = { epochSeconds: epoch.toString(), maxApprovedPerMerchantPerEpoch: Number(maxPerEpoch), requestTtlSeconds: ttl.toString(), ladderCUSDC: [100, 250, 500, 1000, 2500, 5000, 10000] };
  writeFileSync(FILE, JSON.stringify(rec, null, 2) + "\n");
  console.log(`wrote ${FILE}; spent ${formatEther(before - (await publicClient.getBalance({ address: account.address })))} tBNB`);
}
main().then(() => process.exit(0), (e) => { console.error(describeError(e)); process.exit(1); });
