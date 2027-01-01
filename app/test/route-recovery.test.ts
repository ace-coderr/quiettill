// Recovery from a dead Nym exit (github.com/nymtech/nym/issues/7548), with fake tunnels: ready, but forwarding nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RouteError, createRouter, createTries, proveExit, startExit, watchExit, type Fetch, type TryStore } from "../src/lib/route-core";

const LIMITS = { probeLimitMs: 120, secondAfterMs: 40 };
const never = () => new Promise<never>(() => {});
const after = <T>(ms: number, value: T) => new Promise<T>((r) => setTimeout(() => r(value), ms));
const ready = async () => ({ state: "ready" });

/** sessionStorage as one tab keeps it across page loads. */
function tabStore() {
  const kept = new Map<string, string>();
  return { kept, store: { read: () => kept.get("t") ?? null, write: (v: string) => void kept.set("t", v), remove: () => void kept.delete("t") } satisfies TryStore };
}

/** One page load against one fake exit. */
function load(store: TryStore, probe: () => Promise<unknown>, busy = false) {
  return startExit({ setup: async () => {}, probe, state: ready, tries: createTries(store), busy: () => busy, ...LIMITS });
}

test("a dead exit, then a good one: the page loads again by itself and the count is cleared", async () => {
  const tab = tabStore();
  const first = await load(tab.store, never);
  assert.equal(first.ok === false && first.next, "switch");
  assert.match(first.ok === false ? first.error.message : "", /no answer through the mixnet/);
  assert.equal(createTries(tab.store).attempt(), 2, "the next page says try 2 of 3");
  const second = await load(tab.store, async () => {});
  assert.equal(second.ok, true);
  assert.equal(tab.kept.size, 0);
});

test("three dead exits: two automatic reloads, then it stops; Retry starts the count again", async () => {
  const tab = tabStore();
  const next: string[] = [];
  for (let i = 0; i < 4; i++) {
    const r = await load(tab.store, never);
    if (!r.ok) next.push(r.next);
  }
  assert.deepEqual(next, ["switch", "switch", "give-up", "give-up"], "no load after the third reloads by itself");
  createTries(tab.store).reset(); // what Retry does
  const again = await load(tab.store, never);
  assert.equal(again.ok === false && again.next, "switch");
});

test("a setup that fails or hangs counts as a try too", async () => {
  const tab = tabStore();
  const failed = await startExit({ setup: async () => { throw new Error("gateway selection error"); }, probe: never, tries: createTries(tab.store), busy: () => false, ...LIMITS });
  assert.equal(failed.ok === false && failed.next, "switch");
  const hung = await startExit({ setup: never, probe: never, tries: createTries(tab.store), busy: () => false, setupLimitMs: 30, ...LIMITS });
  assert.equal(hung.ok === false && hung.next, "switch");
  assert.equal(createTries(tab.store).attempt(), 3);
});

test("the person is in the middle of something: no reload, the count is left alone", async () => {
  const tab = tabStore();
  const r = await load(tab.store, never, true);
  assert.equal(r.ok === false && r.next, "offer");
  assert.equal(tab.kept.size, 0);
});

test("sessionStorage is blocked, full or forgetful: never a reload, so never a loop", async () => {
  const blocked = () => { throw new Error("SecurityError"); };
  const stores: TryStore[] = [
    { read: blocked, write: blocked, remove: blocked },
    { read: () => null, write: blocked, remove: () => {} },
    { read: () => null, write: () => {}, remove: () => {} }, // accepts the write and keeps nothing
  ];
  for (const store of stores) {
    for (let i = 0; i < 3; i++) {
      const r = await load(store, never);
      assert.equal(r.ok === false && r.next, "offer");
    }
    createTries(store).reset();
  }
});

test("a slow but working exit passes: the second probe or the late first answer is enough", async () => {
  await proveExit({ probe: () => after(90, "late"), limitMs: 120, secondAfterMs: 40 });
  let n = 0;
  await proveExit({ probe: () => (++n === 1 ? never() : after(5, "second")), limitMs: 120, secondAfterMs: 20 });
  assert.equal(n, 2);
  n = 0;
  await proveExit({ probe: () => (++n === 1 ? Promise.reject(new Error("reset")) : Promise.resolve()), limitMs: 120, secondAfterMs: 1000 });
  assert.equal(n, 2, "a failed first probe is followed at once");
});

test("the library says the tunnel failed: no waiting for the limit", async () => {
  const t0 = Date.now();
  await assert.rejects(() => proveExit({ probe: never, state: async () => ({ state: "failed", reason: { kind: "exit_silent" } }), stateEveryMs: 10, limitMs: 5_000 }), /exit_silent/);
  assert.ok(Date.now() - t0 < 1_000);
});

/** A tunnel that works until `die()`, with the router and the watcher wired as the app wires them. */
function session() {
  let dead = false;
  const sent: string[] = [];
  const direct: string[] = [];
  const changes: boolean[] = [];
  const mix: Fetch = (i) => (sent.push(String(i)), dead ? never() : Promise.resolve(new Response("mix")));
  const exit = watchExit({ probe: () => proveExit({ probe: () => mix("probe:"), limitMs: 80, secondAfterMs: 20 }), onChange: (x) => changes.push(x) });
  const router = createRouter({
    isOn: () => true,
    getMix: async () => mix,
    nativeFetch: async (i) => (direct.push(String(i)), new Response("direct")),
    exit,
    lostHint: "Switch exit.",
    slowMs: 30,
    timeoutMs: 5_000,
    uploadTimeoutMs: 5_000,
  });
  return { router, exit, sent, direct, changes, die: () => (dead = true), revive: () => (dead = false) };
}

const lost = (e: unknown) => e instanceof RouteError && e.kind === "tunnel" && /stopped answering.*Switch exit/.test(e.message);

test("the exit dies mid-session: it is said within the probe limit, later calls fail at once, nothing goes direct", async () => {
  const s = session();
  await s.router.routedFetch("https://rpc.example/a");
  s.die();
  let t0 = Date.now();
  await assert.rejects(() => s.router.routedFetch("https://rpc.example/b"), lost);
  assert.ok(Date.now() - t0 < 1_000, "far sooner than the 5 s request limit");
  assert.equal(s.exit.isLost(), true);
  t0 = Date.now();
  await assert.rejects(() => s.router.routedFetch("https://rpc.example/c"), lost);
  assert.ok(Date.now() - t0 < 50);
  assert.ok(!s.sent.includes("https://rpc.example/c"), "a call that cannot succeed is not sent");
  assert.deepEqual(s.direct, []);
  assert.deepEqual(s.changes, [true]);
});

test("a silent exit that answers again is taken back; the library's own verdict is final", async () => {
  const s = session();
  s.die();
  await assert.rejects(() => s.router.routedFetch("https://rpc.example/a"), lost);
  s.revive();
  await s.exit.suspect();
  assert.equal(await (await s.router.routedFetch("https://rpc.example/b")).text(), "mix");
  s.exit.fail();
  await s.exit.suspect();
  s.exit.answered();
  assert.equal(s.exit.isLost(), true);
});

test("one request that fails while the exit works is an ordinary failure, not a lost exit", async () => {
  const sent: string[] = [];
  const mix: Fetch = async (i) => {
    sent.push(String(i));
    if (String(i).includes("broken")) throw new Error("connection refused");
    return new Response("mix");
  };
  const exit = watchExit({ probe: () => mix("probe:") });
  const router = createRouter({ isOn: () => true, getMix: async () => mix, nativeFetch: async () => new Response("direct"), exit });
  await assert.rejects(() => router.routedFetch("https://broken.example/x"), (e: unknown) => e instanceof RouteError && e.kind === "request");
  assert.equal(exit.isLost(), false);
});

test("a large upload is not cut short, and waiting on it is not read as a dead exit", async () => {
  let probes = 0;
  const mix: Fetch = (i) => (String(i).includes("input-proof") ? after(150, new Response("proof")) : never());
  const exit = watchExit({ probe: () => (probes++, never()) });
  const router = createRouter({ isOn: () => true, getMix: async () => mix, nativeFetch: async () => new Response("direct"), exit, slowMs: 20, timeoutMs: 60, retries: 0 });
  const upload = router.routedFetch("https://relayer.example/v2/input-proof", { method: "POST", body: "x".repeat(38_000) });
  const read = router.routedFetch("https://rpc.example/a").catch((e: Error) => e);
  assert.equal(await (await upload).text(), "proof", "the upload has a longer limit than other requests (150 ms against 60 ms)");
  assert.ok((await read) instanceof RouteError);
  assert.equal(probes, 0);
});
