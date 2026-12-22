/**
 * Quiet Route routing report. Runs real flows against BNB Smart Chain testnet and the live Zama relayer twice, once
 * directly and once through the Nym mixnet, and writes reports/quiet-route.json and reports/quiet-route.md.
 *
 *   npx tsx --env-file=.env scripts/quiet-route-report.ts            all three flows
 *   RUNS_READ=5 RUNS_DECRYPT=3 RUNS_MCP=3 ...                         number of runs per flow and route
 *
 * Flows:  1 books reads + getLogs   2 decrypt a ProofDesk answer through the relayer   3 MCP create_pay_link + broadcast
 * Per flow and route it records the address an echo service saw, latency p50 and p95, success rate, and how many requests
 * were routed and how many were not. The real address of the machine running this is masked in both files.
 * Flow 3 sends real transactions (a tiny amount of test BNB, printed before it starts). Keys are read inside this process.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import dc from "node:diagnostics_channel";
import { createPublicClient, formatEther, http, parseAbi, type Address, type Hex } from "viem";
import { bscTestnet as viemBsc } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { createConfig } from "@zama-fhe/sdk/viem";
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet as zamaBsc, type FheChain } from "@zama-fhe/sdk/chains";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { KEY_MATERIAL_HOST, TUNNEL_HOSTS, bringUp, createRouter, median, type Fetch } from "../app/src/lib/route-core.ts";
import { findAgent } from "../app/src/lib/agent-identity.ts";
import { clients } from "./lib.ts";

const RUNS = { read: Number(process.env.RUNS_READ ?? 5), decrypt: Number(process.env.RUNS_DECRYPT ?? 3), mcp: Number(process.env.RUNS_MCP ?? 3) };
const RPC = "https://bsc-testnet-rpc.publicnode.com";
const RPC_LOGS = "https://bsc-prebsc-dataseed.bnbchain.org";
const RELAYER = "https://relayer.testnet.zama.org";
const ECHOES = ["https://api.ipify.org", "https://icanhazip.com", "https://checkip.amazonaws.com"];
const dep = JSON.parse(readFileSync("deployments/bscTestnet.json", "utf8"));
const wallets = JSON.parse(readFileSync(".demo-wallets.json", "utf8")) as Record<string, Hex>;

// ------------------------------------------------------------------------------- bypass check (Node, net.client.socket)
const [major, minor] = process.versions.node.split(".").map(Number) as [number, number];
if (!(major === 22 ? minor >= 17 : major === 24 ? minor >= 2 : major >= 25)) {
  console.error(`Node ${process.versions.node} does not publish every socket on net.client.socket. Use 22.17+ or 24.2+.`);
  process.exit(2);
}
type Phase = "setup" | "app" | "baseline" | "selftest";
let phase: Phase = "baseline"; // the balance read before the tunnel is up is a direct call and is not part of the tunnel
const conns: { phase: Phase; host: string; port: number }[] = [];
dc.subscribe("net.client.socket", (({ socket }: { socket: import("node:net").Socket }) => {
  const openedIn = phase;
  let host: string | undefined;
  let done = false;
  socket.once("lookup", (_e, _a, _f, name) => (host = name as string));
  socket.on("connectionAttempt", (ip: string, port: number) => {
    if (done) return;
    done = true;
    conns.push({ phase: openedIn, host: host ?? ip, port });
  });
}) as never);

// ------------------------------------------------------------------------------------------------------------- routes
// Captured before anything patches it: the direct baseline and the router's own direct paths use this one.
const realFetch: Fetch = globalThis.fetch.bind(globalThis);
const nativeFetch: Fetch = realFetch;
let mixFn: Fetch | undefined;
let mixOn = false;
const router = createRouter({ isOn: () => mixOn, nativeFetch, getMix: async () => mixFn!, timeoutMs: 60_000 });
const directCounts: Record<string, number> = {};
const countedDirect: Fetch = async (i, init) => {
  const h = new URL(typeof i === "string" ? i : i instanceof URL ? i.href : i.url).host;
  directCounts[h] = (directCounts[h] ?? 0) + 1;
  return nativeFetch(i, init);
};
const globalNative = realFetch;

type Route = "direct" | "mixnet";
const fetchFor = (r: Route): Fetch => (r === "mixnet" ? router.routedFetch : countedDirect);

async function echoIp(r: Route): Promise<string> {
  for (const u of ECHOES) {
    try {
      const res = await fetchFor(r)(u, { signal: AbortSignal.timeout(90_000) });
      const t = (await res.text()).trim();
      if (/^(\d{1,3}\.){3}\d{1,3}$|^[0-9a-f]*:[0-9a-f:.]+$/i.test(t)) return t;
    } catch {
      /* try the next echo service */
    }
  }
  return "unavailable";
}

const pct = (xs: number[], p: number) => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};

interface RouteResult {
  route: Route;
  runs: number;
  ok: number;
  successRate: number;
  latenciesMs: number[];
  p50Ms?: number;
  p95Ms?: number;
  endpointSawIp: string;
  requestsRouted: number;
  requestsNotRouted: number;
  /** Public key-material GETs sent directly: the documented exception. */
  requestsException: number;
  notRoutedHosts: Record<string, number>;
  errors: string[];
  extra?: Record<string, unknown>;
}

async function measure(name: string, route: Route, n: number, body: (i: number) => Promise<Record<string, unknown> | void>): Promise<RouteResult> {
  mixOn = route === "mixnet";
  const before = JSON.parse(JSON.stringify(router.ledger.hosts)) as typeof router.ledger.hosts;
  const dBefore = { ...directCounts };
  const lat: number[] = [];
  const errors: string[] = [];
  let ok = 0;
  const extra: Record<string, unknown>[] = [];
  const g = globalThis as { fetch: Fetch };
  g.fetch = route === "mixnet" ? router.routedFetch : countedDirect; // libraries that use the global fetch (the relayer client) follow the route
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    try {
      const x = await body(i);
      lat.push(Math.round(performance.now() - t0));
      ok++;
      if (x) extra.push(x);
      console.log(`  ${name} ${route} run ${i + 1}/${n}: ${lat[lat.length - 1]} ms`);
    } catch (e) {
      const m = String((e as Error)?.message ?? e).split("\n")[0]!.slice(0, 160);
      errors.push(m);
      console.log(`  ${name} ${route} run ${i + 1}/${n}: FAILED ${m}`);
    }
  }
  g.fetch = globalNative;
  const ip = await echoIp(route);
  let routed = 0;
  let notRouted = 0;
  let exception = 0;
  const hosts: Record<string, number> = {};
  if (route === "mixnet") {
    for (const [h, c] of Object.entries(router.ledger.hosts)) {
      const b = before[h] ?? { routed: 0, direct: 0, exception: 0, blocked: 0, leaked: 0 };
      routed += c.routed - b.routed;
      exception += c.exception - b.exception;
      // the tunnel's own bootstrap (topology) is counted as a tunnel exception, not as a bypass
      const d = TUNNEL_HOSTS.includes(h) ? 0 : c.direct - b.direct + (c.leaked - b.leaked);
      if (d) {
        notRouted += d;
        hosts[h] = d;
      }
    }
  } else {
    for (const [h, c] of Object.entries(directCounts)) {
      const d = c - (dBefore[h] ?? 0);
      if (d) {
        notRouted += d;
        hosts[h] = d;
      }
    }
  }
  return {
    route,
    runs: n,
    ok,
    successRate: n ? ok / n : 0,
    latenciesMs: lat,
    p50Ms: pct(lat, 50),
    p95Ms: pct(lat, 95),
    endpointSawIp: ip,
    requestsRouted: routed,
    requestsNotRouted: notRouted,
    requestsException: exception,
    notRoutedHosts: hosts,
    errors,
    extra: extra.length ? { last: extra[extra.length - 1] } : undefined,
  };
}

// ----------------------------------------------------------------------------------------------------------- flow 1
const booksAbi = parseAbi(["function grossRevenue(uint256,uint64) view returns (bytes32)", "function creditRevenue(uint256,uint64) view returns (bytes32)", "function distinctPayers(uint256,uint64) view returns (uint32)"]);
const registryAbi = parseAbi(["function merchantOwner(uint256) view returns (address)", "function currentPeriod() view returns (uint64)"]);
const creditAbi = parseAbi(["function advanceOf(uint256) view returns ((uint8 status,bool pending,uint16 checkpointIndex,uint8 behindStreak,uint16 holdbackBps,uint16 termCheckpoints,uint32 checkpointLength,uint64 nextCheckpointAt,bytes32 pendingBehind,bytes32 pendingRepaid,bytes32 pendingClose))"]);

function booksFlow(route: Route) {
  const f = fetchFor(route);
  const pc = createPublicClient({ chain: viemBsc, transport: http(RPC, { fetchFn: f, timeout: 150_000, retryCount: 0 }), batch: { multicall: true } });
  const logs = createPublicClient({ chain: viemBsc, transport: http(RPC_LOGS, { fetchFn: f, timeout: 150_000, retryCount: 0 }) });
  return async () => {
    const head = await pc.getBlockNumber();
    const cur = (await pc.readContract({ address: dep.TillRegistry, abi: registryAbi, functionName: "currentPeriod" })) as bigint;
    await Promise.all([
      ...[0n, 1n, 2n].flatMap((d) => [
        pc.readContract({ address: dep.TillBooks, abi: booksAbi, functionName: "grossRevenue", args: [5n, cur - d] }),
        pc.readContract({ address: dep.TillBooks, abi: booksAbi, functionName: "creditRevenue", args: [5n, cur - d] }),
      ]),
      pc.readContract({ address: dep.TillRegistry, abi: registryAbi, functionName: "merchantOwner", args: [5n] }),
    ]);
    const l = await logs.getLogs({ address: [dep.TillRouter, dep.TillBooks], fromBlock: head - 4_000n, toBlock: head });
    return { blocksScanned: 4000, logsFound: l.length };
  };
}

// ----------------------------------------------------------------------------------------------------------- flow 2
const deskAbi = parseAbi(["function proofOf(uint256) view returns ((address verifier,uint256 merchantId,uint64 createdAt,uint64 decidedAt,uint8 window,uint8 rung,uint8 status,bytes32 answer))"]);
function decryptFlow(route: Route) {
  const f = fetchFor(route);
  const account = privateKeyToAccount(wallets.verifier!);
  return async () => {
    const { publicClient, walletClient } = clients(RPC, account);
    // A fresh client each run: new transport key pair, new signed permit, a full round trip to the relayer and key service.
    const pc = createPublicClient({ chain: viemBsc, transport: http(RPC, { fetchFn: f, timeout: 150_000, retryCount: 0 }) });
    const chain = { ...zamaBsc, network: RPC } as const satisfies FheChain;
    const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient: pc as never, walletClient: walletClient as never, storage: memoryStorage, relayers: { [chain.id]: node() } }));
    try {
      const p = (await pc.readContract({ address: dep.ProofDesk as Address, abi: deskAbi, functionName: "proofOf", args: [1n] })) as { answer: Hex };
      const out = await sdk.decryption.decryptValues([{ encryptedValue: p.answer, contractAddress: dep.ProofDesk as Address }]);
      const v = out[p.answer];
      if (typeof v !== "boolean") throw new Error("the relayer did not return a yes or no");
      return { answerReadable: true };
    } finally {
      sdk.terminate();
      void publicClient;
    }
  };
}

// ------------------------------------------------------------------------------------------------ flow: identity lookup
function identityFlow(route: Route) {
  const pc = createPublicClient({ chain: viemBsc, transport: http(RPC, { fetchFn: fetchFor(route), timeout: 150_000, retryCount: 0 }) });
  const who = privateKeyToAccount(wallets.verifier!).address;
  return async () => {
    const found = await findAgent(pc as never, who);
    if (!found) throw new Error("the demo verifier's identity was not found");
    return { agentId: Number(found.agentId) };
  };
}

// ------------------------------------------------------------------------------------------ flows through the MCP server
interface McpSpec {
  /** Whose key the server gets. */
  who: "merchant" | "auditor";
  tool: string;
  args: Record<string, unknown>;
  check?: (result: Record<string, any>) => boolean;
}
const PAY_LINK: McpSpec = { who: "merchant", tool: "create_pay_link", args: { merchantId: 1, amount: "1" } };
// Everything registration does except the broadcast: merchant-wallet check, registry lookup, the metadata file, gas and balance.
const REGISTER_QUOTE: McpSpec = { who: "auditor", tool: "register_agent_identity", args: { role: "auditor" }, check: (r) => r.needsConfirmation === true };

async function mcpFlow(route: Route, n: number, spec: McpSpec) {
  const env = { ...process.env, QUIETTILL_PRIVATE_KEY: wallets[spec.who]!, QUIET_ROUTE: route === "mixnet" ? "1" : "0" } as Record<string, string>;
  const transport = new StdioClientTransport({ command: "node", args: ["mcp/dist/index.js"], env, stderr: "pipe" });
  const client = new Client({ name: "route-report", version: "0.0.1" });
  await client.connect(transport);
  try {
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args }, undefined, { timeout: 900_000 })) as { isError?: boolean; content: { text: string }[] };
    if (r.isError) throw new Error(r.content[0]!.text.slice(0, 160));
    return JSON.parse(r.content[0]!.text) as Record<string, any>;
  };
  const t0 = performance.now();
  await call("get_till_status", { merchantId: 1 }); // first call waits for the tunnel in routed mode; its cost is reported on its own
  const warmMs = Math.round(performance.now() - t0);
  const lat: number[] = [];
  const errors: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = performance.now();
    try {
      const out = await call(spec.tool, spec.args);
      if (spec.check && !spec.check(out)) throw new Error("unexpected answer");
      lat.push(Math.round(performance.now() - s));
      console.log(`  ${spec.tool} ${route} run ${i + 1}/${n}: ${lat[lat.length - 1]} ms`);
    } catch (e) {
      errors.push(String((e as Error).message).replace(/\s+/g, " ").slice(0, 160));
      console.log(`  ${spec.tool} ${route} run ${i + 1}/${n}: FAILED ${errors[errors.length - 1]}`);
    }
  }
  const status = await call("quiet_route_status", { echo: true });
  const flows = (status.flows ?? {}) as Record<string, { routed: number; direct: number; exception: number; leaked: number }>;
  const entries = Object.entries(flows);
  const routed = entries.reduce((a, [, h]) => a + h.routed, 0);
  const exception = entries.reduce((a, [, h]) => a + h.exception, 0);
  const notRouted = entries.filter(([h]) => !TUNNEL_HOSTS.includes(h)).reduce((a, [, h]) => a + h.direct + h.leaked, 0);
  return { lat, errors, warmMs, status, routed, notRouted, exception };
  } finally {
    await client.close().catch(() => {});
  }
}

async function mcpFlowRetry(route: Route, n: number, spec: McpSpec) {
  let last: unknown;
  for (let i = 1; i <= 3; i++) {
    try {
      return await mcpFlow(route, n, spec);
    } catch (e) {
      last = e;
      console.log(`  mcp ${route}: server did not start or connect (attempt ${i}/3): ${String((e as Error).message).slice(0, 140)}`);
    }
  }
  throw last;
}

// ------------------------------------------------------------------------------------------------------------- main
const maskIp = (ip: string, mine: string[]) => (mine.includes(ip) ? ip.replace(/^(\d+)\.(\d+)\.\d+\.\d+$/, "$1.$2.x.x") : ip);

/** The tunnel can be set up once per process and a gateway or exit that does not carry traffic cannot be swapped inside it,
 * so the report runs itself in a child process and starts a new one (new gateway, new exit) if the tunnel never carries traffic. */
async function supervise() {
  if (process.env.QR_CHILD) return false;
  const { spawnSync } = await import("node:child_process");
  for (let i = 1; i <= 4; i++) {
    const r = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, QR_CHILD: "1" } });
    if (r.status !== 75) process.exit(r.status ?? 1);
    console.log(`\nthe mixnet tunnel did not carry traffic (attempt ${i}/4): starting again with another gateway and exit\n`);
  }
  console.error("the mixnet could not be used after four attempts");
  process.exit(1);
}

async function main() {
  await supervise();
  const account = privateKeyToAccount(wallets.merchant!);
  const pc0 = createPublicClient({ chain: viemBsc, transport: http(RPC) });
  const bal = await pc0.getBalance({ address: account.address });
  console.log(`merchant wallet balance before: ${formatEther(bal)} tBNB (flow 3 sends ${RUNS.mcp * 2} small transactions)`);
  const startedAt = new Date().toISOString();

  console.log("bringing the tunnel up…");
  phase = "setup";
  const m = await import("@nymproject/mix-fetch");
  const t0 = performance.now();
  mixFn = m.mixFetch as unknown as Fetch;
  await bringUp({
    setup: () => m.setupMixTunnel(),
        setupAttempts: 1, // the tunnel can only be set up once per page or process; another try means a new page or process
    probe: async () => {
      const r = await mixFn!(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }), signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`probe ${r.status}`);
    },
    log: (x) => console.log(`  ${x}`),
  }).catch((e) => {
    console.log(`  tunnel unusable: ${String((e as Error).message).slice(0, 120)}`);
    process.exit(75);
  });
  const setupMs = Math.round(performance.now() - t0);
  const tunnelHosts = [...new Set(conns.filter((c) => c.phase === "setup").map((c) => c.host))];
  console.log(`tunnel ready in ${setupMs} ms`);
  // The detector is shown to work: one deliberate direct request while the tunnel is up must be reported as a bypass.
  phase = "selftest";
  await realFetch("https://icanhazip.com", { signal: AbortSignal.timeout(30_000) }).then((r) => r.text()).catch(() => "");
  phase = "app";
  const selfTestDetected = conns.some((c) => c.phase === "selftest" && !tunnelHosts.includes(c.host));
  console.log(`detector self-test (one deliberate direct request): ${selfTestDetected ? "detected" : "NOT DETECTED"}`);

  const results: Record<string, RouteResult> = {};
  const flows = [
    { key: "books", title: "Reading the books: contract reads and getLogs", runs: RUNS.read, make: booksFlow, calls: "6 contract reads (batched), block number, getLogs over 4,000 blocks" },
    { key: "decrypt", title: "Unlocking a ProofDesk answer through the relayer", runs: RUNS.decrypt, make: decryptFlow, calls: "proofOf read, key-pair and permit, relayer user-decrypt round trip" },
    { key: "identity", title: "Looking up an ERC-8004 agent identity", runs: RUNS.read, make: identityFlow, calls: "one eth_call that searches the registry" },
  ] as const;

  console.log("\n== through the mixnet ==");
  for (const f of flows) results[`${f.key}:mixnet`] = await measure(f.key, "mixnet", f.runs, f.make("mixnet"));
  // The MCP server brings up a tunnel of its own, so this process lets go of its tunnel first.
  const ipsMix = [results["books:mixnet"]!.endpointSawIp];
  void ipsMix;
  await m.disconnectMixTunnel();
  console.log("  mcp mixnet…");
  const mcpMix = await mcpFlowRetry("mixnet", RUNS.mcp, PAY_LINK);
  console.log("  register (quote) mixnet…");
  const regMix = await mcpFlowRetry("mixnet", RUNS.mcp, REGISTER_QUOTE);

  phase = "baseline";
  console.log("\n== direct ==");
  for (const f of flows) results[`${f.key}:direct`] = await measure(f.key, "direct", f.runs, f.make("direct"));
  console.log("  mcp direct…");
  const mcpDirect = await mcpFlowRetry("direct", RUNS.mcp, PAY_LINK);
  console.log("  register (quote) direct…");
  const regDirect = await mcpFlowRetry("direct", RUNS.mcp, REGISTER_QUOTE);
  phase = "app";

  const mine = [results["books:direct"]!.endpointSawIp, results["decrypt:direct"]!.endpointSawIp, String(mcpDirect.status.sourceAddressSeenByEchoService ?? "")].filter((x) => x && x !== "unavailable");
  const mcpRow = (route: Route, r: typeof mcpMix, lat: number[]): RouteResult => ({
    route,
    runs: RUNS.mcp,
    ok: lat.length,
    successRate: RUNS.mcp ? lat.length / RUNS.mcp : 0,
    latenciesMs: lat,
    p50Ms: pct(lat, 50),
    p95Ms: pct(lat, 95),
    endpointSawIp: String(r.status.sourceAddressSeenByEchoService ?? "unavailable"),
    requestsRouted: r.routed,
    requestsNotRouted: route === "mixnet" ? r.notRouted : 0,
    requestsException: route === "mixnet" ? r.exception : 0,
    notRoutedHosts: {},
    errors: r.errors,
    extra: { firstCallIncludingTunnelMs: r.warmMs, serverBypassCheck: r.status.bypassCheck, serverBypassConnections: r.status.bypassConnections, serverExceptionConnections: r.status.documentedExceptionConnections, serverTunnelHosts: r.status.tunnelHosts, serverTunnelSetupMs: r.status.tunnelSetupMs, serverFlows: r.status.flows },
  });
  results["mcp:mixnet"] = mcpRow("mixnet", mcpMix, mcpMix.lat);
  results["mcp:direct"] = mcpRow("direct", mcpDirect, mcpDirect.lat);
  results["register:mixnet"] = mcpRow("mixnet", regMix, regMix.lat);
  results["register:direct"] = mcpRow("direct", regDirect, regDirect.lat);
  const registration = JSON.parse(readFileSync("reports/agent-registration.json", "utf8"));

  // This process's bypass check: after the tunnel was up and before the baseline, nothing but tunnel hosts.
  const afterTunnel = conns.filter((c) => c.phase === "app" && !tunnelHosts.includes(c.host));
  const bypass = afterTunnel.filter((c) => !KEY_MATERIAL_HOST.test(c.host)).map((c) => `${c.host}:${c.port}`);
  const exceptionConns = afterTunnel.filter((c) => KEY_MATERIAL_HOST.test(c.host)).map((c) => `${c.host}:${c.port}`);
  const balAfter = await pc0.getBalance({ address: account.address });

  const out = {
    generatedAt: new Date().toISOString(),
    startedAt,
    node: process.versions.node,
    chainId: 97,
    mixFetch: "@nymproject/mix-fetch 3.1.2 (Node.js build)",
    ipMasking: "The address of the machine that ran this report is masked (first two parts kept). Mixnet exit addresses belong to Nym infrastructure and are shown in full.",
    tunnelSetupMs: setupMs,
    tunnelHosts,
    bypassCheck: { result: bypass.length === 0 && selfTestDetected ? "PASS" : "FAIL", selfTest: selfTestDetected ? "a deliberate direct request while the tunnel was up was detected" : "NOT DETECTED",  directConnectionsAfterTunnelUp: bypass, documentedExceptionConnections: exceptionConns, limits: "net.client.socket sees new TCP connections only: not reused sockets, UDP or other threads. It detects, it cannot stop." },
    testBnbSpentOnFlow3: formatEther(bal - balAfter),
    runs: RUNS,
    registration,
    flows: flows
      .map((f) => ({ key: f.key as string, title: f.title as string, calls: f.calls as string }))
      .concat([
        { key: "mcp", title: "MCP server: create_pay_link and broadcast of the transaction", calls: "RPC reads, encrypt through the relayer, eth_sendRawTransaction, receipt" },
        { key: "register", title: "MCP server: register_agent_identity, every step up to the broadcast", calls: "merchant-wallet check, registry lookup, metadata file, gas estimate, balance" },
      ]),
    results: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { ...v, endpointSawIp: maskIp(v.endpointSawIp, mine) }])),
  };
  mkdirSync("reports", { recursive: true });
  writeFileSync("reports/quiet-route.json", JSON.stringify(out, null, 2) + "\n");
  writeFileSync("reports/quiet-route.md", markdown(out, mine));
  console.log(`\nwrote reports/quiet-route.json and reports/quiet-route.md\nbypass check: ${out.bypassCheck.result}\ntest BNB spent: ${out.testBnbSpentOnFlow3}`);
  void median;
}

function markdown(o: any, mine: string[]): string {
  const f = (k: string) => o.results[k] as RouteResult;
  const ms = (x?: number) => (x === undefined ? "n/a" : String(x));
  const row = (key: string, title: string) => {
    const a = f(`${key}:mixnet`);
    const b = f(`${key}:direct`);
    return `| ${title} | ${ms(a.p50Ms)} | ${ms(a.p95Ms)} | ${(a.successRate * 100).toFixed(0)}% (${a.ok}/${a.runs}) | ${ms(b.p50Ms)} | ${ms(b.p95Ms)} | ${(b.successRate * 100).toFixed(0)}% (${b.ok}/${b.runs}) |`;
  };
  const ip = (key: string) => `| ${key} | ${f(`${key}:mixnet`).endpointSawIp} | ${f(`${key}:direct`).endpointSawIp} |`;
  return `# Quiet Route routing report

Generated ${o.generatedAt} on Node ${o.node}, BNB Smart Chain testnet (chain ${o.chainId}), ${o.mixFetch}.
${o.ipMasking}

## 1. Outbound flows

| Flow | Destination | Route with Quiet Route on | Why anything is not routed |
|---|---|---|---|
| Contract reads, block number, logs | bsc-testnet-rpc.publicnode.com, bsc-prebsc-dataseed.bnbchain.org | mixnet | |
| Check of the encryption keys against the on-chain record (read-only) | ethereum-sepolia-rpc.publicnode.com | mixnet | |
| Unlock a value (keys, permit, user decrypt) | relayer.testnet.zama.org | mixnet | |
| Encrypt an amount (input proof) | relayer.testnet.zama.org | mixnet | In the web app this needs encryption on the page's main thread; the app switches to that when Quiet Route is on |
| Broadcast of a transaction from the MCP server | bsc-testnet-rpc.publicnode.com (eth_sendRawTransaction) | mixnet | |
| Agent identity lookup (ERC-8004 registry) | bsc-testnet-rpc.publicnode.com, one eth_call | mixnet | |
| Agent identity registration (MCP server) | bsc-testnet-rpc.publicnode.com (reads and eth_sendRawTransaction) | mixnet | |
| Agent registration file on QuietTill's site | quiettill.vercel.app | MCP server: mixnet. Web app: **clearnet** | In the web app it is the same server as the page, so it learns nothing new. |
| Agent registration file on anybody else's server | the host the identity names | mixnet | With Quiet Route off the web app does not request it unless asked to. |
| Public key material of the encryption service, web app | quiettill.vercel.app (a copy checked against Zama's files at build time) | **clearnet** | Two static public files (33 KB and 4.5 MB). Asked of the same server as the page; no third party is contacted. The encryption library checks the bytes against the record on chain. |
| Public key material of the encryption service, MCP server (plain GET, no body) | zama-mpc-*.s3.eu-west-1.amazonaws.com | **clearnet** | The same two files, with no address, wallet or amount in the request. The mixnet could not carry the 4.5 MB inside a request time limit (measured: not finished after 150 s). Counted separately below. |
| Broadcast of a transaction from a browser wallet | the wallet's own RPC | **clearnet** | The wallet sends it with its own connection. Quiet Route cannot change that. |
| Page and scripts of the web app | quiettill.vercel.app | **clearnet** | The page has to load before it can route anything. |
| Topology of the mixnet | validator.nymtech.net | **clearnet** | The tunnel itself: the client needs the topology before it can send a packet. |
| Entry gateway of the mixnet | wss://<gateway>:9001 (this run: ${o.tunnelHosts.filter((h: string) => !TUNNEL_HOSTS.includes(h)).join(", ")}) | **clearnet** | The tunnel itself. The gateway sees your address, not where your requests go. |
| Echo service for this report | api.ipify.org | both, to compare | Measures the address a server sees. |

## 2. Address seen by an echo service

The same echo service asked through each route. A different address on the mixnet row shows the request did not leave from the machine's own address.

| Flow | Through the mixnet | Direct (masked) |
|---|---|---|
${ip("books")}
${ip("decrypt")}
${ip("mcp")}
${ip("identity")}
${ip("register")}

## 3. Bypass check

Method: Node publishes every new TCP client socket on \`net.client.socket\`. After the tunnel was up, any connection to a host other than the tunnel's own was recorded as a bypass. The direct baseline ran after the routed runs, in its own phase.

Tunnel hosts: ${o.tunnelHosts.join(", ")}.
Self-test: ${o.bypassCheck.selfTest}.
Result for the report process: **${o.bypassCheck.result}**${o.bypassCheck.directConnectionsAfterTunnelUp.length ? `, direct connections to ${o.bypassCheck.directConnectionsAfterTunnelUp.join(", ")}` : ", no direct connection after the tunnel was up"}${o.bypassCheck.documentedExceptionConnections.length ? ` (apart from ${o.bypassCheck.documentedExceptionConnections.length} documented key-file connections)` : ""}.
MCP server (its own check, in its own process): ${f("mcp:mixnet").extra?.serverBypassCheck}.
Limits: ${o.bypassCheck.limits}

## 4. Latency and success

Tunnel setup, once per process: ${o.tunnelSetupMs} ms. Milliseconds, p50 and p95 over the runs (the p95 of three runs is the slowest run).

| Flow | Mixnet p50 | Mixnet p95 | Mixnet success | Direct p50 | Direct p95 | Direct success |
|---|---:|---:|---|---:|---:|---|
${row("books", "Reads and getLogs")}
${row("decrypt", "Unlock a ProofDesk answer")}
${row("mcp", "MCP create_pay_link and broadcast")}
${row("identity", "Agent identity lookup")}
${row("register", "MCP register_agent_identity, up to the broadcast")}

The one registration that was broadcast (${o.registration.date}, agent #${o.registration.agentId}, ${o.registration.tx}) went through the mixnet: the confirmed call took ${o.registration.registerCallMs} ms after a ${o.registration.tunnelSetupMs} ms tunnel setup, and the server's bypass check was ${o.registration.bypassCheck}. It is recorded in reports/agent-registration.json and not repeated by this script.

Runs per flow and route: reads and lookups ${o.runs.read}, unlock ${o.runs.decrypt}, MCP ${o.runs.mcp}. The MCP routed server's first call, which includes bringing its own tunnel up, took ${ms(f("mcp:mixnet").extra?.firstCallIncludingTunnelMs as number)} ms and is not part of the p50 and p95.

## 5. Routed against not routed

| Flow | Requests through the mixnet | Key-material GETs sent directly (documented exception) | Other requests that went direct while routed (a bypass) |
|---|---:|---:|---:|
| books | ${f("books:mixnet").requestsRouted} | ${f("books:mixnet").requestsException} | ${f("books:mixnet").requestsNotRouted} |
| decrypt | ${f("decrypt:mixnet").requestsRouted} | ${f("decrypt:mixnet").requestsException} | ${f("decrypt:mixnet").requestsNotRouted} |
| mcp | ${f("mcp:mixnet").requestsRouted} | ${f("mcp:mixnet").requestsException} | ${f("mcp:mixnet").requestsNotRouted} |
| identity | ${f("identity:mixnet").requestsRouted} | ${f("identity:mixnet").requestsException} | ${f("identity:mixnet").requestsNotRouted} |
| register (quote) | ${f("register:mixnet").requestsRouted} | ${f("register:mixnet").requestsException} | ${f("register:mixnet").requestsNotRouted} |

Test BNB spent on the transactions of flow 3: ${o.testBnbSpentOnFlow3}.
${[...Object.values(o.results as Record<string, RouteResult>)].some((r) => r.errors.length) ? "\n## Errors\n\n" + Object.entries(o.results as Record<string, RouteResult>).filter(([, r]) => r.errors.length).map(([k, r]) => `* ${k}: ${r.errors.join("; ")}`).join("\n") + "\n" : ""}`;
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
