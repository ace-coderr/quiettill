// Runs every tool of the MCP server once against the live contracts, the way a client would: it starts the server over
// stdio with a key in the environment of the child process. Keys are read from the git-ignored .demo-wallets.json and are
// never printed. Usage: node scripts/demo.mjs <scenario>   (scenarios: public, merchant, verifier, auditor)
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const wallets = JSON.parse(readFileSync("../.demo-wallets.json", "utf8"));
const scenario = process.argv[2] ?? "public";
const arg = (i) => process.argv[i];
const outputs = [];

async function session(role, fn, extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.QUIETTILL_PRIVATE_KEY;
  if (role) env.QUIETTILL_PRIVATE_KEY = wallets[role];
  const transport = new StdioClientTransport({ command: "node", args: ["dist/index.js"], env });
  const client = new Client({ name: "demo", version: "0.0.1" });
  await client.connect(transport);
  try {
    await fn(async (name, args) => {
      console.log(`\n> ${role ?? "no key"} calls ${name} ${JSON.stringify(args)}`);
      let r;
      try {
        r = await client.callTool({ name, arguments: args }, undefined, { timeout: 300000 });
      } catch (e) {
        // the server refused the input before running the tool (schema validation): a clean protocol error
        const text = String(e?.message ?? e).split("\n")[0].slice(0, 160);
        console.log(`REFUSED BEFORE RUNNING: ${text}`);
        outputs.push(text);
        return { isError: true, content: [{ text }] };
      }
      outputs.push(r.content[0].text);
      console.log(r.isError ? `ERROR: ${r.content[0].text}` : r.content[0].text);
      return r;
    });
  } finally {
    await client.close();
  }
}

if (scenario === "redteam") {
  // Bad input, wrong keys, wrong network and a read-only server. Nothing here sends a transaction.
  await session(null, async (call) => {
    await call("create_pay_link", { merchantId: 5, amount: "10" });
    await call("request_revenue_proof", { merchantId: 5, windowDays: 7, thresholdCUSDC: 100 });
    await call("summarize_books", { merchantId: 5 });
    await call("check_revenue_proof", { proofId: 999999 });
    await call("get_till_status", { merchantId: 0 });
    await call("get_till_status", { merchantId: 1.5 });
    await call("get_till_status", { merchantId: -3 });
    await call("get_till_status", { merchantId: 99999999 });
    await call("get_till_status", { merchantId: "5; drop table" });
  });
  await session("payer3", async (call) => {
    await call("summarize_books", { merchantId: 5, days: 1 });
    await call("list_invoices", { merchantId: 5, limit: 2 });
    await call("create_pay_link", { merchantId: 5, amount: "10" });
    await call("check_revenue_proof", { proofId: 1 });
    await call("request_revenue_proof", { merchantId: 5, windowDays: 9, thresholdCUSDC: 100 });
    await call("request_revenue_proof", { merchantId: 5, windowDays: 7, thresholdCUSDC: 123 });
  });
  await session("merchant", async (call) => {
    await call("create_pay_link", { merchantId: 5, amount: "99999999999" });
    await call("create_pay_link", { merchantId: 5, amount: "-5" });
    await call("create_pay_link", { merchantId: 5, amount: "1e18" });
    await call("create_pay_link", { merchantId: 5, amount: "0" });
    await call("create_pay_link", { merchantId: 5, amount: "5", payer: "0x123" });
    await call("create_pay_link", { merchantId: 5, amount: "5", payer: "not an address" });
  });
  await session("merchant", async (call) => {
    await call("create_pay_link", { merchantId: 5, amount: "5" });
    await call("request_revenue_proof", { merchantId: 5, windowDays: 7, thresholdCUSDC: 100 });
  }, { QUIETTILL_READ_ONLY: "1" });
  await session("merchant", async (call) => { await call("get_till_status", { merchantId: 5 }); }, { QUIETTILL_RPC: "https://bsc-dataseed.bnbchain.org" });
  await session("merchant", async (call) => { await call("get_till_status", { merchantId: 5 }); }, { QUIETTILL_RPC: "http://127.0.0.1:9/apikey-SECRET123" });
  await session("merchant", async (call) => { await call("get_till_status", { merchantId: 5 }); }, { QUIETTILL_PRIVATE_KEY: "0xnot-a-key" });
  // no tool result may contain any of the keys the sessions ran with
  const leaked = Object.entries(wallets).filter(([, k]) => outputs.some((o) => o.includes(k) || o.includes(k.replace(/^0x/, ""))));
  console.log(`\nKEY LEAK CHECK: ${outputs.length} outputs inspected against ${Object.keys(wallets).length} keys: ${leaked.length === 0 ? "none found" : "LEAK in " + leaked.map(([n]) => n).join(",")}`);
  if (leaked.length) process.exitCode = 1;
} else if (scenario === "all") {
  let proofId;
  await session(null, async (call) => {
    await call("get_lender_terms", {});
    await call("get_till_status", { merchantId: 5 });
    await call("get_till_status", { merchantId: 2 });
    await call("get_till_status", { merchantId: 99 });
    await call("list_invoices", { merchantId: 5, limit: 2 });
    await call("summarize_books", { merchantId: 5, days: 1 });
  });
  await session("merchant", async (call) => {
    await call("create_pay_link", { merchantId: 5, amount: "12.5" });
    await call("list_invoices", { merchantId: 5, limit: 3 });
    await call("summarize_books", { merchantId: 5, days: 2 });
  });
  await session("verifier", async (call) => {
    await call("create_pay_link", { merchantId: 5, amount: "10" });
    await call("request_revenue_proof", { merchantId: 3, windowDays: 7, thresholdCUSDC: 123 });
  });
  await session("payer2", async (call) => {
    const r = await call("request_revenue_proof", { merchantId: 3, windowDays: 7, thresholdCUSDC: 250 });
    proofId = JSON.parse(r.content[0].text).proofId;
    await call("check_revenue_proof", { proofId });
  });
  console.log(`\n(the merchant approves request ${proofId} in the web app; here the same step is run from a script)`);
  const ap = spawnSync("npx", ["tsx", "--env-file=.env", "scripts/demo-states.ts", "approve-proof", String(proofId)], { cwd: "..", shell: true, encoding: "utf8" });
  console.log((ap.stdout || "").split("\n").filter((l) => /approve-proof/.test(l)).join("\n"));
  await session("payer2", async (call) => { await call("check_revenue_proof", { proofId }); });
  await session("payer3", async (call) => { await call("check_revenue_proof", { proofId }); });
  await session("auditor", async (call) => {
    await call("summarize_books", { merchantId: 5, days: 2 });
  });
  await session("payer3", async (call) => {
    await call("summarize_books", { merchantId: 5, days: 1 });
  });
} else if (scenario === "expired") {
  await session("auditor", async (call) => {
    await call("summarize_books", { merchantId: 5, days: 2 });
  });
} else if (scenario === "list") {
  await session(null, async () => {});
} else if (scenario === "public") {
  await session(null, async (call) => {
    await call("get_lender_terms", {});
    await call("get_till_status", { merchantId: 5 });
    await call("get_till_status", { merchantId: 2 });
    await call("get_till_status", { merchantId: 4 });
    await call("get_till_status", { merchantId: 99 });
    await call("list_invoices", { merchantId: 5, limit: 3 });
    await call("summarize_books", { merchantId: 5, days: 1 });
    await call("create_pay_link", { merchantId: 5, amount: "10" });
  });
} else if (scenario === "merchant") {
  await session("merchant", async (call) => {
    await call("create_pay_link", { merchantId: 5, amount: "12.5" });
    await call("create_pay_link", { merchantId: 1, amount: "5" });
    await call("list_invoices", { merchantId: 5, limit: 3 });
    await call("summarize_books", { merchantId: 5, days: 2 });
  });
} else if (scenario === "verifier-request") {
  await session("verifier", async (call) => {
    await call("request_revenue_proof", { merchantId: Number(arg(3) ?? 3), windowDays: 7, thresholdCUSDC: 100 });
    await call("request_revenue_proof", { merchantId: 3, windowDays: 7, thresholdCUSDC: 123 });
  });
} else if (scenario === "verifier-check") {
  await session("verifier", async (call) => {
    await call("check_revenue_proof", { proofId: Number(arg(3)) });
  });
  await session("payer3", async (call) => {
    await call("check_revenue_proof", { proofId: Number(arg(3)) });
  });
} else if (scenario === "auditor") {
  await session("auditor", async (call) => {
    await call("summarize_books", { merchantId: 5, days: 2 });
    await call("list_invoices", { merchantId: 5, limit: 2 });
  });
  await session("payer3", async (call) => {
    await call("summarize_books", { merchantId: 5, days: 1 });
  });
}
