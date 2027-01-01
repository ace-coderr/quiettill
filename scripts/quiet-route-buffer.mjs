// Does tcpBufferSize 8192 help Quiet Route? (github.com/nymtech/nym/issues/7569). Fresh tunnels, one at a time, alternating
// between the library's default (65535) and 8192. Each tunnel does three requests: a small chain read, a history read of
// about 100 KB, and an upload of about 38 KB (the size of the encryption proof) that the node answers with its hash, so a
// complete upload can be told from a broken one. Nothing is signed or sent on chain.
//   node scripts/quiet-route-buffer.mjs              TUNNELS=10 working tunnels per setting
// Writes reports/quiet-route-buffer.json.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { keccak256 } from "viem";

const RPC = "https://bsc-testnet-rpc.publicnode.com";
const LIMIT_MS = 180_000; // the app's own limit for an upload
const OPEN_LIMIT_MS = 35_000; // the app gives up on an exit that has not answered by now
const DATA = "0x" + "ab".repeat(18_950);
const sec = (t) => Math.round((Date.now() - t) / 100) / 10;
const body = (method, params) => JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
const post = (fetchFn, b, ms) =>
  Promise.race([
    fetchFn(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: b, signal: AbortSignal.timeout(ms) }).then(async (r) => {
      if (!r.ok) throw new Error(`status ${r.status}`);
      return r.json();
    }),
    new Promise((_, no) => setTimeout(() => no(new Error(`no answer after ${ms / 1000} s`)), ms)),
  ]);

/** One tunnel, in its own process: the library sets a tunnel up once per process. */
async function child(buffer, range, expected) {
  const out = console.log;
  for (const k of ["log", "info", "debug", "warn", "error"]) console[k] = () => {};
  const row = { buffer };
  const done = () => {
    out(JSON.stringify(row));
    process.exit(0);
  };
  const time = async (name, b, good) => {
    const t = Date.now();
    try {
      const j = await post(mixFetch, b, LIMIT_MS);
      if (!good(j)) throw new Error(j.error?.message ?? "wrong or incomplete answer");
      row[name] = { ok: true, s: sec(t) };
    } catch (e) {
      row[name] = { ok: false, s: sec(t), error: String(e.message ?? e).slice(0, 90) };
    }
  };
  const { setupMixTunnel, mixFetch } = await import("@nymproject/mix-fetch");
  let t = Date.now();
  try {
    await Promise.race([setupMixTunnel(buffer === "default" ? {} : { tcpBufferSize: Number(buffer) }), new Promise((_, no) => setTimeout(() => no(new Error("setup limit")), 45_000))]);
    row.setup = sec(t);
    t = Date.now();
    await post(mixFetch, body("eth_chainId", []), OPEN_LIMIT_MS); // opens the connection, not counted as a read
    row.open = sec(t);
  } catch (e) {
    row.dead = String(e.message ?? e).slice(0, 90);
    done();
  }
  await time("small", body("eth_blockNumber", []), (j) => /^0x[0-9a-f]+$/.test(j.result));
  await time("history", body("eth_getLogs", [range]), (j) => j.result?.length === expected);
  await time("upload", body("web3_sha3", [DATA]), (j) => j.result === keccak256(DATA));
  done();
}

async function main() {
  const want = Number(process.env.TUNNELS || 10);
  const D = JSON.parse(readFileSync("deployments/bscTestnet.json", "utf8"));
  const head = Number((await post(fetch, body("eth_blockNumber", []), 30_000)).result);
  const range = { address: D.token, fromBlock: "0x" + (head - 10_100).toString(16), toBlock: "0x" + (head - 100).toString(16) };
  const direct = await post(fetch, body("eth_getLogs", [range]), 30_000);
  const report = {
    at: new Date().toISOString(),
    node: process.version,
    mixFetch: JSON.parse(readFileSync("node_modules/@nymproject/mix-fetch/package.json", "utf8")).version,
    uploadBytes: body("web3_sha3", [DATA]).length,
    historyBytes: JSON.stringify(direct).length,
    smallRead: "eth_blockNumber",
    limitSeconds: LIMIT_MS / 1000,
    tunnels: [],
  };
  const save = () => writeFileSync("reports/quiet-route-buffer.json", JSON.stringify(report, null, 2) + "\n");
  const working = (b) => report.tunnels.filter((x) => x.buffer === b && !x.dead).length;
  const one = (buffer) =>
    new Promise((resolve) => {
      let text = "";
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), "child", buffer, JSON.stringify(range), String(direct.result.length)], { stdio: ["ignore", "pipe", "ignore"] });
      const kill = setTimeout(() => p.kill(), 660_000);
      p.stdout.on("data", (d) => (text += d));
      p.on("close", () => {
        clearTimeout(kill);
        const line = text.split("\n").filter((x) => x.startsWith("{")).pop();
        resolve(line ? JSON.parse(line) : { buffer, dead: "the process ended without an answer" });
      });
    });
  for (let round = 0; round < want * 3 && (working("default") < want || working("8192") < want); round++) {
    // The order flips every round, so neither setting always goes first.
    for (const buffer of round % 2 ? ["8192", "default"] : ["default", "8192"]) {
      if (working(buffer) >= want) continue;
      const row = { round, ...(await one(buffer)) };
      report.tunnels.push(row);
      console.log(JSON.stringify(row));
      save();
    }
  }
}

if (process.argv[2] === "child") await child(process.argv[3], JSON.parse(process.argv[4]), Number(process.argv[5]));
else await main();
