// Rebuilds the generated sections of README.md (ACL matrix, HCU table, deployed addresses, live run) from the same data
// the app renders and from the deployment records, so the README and the web app cannot drift apart.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { getAddress } from "viem";
import { BNB_STACK } from "../app/src/lib/bnb-stack.ts";
import { ACL_COLUMNS, ACL_NOTES, ACL_ROWS, ADMIN, FINDINGS, HCU, INFERENCE, MAINNET, RUNBOOK } from "../app/src/lib/trust-data.ts";

const dep = JSON.parse(readFileSync("deployments/bscTestnet.json", "utf8"));
const run = JSON.parse(readFileSync("deployments/demo-run.json", "utf8"));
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
    `ProofDesk is verified on both (on BscScan by submitting the standard JSON input with \`scripts/verify-bscscan-json.mjs\`). ${dep.previousProofDesk.length} earlier ProofDesk contracts are archived as \`previousProofDesk\` in the deployment record; the app uses only the current one.`,
    "",
    `\`TillRegistry\` is reused from the first deployment, so merchants registered earlier survive. ${dep.previous.length} earlier set(s) of Books, Credit, Escrow and Router are archived under \`previous\` in \`deployments/bscTestnet.json\`; they are still live and verified, and the app does not use them.`,
  ].join("\n"),
);

const mcpRun = readFileSync("deployments/mcp-run.txt", "utf8").replace(/\r/g, "").replace(/\(Use `node --trace-deprecation[^\n]*\n/g, "").trim();
const tx = (k: string) => {
  const h = (run.txs as Record<string, string>)[k];
  if (!h) throw new Error(`demo-run.json has no transaction ${k}`);
  return `[\`${h.slice(0, 10)}…\`](${bsc}/tx/${h})`;
};
const txs = (...keys: string[]) => keys.map(tx).join(", ");
const sales = (part: string, payers: string[]) => txs(...payers.map((p) => `${part}:${p}:pay`));
section(
  "demo",
  [
    "| Till | What happened | Transactions |",
    "|---|---|---|",
    `| #5 Demo Bakery, on schedule | four named customers pay 40 each | ${sales("healthy", ["payer2", "payer3", "verifier", "auditor"])} |`,
    `| | the merchant previews a limit of 80, draws 20 (debt 22, checks every 6 h) | ${txs("healthy:preview", "healthy:draw")} |`,
    `| | one more sale of 40: 8 held back, debt 14 | ${tx("healthy:holdback:pay")} |`,
    `| #2 Demo Coffee, repaid | three customers, a draw of 5 (debt 5.5) | ${sales("repaid", ["payer3", "verifier", "auditor"])}, ${tx("repaid:draw")} |`,
    `| | a sale of 30 repays it in full, then the merchant closes it | ${txs("repaid:repayment:pay", "repaid:requestClose", "repaid:close")} |`,
    `| #4 Demo Coffee, defaulted | three customers, a draw of 20 under 2-minute test terms | ${sales("default", ["payer2", "payer3", "fresh"])}, ${tx("default:draw")} |`,
    `| | two checks with nothing repaid: Behind, then Default | ${txs("default:checkpoint1", "default:finalize1", "default:checkpoint2", "default:finalize2")} |`,
    `| #3 Demo Coffee and #6 Demo Kiosk | three customers each, no advance: ready to preview and draw | ${sales("draw", ["payer3", "verifier", "fresh"])}, ${sales("video", ["payer2", "payer3", "auditor"])} |`,
    `| Lender | deposits 300, posts the short test terms, then the realistic ones | ${txs("deposit", "termsShort", "termsRealistic")} |`,
    `| Before the redeploy | the old pool is emptied: repayments settled (8) and idle liquidity withdrawn (95) | ${txs("old:settle", "old:withdrawUnused")} |`,
  ].join("\n"),
);

if (existsSync("deployments/live-pass.json")) {
  const lp = JSON.parse(readFileSync("deployments/live-pass.json", "utf8"));
  section(
    "livepass",
    [
      lp.summary,
      "",
      ...Object.entries(lp.txs as Record<string, string[]>).map(([k, hs]) => `* ${k}: ${hs.map((h) => `[\`${h.slice(0, 10)}…\`](${bsc}/tx/${h})`).join(", ")}`),
    ].join("\n"),
  );
}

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
