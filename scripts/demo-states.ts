/**
 * Builds the demo tills on BNB Smart Chain testnet after a redeploy. Real transactions through the live Zama relayer and
 * KMS; nothing mocked. Each step is its own command, and finished transactions are recorded in deployments/demo-run.json.
 *
 *   npx tsx --env-file=.env scripts/demo-states.ts drain     BEFORE a redeploy: settle the old escrow, withdraw the old idle liquidity
 *   npx tsx --env-file=.env scripts/demo-states.ts lender    deposit liquidity, post short terms (for the default till)
 *   npx tsx --env-file=.env scripts/demo-states.ts sales     designated invoices, paid by three or more wallets, per till
 *   npx tsx --env-file=.env scripts/demo-states.ts default   draw under the short terms
 *   npx tsx --env-file=.env scripts/demo-states.ts terms     post the realistic terms (6 h checks, 8 per term)
 *   npx tsx --env-file=.env scripts/demo-states.ts healthy   preview, draw, one sale with a holdback
 *   npx tsx --env-file=.env scripts/demo-states.ts repaid    draw, repay from one sale, close as Repaid
 *   npx tsx --env-file=.env scripts/demo-states.ts finish    two missed checkpoints: Default
 *   npx tsx --env-file=.env scripts/demo-states.ts status    the public state of every till
 *   npx tsx --env-file=.env scripts/demo-states.ts grant     7 days of read-only access for the demo auditor
 *   npx tsx --env-file=.env scripts/demo-states.ts approve-proof <id>   the merchant approves one ProofDesk request
 *
 * GAS_GWEI=0.11 keeps the cost low. Throwaway wallet keys are in .demo-wallets.json (git-ignored).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { encodeAbiParameters, formatEther, formatUnits, parseAbi, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet, type FheChain } from "@zama-fhe/sdk/chains";
import { CUSDC_MOCK, USDC_MOCK, ZERO_HANDLE, artifact, clients, describeError, need } from "./lib.js";
import { lockStep } from "../app/src/lib/lock-step.js";

const UNIT = 1_000_000n;
const RUN_FILE = "deployments/demo-run.json";
const STATUS = ["None", "OnSchedule", "Behind", "Repaid", "Default"] as const;
/** Which till plays which part, and who buys there. A till's payout address never buys from it. */
const TILLS = {
  healthy: { id: 5n, owner: "merchant", payers: ["payer2", "payer3", "verifier", "auditor"] },
  repaid: { id: 2n, owner: "merchant", payers: ["payer3", "verifier", "auditor"] },
  default: { id: 4n, owner: "merchant", payers: ["payer2", "payer3", "fresh"] },
  draw: { id: 3n, owner: "merchant", payers: ["payer3", "verifier", "fresh"] },
  video: { id: 6n, owner: "fresh", payers: ["payer2", "payer3", "auditor"] },
} as const;

const erc20Abi = parseAbi(["function balanceOf(address) view returns (uint256)", "function mint(address to, uint256 amount)"]);
const ACL: Address = "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36";
const aclAbi = parseAbi(["function allow(bytes32 handle, address account)"]);
const abis = { desk: artifact("ProofDesk").abi, registry: artifact("TillRegistry").abi, credit: artifact("TillCredit").abi, router: artifact("TillRouter").abi, escrow: artifact("TillEscrow").abi };

interface Actor {
  name: string;
  account: PrivateKeyAccount;
  publicClient: PublicClient;
  walletClient: WalletClient;
  sdk: ZamaSDK;
}

const run: { txs: Record<string, string>; values: Record<string, unknown> } = existsSync(RUN_FILE) ? JSON.parse(readFileSync(RUN_FILE, "utf8")) : { txs: {}, values: {} };
const save = () => writeFileSync(RUN_FILE, JSON.stringify(run, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
const note = (label: string, hash: string) => {
  run.txs[label] = hash;
  save();
  console.log(`${label}: ${hash}`);
};

async function main() {
  const cmd = process.argv[2];
  const rpc = need("BSC_TESTNET_RPC");
  const dep = JSON.parse(readFileSync("deployments/bscTestnet.json", "utf8"));
  const wallets: Record<string, Hex> = JSON.parse(readFileSync(".demo-wallets.json", "utf8"));
  const A = { registry: dep.TillRegistry as Address, credit: dep.TillCredit as Address, router: dep.TillRouter as Address, escrow: dep.TillEscrow as Address };
  const myChain = { ...bscTestnet, network: rpc } as const satisfies FheChain;
  const actors = new Map<string, Actor>();
  function actor(name: string): Actor {
    let a = actors.get(name);
    if (!a) {
      const account = privateKeyToAccount(name === "lender" ? (need("PRIVATE_KEY") as Hex) : wallets[name]!);
      const { publicClient, walletClient } = clients(rpc, account);
      const sdk = new ZamaSDK(createConfig({ chains: [myChain], publicClient, walletClient, storage: memoryStorage, relayers: { [myChain.id]: node() } }));
      a = { name, account, publicClient, walletClient, sdk };
      actors.set(name, a);
    }
    return a;
  }
  const read = <T = any>(address: Address, abi: any, fn: string, args: unknown[] = []) => actor("lender").publicClient.readContract({ address, abi, functionName: fn, args }) as Promise<T>;
  /** The public RPC sometimes refuses a transaction because its queue is full. Nothing was sent, so wait and try again. */
  async function patiently<T>(send: () => Promise<T>): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        return await send();
      } catch (e) {
        if (i >= 10 || !/txpool is full/.test(describeError(e))) throw e;
        console.log(`  the RPC queue is full, waiting (${i})`);
        await new Promise((r) => setTimeout(r, 20_000));
      }
    }
  }
  async function write(who: Actor, address: Address, abi: any, fn: string, args: unknown[], label: string): Promise<void> {
    const hash = await patiently(() => who.walletClient.writeContract({ address, abi, functionName: fn, args, account: who.account, chain: null }));
    const r = await who.publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (r.status !== "success") throw new Error(`${label} reverted: ${hash}`);
    note(label, hash);
  }
  async function decrypt(who: Actor, handle: Hex, contract: Address): Promise<bigint> {
    if (handle === ZERO_HANDLE) return 0n;
    return (await who.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]))[handle] as bigint;
  }
  async function encrypt(who: Actor, value: bigint, contract: Address) {
    const r = await who.sdk.encrypt({ values: [{ value, type: "euint64" }], contractAddress: contract, userAddress: who.account.address });
    return [r.encryptedValues[0] as Hex, r.inputProof as Hex] as const;
  }
  /** Mints free test dollars and locks them, if the wallet holds less than `amount`. Both are public, so both use a round step. */
  async function fund(who: Actor, amount: bigint) {
    const token = who.sdk.createWrappedToken(CUSDC_MOCK);
    const have = await token.balanceOf(who.account.address);
    if (have >= amount) return;
    const step = lockStep(amount - have);
    await write(who, USDC_MOCK, erc20Abi, "mint", [who.account.address, step], `${who.name}:mint`);
    const s = await token.shield(step);
    await who.publicClient.waitForTransactionReceipt({ hash: s.txHash });
    note(`${who.name}:shield`, s.txHash);
  }
  /** One designated sale: the till's owner makes the invoice for this payer, the payer pays it. Skipped if already done. */
  async function sale(till: (typeof TILLS)[keyof typeof TILLS], payerName: string, amount: bigint, label: string) {
    if (run.txs[`${label}:pay`]) return;
    const owner = actor(till.owner);
    const payer = actor(payerName);
    // An invoice made by a run that stopped before paying is the till's latest one: pay that, do not make another.
    if (!run.txs[`${label}:invoice`]) {
      const [handle, proof] = await encrypt(owner, amount, A.router);
      await write(owner, A.router, abis.router, "createInvoice", [till.id, payer.account.address, handle, proof], `${label}:invoice`);
    }
    const invoiceId = await read<bigint>(A.router, abis.router, "invoiceCount", [till.id]);
    const data = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [till.id, invoiceId]);
    const r = await patiently(() => payer.sdk.createWrappedToken(CUSDC_MOCK).confidentialTransferAndCall(A.router, amount, data));
    const receipt = await payer.publicClient.waitForTransactionReceipt({ hash: r.txHash });
    if (receipt.status !== "success") throw new Error(`${label} payment reverted: ${r.txHash}`);
    note(`${label}:pay`, r.txHash);
    console.log(`  till ${till.id} invoice ${invoiceId}, payer ${payerName}, gas ${receipt.gasUsed}`);
  }
  const advance = (id: bigint) => read<any>(A.credit, abis.credit, "advanceOf", [id]);
  const debtOf = async (who: Actor, id: bigint) => decrypt(who, await read<Hex>(A.credit, abis.credit, "debtOf", [id]), A.credit);
  const when = (t: bigint | number) => new Date(Number(t) * 1000).toISOString();

  async function draw(till: (typeof TILLS)[keyof typeof TILLS], amount: bigint, label: string) {
    const owner = actor(till.owner);
    if (!run.txs[`${label}:draw`]) {
      const [handle, proof] = await encrypt(owner, amount, A.credit);
      await write(owner, A.credit, abis.credit, "requestDraw", [till.id, handle, proof], `${label}:draw`);
    }
    const a = await advance(till.id);
    const debt = await debtOf(owner, till.id);
    console.log(`till ${till.id}: ${STATUS[Number(a.status)]}, debt ${formatUnits(debt, 6)}, checks every ${a.checkpointLength}s x ${a.termCheckpoints}, next ${when(a.nextCheckpointAt)}`);
    return debt;
  }

  if (cmd === "drain") {
    const lender = actor("lender");
    const epoch = await read<bigint>(A.escrow, abis.escrow, "epoch");
    if ((await read<Hex>(A.escrow, abis.escrow, "pooledOf", [epoch])) !== ZERO_HANDLE) {
      await write(lender, A.escrow, abis.escrow, "settle", [], "old:settle");
      const settled = await decrypt(lender, await read<Hex>(A.escrow, abis.escrow, "settledAmount", [epoch]), A.escrow);
      console.log(`old escrow paid the lender ${formatUnits(settled, 6)} cUSDC`);
      run.values.oldSettled = settled.toString();
    }
    const free = async () => decrypt(lender, await read<Hex>(A.credit, abis.credit, "freeLiquidity"), A.credit);
    const before = await free();
    if (before > 0n) {
      const [handle, proof] = await encrypt(lender, before, A.credit);
      await write(lender, A.credit, abis.credit, "withdrawUnused", [handle, proof], "old:withdrawUnused");
    }
    const after = await free();
    console.log(`old free liquidity: ${formatUnits(before, 6)} before, ${formatUnits(after, 6)} after`);
    Object.assign(run.values, { oldFreeWithdrawn: before.toString(), oldFreeLeft: after.toString() });
    save();
  } else if (cmd === "lender") {
    const lender = actor("lender");
    await fund(lender, 300n * UNIT);
    if (!run.txs.deposit) {
      const r = await lender.sdk.createWrappedToken(CUSDC_MOCK).confidentialTransferAndCall(A.credit, 300n * UNIT, "0x");
      await lender.publicClient.waitForTransactionReceipt({ hash: r.txHash });
      note("deposit", r.txHash);
    }
    const short = { rateBps: 5000, factorBps: 11000, holdbackBps: 2000, windowPeriods: 7, termCheckpoints: 3, minDistinctPayers: 3, checkpointLength: 120, cap: 100n * UNIT, minRepayment: 5n * UNIT, posted: false };
    await write(lender, A.credit, abis.credit, "postTerms", [short], "termsShort");
    console.log(`free liquidity ${formatUnits(await decrypt(lender, await read<Hex>(A.credit, abis.credit, "freeLiquidity"), A.credit), 6)} cUSDC`);
  } else if (cmd === "sales") {
    // Each payer locks what they will need once, then buys at each of their tills.
    const needs = new Map<string, bigint>();
    for (const t of Object.values(TILLS)) for (const p of t.payers) needs.set(p, (needs.get(p) ?? 0n) + 40n * UNIT);
    needs.set("payer3", needs.get("payer3")! + 70n * UNIT); // the holdback sale (40) and the repaying sale (30)
    for (const [name, amount] of needs) if (!run.values[`funded:${name}`]) {
      await fund(actor(name), amount);
      run.values[`funded:${name}`] = amount.toString();
      save();
    }
    for (const [part, t] of Object.entries(TILLS)) for (const p of t.payers) await sale(t, p, 40n * UNIT, `${part}:${p}`);
    for (const [part, t] of Object.entries(TILLS)) console.log(`${part}: till ${t.id} has ${await read(dep.TillBooks as Address, artifact("TillBooks").abi, "distinctPayersInWindow", [t.id, 7])} payers`);
  } else if (cmd === "default") {
    await draw(TILLS.default, 20n * UNIT, "default");
  } else if (cmd === "terms") {
    const lender = actor("lender");
    const real = { rateBps: 5000, factorBps: 11000, holdbackBps: 2000, windowPeriods: 7, termCheckpoints: 8, minDistinctPayers: 3, checkpointLength: 21_600, cap: 100n * UNIT, minRepayment: 1n * UNIT, posted: false };
    await write(lender, A.credit, abis.credit, "postTerms", [real], "termsRealistic");
  } else if (cmd === "healthy") {
    const t = TILLS.healthy;
    const owner = actor(t.owner);
    if (!run.txs["healthy:preview"]) await write(owner, A.credit, abis.credit, "previewLimit", [t.id], "healthy:preview");
    console.log(`limit ${formatUnits(await decrypt(owner, await read<Hex>(A.credit, abis.credit, "limitOf", [t.id]), A.credit), 6)} cUSDC`);
    await draw(t, 20n * UNIT, "healthy");
    await sale(t, "payer3", 40n * UNIT, "healthy:holdback");
    const debt = await debtOf(owner, t.id);
    console.log(`debt after the sale ${formatUnits(debt, 6)}`);
    run.values.healthyDebt = debt.toString();
    save();
  } else if (cmd === "repaid") {
    const t = TILLS.repaid;
    const owner = actor(t.owner);
    if (!run.txs["repaid:close"]) {
      await draw(t, 5n * UNIT, "repaid");
      await sale(t, "payer3", 30n * UNIT, "repaid:repayment");
      const debt = await debtOf(owner, t.id);
      console.log(`debt after the repaying sale ${formatUnits(debt, 6)}`);
      if (debt !== 0n) throw new Error("expected the sale to repay the advance");
      await write(owner, A.credit, abis.credit, "requestClose", [t.id], "repaid:requestClose");
      const zeroH = (await advance(t.id)).pendingClose as Hex;
      const pub = await owner.sdk.decryption.decryptPublicValues([zeroH]);
      await write(owner, A.credit, abis.credit, "closeZeroAdvance", [t.id, Boolean(pub.clearValues[zeroH]), pub.decryptionProof], "repaid:close");
    }
    console.log(`till ${t.id}: ${STATUS[Number((await advance(t.id)).status)]}`);
  } else if (cmd === "finish") {
    const t = TILLS.default;
    const anyone = actor("lender");
    for (let i = 1; i <= 3; i++) {
      let a = await advance(t.id);
      if (STATUS[Number(a.status)] === "Default") break;
      if (!a.pending) {
        const now = Number((await anyone.publicClient.getBlock()).timestamp);
        const wait = Number(a.nextCheckpointAt) - now;
        if (wait > 0) await new Promise((r) => setTimeout(r, (wait + 4) * 1000));
        await write(anyone, A.credit, abis.credit, "checkpoint", [t.id], `default:checkpoint${i}`);
        a = await advance(t.id);
      }
      const hs = [a.pendingBehind as Hex, a.pendingRepaid as Hex];
      const pub = await anyone.sdk.decryption.decryptPublicValues(hs);
      await write(anyone, A.credit, abis.credit, "finalizeCheckpoint", [t.id, Boolean(pub.clearValues[hs[0]!]), Boolean(pub.clearValues[hs[1]!]), pub.decryptionProof], `default:finalize${i}`);
      console.log(`till ${t.id}: ${STATUS[Number((await advance(t.id)).status)]}`);
    }
  } else if (cmd === "grant") {
    // Read-only access for the demo auditor on the merchant's four contracts, for a week.
    const owner = actor("merchant");
    const expirationDate = new Date(Date.now() + 7 * 24 * 3600_000);
    const books = dep.TillBooks as Address;
    for (const c of [books, A.router, A.credit, A.escrow]) {
      const r = await patiently(() => owner.sdk.delegations.delegateDecryption({ contractAddress: c, delegateAddress: actor("auditor").account.address, expirationDate }));
      await owner.publicClient.waitForTransactionReceipt({ hash: r.txHash });
      note(`grant:${c.slice(0, 8)}`, r.txHash);
    }
    run.values.auditorUntil = expirationDate.toISOString();
    save();
  } else if (cmd === "approve-proof") {
    // The merchant's side of one request: let the desk compare the day totals, then approve.
    const owner = actor("merchant");
    const desk = dep.ProofDesk as Address;
    const id = BigInt(process.argv[3] ?? "0");
    const p = await read<any>(desk, abis.desk, "proofOf", [id]);
    const missing = await read<Hex[]>(desk, abis.desk, "missingGrants", [p.merchantId, p.window]);
    for (const [i, h] of missing.entries()) await write(owner, ACL, aclAbi, "allow", [h, desk], `approve-proof ${id}:grant${i + 1}`);
    await write(owner, desk, abis.desk, "approve", [id], `approve-proof ${id}`);
  } else if (cmd === "status") {
    for (const [part, t] of Object.entries(TILLS)) {
      const a = await advance(t.id);
      console.log(`${part.padEnd(8)} till ${t.id}: ${STATUS[Number(a.status)]}${Number(a.status) === 1 || Number(a.status) === 2 ? `, next check ${when(a.nextCheckpointAt)}` : ""}`);
    }
  } else throw new Error("unknown command");
  if (cmd !== "status") console.log(`lender balance ${formatEther(await actor("lender").publicClient.getBalance({ address: actor("lender").account.address }))} tBNB`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(describeError(e));
    process.exit(1);
  },
);
