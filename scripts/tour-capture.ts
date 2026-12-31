/**
 * Captures the data behind the /tour page from the LIVE tills on BNB Smart Chain testnet. For every step it reads the real
 * handle from the chain, then decrypts it with the merchant's wallet and with the lender's wallet (through the live Zama
 * relayer and key service), and records what each of them could read. Nothing is invented: a value a seat cannot read
 * is recorded as refused, with the real error.
 *
 *   node scripts/export-events-seed.mjs        (first, so the event list is current)
 *   npx tsx --env-file=.env scripts/tour-capture.ts
 *
 * Writes app/src/lib/tour-data.json. Wallet keys come from .env (lender) and the git-ignored .demo-wallets.json (merchant),
 * are used only inside this process and are never printed or written.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { decodeEventLog, formatUnits, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet, type FheChain } from "@zama-fhe/sdk/chains";
import { booksAbi, creditAbi, escrowAbi, registryAbi, routerAbi } from "../app/src/lib/abi.js";
import { ZERO_HANDLE, clients, describeError, need } from "./lib.js";

const dep = JSON.parse(readFileSync("deployments/bscTestnet.json", "utf8"));
const seed = JSON.parse(readFileSync("app/src/lib/events-seed.json", "utf8")) as { logs: { address: string; topics: Hex[]; data: Hex; blockNumber: Hex; transactionHash: Hex }[] };
const A = { books: dep.TillBooks as Address, credit: dep.TillCredit as Address, router: dep.TillRouter as Address, escrow: dep.TillEscrow as Address };
const ABI = [...registryAbi, ...routerAbi, ...creditAbi, ...escrowAbi, ...booksAbi].filter((x) => x.type === "event") as unknown as Abi;

interface Ev {
  name: string;
  args: Record<string, any>;
  tx: Hex;
  block: number;
}
const events: Ev[] = [];
for (const l of seed.logs) {
  try {
    const d = decodeEventLog({ abi: ABI, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
    events.push({ name: String(d.eventName), args: (d.args ?? {}) as Record<string, any>, tx: l.transactionHash, block: Number(BigInt(l.blockNumber)) });
  } catch {
    /* not an app event */
  }
}
const of = (name: string, id: bigint) => events.filter((e) => e.name === name && e.args.merchantId === id);

const rpc = need("BSC_TESTNET_RPC");
const chain = { ...bscTestnet, network: rpc } as const satisfies FheChain;
const wallets = JSON.parse(readFileSync(".demo-wallets.json", "utf8")) as Record<string, Hex>;
function seat(key: Hex) {
  const account = privateKeyToAccount(key);
  const { publicClient, walletClient } = clients(rpc, account);
  const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, storage: memoryStorage, relayers: { [chain.id]: node() } }));
  return { account, publicClient, sdk };
}
const merchant = seat(wallets.merchant!);
const lender = seat(need("PRIVATE_KEY") as Hex);

const read = <T = any>(address: Address, abi: any, fn: string, args: unknown[] = []) => merchant.publicClient.readContract({ address, abi, functionName: fn, args }) as Promise<T>;

async function tryDecrypt(who: typeof merchant, handle: Hex, contract: Address): Promise<{ value: string | null; refused?: string }> {
  if (handle === ZERO_HANDLE) return { value: "0" };
  try {
    const out = (await who.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]))[handle];
    return { value: typeof out === "boolean" ? String(out) : (out as bigint).toString() };
  } catch (e) {
    return { value: null, refused: String((e as any)?.shortMessage ?? (e as any)?.message ?? e).split("\n")[0].slice(0, 140) };
  }
}

interface Step {
  key: string;
  title: string;
  explain: string;
  kind: "usdc" | "bool";
  contract: "books" | "router" | "credit";
  handle: Hex;
  /** How the page re-reads this handle from the chain to prove it is still the current one. */
  read: { contract: "books" | "router" | "credit"; fn: string; args: (string | number)[]; pick?: number };
  tx: Hex;
  txLabel: string;
  merchant: { value: string | null; refused?: string };
  lender: { value: string | null; refused?: string };
}

async function capture(id: bigint, story: string): Promise<unknown> {
  const name = (await read<string>(dep.TillRegistry, registryAbi, "nameOf", [id])) as string;
  const adv = (await read<any>(A.credit, creditAbi, "advanceOf", [id])) as any;
  const status = ["None", "OnSchedule", "Behind", "Repaid", "Default"][Number(adv.status)] ?? "None";
  const steps: Step[] = [];
  const add = async (s: Omit<Step, "merchant" | "lender">) => {
    const contractAddr = A[s.contract];
    const m = await tryDecrypt(merchant, s.handle, contractAddr);
    const l = await tryDecrypt(lender, s.handle, contractAddr);
    console.log(`  till ${id} ${s.key}: merchant ${m.value ?? "refused"}, lender ${l.value ?? "refused"}`);
    steps.push({ ...s, merchant: m, lender: l });
  };

  // 1. an invoice that was paid
  const paid = of("InvoicePaid", id)[0];
  const invoiceId = paid ? (paid.args.invoiceId as bigint) : undefined;
  if (invoiceId !== undefined) {
    const inv = (await read<any>(A.router, routerAbi, "invoiceOf", [id, invoiceId])) as readonly [Address, boolean, Hex, Hex];
    const created = of("InvoiceCreated", id).find((e) => e.args.invoiceId === invoiceId);
    await add({
      key: "invoice",
      title: "An invoice",
      explain: "The merchant typed an amount for one named customer. It was locked before it reached the chain, and only the two of them can unlock it.",
      kind: "usdc",
      contract: "router",
      handle: inv[2],
      read: { contract: "router", fn: "invoiceOf", args: [id.toString(), invoiceId.toString()], pick: 2 },
      tx: (created ?? paid!).tx,
      txLabel: "Invoice created",
    });
  }

  // 2. the daily books
  const booked = of("Booked", id);
  const lastBooked = booked[booked.length - 1];
  if (lastBooked) {
    const period = lastBooked.args.period as bigint;
    const credit = (await read<Hex>(A.books, booksAbi, "creditRevenue", [id, period])) as Hex;
    await add({
      key: "books",
      title: "A day of sales",
      explain: "The total this till made on its latest busy day. The chain adds payments up without ever opening them.",
      kind: "usdc",
      contract: "books",
      handle: credit,
      read: { contract: "books", fn: "creditRevenue", args: [id.toString(), period.toString()] },
      tx: lastBooked.tx,
      txLabel: "The last payment booked on that day",
    });
  }

  // 3. advance, limit and debt
  const draws = of("DrawRequested", id);
  const lastDraw = draws[draws.length - 1];
  if (lastDraw) {
    const approved = (await read<Hex>(A.credit, creditAbi, "approvedOf", [id])) as Hex;
    const limit = (await read<Hex>(A.credit, creditAbi, "limitOf", [id])) as Hex;
    const debt = (await read<Hex>(A.credit, creditAbi, "debtOf", [id])) as Hex;
    await add({
      key: "limit",
      title: "What the till could borrow",
      explain: "Worked out on the chain from the day totals, without opening them. Only the merchant can read it.",
      kind: "usdc",
      contract: "credit",
      handle: limit,
      read: { contract: "credit", fn: "limitOf", args: [id.toString()] },
      tx: lastDraw.tx,
      txLabel: "The advance request",
    });
    await add({
      key: "approved",
      title: "The advance paid out",
      explain: "The lender sends it and the merchant receives it, so both can read this one. A stranger cannot.",
      kind: "usdc",
      contract: "credit",
      handle: approved,
      read: { contract: "credit", fn: "approvedOf", args: [id.toString()] },
      tx: lastDraw.tx,
      txLabel: "The advance request",
    });
    await add({
      key: "debt",
      title: "What is still owed",
      explain: "The lender does not get to read the balance. It only ever learns one yes or no at each progress check.",
      kind: "usdc",
      contract: "credit",
      handle: debt,
      read: { contract: "credit", fn: "debtOf", args: [id.toString()] },
      tx: lastDraw.tx,
      txLabel: "The advance request",
    });
  }

  // 4. what the latest payment took toward the debt
  const hold = of("Holdback", id);
  const lastHold = hold[hold.length - 1];
  if (lastHold) {
    await add({
      key: "holdback",
      title: "What the last sale repaid",
      explain: "A share of each sale goes toward the advance. The share is worked out in encrypted form too.",
      kind: "usdc",
      contract: "credit",
      handle: lastHold.args.holdbackHandle as Hex,
      read: { contract: "credit", fn: "__event", args: [lastHold.tx] },
      tx: lastHold.tx,
      txLabel: "The payment",
    });
  }

  const finals = of("CheckpointFinalized", id);
  const lastFinal = finals[finals.length - 1];
  return {
    id: Number(id),
    name,
    story,
    status,
    checksDone: Number(adv.checkpointIndex),
    checksInTerm: Number(adv.termCheckpoints),
    lastCheckTx: lastFinal?.tx ?? null,
    drawTx: lastDraw?.tx ?? null,
    steps,
  };
}

async function main() {
  const out = {
    chainId: 97,
    capturedAt: new Date().toISOString(),
    note: "Values were read by the merchant's wallet and the lender's wallet through the live key service. A seat that could not read a value is recorded as refused.",
    tills: [] as unknown[],
  };
  for (const [id, story] of [
    [5n, "A healthy till: an advance is running and it is on schedule."],
    [2n, "A till that paid its advance back in full."],
    [4n, "A till that missed its repayments and defaulted."],
  ] as const) {
    console.log(`till ${id}`);
    out.tills.push(await capture(id, story));
  }
  writeFileSync("app/src/lib/tour-data.json", JSON.stringify(out, null, 1) + "\n");
  console.log("wrote app/src/lib/tour-data.json");
  void formatUnits;
}
main().then(
  () => process.exit(0),
  (e) => {
    console.error(describeError(e));
    process.exit(1);
  },
);
