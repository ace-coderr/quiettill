/**
 * Deploys the Phase 1 contracts to BNB Smart Chain testnet at 1 gwei, wires them, and records the addresses in
 * deployments/bscTestnet.json (the TillProbe entry from Phase 0 is kept).
 *
 *   npm run deploy
 *
 * Settings (all optional):  TILL_PERIOD seconds (default 86400 = 1 day), TILL_PER_PAYER_CAP base units (default
 * 100000000 = 100 cUSDC), TILL_SETTLEMENT_WINDOW seconds (default 300), TILL_LENDER address (default: deployer).
 * Refuses to run twice unless TILL_REDEPLOY=1. With TILL_REUSE_REGISTRY=1 the existing TillRegistry is kept (merchants
 * survive) and only Books, Credit, Escrow and Router are deployed again; the old set is archived under `previous`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { formatEther, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CUSDC_MOCK, artifact, clients, describeError, need, step } from "./lib.js";

const FILE = "deployments/bscTestnet.json";

async function main() {
  const rpc = need("BSC_TESTNET_RPC");
  const account = privateKeyToAccount(need("PRIVATE_KEY") as Hex);
  const { publicClient, walletClient } = clients(rpc, account);

  if ((await publicClient.getChainId()) !== 97) throw new Error("BSC_TESTNET_RPC is not chain 97");
  const record: Record<string, any> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
  if (record.TillRouter && process.env.TILL_REDEPLOY !== "1") {
    throw new Error(`${FILE} already holds a Phase 1 deployment (TillRouter ${record.TillRouter}). Set TILL_REDEPLOY=1 to deploy again.`);
  }

  const admin = account.address;
  const lender = (process.env.TILL_LENDER as Address | undefined) ?? admin;
  const period = BigInt(process.env.TILL_PERIOD ?? 86_400);
  const cap = BigInt(process.env.TILL_PER_PAYER_CAP ?? 100_000_000);
  const settlementWindow = BigInt(process.env.TILL_SETTLEMENT_WINDOW ?? 300);

  const balance = await publicClient.getBalance({ address: admin });
  console.log(`deployer/admin ${admin}\nlender         ${lender}\nbalance        ${formatEther(balance)} tBNB`);
  console.log(`PERIOD ${period}s, PER_PAYER_CAP ${cap}, SETTLEMENT_WINDOW ${settlementWindow}s`);

  let nonce = await publicClient.getTransactionCount({ address: admin, blockTag: "pending" });
  const spentStart = balance;

  async function deploy(name: string, args: unknown[]): Promise<{ address: Address; tx: Hex; block: bigint }> {
    return step(`deploy ${name}`, async () => {
      const { abi, bytecode } = artifact(name);
      const gas = await publicClient.estimateGas({
        account,
        data: (await import("viem")).encodeDeployData({ abi, bytecode, args }),
      });
      const tx = await walletClient.deployContract({ abi, bytecode, args, account, chain: null, nonce: nonce++, gas: (gas * 12n) / 10n });
      console.log(`tx ${tx}`);
      const rcpt = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 180_000 });
      if (rcpt.status !== "success" || !rcpt.contractAddress) throw new Error(`${name} deploy failed: ${tx}`);
      console.log(`${name} ${rcpt.contractAddress} (block ${rcpt.blockNumber}, gas ${rcpt.gasUsed})`);
      return { address: rcpt.contractAddress, tx, block: rcpt.blockNumber };
    });
  }

  async function send(label: string, address: Address, name: string, fn: string, args: unknown[]): Promise<Hex> {
    return step(label, async () => {
      const { abi } = artifact(name);
      const gas = await publicClient.estimateGas({
        account,
        to: address,
        data: (await import("viem")).encodeFunctionData({ abi, functionName: fn, args }),
      });
      const tx = await walletClient.writeContract({ address, abi, functionName: fn, args, account, chain: null, nonce: nonce++, gas: (gas * 12n) / 10n });
      const rcpt = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 180_000 });
      if (rcpt.status !== "success") throw new Error(`${label} reverted: ${tx}`);
      console.log(`tx ${tx}`);
      return tx;
    });
  }

  const reuse = process.env.TILL_REUSE_REGISTRY === "1";
  if (reuse && !record.TillRegistry) throw new Error("TILL_REUSE_REGISTRY=1 but no TillRegistry in the record");
  const registry = reuse
    ? { address: record.TillRegistry as Address, tx: record.deployTxs.TillRegistry as Hex, block: BigInt(record.blocks.TillRegistry) }
    : await deploy("TillRegistry", [admin, period, cap]);
  if (reuse) console.log(`reusing TillRegistry ${registry.address}`);
  const books = await deploy("TillBooks", [registry.address, admin]);
  const credit = await deploy("TillCredit", [CUSDC_MOCK, registry.address, books.address, lender, admin]);
  const escrow = await deploy("TillEscrow", [CUSDC_MOCK, registry.address, admin, settlementWindow]);
  const router = await deploy("TillRouter", [CUSDC_MOCK, registry.address, books.address, credit.address, escrow.address, admin]);

  const wireTxs = {
    books: await send("TillBooks.wire(router, credit)", books.address, "TillBooks", "wire", [router.address, credit.address]),
    credit: await send("TillCredit.wire(router)", credit.address, "TillCredit", "wire", [router.address]),
    escrow: await send("TillEscrow.wire(router, credit)", escrow.address, "TillEscrow", "wire", [router.address, credit.address]),
  };

  const archived = record.TillRouter
    ? [...(record.previous ?? []), { archivedAt: new Date().toISOString(), TillRegistry: record.TillRegistry, TillBooks: record.TillBooks, TillCredit: record.TillCredit, TillEscrow: record.TillEscrow, TillRouter: record.TillRouter, deployTxs: record.deployTxs }]
    : record.previous;
  const out = {
    ...record,
    previous: archived,
    chainId: 97,
    token: CUSDC_MOCK,
    admin,
    lender,
    TillRegistry: registry.address,
    TillBooks: books.address,
    TillCredit: credit.address,
    TillEscrow: escrow.address,
    TillRouter: router.address,
    params: { periodSeconds: period.toString(), perPayerCap: cap.toString(), settlementWindowSeconds: settlementWindow.toString() },
    deployTxs: { TillRegistry: registry.tx, TillBooks: books.tx, TillCredit: credit.tx, TillEscrow: escrow.tx, TillRouter: router.tx },
    wireTxs,
    blocks: { TillRegistry: Number(registry.block), TillBooks: Number(books.block), TillCredit: Number(credit.block), TillEscrow: Number(escrow.block), TillRouter: Number(router.block) },
    deployedAt: new Date().toISOString(),
  };
  writeFileSync(FILE, JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");

  const spent = spentStart - (await publicClient.getBalance({ address: admin }));
  console.log(`\nwrote ${FILE}\ntBNB spent on deployment: ${formatEther(spent)}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(describeError(e));
    process.exit(1);
  },
);
