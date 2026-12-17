/**
 * Phase 3 live steps on BNB Smart Chain testnet. Real transactions through the live Zama relayer and KMS; nothing mocked.
 *
 *   npx tsx --env-file=.env scripts/phase3.ts fund        top up the throwaway wallets from the lender wallet (amounts printed first)
 *   npx tsx --env-file=.env scripts/phase3.ts terms       the lender posts the realistic testnet terms (6 h checks, 8 per term)
 *   npx tsx --env-file=.env scripts/phase3.ts till        a fresh till under the new terms: 3 payers, preview, small draw, one sale
 *   npx tsx --env-file=.env scripts/phase3.ts proofs      ProofDesk live: approve, decline, rate limits, ACL
 *   npx tsx --env-file=.env scripts/phase3.ts delegation  auditor access: decrypt works, then fails after revoke and after expiry
 *
 * Throwaway wallet keys live in .demo-wallets.json (git-ignored). Results are appended to deployments/phase3-run.json.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { encodeAbiParameters, formatEther, formatUnits, parseAbi, parseEther, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet, type FheChain } from "@zama-fhe/sdk/chains";
import { CUSDC_MOCK, USDC_MOCK, ZERO_HANDLE, artifact, clients, describeError, need, step } from "./lib.js";

const UNIT = 1_000_000n;
const WALLETS_FILE = ".demo-wallets.json";
const RUN_FILE = "deployments/phase3-run.json";
const ACL: Address = "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36";

const erc20Abi = parseAbi(["function balanceOf(address) view returns (uint256)", "function mint(address to, uint256 amount)"]);
const aclAbi = parseAbi(["function allow(bytes32 handle, address account)"]);
const abis = {
  registry: artifact("TillRegistry").abi,
  books: artifact("TillBooks").abi,

  credit: artifact("TillCredit").abi,
  router: artifact("TillRouter").abi,
  desk: artifact("ProofDesk").abi,
};
const STATUS = ["None", "OnSchedule", "Behind", "Repaid", "Default"] as const;

interface Actor {
  name: string;
  account: PrivateKeyAccount;
  publicClient: PublicClient;
  walletClient: WalletClient;
  sdk: ZamaSDK;
}

const wallets: Record<string, Hex> = existsSync(WALLETS_FILE) ? JSON.parse(readFileSync(WALLETS_FILE, "utf8")) : {};
for (const n of ["merchant", "payout", "payer1", "payer2", "payer3", "verifier", "auditor"]) if (!wallets[n]) wallets[n] = generatePrivateKey();
writeFileSync(WALLETS_FILE, JSON.stringify(wallets, null, 2) + "\n");

const run: Record<string, any> = existsSync(RUN_FILE) ? JSON.parse(readFileSync(RUN_FILE, "utf8")) : { chainId: 97, txs: {}, values: {} };
const save = () => writeFileSync(RUN_FILE, JSON.stringify(run, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");

async function main() {
  const cmd = process.argv[2];
  const rpc = need("BSC_TESTNET_RPC");
  const dep = JSON.parse(readFileSync("deployments/bscTestnet.json", "utf8"));
  const A = {
    registry: dep.TillRegistry as Address,
    books: dep.TillBooks as Address,
    credit: dep.TillCredit as Address,
    router: dep.TillRouter as Address,
    escrow: dep.TillEscrow as Address,
    desk: dep.ProofDesk as Address,
  };
  const myChain = { ...bscTestnet, network: rpc } as const satisfies FheChain;
  const sdks: ZamaSDK[] = [];
  function actor(name: string, key: Hex): Actor {
    const account = privateKeyToAccount(key);
    const { publicClient, walletClient } = clients(rpc, account);
    const config = createConfig({ chains: [myChain], publicClient, walletClient, storage: memoryStorage, relayers: { [myChain.id]: node() } });
    const sdk = new ZamaSDK(config);
    sdks.push(sdk);
    return { name, account, publicClient, walletClient, sdk };
  }
  const lender = actor("lender", need("PRIVATE_KEY") as Hex);
  const merchant = actor("merchant", wallets.merchant!);
  const payout = actor("payout", wallets.payout!);
  const payers = [actor("payer1", wallets.payer1!), actor("payer2", wallets.payer2!), actor("payer3", wallets.payer3!)];
  const verifier = actor("verifier", wallets.verifier!);
  const auditor = actor("auditor", wallets.auditor!);

  async function write(who: Actor, address: Address, abi: any, fn: string, args: unknown[], label: string): Promise<Hex> {
    const hash = await who.walletClient.writeContract({ address, abi, functionName: fn, args, account: who.account, chain: null });
    const rcpt = await who.publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (rcpt.status !== "success") throw new Error(`${label} reverted: ${hash}`);
    run.txs[label] = hash;
    save();
    console.log(`${label}: ${hash} (gas ${rcpt.gasUsed})`);
    return hash;
  }
  const read = <T = any>(who: Actor, address: Address, abi: any, fn: string, args: unknown[] = []) =>
    who.publicClient.readContract({ address, abi, functionName: fn, args }) as Promise<T>;
  async function decrypt(who: Actor, handle: Hex, contract: Address): Promise<bigint | boolean> {
    if (handle === ZERO_HANDLE) return 0n;
    return (await who.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]))[handle] as bigint | boolean;
  }
  async function encrypt(who: Actor, value: bigint, contract: Address) {
    const r = await who.sdk.encrypt({ values: [{ value, type: "euint64" }], contractAddress: contract, userAddress: who.account.address });
    return { handle: r.encryptedValues[0] as Hex, proof: r.inputProof as Hex };
  }
  const cBalance = (who: Actor) => who.sdk.createWrappedToken(CUSDC_MOCK).balanceOf(who.account.address);
  async function expectFail(label: string, fn: () => Promise<unknown>): Promise<string> {
    try {
      await fn();
    } catch (e) {
      const msg = ((e as any)?.shortMessage ?? (e as any)?.message ?? String(e)).split("\n")[0].slice(0, 160);
      console.log(`  ✓ ${label} failed as expected: ${msg}`);
      return msg;
    }
    throw new Error(`${label} should have failed but succeeded`);
  }

  async function createInvoice(merchantId: bigint, payer: Address | "open", amount: bigint, label: string): Promise<bigint> {
    const { handle, proof } = await encrypt(merchant, amount, A.router);
    await write(merchant, A.router, abis.router, "createInvoice", [merchantId, payer === "open" ? "0x0000000000000000000000000000000000000000" : payer, handle, proof], label);
    return read<bigint>(merchant, A.router, abis.router, "invoiceCount", [merchantId]);
  }
  async function pay(payer: Actor, merchantId: bigint, invoiceId: bigint, amount: bigint, label: string): Promise<void> {
    const have = await cBalance(payer);
    if (have < amount) {
      const need_ = amount - have;
      await write(payer, USDC_MOCK, erc20Abi, "mint", [payer.account.address, need_], `${label}:mint`);
      const s = await payer.sdk.createWrappedToken(CUSDC_MOCK).shield(need_);
      await payer.publicClient.waitForTransactionReceipt({ hash: s.txHash });
      run.txs[`${label}:shield`] = s.txHash;
    }
    const data = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [merchantId, invoiceId]);
    const r = await payer.sdk.createWrappedToken(CUSDC_MOCK).confidentialTransferAndCall(A.router, amount, data);
    await payer.publicClient.waitForTransactionReceipt({ hash: r.txHash });
    run.txs[label] = r.txHash;
    save();
    console.log(`${label}: ${r.txHash}`);
  }

  try {
    if (cmd === "fund") {
      // target tBNB balances; only the shortfall is sent. Hard cap on the total.
      const targets: [Actor, string][] = [[merchant, "0.012"], [payers[0]!, "0.006"], [payers[1]!, "0.005"], [payers[2]!, "0.006"], [verifier, "0.004"], [auditor, "0.003"]];
      const plan: { a: Actor; send: bigint }[] = [];
      for (const [a, t] of targets) {
        const bal = await a.publicClient.getBalance({ address: a.account.address });
        const want = parseEther(t);
        console.log(`${a.name.padEnd(9)} ${a.account.address} has ${formatEther(bal)} tBNB, target ${t}`);
        if (bal < want) plan.push({ a, send: want - bal });
      }
      const total = plan.reduce((s, p) => s + p.send, 0n);
      console.log(`PLAN: send ${plan.map((p) => `${formatEther(p.send)} to ${p.a.name}`).join(", ")}; total ${formatEther(total)} tBNB (cap 0.03); lender has ${formatEther(await lender.publicClient.getBalance({ address: lender.account.address }))}`);
      if (total > parseEther("0.03")) throw new Error("top-up plan is over the 0.03 tBNB cap");
      for (const p of plan) {
        const hash = await lender.walletClient.sendTransaction({ to: p.a.account.address, value: p.send, account: lender.account, chain: null });
        await lender.publicClient.waitForTransactionReceipt({ hash });
        console.log(`funded ${p.a.name}: ${hash}`);
      }
      run.values.fundedTotal = formatEther(total);
      save();
    } else if (cmd === "terms") {
      const old = await read<any>(lender, A.credit, abis.credit, "termsOf");
      console.log("current terms:", JSON.stringify(old, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
      const t = { ...old, checkpointLength: 21_600, termCheckpoints: 8, minRepayment: 1n * UNIT, posted: false };
      await write(lender, A.credit, abis.credit, "postTerms", [t], "postTermsRealistic");
      const now = await read<any>(lender, A.credit, abis.credit, "termsOf");
      console.log("new terms:", JSON.stringify(now, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
      if (now.checkpointLength !== 21_600 || now.termCheckpoints !== 8) throw new Error("terms not updated");
      run.values.termsPosted = JSON.parse(JSON.stringify(now, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
      save();
    } else if (cmd === "till") {
      const name = process.env.TILL_NAME ?? "QuietTill Demo Bakery";
      const merchantId = await step("register the new till", async () => {
        await write(merchant, A.registry, abis.registry, "register", [name, payout.account.address], "registerBakery");
        const id = await read<bigint>(merchant, A.registry, abis.registry, "merchantCount");
        console.log(`merchant id ${id}`);
        return id;
      });
      run.values.bakeryMerchantId = merchantId.toString();
      save();
      const invs: bigint[] = [];
      await step("three different payers, 40 each", async () => {
        for (const [i, p] of payers.entries()) {
          const inv = await createInvoice(merchantId, p.account.address, 40n * UNIT, `bakery:invoice${i + 1}`);
          invs.push(inv);
          await pay(p, merchantId, inv, 40n * UNIT, `bakery:pay${i + 1}`);
        }
      });
      await step("previewLimit", async () => {
        await write(merchant, A.credit, abis.credit, "previewLimit", [merchantId], "bakery:previewLimit");
        const h = await read<Hex>(merchant, A.credit, abis.credit, "limitOf", [merchantId]);
        const limit = (await decrypt(merchant, h, A.credit)) as bigint;
        console.log(`limit ${formatUnits(limit, 6)} cUSDC`);
        run.values.bakeryLimit = limit.toString();
      });
      await step("small draw of 20", async () => {
        const { handle, proof } = await encrypt(merchant, 20n * UNIT, A.credit);
        await write(merchant, A.credit, abis.credit, "requestDraw", [merchantId, handle, proof], "bakery:requestDraw");
        const a = await read<any>(merchant, A.credit, abis.credit, "advanceOf", [merchantId]);
        const debt = (await decrypt(merchant, await read<Hex>(merchant, A.credit, abis.credit, "debtOf", [merchantId]), A.credit)) as bigint;
        console.log(`status ${STATUS[Number(a.status)]}, debt ${formatUnits(debt, 6)}, checkpoint every ${a.checkpointLength}s, ${a.termCheckpoints} checks, next at ${new Date(Number(a.nextCheckpointAt) * 1000).toISOString()}`);
        run.values.bakeryAfterDraw = { status: STATUS[Number(a.status)], debt: debt.toString(), checkpointLength: Number(a.checkpointLength), termCheckpoints: Number(a.termCheckpoints), nextCheckpointAt: Number(a.nextCheckpointAt) };
        if (STATUS[Number(a.status)] !== "OnSchedule" || debt !== 22n * UNIT) throw new Error("unexpected advance state");
      });
      await step("one more sale: holdback", async () => {
        const inv = await createInvoice(merchantId, payers[0]!.account.address, 40n * UNIT, "bakery:invoice4");
        await pay(payers[0]!, merchantId, inv, 40n * UNIT, "bakery:pay4");
        const debt = (await decrypt(merchant, await read<Hex>(merchant, A.credit, abis.credit, "debtOf", [merchantId]), A.credit)) as bigint;
        console.log(`debt after the sale ${formatUnits(debt, 6)} (22 - 8 holdback)`);
        run.values.bakeryDebtAfterSale = debt.toString();
        if (debt !== 14n * UNIT) throw new Error(`expected debt 14, got ${debt}`);
      });
      save();
    } else if (cmd === "proofs") {
      const merchantId = BigInt(run.values.bakeryMerchantId);
      const cu = (n: bigint) => formatUnits(n, 6);
      const rows: Record<string, any> = (run.values.proofs = run.values.proofs ?? {});
      const ask = async (who: Actor, window: number, rung: number, label: string): Promise<bigint> => {
        await write(who, A.desk, abis.desk, "request", [merchantId, window, rung], label);
        return read<bigint>(who, A.desk, abis.desk, "proofCount");
      };
      const approve = async (id: bigint, label: string) => {
        const p = await read<any>(merchant, A.desk, abis.desk, "proofOf", [id]);
        const missing = await read<Hex[]>(merchant, A.desk, abis.desk, "missingGrants", [merchantId, p.window]);
        console.log(`  ${missing.length} bucket(s) to grant to the desk`);
        for (const [i, h] of missing.entries()) await write(merchant, ACL, aclAbi, "allow", [h, A.desk], `${label}:grant${i + 1}`);
        await write(merchant, A.desk, abis.desk, "approve", [id], label);
      };
      const answer = async (who: Actor, id: bigint) => {
        const p = await read<any>(who, A.desk, abis.desk, "proofOf", [id]);
        return decrypt(who, p.answer as Hex, A.desk);
      };

      await step("1. ladder is fixed: arbitrary thresholds and bad windows are refused", async () => {
        rows.badRung = await expectFail("rung 7", () => verifier.publicClient.simulateContract({ address: A.desk, abi: abis.desk, functionName: "request", args: [merchantId, 7, 7], account: verifier.account }));
        rows.badWindow = await expectFail("window 9", () => verifier.publicClient.simulateContract({ address: A.desk, abi: abis.desk, functionName: "request", args: [merchantId, 9, 0], account: verifier.account }));
      });

      let yesId = 0n, noId = 0n, declinedId = 0n;
      await step("2. verifier asks >= 100 (should be yes), a second asker (payer1) asks >= 250 and is declined", async () => {
        yesId = await ask(verifier, 7, 0, "proofs:request100");
        declinedId = await ask(payers[0]!, 7, 1, "proofs:request250declined");
        await write(merchant, A.desk, abis.desk, "decline", [declinedId], "proofs:decline");
        rows.yesId = yesId.toString();
        rows.declinedId = declinedId.toString();
      });

      await step("3. merchant approves the >= 100 question", async () => {
        await approve(yesId, "proofs:approve100");
        const v = await answer(verifier, yesId);
        const m = await answer(merchant, yesId);
        console.log(`verifier decrypts: ${v}; merchant decrypts: ${m}`);
        if (v !== true || m !== true) throw new Error("expected yes for >= 100 (the till has 160 of credit sales)");
        rows.yesAnswerVerifier = v;
        rows.yesAnswerMerchant = m;
      });

      await step("4. nobody else can read the answer", async () => {
        const handle = (await read<any>(merchant, A.desk, abis.desk, "proofOf", [yesId])).answer as Hex;
        rows.lenderCannotRead = await expectFail("lender decrypt", () => lender.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: A.desk }]));
        rows.payerCannotRead = await expectFail("payer3 decrypt", () => payers[2]!.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: A.desk }]));
        rows.publicCannotRead = await expectFail("public decrypt", () => lender.sdk.decryption.decryptPublicValues([handle]));
      });

      await step("5. same verifier, same day: the second approval is refused (1 per verifier per epoch)", async () => {
        noId = await ask(verifier, 7, 1, "proofs:request250");
        rows.noId = noId.toString();
        const missing = await read<Hex[]>(merchant, A.desk, abis.desk, "missingGrants", [merchantId, 7]);
        for (const [i, h] of missing.entries()) await write(merchant, ACL, aclAbi, "allow", [h, A.desk], `proofs:regrant${i}`);
        rows.verifierLimit = await expectFail("second approval for the same verifier", () => merchant.publicClient.simulateContract({ address: A.desk, abi: abis.desk, functionName: "approve", args: [noId], account: merchant.account }));
      });

      await step("6. only the merchant owner can approve", async () => {
        rows.notMerchant = await expectFail("verifier approving its own request", () => verifier.publicClient.simulateContract({ address: A.desk, abi: abis.desk, functionName: "approve", args: [noId], account: verifier.account }));
      });

      await step("7. other verifiers get answers until the per-till limit (3 a day), then a fresh address is refused too", async () => {
        const second = await ask(payers[1]!, 7, 1, "proofs:request250b");
        await approve(second, "proofs:approve250b");
        const a2 = await answer(payers[1]!, second);
        console.log(`payer2 as verifier asks >= 250, decrypts: ${a2}`);
        if (a2 !== false) throw new Error("expected no for >= 250 (160 of credit sales)");
        rows.noAnswer = a2;
        const third = await ask(payers[2]!, 7, 0, "proofs:request100c");
        await approve(third, "proofs:approve100c");
        const fresh = await ask(lender, 7, 0, "proofs:request100d");
        const missing = await read<Hex[]>(merchant, A.desk, abis.desk, "missingGrants", [merchantId, 7]);
        for (const [i, h] of missing.entries()) await write(merchant, ACL, aclAbi, "allow", [h, A.desk], `proofs:regrantD${i}`);
        rows.merchantLimit = await expectFail("fourth approval of the day from a new address", () => merchant.publicClient.simulateContract({ address: A.desk, abi: abis.desk, functionName: "approve", args: [fresh], account: merchant.account }));
        rows.approvedToday = Number(await read<number>(merchant, A.desk, abis.desk, "approvedInEpoch", [merchantId, await read<bigint>(merchant, A.desk, abis.desk, "currentEpoch")]));
        await write(merchant, A.desk, abis.desk, "decline", [fresh], "proofs:declineLeftover");
        await write(merchant, A.desk, abis.desk, "decline", [noId], "proofs:declineLeftover2");
      });
      save();
    } else if (cmd === "approve-proof") {
      // The merchant side of one request: let the desk compare the day's totals, then approve.
      const id = BigInt(process.argv[3] ?? "0");
      const p = await read<any>(merchant, A.desk, abis.desk, "proofOf", [id]);
      const missing = await read<Hex[]>(merchant, A.desk, abis.desk, "missingGrants", [p.merchantId, p.window]);
      for (const [i, h] of missing.entries()) await write(merchant, ACL, aclAbi, "allow", [h, A.desk], `approve-proof ${id}:grant${i + 1}`);
      await write(merchant, A.desk, abis.desk, "approve", [id], `approve-proof ${id}`);
    } else if (cmd === "delegation") {
      const merchantId = BigInt(run.values.bakeryMerchantId);
      const contracts = [A.books, A.router, A.credit, A.escrow];
      const handle = (await read<Hex>(merchant, A.books, abis.books, "creditRevenue", [merchantId, await read<bigint>(merchant, A.registry, abis.registry, "currentPeriod")]));
      const d: Record<string, any> = (run.values.delegation = {});
      const status = async () => (await merchant.sdk.delegations.getStatus({ contractAddress: A.books, delegatorAddress: merchant.account.address, delegateAddress: auditor.account.address }));
      const grant = async (hours: number) => {
        const expirationDate = new Date(Date.now() + hours * 3600_000 + 120_000);
        for (const c of contracts) {
          const r = await merchant.sdk.delegations.delegateDecryption({ contractAddress: c, delegateAddress: auditor.account.address, expirationDate });
          run.txs[`delegate:${c.slice(0, 8)}`] = r.txHash;
        }
        save();
        return Math.floor(expirationDate.getTime() / 1000);
      };
      const auditorRead = () => auditor.sdk.decryption.delegatedDecryptValues([{ encryptedValue: handle, contractAddress: A.books }], merchant.account.address);

      await step("1. before any grant: the auditor cannot read", async () => {
        d.beforeGrant = await expectFail("auditor delegated decrypt with no grant", auditorRead);
      });
      await step("2. merchant grants read access (1 hour minimum) on books, invoices, advance and escrow", async () => {
        d.firstExpiry = await grant(1);
        console.log(`status: ${JSON.stringify(await status(), (_k, v) => (typeof v === "bigint" ? v.toString() : v))}`);
      });
      await step("3. inside the grant: the auditor decrypts the merchant's credit total", async () => {
        const out = await auditorRead();
        const v = out[handle] as bigint;
        console.log(`auditor reads today's credit sales: ${formatUnits(v, 6)} cUSDC`);
        d.readWithinGrant = formatUnits(v, 6);
        if (v !== 160n * UNIT) throw new Error(`unexpected value ${v}`);
        const own = await expectFail("auditor plain decrypt (no delegation used)", () => auditor.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: A.books }]));
        d.noDirectRead = own;
      });
      await step("4. the merchant revokes: the auditor can no longer read", async () => {
        for (const c of contracts) {
          const r = await merchant.sdk.delegations.revokeDelegation({ contractAddress: c, delegateAddress: auditor.account.address });
          run.txs[`revoke:${c.slice(0, 8)}`] = r.txHash;
        }
        const st = await status();
        console.log(`status after revoke: active=${st.isActive}`);
        if (st.isActive) throw new Error("still active after revoke");
        d.afterRevoke = await expectFail("auditor delegated decrypt after revoke", auditorRead);
      });
      await step("5. a fresh 1 hour grant is recorded; run `delegation-after` once it has expired", async () => {
        d.secondExpiry = await grant(1);
        const out = await auditorRead();
        d.readWithinSecondGrant = formatUnits(out[handle] as bigint, 6);
        console.log(`re-granted until ${new Date(d.secondExpiry * 1000).toISOString()}; read again ok: ${d.readWithinSecondGrant}`);
      });
      save();
    } else if (cmd === "delegation-after") {
      const d = run.values.delegation;
      const merchantId = BigInt(run.values.bakeryMerchantId);
      const handle = await read<Hex>(merchant, A.books, abis.books, "creditRevenue", [merchantId, await read<bigint>(merchant, A.registry, abis.registry, "currentPeriod")]);
      const left = d.secondExpiry - Math.floor(Date.now() / 1000);
      if (left > 0) throw new Error(`the grant has ${left}s left; run this after ${new Date(d.secondExpiry * 1000).toISOString()}`);
      const st = await merchant.sdk.delegations.getStatus({ contractAddress: A.books, delegatorAddress: merchant.account.address, delegateAddress: auditor.account.address });
      console.log(`status after expiry: active=${st.isActive}, expiry=${st.expiryTimestamp}`);
      if (st.isActive) throw new Error("still active after expiry");
      d.afterExpiry = await expectFail("auditor delegated decrypt after expiry", () => auditor.sdk.decryption.delegatedDecryptValues([{ encryptedValue: handle, contractAddress: A.books }], merchant.account.address));
      save();
    } else {
      throw new Error("unknown command; see the header of this file");
    }
  } finally {
    for (const s of sdks) {
      try { s.terminate(); } catch { /* ignore */ }
    }
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(describeError(e));
    process.exit(1);
  },
);
