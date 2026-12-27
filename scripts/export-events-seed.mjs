// Snapshots the public Till event logs into app/src/lib/events-seed.json so a fresh browser only scans the blocks after it.
// Uses a public archival RPC (no key). Re-run before every deploy of the app.
import { readFileSync, writeFileSync } from "node:fs";

const RPC = "https://bsc-prebsc-dataseed.bnbchain.org";
const WINDOW = 4900;
const dep = JSON.parse(readFileSync("deployments/bscTestnet.json", "utf8"));
const REGISTRY_BLOCK = 149008169;
const addresses = [dep.TillRegistry, dep.TillRouter, dep.TillCredit, dep.TillEscrow, dep.TillBooks];

const rpc = async (method, params, tries = 5) => {
  try {
    return await once(method, params);
  } catch (e) {
    if (tries <= 1) throw e;
    await new Promise((r) => setTimeout(r, 2000));
    return rpc(method, params, tries - 1);
  }
};
const once = async (method, params) => {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
};

const head = parseInt(await rpc("eth_blockNumber", []), 16) - 20; // stay clear of reorgs
const logs = [];
for (let from = REGISTRY_BLOCK; from <= head; from += WINDOW) {
  const to = Math.min(head, from + WINDOW - 1);
  logs.push(...(await rpc("eth_getLogs", [{ address: addresses, fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16) }])));
}
const slim = logs.map((l) => ({ address: l.address, topics: l.topics, data: l.data, blockNumber: l.blockNumber, logIndex: l.logIndex, transactionHash: l.transactionHash }));
writeFileSync("app/src/lib/events-seed.json", JSON.stringify({ router: dep.TillRouter.toLowerCase(), lastBlock: head, logs: slim }));
console.log(`events-seed.json: ${slim.length} logs up to block ${head}`);
