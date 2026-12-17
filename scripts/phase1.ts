/**
 * Phase 1 live smoke test of the QuietTill credit engine on BNB Smart Chain testnet. Real transactions through the
 * live Zama relayer / coprocessor / KMS; nothing is mocked.
 *
 *   1. fund throwaway merchant + payer wallets with a little tBNB from the deployer (total printed first)
 *   2. register a merchant, lender deposits and posts terms
 *   3. three payers get cUSDCMock; the merchant creates encrypted invoices; payers pay them (one underpayment is
 *      refunded; one payer pays above the per-payer cap)
 *   4. merchant decrypts the books, previews the limit, a too-big draw resolves to 0 and is closed at once, then a real
 *      draw is taken, one more invoice is paid and the debt drops through the holdback
 *   5. a checkpoint is opened, publicly decrypted through the relayer and finalized on-chain
 *   6. the escrow settles the held-back money to the lender, who then withdraws part of the unused liquidity
 *   7. negative checks: the lender cannot decrypt the merchant's debt or limit
 *
 * Run: npm run phase1   (needs .env; deployments/bscTestnet.json from `npm run deploy`)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  encodeAbiParameters,
  formatEther,
  formatUnits,
  parseEther,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { bscTestnet as viemBscTestnet } from "viem/chains";
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet, type FheChain } from "@zama-fhe/sdk/chains";
import { CUSDC_MOCK, USDC_MOCK, ZERO_HANDLE, artifact, clients, describeError, need, step } from "./lib.js";

const UNIT = 1_000_000n;
const WALLETS_FILE = ".demo-wallets.json";
const RUN_FILE = "deployments/phase1-run.json";

const FUND_MERCHANT = parseEther("0.01");
const FUND_PAYER = parseEther("0.01");
const CHECKPOINT_SECONDS = 120;

const erc20Abi = parseAbi(["function balanceOf(address) view returns (uint256)", "function mint(address to, uint256 amount)"]);
const abis = {
  registry: artifact("TillRegistry").abi,
  books: artifact("TillBooks").abi,
  credit: artifact("TillCredit").abi,
  escrow: artifact("TillEscrow").abi,
  router: artifact("TillRouter").abi,
};
const STATUS = ["None", "OnSchedule", "Behind", "Repaid", "Default"] as const;

interface Actor {
  name: string;
  account: PrivateKeyAccount;
  publicClient: PublicClient;
  walletClient: WalletClient;
  sdk: ZamaSDK;
}

function loadWallets(): Record<string, Hex> {
  if (existsSync(WALLETS_FILE)) return JSON.parse(readFileSync(WALLETS_FILE, "utf8"));
  const w: Record<string, Hex> = {};
  for (const n of ["merchant", "payout", "payer1", "payer2", "payer3"]) w[n] = generatePrivateKey();
  writeFileSync(WALLETS_FILE, JSON.stringify(w, null, 2) + "\n"); // git-ignored, testnet-only throwaway keys
  return w;
}

async function main() {
  const rpc = need("BSC_TESTNET_RPC");
  const dep = JSON.parse(readFileSync("deployments/bscTestnet.json", "utf8"));
  const A = {
    registry: dep.TillRegistry as Address,
    books: dep.TillBooks as Address,
    credit: dep.TillCredit as Address,
    escrow: dep.TillEscrow as Address,
    router: dep.TillRouter as Address,
  };
  const run: Record<string, any> = { chainId: 97, startedAt: new Date().toISOString(), contracts: A, txs: {}, values: {} };
  const sdks: ZamaSDK[] = [];

  const myChain = { ...bscTestnet, network: rpc } as const satisfies FheChain;
  function actor(name: string, key: Hex): Actor {
    const account = privateKeyToAccount(key);
    const { publicClient, walletClient } = clients(rpc, account);
    const config = createConfig({ chains: [myChain], publicClient, walletClient, storage: memoryStorage, relayers: { [myChain.id]: node() } });
    const sdk = new ZamaSDK(config);
    sdks.push(sdk);
    return { name, account, publicClient, walletClient, sdk };
  }

  async function write(who: Actor, address: Address, abi: any, fn: string, args: unknown[], label: string): Promise<Hex> {
    const hash = await who.walletClient.writeContract({ address, abi, functionName: fn, args, account: who.account, chain: null });
    const rcpt = await who.publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (rcpt.status !== "success") throw new Error(`${label} reverted: ${hash}`);
    run.txs[label] = hash;
    console.log(`${label}: ${hash} (gas ${rcpt.gasUsed})`);
    return hash;
  }

  const read = <T = any>(who: Actor, address: Address, abi: any, fn: string, args: unknown[] = []) =>
    who.publicClient.readContract({ address, abi, functionName: fn, args }) as Promise<T>;

  async function decrypt(who: Actor, handle: Hex, contract: Address): Promise<bigint | boolean> {
    if (handle === ZERO_HANDLE) return 0n;
    const out = await who.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]);
    return out[handle] as bigint | boolean;
  }

  async function encrypt(who: Actor, value: bigint, contract: Address): Promise<{ handle: Hex; proof: Hex }> {
    const { encryptedValues, inputProof } = await who.sdk.encrypt({ values: [{ value, type: "euint64" }], contractAddress: contract, userAddress: who.account.address });
    return { handle: encryptedValues[0] as Hex, proof: inputProof as Hex };
  }

  const cBalance = (who: Actor, addr = who.account.address) => who.sdk.createWrappedToken(CUSDC_MOCK).balanceOf(addr);

  try {
    // ---------------------------------------------------------------- actors
    const deployerKey = need("PRIVATE_KEY") as Hex;
    const wallets = loadWallets();
    const lender = actor("lender/deployer", deployerKey);
    const merchant = actor("merchant", wallets.merchant);
    const payout = actor("payout", wallets.payout);
    const payers = [actor("payer1", wallets.payer1), actor("payer2", wallets.payer2), actor("payer3", wallets.payer3)];
    if (lender.account.address.toLowerCase() !== (dep.lender as string).toLowerCase())
      throw new Error(`deployer ${lender.account.address} is not the lender recorded at deploy time (${dep.lender})`);
    if ((await lender.publicClient.getChainId()) !== 97) throw new Error("BSC_TESTNET_RPC is not chain 97");

    const everyone = [lender, merchant, payout, ...payers];
    const bnbBefore = new Map<string, bigint>();
    for (const a of everyone) bnbBefore.set(a.name, await a.publicClient.getBalance({ address: a.account.address }));
    const totalBefore = [...bnbBefore.values()].reduce((s, v) => s + v, 0n);

    // ------------------------------------------------------------- 1. funding
    await step("1. fund throwaway wallets with tBNB (from the deployer)", async () => {
      const plan: [Actor, bigint][] = [[merchant, FUND_MERCHANT], ...payers.map((p) => [p, FUND_PAYER] as [Actor, bigint])];
      const topUps = plan
        .map(([a, target]) => ({ a, send: target > bnbBefore.get(a.name)! ? target - bnbBefore.get(a.name)! : 0n }))
        .filter((t) => t.send > 0n);
      const total = topUps.reduce((s, t) => s + t.send, 0n);
      console.log(`deployer balance ${formatEther(bnbBefore.get(lender.name)!)} tBNB`);
      console.log(`TOTAL tBNB to be sent to demo wallets: ${formatEther(total)} (${topUps.length} transfers: ${topUps.map((t) => `${t.a.name} ${formatEther(t.send)}`).join(", ") || "none needed"})`);
      for (const t of topUps) {
        const hash = await lender.walletClient.sendTransaction({ to: t.a.account.address, value: t.send, account: lender.account, chain: null });
        await lender.publicClient.waitForTransactionReceipt({ hash });
        console.log(`funded ${t.a.name} ${t.a.account.address}: ${hash}`);
      }
      run.fundedTotalTBNB = formatEther(total);
    });

    // ------------------------------------------------- 2. merchant + lender
    const merchantId = await step("2a. register merchant", async () => {
      await write(merchant, A.registry, abis.registry, "register", ["QuietTill Demo Coffee", payout.account.address], "register");
      const count = await read<bigint>(merchant, A.registry, abis.registry, "merchantCount");
      console.log(`merchantId ${count}  owner ${merchant.account.address}  payout ${payout.account.address}`);
      return count;
    });
    run.merchantId = merchantId.toString();
    const periodSeconds = BigInt(dep.params.periodSeconds);
    console.log(`PERIOD ${periodSeconds}s`);

    await step("2b. lender: mint + shield + deposit liquidity, post terms", async () => {
      const lenderWrapped = lender.sdk.createWrappedToken(CUSDC_MOCK);
      const needUsdc = 250n * UNIT;
      const have = (await read<bigint>(lender, USDC_MOCK, erc20Abi, "balanceOf", [lender.account.address])) as bigint;
      if (have < needUsdc) await write(lender, USDC_MOCK, erc20Abi, "mint", [lender.account.address, needUsdc - have], "lenderMintUSDC");
      const shield = await lenderWrapped.shield(200n * UNIT);
      await lender.publicClient.waitForTransactionReceipt({ hash: shield.txHash });
      run.txs.lenderShield = shield.txHash;
      console.log(`lender shield: ${shield.txHash}`);

      const depositTx = await lenderWrapped.confidentialTransferAndCall(A.credit, 150n * UNIT, "0x");
      await lender.publicClient.waitForTransactionReceipt({ hash: depositTx.txHash });
      run.txs.lenderDeposit = depositTx.txHash;
      console.log(`lender deposit 150 cUSDC: ${depositTx.txHash}`);

      const terms = {
        rateBps: 5000, // limit = 50% of trailing credit revenue
        factorBps: 11_000, // owe 110% of what was advanced
        holdbackBps: 2000, // 20% of every payment is held back
        windowPeriods: 7,
        termCheckpoints: 3,
        minDistinctPayers: 3,
        checkpointLength: CHECKPOINT_SECONDS,
        cap: 100n * UNIT,
        minRepayment: 5n * UNIT,
        posted: false,
      };
      await write(lender, A.credit, abis.credit, "postTerms", [terms], "postTerms");
      run.terms = JSON.parse(JSON.stringify(terms, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));

      const total = await decrypt(lender, await read<Hex>(lender, A.credit, abis.credit, "depositedTotal"), A.credit);
      console.log(`lender decrypts total deposited: ${formatUnits(total as bigint, 6)} cUSDC`);
      run.values.lenderDepositedTotal = (total as bigint).toString();
    });

    // ---------------------------------------------------------- 3. payers
    await step("3a. payers: mint USDCMock and shield to cUSDCMock", async () => {
      const targets = [100n, 50n, 150n];
      for (let i = 0; i < payers.length; i++) {
        const p = payers[i]!;
        const amt = targets[i]! * UNIT;
        await write(p, USDC_MOCK, erc20Abi, "mint", [p.account.address, amt], `${p.name}MintUSDC`);
        const s = await p.sdk.createWrappedToken(CUSDC_MOCK).shield(amt);
        await p.publicClient.waitForTransactionReceipt({ hash: s.txHash });
        run.txs[`${p.name}Shield`] = s.txHash;
        console.log(`${p.name} shield ${formatUnits(amt, 6)}: ${s.txHash}`);
      }
    });

    async function createInvoice(payer: Actor, amount: bigint): Promise<bigint> {
      const { handle, proof } = await encrypt(merchant, amount, A.router);
      await write(merchant, A.router, abis.router, "createInvoice", [merchantId, payer.account.address, handle, proof], `createInvoice(${payer.name},${formatUnits(amount, 6)})`);
      return read<bigint>(merchant, A.router, abis.router, "invoiceCount", [merchantId]);
    }
    async function pay(payer: Actor, invoiceId: bigint, amount: bigint, label: string): Promise<void> {
      const data = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [merchantId, invoiceId]);
      const r = await payer.sdk.createWrappedToken(CUSDC_MOCK).confidentialTransferAndCall(A.router, amount, data);
      await payer.publicClient.waitForTransactionReceipt({ hash: r.txHash });
      run.txs[label] = r.txHash;
      console.log(`${label}: ${r.txHash}`);
    }
    async function invoicePaid(invoiceId: bigint): Promise<boolean> {
      const inv = await read<any>(merchant, A.router, abis.router, "invoiceOf", [merchantId, invoiceId]);
      const paidHandle = (inv.paid ?? inv[3]) as Hex;
      return (await decrypt(merchant, paidHandle, A.router)) as boolean;
    }

    await step("3b. invoices; payer2 underpays first (refund path), then everyone pays", async () => {
      const inv1 = await createInvoice(payers[0]!, 20n * UNIT);
      const inv2 = await createInvoice(payers[1]!, 30n * UNIT);
      const inv3 = await createInvoice(payers[2]!, 130n * UNIT);
      console.log(`invoice ids ${inv1}, ${inv2}, ${inv3}`);
      run.invoices = { payer1: inv1.toString(), payer2: inv2.toString(), payer3: inv3.toString() };

      const payoutBase = await cBalance(payout); // the payout wallet is reused between runs
      const before2 = await cBalance(payers[1]!);
      await pay(payers[1]!, inv2, 10n * UNIT, "payer2UnderpaysInvoice");
      const after2 = await cBalance(payers[1]!);
      const paidAfterUnder = await invoicePaid(inv2);
      console.log(`payer2 balance ${formatUnits(before2, 6)} -> ${formatUnits(after2, 6)} after paying 10 of 30; invoice paid flag: ${paidAfterUnder}`);
      if (after2 !== before2 || paidAfterUnder) throw new Error("underpayment was not refunded");
      run.values.underpayRefundedBalance = after2.toString();

      await pay(payers[0]!, inv1, 20n * UNIT, "payer1PaysInvoice");
      await pay(payers[1]!, inv2, 30n * UNIT, "payer2PaysInvoice");
      await pay(payers[2]!, inv3, 130n * UNIT, "payer3PaysInvoice");
      for (const [n, id] of [["payer1", inv1], ["payer2", inv2], ["payer3", inv3]] as const) {
        const ok = await invoicePaid(id);
        console.log(`invoice ${id} (${n}) paid flag: ${ok}`);
        if (!ok) throw new Error(`invoice ${id} not marked paid`);
      }
      const payoutBal = (await cBalance(payout)) - payoutBase;
      console.log(`payout received (decrypted by payout): ${formatUnits(payoutBal, 6)} cUSDC`);
      if (payoutBal !== 180n * UNIT) throw new Error(`payout received ${payoutBal}, expected 180 cUSDC`);
      run.values.payoutAfterInvoices = payoutBal.toString();
    });

    // ----------------------------------------------------- 4. books and draw
    const periodNow = (await read<bigint>(merchant, A.registry, abis.registry, "currentPeriod")) as bigint;
    const booksFor = async (p: bigint) => {
      const g = await read<Hex>(merchant, A.books, abis.books, "grossRevenue", [merchantId, p]);
      const c = await read<Hex>(merchant, A.books, abis.books, "creditRevenue", [merchantId, p]);
      return { gross: (await decrypt(merchant, g, A.books)) as bigint, credit: (await decrypt(merchant, c, A.books)) as bigint };
    };
    await step("4a. merchant decrypts its books", async () => {
      let gross = 0n;
      let credit = 0n;
      for (const p of [periodNow - 1n, periodNow]) {
        const b = await booksFor(p);
        console.log(`period ${p}: gross ${formatUnits(b.gross, 6)}  credit revenue ${formatUnits(b.credit, 6)}`);
        gross += b.gross;
        credit += b.credit;
      }
      const distinct = await read<number>(merchant, A.books, abis.books, "distinctPayersInWindow", [merchantId, 7n]);
      console.log(`distinct payers in the 7-period window (public): ${distinct}`);
      if (gross !== 180n * UNIT || credit !== 150n * UNIT) throw new Error(`books say gross ${gross} credit ${credit}, expected 180 / 150 (cap 100 per payer)`);
      if (Number(distinct) !== 3) throw new Error(`distinct payers ${distinct}, expected 3`);
      run.values.gross = gross.toString();
      run.values.creditRevenue = credit.toString();
      run.values.distinctPayers = Number(distinct);
    });

    await step("4b0. merchant previews what it can borrow (previewLimit)", async () => {
      await write(merchant, A.credit, abis.credit, "previewLimit", [merchantId], "previewLimit");
      const limit = (await decrypt(merchant, await read<Hex>(merchant, A.credit, abis.credit, "limitOf", [merchantId]), A.credit)) as bigint;
      console.log(`merchant decrypts the previewed limit: ${formatUnits(limit, 6)} cUSDC`);
      if (limit !== 75n * UNIT) throw new Error(`previewed limit ${limit}, expected 75`);
      run.values.previewedLimit = limit.toString();
    });

    await step("4b1. a draw above the limit resolves to 0 and the empty advance is closed at once", async () => {
      const { handle, proof } = await encrypt(merchant, 100n * UNIT, A.credit);
      await write(merchant, A.credit, abis.credit, "requestDraw", [merchantId, handle, proof], "requestDrawTooBig");
      const approved = (await decrypt(merchant, await read<Hex>(merchant, A.credit, abis.credit, "approvedOf", [merchantId]), A.credit)) as bigint;
      const debt = (await decrypt(merchant, await read<Hex>(merchant, A.credit, abis.credit, "debtOf", [merchantId]), A.credit)) as bigint;
      const before = STATUS[Number((await read<any>(merchant, A.credit, abis.credit, "advanceOf", [merchantId])).status)];
      console.log(`draw of 100: approved ${approved}, debt ${debt}, status ${before}`);
      if (approved !== 0n || debt !== 0n || before !== "OnSchedule") throw new Error("oversize draw did not resolve to a zero advance");

      await write(merchant, A.credit, abis.credit, "requestClose", [merchantId], "requestClose");
      const zeroH = (await read<any>(merchant, A.credit, abis.credit, "advanceOf", [merchantId])).pendingClose as Hex;
      const pub = await payers[0]!.sdk.decryption.decryptPublicValues([zeroH]);
      const isZero = Boolean(pub.clearValues[zeroH]);
      console.log(`public decryption of eq(debt, 0): ${isZero}`);
      await write(payers[1]!, A.credit, abis.credit, "closeZeroAdvance", [merchantId, isZero, pub.decryptionProof], "closeZeroAdvance(by payer2: anyone can)");
      const after = STATUS[Number((await read<any>(merchant, A.credit, abis.credit, "advanceOf", [merchantId])).status)];
      console.log(`status after closing: ${after}`);
      if (!isZero || after !== "Repaid") throw new Error(`close failed: isZero ${isZero}, status ${after}`);
      run.values.zeroAdvanceClosed = true;
    });

    await step("4b. merchant requests a draw of 60 cUSDC", async () => {
      const { handle, proof } = await encrypt(merchant, 60n * UNIT, A.credit);
      await write(merchant, A.credit, abis.credit, "requestDraw", [merchantId, handle, proof], "requestDraw");
      const limit = (await decrypt(merchant, await read<Hex>(merchant, A.credit, abis.credit, "limitOf", [merchantId]), A.credit)) as bigint;
      const approved = (await decrypt(merchant, await read<Hex>(merchant, A.credit, abis.credit, "approvedOf", [merchantId]), A.credit)) as bigint;
      const debt = (await decrypt(merchant, await read<Hex>(merchant, A.credit, abis.credit, "debtOf", [merchantId]), A.credit)) as bigint;
      console.log(`merchant decrypts: limit ${formatUnits(limit, 6)}, approved ${formatUnits(approved, 6)}, debt ${formatUnits(debt, 6)}`);
      if (limit !== 75n * UNIT || approved !== 60n * UNIT || debt !== 66n * UNIT) throw new Error(`unexpected draw values limit ${limit} approved ${approved} debt ${debt}`);
      const lenderApproved = (await decrypt(lender, await read<Hex>(lender, A.credit, abis.credit, "approvedOf", [merchantId]), A.credit)) as bigint;
      console.log(`lender decrypts approved: ${formatUnits(lenderApproved, 6)}`);
      if (lenderApproved !== 60n * UNIT) throw new Error("lender sees a different approved amount");
      Object.assign(run.values, { limit: limit.toString(), approved: approved.toString(), debtAfterDraw: debt.toString() });
    });

    const drawTime = BigInt((await merchant.publicClient.getBlock()).timestamp);

    await step("4c. one more invoice is paid: the debt shrinks through the holdback", async () => {
      const inv4 = await createInvoice(payers[0]!, 40n * UNIT);
      const payoutBefore = await cBalance(payout);
      await pay(payers[0]!, inv4, 40n * UNIT, "payer1PaysInvoice4WithAdvance");
      const payoutAfter = await cBalance(payout);
      const debt = (await decrypt(merchant, await read<Hex>(merchant, A.credit, abis.credit, "debtOf", [merchantId]), A.credit)) as bigint;
      const repaid = (await decrypt(merchant, await read<Hex>(merchant, A.credit, abis.credit, "repaidOf", [merchantId]), A.credit)) as bigint;
      const epoch = (await read<bigint>(merchant, A.escrow, abis.escrow, "epoch")) as bigint;
      const escrowed = (await decrypt(merchant, await read<Hex>(merchant, A.escrow, abis.escrow, "escrowOf", [merchantId, epoch]), A.escrow)) as bigint;
      console.log(`payout received ${formatUnits(payoutAfter - payoutBefore, 6)} of 40 (holdback 20%)`);
      console.log(`debt 66 -> ${formatUnits(debt, 6)}; repaid this checkpoint ${formatUnits(repaid, 6)}; merchant escrow (epoch ${epoch}) ${formatUnits(escrowed, 6)}`);
      if (payoutAfter - payoutBefore !== 32n * UNIT || debt !== 58n * UNIT || repaid !== 8n * UNIT || escrowed !== 8n * UNIT)
        throw new Error(`holdback math off: net ${payoutAfter - payoutBefore} debt ${debt} repaid ${repaid} escrow ${escrowed}`);
      Object.assign(run.values, { holdbackNet: (payoutAfter - payoutBefore).toString(), debtAfterPayment: debt.toString(), repaidThisCheckpoint: repaid.toString(), escrowEpoch: epoch.toString(), escrowed: escrowed.toString() });
    });

    // ----------------------------------------------------------- 5. checkpoint
    await step(`5. checkpoint after ${CHECKPOINT_SECONDS}s: open, publicly decrypt, finalize`, async () => {
      const a0 = await read<any>(merchant, A.credit, abis.credit, "advanceOf", [merchantId]);
      const due = BigInt(a0.nextCheckpointAt);
      console.log(`advance status ${STATUS[Number(a0.status)]}, checkpoint due at ${due} (draw at ${drawTime})`);
      for (;;) {
        const now = BigInt((await merchant.publicClient.getBlock()).timestamp);
        if (now >= due) break;
        console.log(`  waiting ${due - now}s for the checkpoint to be due...`);
        await new Promise((r) => setTimeout(r, Math.min(15_000, Number(due - now) * 1000 + 1000)));
      }
      await write(payers[2]!, A.credit, abis.credit, "checkpoint", [merchantId], "checkpoint(by payer3: anyone can)");
      const a1 = await read<any>(merchant, A.credit, abis.credit, "advanceOf", [merchantId]);
      const behindH = a1.pendingBehind as Hex;
      const repaidH = a1.pendingRepaid as Hex;
      console.log(`public handles: behind ${behindH}\n                repaid ${repaidH}`);
      const pub = await payers[0]!.sdk.decryption.decryptPublicValues([behindH, repaidH]);
      const behind = Boolean(pub.clearValues[behindH]);
      const repaid = Boolean(pub.clearValues[repaidH]);
      console.log(`public decryption (any wallet): behind=${behind}, repaid=${repaid}`);
      await write(payers[1]!, A.credit, abis.credit, "finalizeCheckpoint", [merchantId, behind, repaid, pub.decryptionProof], "finalizeCheckpoint(by payer2: anyone can)");
      const a2 = await read<any>(merchant, A.credit, abis.credit, "advanceOf", [merchantId]);
      const status = STATUS[Number(a2.status)];
      console.log(`on-chain public status after finalize: ${status}`);
      if (behind || repaid || status !== "OnSchedule") throw new Error(`expected behind=false repaid=false OnSchedule, got ${behind}/${repaid}/${status}`);
      Object.assign(run.values, { checkpointBehind: behind, checkpointRepaid: repaid, statusAfterCheckpoint: status });
    });

    // ------------------------------------------------------------ 6. settle
    await step("6. escrow settlement to the lender", async () => {
      const window = BigInt(dep.params.settlementWindowSeconds);
      const last = (await read<bigint>(lender, A.escrow, abis.escrow, "lastSettledAt")) as bigint;
      const epoch = (await read<bigint>(lender, A.escrow, abis.escrow, "epoch")) as bigint;
      for (;;) {
        const now = BigInt((await lender.publicClient.getBlock()).timestamp);
        if (now >= last + window) break;
        console.log(`  waiting ${last + window - now}s for the settlement window...`);
        await new Promise((r) => setTimeout(r, Math.min(15_000, Number(last + window - now) * 1000 + 1000)));
      }
      const before = await cBalance(lender);
      await write(payers[0]!, A.escrow, abis.escrow, "settle", [], "settle(by payer1: anyone can)");
      const settled = (await decrypt(lender, await read<Hex>(lender, A.escrow, abis.escrow, "settledAmount", [epoch]), A.escrow)) as bigint;
      const after = await cBalance(lender);
      console.log(`lender decrypts settled amount for epoch ${epoch}: ${formatUnits(settled, 6)} cUSDC (balance ${formatUnits(before, 6)} -> ${formatUnits(after, 6)})`);
      if (settled < 8n * UNIT || after - before !== settled) throw new Error(`settlement mismatch: settled ${settled}, balance moved ${after - before}`);
      Object.assign(run.values, { settledEpoch: epoch.toString(), settledToLender: settled.toString() });
    });

    await step("6b. lender withdraws unused liquidity", async () => {
      const free0 = (await decrypt(lender, await read<Hex>(lender, A.credit, abis.credit, "freeLiquidity"), A.credit)) as bigint;
      const bal0 = await cBalance(lender);
      const { handle, proof } = await encrypt(lender, 40n * UNIT, A.credit);
      await write(lender, A.credit, abis.credit, "withdrawUnused", [handle, proof], "withdrawUnused");
      const free1 = (await decrypt(lender, await read<Hex>(lender, A.credit, abis.credit, "freeLiquidity"), A.credit)) as bigint;
      const bal1 = await cBalance(lender);
      console.log(`free liquidity ${formatUnits(free0, 6)} -> ${formatUnits(free1, 6)}; lender balance ${formatUnits(bal0, 6)} -> ${formatUnits(bal1, 6)}`);
      if (free0 - free1 !== 40n * UNIT || bal1 - bal0 !== 40n * UNIT) throw new Error("withdrawal did not move exactly 40");
      Object.assign(run.values, { freeBeforeWithdraw: free0.toString(), freeAfterWithdraw: free1.toString() });
    });

    // ----------------------------------------------------- 7. negative ACL
    await step("7. negative ACL checks (the lender must NOT be able to decrypt the merchant's private data)", async () => {
      const targets: [string, Hex, Address][] = [
        ["debt", await read<Hex>(lender, A.credit, abis.credit, "debtOf", [merchantId]), A.credit],
        ["limit", await read<Hex>(lender, A.credit, abis.credit, "limitOf", [merchantId]), A.credit],
        ["gross revenue", await read<Hex>(lender, A.books, abis.books, "grossRevenue", [merchantId, periodNow]), A.books],
      ];
      const denied: string[] = [];
      for (const [label, handle, contract] of targets) {
        try {
          const v = await decrypt(lender, handle, contract);
          throw new Error(`ACL BREACH: lender decrypted ${label} = ${v}`);
        } catch (e) {
          const msg = describeError(e);
          if (msg.includes("ACL BREACH")) throw e;
          console.log(`lender cannot decrypt ${label}: ${msg.split("\n")[0]!.slice(0, 160)}`);
          denied.push(label);
        }
      }
      run.values.lenderDenied = denied;
    });

    // ------------------------------------------------------------- summary
    let totalAfter = 0n;
    for (const a of everyone) totalAfter += await a.publicClient.getBalance({ address: a.account.address });
    run.totalTBNBSpentOnGasAndNothingElse = formatEther(totalBefore - totalAfter);
    console.log(`\nTotal tBNB consumed by this run (all wallets, i.e. gas): ${formatEther(totalBefore - totalAfter)}`);
    run.finishedAt = new Date().toISOString();
    run.result = "GREEN";
    console.log("\nPHASE 1 SMOKE RESULT: GREEN");
  } catch (e) {
    run.result = "RED";
    run.error = describeError(e);
    console.error("\nPHASE 1 SMOKE RESULT: RED");
    process.exitCode = 1;
  } finally {
    writeFileSync(RUN_FILE, JSON.stringify(run, null, 2) + "\n");
    for (const s of sdks) {
      try {
        s.terminate();
      } catch {
        /* ignore */
      }
    }
  }
}

// The SDK keeps FHE workers alive after terminate(); exit explicitly so the script ends.
main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    console.error(describeError(e));
    process.exit(1);
  },
);
