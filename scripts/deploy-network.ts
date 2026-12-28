/**
 * Deploys the whole QuietTill set (Registry, Books, Credit, Escrow, Router, ProofDesk) to ANY chain the Zama
 * confidential-computing library supports, from a config file. No address of a particular network is written in the
 * contracts or in this script: everything comes from the config.
 *
 *   npx tsx --env-file=.env scripts/deploy-network.ts deployments/config/bscMainnet.json            dry run (default): checks and a plan, sends nothing
 *   npx tsx --env-file=.env scripts/deploy-network.ts deployments/config/bscMainnet.json --execute  really deploys
 *
 * The signing key is read from DEPLOYER_KEY (falls back to PRIVATE_KEY on a testnet only). The RPC address comes from the
 * environment variable the config names. With requireContractAdmin the admin and lender must be contracts (a Safe), never
 * a plain key. After deploying, verify the sources and hand the owner role to the multisig exactly as the config says
 * (the constructor already sets the owner, so there is nothing to transfer).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, defineChain, encodeDeployData, encodeFunctionData, formatEther, http, isAddress, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { artifact, describeError, need, step } from "./lib.js";
import { requireEboolCallback } from "./token-callback.js";

interface Config {
  name: string;
  chainId: number;
  rpcEnv: string;
  token: string;
  admin: string;
  lender: string;
  requireContractAdmin: boolean;
  periodSeconds: number;
  perPayerCap: string;
  settlementWindowSeconds: number;
  proofEpochSeconds: number;
  proofMaxPerEpoch: number;
  proofTtlSeconds: number;
}

const TESTNETS = new Set([97, 11155111]);

async function main() {
  const file = process.argv[2];
  const execute = process.argv.includes("--execute");
  if (!file || !existsSync(file)) throw new Error("Usage: deploy-network.ts <config.json> [--execute]");
  const cfg = JSON.parse(readFileSync(file, "utf8")) as Config;

  for (const k of ["token", "admin", "lender"] as const) {
    if (!isAddress(cfg[k])) throw new Error(`config.${k} is not an address: fill it in (${String(cfg[k]).slice(0, 40)})`);
  }
  const rpc = need(cfg.rpcEnv);
  const keyName = TESTNETS.has(cfg.chainId) ? (process.env.DEPLOYER_KEY ? "DEPLOYER_KEY" : "PRIVATE_KEY") : "DEPLOYER_KEY";
  const account = privateKeyToAccount(need(keyName) as Hex);
  // The clients are built for the config's own chain id, whatever it is.
  const chain = defineChain({ id: cfg.chainId, name: cfg.name, nativeCurrency: { name: "native", symbol: "BNB", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
  const publicClient = createPublicClient({ chain, transport: http(rpc) }) as PublicClient;
  const walletClient = createWalletClient({ account, chain, transport: http(rpc) });

  const live = await publicClient.getChainId();
  if (live !== cfg.chainId) throw new Error(`The RPC reports chain ${live} but the config is for chain ${cfg.chainId}. Nothing was sent.`);
  for (const k of ["token"] as const) {
    if ((await publicClient.getCode({ address: cfg[k] as Address })) === undefined) throw new Error(`No contract at config.${k} on chain ${live}.`);
  }
  // These contracts are written for the ebool transfer callback. Stops here, before anything is sent, on any other.
  await requireEboolCallback(publicClient, cfg.token as Address);
  if (cfg.requireContractAdmin) {
    for (const k of ["admin", "lender"] as const) {
      if ((await publicClient.getCode({ address: cfg[k] as Address })) === undefined) throw new Error(`config.${k} is a plain key, but this config requires a contract (a Safe). Nothing was sent.`);
    }
  }

  const balance = await publicClient.getBalance({ address: account.address });
  console.log(`config      ${cfg.name} (chain ${cfg.chainId})\ndeployer    ${account.address}\nbalance     ${formatEther(balance)}\nadmin       ${cfg.admin}\nlender      ${cfg.lender}\ntoken       ${cfg.token}`);
  console.log(`period ${cfg.periodSeconds}s, per-payer cap ${cfg.perPayerCap}, settlement window ${cfg.settlementWindowSeconds}s, proof window ${cfg.proofEpochSeconds}s x ${cfg.proofMaxPerEpoch}, proof ttl ${cfg.proofTtlSeconds}s`);

  const plan = ["TillRegistry", "TillBooks", "TillCredit", "TillEscrow", "TillRouter", "wire x3", "ProofDesk"];
  if (!execute) {
    // The first contract can be estimated on its own; the others need its address.
    const { abi, bytecode } = artifact("TillRegistry");
    const gas = await publicClient.estimateGas({ account, data: encodeDeployData({ abi, bytecode, args: [cfg.admin as Address, BigInt(cfg.periodSeconds), BigInt(cfg.perPayerCap)] }) });
    const price = await publicClient.getGasPrice();
    console.log(`\nDRY RUN. Plan: ${plan.join(", ")}.\nTillRegistry alone would use ${gas} gas at ${price} wei per gas. Add --execute to deploy.`);
    return;
  }

  const outFile = `deployments/${cfg.name}.deployed.json`;
  if (existsSync(outFile)) throw new Error(`${outFile} exists. Move it away first: this script never overwrites a record.`);
  let nonce = await publicClient.getTransactionCount({ address: account.address, blockTag: "pending" });
  async function deploy(name: string, args: unknown[]) {
    return step(`deploy ${name}`, async () => {
      const { abi, bytecode } = artifact(name);
      const gas = await publicClient.estimateGas({ account, data: encodeDeployData({ abi, bytecode, args }) });
      const tx = await walletClient.deployContract({ abi, bytecode, args, account, chain: null, nonce: nonce++, gas: (gas * 12n) / 10n });
      const r = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 300_000 });
      if (r.status !== "success" || !r.contractAddress) throw new Error(`${name} failed: ${tx}`);
      console.log(`${name} ${r.contractAddress} block ${r.blockNumber}`);
      return { address: r.contractAddress as Address, tx, block: Number(r.blockNumber) };
    });
  }
  async function send(label: string, address: Address, name: string, fn: string, args: unknown[]) {
    return step(label, async () => {
      const { abi } = artifact(name);
      const gas = await publicClient.estimateGas({ account, to: address, data: encodeFunctionData({ abi, functionName: fn, args }) });
      const tx = await walletClient.writeContract({ address, abi, functionName: fn, args, account, chain: null, nonce: nonce++, gas: (gas * 12n) / 10n });
      const r = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 300_000 });
      if (r.status !== "success") throw new Error(`${label} reverted: ${tx}`);
      return tx;
    });
  }

  const admin = cfg.admin as Address;
  const registry = await deploy("TillRegistry", [admin, BigInt(cfg.periodSeconds), BigInt(cfg.perPayerCap)]);
  const books = await deploy("TillBooks", [registry.address, admin]);
  const credit = await deploy("TillCredit", [cfg.token, registry.address, books.address, cfg.lender, admin]);
  const escrow = await deploy("TillEscrow", [cfg.token, registry.address, admin, BigInt(cfg.settlementWindowSeconds)]);
  const router = await deploy("TillRouter", [cfg.token, registry.address, books.address, credit.address, escrow.address, admin]);
  // The wiring calls can only come from the owner. With a Safe as admin they are proposed from the Safe instead.
  const wired = account.address.toLowerCase() === admin.toLowerCase();
  const wireTxs = wired
    ? {
        books: await send("TillBooks.wire", books.address, "TillBooks", "wire", [router.address, credit.address]),
        credit: await send("TillCredit.wire", credit.address, "TillCredit", "wire", [router.address]),
        escrow: await send("TillEscrow.wire", escrow.address, "TillEscrow", "wire", [router.address, credit.address]),
      }
    : null;
  const desk = await deploy("ProofDesk", [registry.address, books.address, BigInt(cfg.proofEpochSeconds), cfg.proofMaxPerEpoch, BigInt(cfg.proofTtlSeconds)]);

  writeFileSync(
    outFile,
    JSON.stringify(
      {
        chainId: cfg.chainId,
        config: file,
        deployer: account.address,
        admin,
        lender: cfg.lender,
        token: cfg.token,
        TillRegistry: registry,
        TillBooks: books,
        TillCredit: credit,
        TillEscrow: escrow,
        TillRouter: router,
        ProofDesk: desk,
        wireTxs,
        wiringPending: wired ? undefined : "The admin is another account: have it call wire() on Books (router, credit), Credit (router) and Escrow (router, credit).",
        deployedAt: new Date().toISOString(),
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`\nwrote ${outFile}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(describeError(e));
    process.exit(1);
  },
);
