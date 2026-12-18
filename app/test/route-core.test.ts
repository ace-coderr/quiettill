import { test } from "node:test";
import assert from "node:assert/strict";
import { RouteError, bringUp, createRouter, hostOf, median, type Fetch } from "../src/lib/route-core";

const ok = (tag: string): Fetch => async () => new Response(tag);

function setup(over: { on?: boolean; mix?: () => Promise<Fetch> } = {}) {
  let on = over.on ?? true;
  const calls: string[] = [];
  const router = createRouter({
    isOn: () => on,
    origin: "https://quiettill.vercel.app",
    nativeFetch: async (i) => (calls.push("native:" + hostOf(i, "https://quiettill.vercel.app")), new Response("native")),
    getMix: over.mix ?? (async () => async (i) => (calls.push("mix:" + hostOf(i)), new Response("mix"))),
    now: (() => { let t = 0; return () => (t += 100); })(),
  });
  return { router, calls, set: (v: boolean) => (on = v) };
}

test("off: everything goes direct and is counted", async () => {
  const { router, calls } = setup({ on: false });
  const r = await router.routedFetch("https://bsc-testnet-rpc.publicnode.com");
  assert.equal(await r.text(), "native");
  assert.deepEqual(calls, ["native:bsc-testnet-rpc.publicnode.com"]);
  assert.equal(router.ledger.hosts["bsc-testnet-rpc.publicnode.com"]?.direct, 1);
});

test("on: a cross-origin request goes through the mixnet and its time is recorded", async () => {
  const { router, calls } = setup();
  const r = await router.routedFetch("https://relayer.testnet.zama.org/v1/x", { method: "POST" });
  assert.equal(await r.text(), "mix");
  assert.deepEqual(calls, ["mix:relayer.testnet.zama.org"]);
  assert.equal(router.ledger.hosts["relayer.testnet.zama.org"]?.routed, 1);
  assert.equal(router.ledger.latencies.length, 1);
});

test("on: the page's own files and the tunnel bootstrap stay direct, and are listed as such", async () => {
  const { router, calls } = setup();
  await router.routedFetch("/_next/static/chunk.js");
  await router.routedFetch("https://validator.nymtech.net/api/v1/gateways");
  assert.deepEqual(calls, ["native:quiettill.vercel.app", "native:validator.nymtech.net"]);
});

test("on and the tunnel cannot start: the request is refused, never sent directly", async () => {
  const { router, calls } = setup({ mix: async () => { throw new Error("gateway unreachable"); } });
  await assert.rejects(() => router.routedFetch("https://bsc-testnet-rpc.publicnode.com"), (e: unknown) => e instanceof RouteError && e.kind === "tunnel");
  assert.deepEqual(calls, [], "nothing may reach the native fetch");
  assert.equal(router.ledger.hosts["bsc-testnet-rpc.publicnode.com"]?.blocked, 1);
});

test("on and a routed request fails: no retry over the clearnet", async () => {
  const { router, calls } = setup({ mix: async () => async () => { throw new Error("IPR refused"); } });
  await assert.rejects(() => router.routedFetch("https://relayer.testnet.zama.org"), (e: unknown) => e instanceof RouteError && e.kind === "request");
  assert.deepEqual(calls, []);
});

test("on and a routed request fails once: it is tried again through the mixnet, never directly", async () => {
  let n = 0;
  const { router, calls } = setup({ mix: async () => async () => { if (++n < 3) throw new Error("timed out"); return new Response("mix"); } });
  const r = await router.routedFetch("https://relayer.testnet.zama.org/v2/input-proof", { method: "POST", body: "{}" });
  assert.equal(await r.text(), "mix");
  assert.equal(n, 3);
  assert.deepEqual(calls, []);
});

test("the only direct exception is a plain GET of public key material", async () => {
  const { router, calls } = setup();
  const key = "https://zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com/PUB-p1/CRS/05";
  await router.routedFetch(key);
  assert.deepEqual(calls, ["native:zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com"]);
  assert.equal(router.ledger.hosts["zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com"]?.exception, 1);
  // a POST to the same host, or a look-alike host, is not an exception
  await router.routedFetch(key, { method: "POST", body: "x" });
  await router.routedFetch("https://zama-mpc-evil.example.com/x");
  await router.routedFetch("https://notzama-mpc-x.s3.eu-west-1.amazonaws.com/x");
  assert.deepEqual(calls.slice(1), ["mix:zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com", "mix:zama-mpc-evil.example.com", "mix:notzama-mpc-x.s3.eu-west-1.amazonaws.com"]);
});

test("bring-up retries a failed setup and a slow first request, and gives up with the last error", async () => {
  let s = 0, p = 0;
  await bringUp({ setup: async () => { if (++s < 3) throw new Error("gateway"); }, probe: async () => { if (++p < 3) throw new Error("slow"); } });
  assert.deepEqual([s, p], [3, 3]);
  // a tunnel that never answers is torn down and built again before giving up
  let resets = 0, setups = 0;
  await assert.rejects(() => bringUp({ setup: async () => { setups++; }, reset: async () => { resets++; }, probe: async () => { throw new Error("silent"); }, probeAttempts: 1, rounds: 3 }), /silent/);
  assert.deepEqual([setups, resets], [3, 2]);
  await assert.rejects(() => bringUp({ setup: async () => { throw new Error("no gateway"); }, probe: async () => {} }), /no gateway/);
  await assert.rejects(() => bringUp({ setup: async () => {}, probe: async () => { throw new Error("never answers"); }, probeAttempts: 2 }), /never answers/);
});

test("switching the choice is read on every call", async () => {
  const { router, calls, set } = setup();
  await router.routedFetch("https://a.example/x");
  set(false);
  await router.routedFetch("https://a.example/x");
  assert.deepEqual(calls, ["mix:a.example", "native:a.example"]);
});

test("a request the guard cannot divert is counted as a leak only while the route is on", () => {
  const { router, set } = setup();
  assert.equal(router.noteLeak("https://bsc-testnet-rpc.publicnode.com"), true);
  assert.equal(router.noteLeak("/own/file"), false);
  set(false);
  assert.equal(router.noteLeak("https://bsc-testnet-rpc.publicnode.com"), false);
  assert.equal(router.ledger.hosts["bsc-testnet-rpc.publicnode.com"]?.leaked, 1);
});

test("median", () => {
  assert.equal(median([]), undefined);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([1, 2, 3, 4]), 3);
});
