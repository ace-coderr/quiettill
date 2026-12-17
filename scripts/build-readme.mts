// Rebuilds the generated sections of README.md (ACL matrix, HCU table, deployed addresses, live run) from the same data
// the app renders and from the deployment records, so the README and the web app cannot drift apart.
import { readFileSync, writeFileSync } from "node:fs";
import { getAddress } from "viem";
import { ACL_COLUMNS, ACL_NOTES, ACL_ROWS, HCU } from "../app/src/lib/trust-data.ts";

const dep = JSON.parse(readFileSync("deployments/bscTestnet.json", "utf8"));
const run = JSON.parse(readFileSync("deployments/phase1-run.json", "utf8"));
let md = readFileSync("README.md", "utf8");

const section = (name: string, body: string) => {
  const re = new RegExp(`(<!-- ${name}:start -->)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!re.test(md)) throw new Error(`README is missing the ${name} markers`);
  md = md.replace(re, `$1\n${body}\n$2`);
};

const cell = (c: string) => (c === "yes" ? "yes" : c === "no" ? "no" : c === "pub" ? "**public**" : c === "dash" ? "nobody" : c);
section(
  "acl",
  [
    `| Data item | ${ACL_COLUMNS.join(" | ")} |`,
    `|---|${ACL_COLUMNS.map(() => "---").join("|")}|`,
    ...ACL_ROWS.map((r) => `| ${r.item} | ${r.cells.map(cell).join(" | ")} |`),
    "",
    ...ACL_NOTES.map((n) => `* ${n}`),
  ].join("\n"),
);

section(
  "hcu",
  [
    "| Transaction | Tx HCU | Depth HCU | Over 5M tx? |",
    "|---|---:|---:|:---:|",
    ...HCU.map((h) => `| ${h.tx} | ${h.total} | ${h.depth} | ${h.flag ? "**flag**" : ""} |`),
  ].join("\n"),
);

const bsc = "https://testnet.bscscan.com";
const rows = ["TillRouter", "TillCredit", "TillBooks", "TillEscrow", "TillRegistry", "TillProbe"].map((n) => {
  const a = getAddress(dep[n]);
  return `| ${n} | [\`${a}\`](${bsc}/address/${a}) | [exact match](https://sourcify.dev/#/lookup/${a}) | [verified](${bsc}/address/${a}#code) |`;
});
section(
  "deployed",
  [
    "| Contract | Address | Sourcify | BscScan |",
    "|---|---|---|---|",
    ...rows,
    "",
    `Token used: cUSDCMock \`${dep.token}\`. Admin and lender (testnet): \`${dep.admin}\`. Parameters: PERIOD ${dep.params.periodSeconds}s (1 day), per-payer cap 100 cUSDC, settlement window ${dep.params.settlementWindowSeconds}s.`,
    "",
    `\`TillRegistry\` is reused from the first deployment, so merchants registered earlier survive. ${dep.previous.length} earlier set(s) of Books, Credit, Escrow and Router are archived under \`previous\` in \`deployments/bscTestnet.json\`; they are still live and verified, and the app does not use them.`,
  ].join("\n"),
);

const v = run.values;
const u = (x: string) => Number(BigInt(x) / 1000000n);
const txs = Object.entries(run.txs as Record<string, string>)
  .map(([k, h]) => `* ${k}: [\`${h}\`](${bsc}/tx/${h})`)
  .join("\n");
section(
  "run",
  [
    `Real transactions through the live Zama relayer, coprocessor and KMS, against the deployment above. Merchant id ${run.merchantId}, three payer wallets, ${run.fundedTotalTBNB} tBNB sent to throwaway wallets, ${run.totalTBNBSpentOnGasAndNothingElse} tBNB of gas in total.`,
    "",
    "| Step | Result (decrypted by the party that is entitled to see it) |",
    "|---|---|",
    `| Underpayment (10 of 30) | payer balance unchanged at ${u(v.underpayRefundedBalance)}, invoice still unpaid |`,
    `| Three invoices paid (20, 30, 130) | payout address holds ${u(v.payoutAfterInvoices)} cUSDC |`,
    `| Merchant books | gross ${u(v.gross)}, credit revenue ${u(v.creditRevenue)} (payer 3 capped at 100), ${v.distinctPayers} distinct payers |`,
    `| \`previewLimit\` | the merchant reads a limit of ${u(v.previewedLimit)} before drawing |`,
    "| Draw of 100, above the limit | approved 0, debt 0; closed at once with `requestClose` + public decryption of `eq(debt, 0)` + `closeZeroAdvance`, status `Repaid` |",
    `| Draw of 60 | limit ${u(v.limit)}, approved ${u(v.approved)}, debt ${u(v.debtAfterDraw)}; the lender also reads approved = ${u(v.approved)} |`,
    `| 4th invoice (40) with the advance active | merchant receives ${u(v.holdbackNet)}, holdback ${u(v.escrowed)} into escrow, debt ${u(v.debtAfterDraw)} -> ${u(v.debtAfterPayment)} |`,
    `| Checkpoint 120 s later | public flags behind=${v.checkpointBehind}, repaid=${v.checkpointRepaid}, status ${v.statusAfterCheckpoint} |`,
    `| Settlement | lender decrypts ${u(v.settledToLender)} cUSDC |`,
    `| \`withdrawUnused\` | free liquidity ${u(v.freeBeforeWithdraw)} -> ${u(v.freeAfterWithdraw)} after withdrawing 40 |`,
    `| Negative ACL | the lender is refused when decrypting the merchant's ${v.lenderDenied.join(", ")} |`,
    "",
    "Transactions:",
    "",
    txs,
  ].join("\n"),
);

writeFileSync("README.md", md);
console.log("README.md rebuilt");
