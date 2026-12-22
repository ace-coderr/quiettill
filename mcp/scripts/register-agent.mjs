// Registers the demo verifier (or auditor) as an ERC-8004 agent through the MCP server with Quiet Route on, and prints
// the server's routing report. The key comes from the git-ignored .demo-wallets.json and is only given to the child.
//   node scripts/register-agent.mjs [verifier|auditor] [--confirm]
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const role = process.argv.includes("auditor") ? "auditor" : "verifier";
const confirm = process.argv.includes("--confirm");
const wallets = JSON.parse(readFileSync("../.demo-wallets.json", "utf8"));
const env = { ...process.env, QUIET_ROUTE: process.env.QUIET_ROUTE ?? "1", QUIETTILL_PRIVATE_KEY: wallets[role] };
const client = new Client({ name: "register-agent", version: "0.0.1" });
const transport = new StdioClientTransport({ command: "node", args: ["dist/index.js"], env, stderr: "pipe" });
let stderr = "";
transport.stderr?.on("data", (d) => (stderr += d));
await client.connect(transport);
const call = async (name, args = {}) => {
  const t0 = Date.now();
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 600000 });
  const text = r.content[0].text;
  console.log(`\n== ${name} ${JSON.stringify(args)} -> ${r.isError ? "ERROR" : "ok"} in ${Date.now() - t0} ms\n${text}`);
  return r.isError ? null : JSON.parse(text);
};

const quote = await call("register_agent_identity", { role });
if (confirm && quote?.needsConfirmation) await call("register_agent_identity", { role, confirm: true });
await call("get_agent_identity");
const rep = await call("quiet_route_status");
console.log(`\nbypass check: ${rep?.bypassCheck}`);
console.log(`key in output: ${stderr.includes(wallets[role].slice(2)) ? "YES (FAIL)" : "no"}`);
await client.close();
process.exit(0);
