// Rebuilds the generated sections of README.md (ACL matrix, HCU table, deployed addresses, live run) from the same data
// the app renders and from the deployment records, so the README and the web app cannot drift apart.
import { readFileSync, writeFileSync } from "node:fs";
import { getAddress } from "viem";
import { BNB_STACK } from "../app/src/lib/bnb-stack.ts";
import { ACL_COLUMNS, ACL_NOTES, ACL_ROWS, ADMIN, FINDINGS, HCU, INFERENCE, MAINNET, RUNBOOK } from "../app/src/lib/trust-data.ts";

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
const rows = ["TillRouter", "TillCredit", "TillBooks", "TillEscrow", "TillRegistry", "ProofDesk", "TillProbe"].map((n) => {
  const a = getAddress(dep[n]);
  const scan = `[verified](${bsc}/address/${a}#code)`;
  return `| ${n} | [\`${a}\`](${bsc}/address/${a}) | [exact match](https://sourcify.dev/#/lookup/${a}) | ${scan} |`;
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
    "ProofDesk is verified on both. BscScan refused it for a long time with error 10003 when submitted through `forge verify-contract`; submitting the standard JSON input with `scripts/verify-bscscan-json.mjs` worked. Three earlier ProofDesk contracts are archived as `previousProofDesk` in the deployment record (the first before the answer mask, the second with calendar-day limits, the third replaced before use); the app uses only the current one.",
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

const p3 = JSON.parse(readFileSync("deployments/phase3-run.json", "utf8"));
const mcpRun = readFileSync("deployments/mcp-run.txt", "utf8").replace(/\r/g, "").replace(/\(Use `node --trace-deprecation[^\n]*\n/g, "").trim();
const tx = (k: string) => (p3.txs[k] ? `[\`${p3.txs[k].slice(0, 10)}…\`](${bsc}/tx/${p3.txs[k]})` : "n/a");
const d = p3.values.delegation ?? {};
section(
  "phase3",
  [
    "| What | Result | Transaction |",
    "|---|---|---|",
    `| New public terms | checkpoint every ${p3.values.termsPosted.checkpointLength} s (6 h), ${p3.values.termsPosted.termCheckpoints} checks, least repayment ${Number(p3.values.termsPosted.minRepayment) / 1e6} cUSDC | ${tx("postTermsRealistic")} |`,
    `| New till #${p3.values.bakeryMerchantId} registered | QuietTill Demo Bakery | ${tx("registerBakery")} |`,
    `| Three different payers, 40 each | ${["bakery:pay1", "bakery:pay2", "bakery:pay3"].map(tx).join(", ")} | |`,
    `| \`previewLimit\` | limit ${Number(p3.values.bakeryLimit) / 1e6} cUSDC | ${tx("bakery:previewLimit")} |`,
    `| Draw of 20 | status ${p3.values.bakeryAfterDraw.status}, debt ${Number(p3.values.bakeryAfterDraw.debt) / 1e6}, ${p3.values.bakeryAfterDraw.termCheckpoints} checks of ${p3.values.bakeryAfterDraw.checkpointLength} s | ${tx("bakery:requestDraw")} |`,
    `| 4th sale of 40 with holdback | debt ${Number(p3.values.bakeryAfterDraw.debt) / 1e6} -> ${Number(p3.values.bakeryDebtAfterSale) / 1e6} | ${tx("bakery:pay4")} |`,
    `| ProofDesk: >= 100 asked and approved | verifier and merchant both decrypt **yes**; lender, an unrelated wallet and the public are refused | ${tx("proofs:approve100")} |`,
    `| ProofDesk: >= 250 asked by a second verifier | decrypts **no** (160 of credit sales) | ${tx("proofs:approve250b")} |`,
    "| ProofDesk: a request is declined | the merchant spends none of the day's allowance | " + tx("proofs:decline") + " |",
    "| ProofDesk: same verifier again the same day | refused by the contract (1 per verifier per till per day) | n/a |",
    "| ProofDesk: 4th answer of the day, new address | refused by the contract (3 per till per day) | n/a |",
    "| ProofDesk: a threshold off the ladder, or a 9 day window | refused by the contract | n/a |",
    `| Auditor access, before any grant | refused: no active delegation | n/a |`,
    `| Auditor access, grant on 4 contracts | decrypts today's credit sales: **${d.readWithinGrant} cUSDC** | ${tx("delegate:0xf74239")} |`,
    `| Auditor access, after the merchant revokes | refused | ${tx("revoke:0xf74239")} |`,
    `| Auditor access, after a 1 hour grant expires | ${d.afterExpiry ? "refused: " + d.afterExpiry.slice(0, 90) : "pending"} | n/a |`,
    "",
    "The ProofDesk rows above ran on the first ProofDesk contract (archived). The current one changed its limits to rolling windows; its tests are in `test/TillProofDesk.t.sol`.",
    "",
    "Delegated decryption needs an expiry at least one hour ahead, so the expiry check is a real one-hour wait, not a simulated clock.",
  ].join("\n"),
);

const lp = p3.values.livePass;
section(
  "livepass",
  [
    `Every new page driven in a real browser against ${lp.site} with throwaway wallets: ProofDesk request, approval, receipt (the verifier unlocks **yes**; an unrelated wallet and a visitor with no wallet see only the redacted strip), the 7 day grant, the auditor unlocking the books of till 5 in their own browser, a 1 day grant revoked and then shown as "Access ended", the advance check button disabled with a countdown ("Not due yet · in 4h 42m"), and the 375 px layout of every page.`,
    "",
    ...Object.entries(lp.txs as Record<string, string[]>).map(([k, hs]) => `* ${k}: ${hs.map((h) => `[\`${h.slice(0, 10)}…\`](${bsc}/tx/${h})`).join(", ")}`),
  ].join("\n"),
);

const md2 = (rows: string[][], head: string[]) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map((c) => c.replace(/\|/g, "/")).join(" | ")} |`)].join("\n");
section("inference", md2(INFERENCE.map((r) => [r.channel, r.what, r.status]), ["Channel", "What it shows", "Where we stand"]));
section("redteam", md2(FINDINGS.map((f) => [f.id, f.area, f.severity, f.finding, f.outcome]), ["No.", "Where", "Severity", "Finding", "Outcome"]));
section(
  "admin",
  [
    md2(ADMIN.map((r) => [r.contract, r.who, r.can, r.cannot]), ["Contract", "Held by", "Can", "Cannot"]),
    "",
    "**Emergency stop, in this order:**",
    "",
    ...RUNBOOK.map((r, i) => `${i + 1}. ${r}`),
  ].join("\n"),
);
section("mainnet", MAINNET.map((m) => `* **${m.title}.** ${m.body}`).join("\n"));

section(
  "bnb",
  BNB_STACK.map((b) => {
    const links = b.links.map((l) => `[${l.label}](https://testnet.bscscan.com/${l.tx ? `tx/${l.tx}` : `address/${l.address}`})`).join(" · ");
    return `* **${b.what}.** ${b.use}${links ? `\n  ${links}` : ""}`;
  }).join("\n"),
);

const qr = JSON.parse(readFileSync("reports/quiet-route.json", "utf8"));
const secs = (ms?: number) => (ms === undefined ? "n/a" : `${(ms / 1000).toFixed(1)} s`);
const qf = (k: string, t: string) => {
  const a = qr.results[`${k}:mixnet`];
  const b = qr.results[`${k}:direct`];
  return [t, `${a.endpointSawIp} / ${b.endpointSawIp}`, `${secs(a.p50Ms)} / ${secs(a.p95Ms)}`, `${secs(b.p50Ms)} / ${secs(b.p95Ms)}`, `${a.ok}/${a.runs} / ${b.ok}/${b.runs}`, `${a.requestsRouted} / ${a.requestsException ?? 0} / ${a.requestsNotRouted}`];
};
section(
  "route",
  [
    `Latest run (${qr.generatedAt.slice(0, 10)}, Node ${qr.node}, tunnel setup ${secs(qr.tunnelSetupMs)}, bypass check **${qr.bypassCheck.result}**, detector self-test: ${qr.bypassCheck.selfTest}). Our own address is masked (first two parts only); mixnet exit addresses belong to Nym and are shown in full.`,
    "",
    md2(
      [qf("books", "Read the books and the logs"), qf("decrypt", "Unlock a ProofDesk answer through the relayer"), qf("mcp", "MCP: create a pay link and broadcast it"), qf("identity", "Look up an agent identity"), qf("register", "MCP: register an identity, up to the broadcast")],
      ["Flow", "Address the echo service saw (mixnet / direct)", "Mixnet p50 / p95", "Direct p50 / p95", "Success (mixnet / direct)", "Requests routed / key GETs direct / bypassed"],
    ),
    "",
    "Reports: [`reports/quiet-route.md`](reports/quiet-route.md), [`reports/quiet-route.json`](reports/quiet-route.json), [`reports/quiet-route-audit.md`](reports/quiet-route-audit.md).",
  ].join("\n"),
);

section("mcprun", "```text\n" + mcpRun + "\n```");

writeFileSync("README.md", md);
console.log("README.md rebuilt");
