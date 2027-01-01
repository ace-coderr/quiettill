/**
 * Quiet Route for the MCP server (QUIET_ROUTE=1): every network call this server makes, JSON-RPC reads, the broadcast of
 * transactions and the calls of the Zama relayer, goes through the Nym mixnet using the Node.js build of mix-fetch.
 *
 * It fails closed. If the mixnet is not up, a call is refused, never sent directly. A diagnostics-channel check watches
 * every TCP connection the process opens and reports any that is not the tunnel itself.
 */
import dc from "node:diagnostics_channel";
import { bringUp, createRouter, proveExit, watchExit, within, KEY_MATERIAL_HOST, SETUP_LIMIT_MS, SILENT_LIMIT_MS, TUNNEL_HOSTS, type Fetch, type Router, type TunnelState } from "./route-core.js";

export const QUIET = process.env.QUIET_ROUTE === "1";

interface Conn {
  phase: "setup" | "app";
  host: string;
  port: number;
}

const connections: Conn[] = [];
let phase: "setup" | "app" = "setup";
let status: "off" | "connecting" | "routed" | "failed" = QUIET ? "connecting" : "off";
let failure: string | undefined;
let setupMs: number | undefined;
let ready: Promise<void> | undefined;
let mixFn: Fetch | undefined;
let nativeFetch: Fetch = (...a) => fetch(...a);

export class RouteUnavailable extends Error {}

/** What to tell a caller once the exit has gone silent. The tunnel is once per process, so only a restart gets another one. */
export const EXIT_LOST =
  "Quiet Route is on and the mixnet exit has stopped answering. Nothing is sent directly. Restart this server to get a new exit. If a transaction was being sent, check the chain before you repeat it.";

let stateFn: (() => Promise<TunnelState>) | undefined;

const probe = async () => {
  const r = await mixFn!(process.env.QUIETTILL_RPC || "https://bsc-testnet-rpc.publicnode.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }), signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`probe answered ${r.status}`);
};

const exit = watchExit({
  probe: () => proveExit({ probe, state: stateFn, limitMs: SILENT_LIMIT_MS }),
  onChange: (lost) => process.stderr.write(lost ? `quiet route: the exit stopped answering. Restart this server to get a new one.\n` : "quiet route: the exit is answering again\n"),
});

/** True once the exit that was working has gone silent. */
export const exitLost = () => QUIET && exit.isLost();

function nodeSupportsCheck(): boolean {
  const [major, minor] = process.versions.node.split(".").map(Number) as [number, number];
  return major === 22 ? minor >= 17 : major === 24 ? minor >= 2 : major >= 25;
}

const router: Router = createRouter({
  isOn: () => QUIET,
  nativeFetch: (...a) => nativeFetch(...a),
  getMix: async () => {
    await routeReady();
    return mixFn!;
  },
  timeoutMs: 60_000,
  exit,
  lostHint: "Restart this server to get a new exit.",
});

/** For every viem transport. */
export const routedFetch: Fetch = router.routedFetch;

function onSocket({ socket }: { socket: import("node:net").Socket }) {
  const openedIn = phase;
  let host: string | undefined;
  let recorded = false;
  socket.once("lookup", (_e, _a, _f, name) => {
    host = name as string;
  });
  socket.on("connectionAttempt", (ip: string, port: number) => {
    if (recorded) return;
    recorded = true;
    connections.push({ phase: openedIn, host: host ?? ip, port });
  });
}

/** Brings the tunnel up once. Everything that needs the network awaits this. */
export function routeReady(): Promise<void> {
  if (!QUIET) return Promise.resolve();
  ready ??= (async () => {
    if (!nodeSupportsCheck()) {
      status = "failed";
      failure = `Node ${process.versions.node} does not publish every socket on net.client.socket, so the bypass check would be unreliable. Use Node 22.17+ or 24.2+.`;
      throw new RouteUnavailable(failure);
    }
    dc.subscribe("net.client.socket", onSocket as never);
    const t0 = Date.now();
    try {
      const m = await import("@nymproject/mix-fetch");
      mixFn = m.mixFetch as unknown as Fetch;
      stateFn = () => m.getTunnelState() as Promise<TunnelState>;
      await bringUp({
        setup: () => within(m.setupMixTunnel(), SETUP_LIMIT_MS),
        setupAttempts: 1, // the tunnel can only be set up once per page or process; another try means a new page or process
        probe: () => proveExit({ probe, state: stateFn }),
        probeAttempts: 1,
        log: (x) => process.stderr.write(`quiet route: ${x}\n`),
      });
      setupMs = Date.now() - t0;
      // The library's own verdict on a silent exit comes later than ours, and is final.
      const watch = setInterval(() => {
        void stateFn!().then(
          (s) => s.state === "failed" && (clearInterval(watch), exit.fail()),
          () => {},
        );
      }, 5_000);
      watch.unref();
      phase = "app";
      status = "routed";
      // Everything else in this process that uses fetch (the relayer client does) is diverted through the tunnel too.
      nativeFetch = globalThis.fetch.bind(globalThis);
      globalThis.fetch = ((i: never, init?: RequestInit) => router.routedFetch(i, init)) as typeof fetch;
      process.stderr.write(`quiet route: ON, tunnel ready in ${setupMs} ms; fails closed\n`);
    } catch (e) {
      status = "failed";
      failure = e instanceof Error ? e.message : String(e);
      // Sticky on purpose: the tunnel can only be set up once per process. Restarting the server picks another gateway and exit.
      throw new RouteUnavailable(`Quiet Route is on but the mixnet could not be reached (${failure.slice(0, 120)}). Nothing was sent. Restart this server to try another route.`);
    }
  })();
  return ready;
}

export async function stopRoute() {
  if (!QUIET || status !== "routed") return;
  try {
    const m = await import("@nymproject/mix-fetch");
    await within(m.disconnectMixTunnel(), 5_000); // a dead tunnel must not keep the server from exiting
  } catch {
    /* already down */
  }
}

/** What went where. Hosts and counts only: never a body, a key or an amount. */
export function routeReport() {
  const tunnelHosts = new Set(connections.filter((c) => c.phase === "setup").map((c) => c.host));
  const after = connections.filter((c) => c.phase === "app" && !tunnelHosts.has(c.host));
  const exceptions = after.filter((c) => KEY_MATERIAL_HOST.test(c.host));
  const bypass = after.filter((c) => !KEY_MATERIAL_HOST.test(c.host));
  return {
    quietRoute: QUIET,
    status,
    failure,
    tunnelSetupMs: setupMs,
    flows: router.ledger.hosts,
    medianLatencyMs: router.ledger.latencies.length ? [...router.ledger.latencies].sort((a, b) => a - b)[Math.floor(router.ledger.latencies.length / 2)] : undefined,
    tunnelHosts: [...tunnelHosts],
    bypassConnections: bypass.map((c) => `${c.host}:${c.port}`),
    documentedExceptionConnections: exceptions.map((c) => `${c.host}:${c.port}`),
    bypassCheck: !QUIET ? "not running (Quiet Route is off)" : status !== "routed" && bypass.length === 0 ? "not run: the tunnel is not up, so nothing was sent" : bypass.length === 0 ? "PASS: no direct connection after the tunnel was up, other than the documented public key files" : "FAIL: a connection went around the mixnet",
    limits: "Detects new TCP connections only (not reused sockets, UDP or other threads). It detects, it cannot stop a connection.",
    clearnetExceptions: QUIET
      ? [...TUNNEL_HOSTS, "the entry gateway (wss, the mixnet's own connection)", "public Zama key files from zama-*.s3.*.amazonaws.com (plain GET, same static files for everyone, 4.5 MB, no address or amount in the request)"]
      : [],
  };
}
