// Live check of Quiet Route in the MCP server. It starts the server with QUIET_ROUTE=1, reads a till and an encrypted
// value over the real Nym mixnet and the real BSC testnet, then asks the server for its routing report and fails if
// anything went around the mixnet. Keys come from the git-ignored .demo-wallets.json and are only given to the child.
//   node scripts/quiet-check.mjs
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const wallets = JSON.parse(readFileSync("../.demo-wallets.json", "utf8"));
const env = { ...process.env, QUIET_ROUTE: "1", QUIETTILL_PRIVATE_KEY: wallets.merchant };
const transport = new StdioClientTransport({ command: "node", args: ["dist/index.js"], env, stderr: "pipe" });
const client = new Client({ name: "quiet-check", version: "0.0.1" });
let stderr = "";
transport.stderr?.on("data", (d) => (stderr += d));
await client.connect(transport);
const call = async (name, args = {}) => {
  const t0 = Date.now();
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 600000 });
  console.log(`${name} -> ${r.isError ? "ERROR" : "ok"} in ${Date.now() - t0} ms`);
  return JSON.parse(r.content[0].text.startsWith("{") ? r.content[0].text : "{}");
};
let failed = false;
const check = (label, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); if (!cond) failed = true; };

await call("get_till_status", { merchantId: 5 });
const books = await call("summarize_books", { merchantId: 5, days: 2 }); // reads encrypted values and decrypts them through the relayer
const rep = await call("quiet_route_status");
console.log(JSON.stringify(rep, null, 2));
check("the tunnel is up", rep.status === "routed");
check("RPC calls went through the mixnet", (rep.flows?.["bsc-testnet-rpc.publicnode.com"]?.routed ?? 0) > 0);
check("the relayer was called through the mixnet", (rep.flows?.["relayer.testnet.zama.org"]?.routed ?? 0) > 0);
check("no call was sent directly", Object.entries(rep.flows ?? {}).every(([, h]) => h.direct === 0 && h.leaked === 0));
check("the bypass check passes", String(rep.bypassCheck).startsWith("PASS"));
check("the decrypted read worked", !!books.perDay);
check("no key in the server's output", !stderr.includes(wallets.merchant.slice(2)) && !JSON.stringify(rep).includes(wallets.merchant.slice(2)));
await client.close();
process.exit(failed ? 1 : 0);
