"use client";

import { useSyncExternalStore } from "react";
import { RPC_FALLBACK, RPC_LOGS, RPC_PRIMARY } from "./consts";
import keyFiles from "./key-files.json";
import { PREF_KEY, applyLock, lockHolds, recoverFromStaleLock } from "./lock";
import { MAX_TRIES, RouteError, SILENT_LIMIT_MS, createRouter, createTries, median, proveExit, startExit, watchExit, type Fetch, type HostCounts, type RouteStatus, type TunnelState } from "./route-core";

export { RouteError };
export type { RouteStatus };

/** Remembered per browser. A blocked or full storage just means the choice is not remembered. */
export function readPref(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(PREF_KEY) === "1";
  } catch {
    return false;
  }
}

function writePref(on: boolean) {
  try {
    window.localStorage.setItem(PREF_KEY, on ? "1" : "0");
  } catch {
    /* not remembered */
  }
}

interface Snapshot {
  on: boolean;
  status: RouteStatus;
  error: string | null;
  setupMs: number | null;
  latencyMs: number | undefined;
  samples: number;
  hosts: Record<string, HostCounts>;
  /** Off, but this page is an old copy that still refuses direct connections, and loading it afresh did not help. */
  stuck: boolean;
  /** Which try at finding a working exit this page load is, of `tries`. */
  attempt: number;
  tries: number;
  /** The tunnel was up and the exit has since gone silent. */
  lost: boolean;
  /** Every automatic try failed. */
  gaveUp: boolean;
  version: number;
}

let on = false;
let status: RouteStatus = "off";
let error: string | null = null;
let setupMs: number | null = null;
let stuck = false;
let attempt = 1;
let lost = false;
let gaveUp = false;
let busy = false;
let version = 0;
let snap: Snapshot | undefined;
const listeners = new Set<() => void>();

function emit() {
  version += 1;
  snap = undefined;
  listeners.forEach((l) => l());
}

function snapshot(): Snapshot {
  return (snap ??= {
    on,
    status: lost ? "failed" : status,
    error,
    setupMs,
    latencyMs: median(router.ledger.latencies.slice(-10)),
    samples: router.ledger.latencies.length,
    hosts: router.ledger.hosts,
    stuck,
    attempt,
    tries: MAX_TRIES,
    lost,
    gaveUp,
    version,
  });
}

const SERVER_SNAPSHOT: Snapshot = { on: false, status: "off", error: null, setupMs: null, latencyMs: undefined, samples: 0, hosts: {}, stuck: false, attempt: 1, tries: MAX_TRIES, lost: false, gaveUp: false, version: 0 };

/** A tiny JSON-RPC read through the tunnel: proves it carries traffic, not just that it is connected. */
async function probe(mix: Fetch) {
  const r = await mix(RPC_PRIMARY, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }), signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`probe answered ${r.status}`);
}

/** The automatic tries of this tab. A browser that blocks sessionStorage gets none, so it can never reload in a loop. */
const tries = createTries({
  read: () => window.sessionStorage.getItem(TRY_KEY),
  write: (v) => window.sessionStorage.setItem(TRY_KEY, v),
  remove: () => window.sessionStorage.removeItem(TRY_KEY),
});
const TRY_KEY = "qt:route-try";

let mixNow: Fetch | undefined;
let stateNow: (() => Promise<TunnelState>) | undefined;

/** After start-up: a silent exit is said so, never reloaded away from under the person. */
const exit = watchExit({
  probe: () => (mixNow ? proveExit({ probe: () => probe(mixNow!), state: stateNow, limitMs: SILENT_LIMIT_MS }) : Promise.resolve()),
  onChange: (next) => {
    lost = next;
    error = next ? "The exit stopped answering." : null;
    emit();
  },
});

/**
 * Has the person started something that a reload would throw away: pressed a button, typed, or opened a wallet request?
 * The route's own switch and the menus that only open and close do not count.
 */
function watchUse() {
  const mark = (e: Event) => {
    const t = e.target as Element | null;
    if (!t?.closest || t.closest(".qroute")) return;
    if (e.type === "click") {
      const control = t.closest("button, input, select, textarea, label, summary, [role=button]");
      if (!control || control.matches("[aria-expanded], [aria-haspopup], .menubtn")) return;
    }
    busy = true;
  };
  for (const type of ["click", "input", "change"]) document.addEventListener(type, mark, true);
}

/** Also true for a form the browser filled in by itself, or one typed in before these listeners were in place. */
function inUse() {
  return busy || [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("main input, main textarea")].some((i) => i.type !== "checkbox" && i.value !== i.defaultValue);
}

let tunnel: Promise<Fetch> | undefined;

/**
 * Every page load is a new mixnet client. The library would otherwise keep one identity, and with it one gateway, in the browser:
 * when that gateway will not take the client back, every later load fails until site data is cleared. A kept identity would also
 * let the gateway tie visits together. Stored identities of earlier loads are deleted (one open in another tab goes when it closes).
 */
function freshClientId() {
  const id = `qt-${crypto.randomUUID()}`;
  void indexedDB
    .databases?.()
    .then((dbs) => dbs.forEach(({ name }) => name?.startsWith("wasm-client-storage-") && !name.endsWith(id) && indexedDB.deleteDatabase(name)))
    .catch(() => {});
  return id;
}

/** The one failure that is not the mixnet's: said in full, where the others get a plain sentence with the technical text behind it. */
export const LOCK_FAILED = "This browser did not apply the lock that stops direct connections, so nothing is sent.";

/**
 * One bring-up per page, shared by every caller. The library cannot set the tunnel up twice in a page, so another try is
 * another page load: by itself while nothing would be lost, otherwise when the person presses Retry.
 */
function ensureTunnel(): Promise<Fetch> {
  tunnel ??= (async () => {
    status = "connecting";
    error = null;
    attempt = tries.attempt();
    emit();
    const t0 = performance.now();
    const fail = (e: Error, out: boolean) => {
      status = "failed";
      gaveUp = out;
      error = e.message;
      emit();
      return e;
    };
    // A missing lock is this browser's doing, not the exit's: another page load would not change it.
    if (!(await lockHolds())) throw fail(new Error(LOCK_FAILED), false);
    let mix: Fetch | undefined;
    let upAt: number | undefined;
    let state: (() => Promise<TunnelState>) | undefined;
    const started = await startExit({
      tries,
      busy: inUse,
      setup: async () => {
        const m = await import("@nymproject/mix-fetch");
        mix = m.mixFetch as unknown as Fetch;
        state = () => m.getTunnelState() as Promise<TunnelState>;
        await m.setupMixTunnel({ clientId: freshClientId() }); // once per page: another try means a new page
        upAt = performance.now();
      },
      probe: () => probe(mix!),
      state: () => state!(),
    });
    if (!started.ok) {
      const { next, error: why } = started;
      console.info(`quiet route: try ${attempt} of ${MAX_TRIES} failed (${why.message.slice(0, 160)}), ${next === "switch" ? "loading again for another exit" : next === "offer" ? "not reloading" : "giving up"}`);
      if (next !== "switch") throw fail(why, next === "give-up");
      attempt += 1;
      emit();
      window.location.reload();
      return new Promise<Fetch>(() => {}); // requests wait for the next page, nothing is sent from this one
    }
    setupMs = Math.round(performance.now() - t0);
    console.info(`quiet route: working exit on try ${attempt}, ready in ${setupMs} ms, first answer ${Math.round(performance.now() - upAt!)} ms after setup`);
    mixNow = mix;
    stateNow = state;
    status = "routed";
    // The library's own verdict on a silent exit comes later than ours, and is final.
    const watch = window.setInterval(() => {
      void state!().then(
        (x) => x.state === "failed" && (window.clearInterval(watch), exit.fail()),
        () => {},
      );
    }, 5_000);
    emit();
    return mix!;
  })();
  return tunnel;
}

const nativeFetch: Fetch = typeof window === "undefined" ? (...a) => fetch(...a) : window.fetch.bind(window);

const router = createRouter({
  isOn: () => on,
  nativeFetch: (...a) => nativeFetch(...a),
  getMix: ensureTunnel,
  exit,
  lostHint: "Use Switch exit under Quiet Route.",
  origin: typeof window === "undefined" ? undefined : window.location.origin,
  // Zama's two public key files come from this site's own checked copy, so no third party is asked for them.
  mirror: (url) => {
    const file = keyFiles.files.find((f) => f.url === url);
    return file ? `${window.location.origin}${file.path}` : null;
  },
  onChange: () => {
    // Counters change on every request; the chip refreshes at most a few times a second.
    if (!pending) {
      pending = true;
      setTimeout(() => {
        pending = false;
        emit();
      }, 400);
    }
  },
});
let pending = false;

/** Use as `fetchFn` for every viem transport. It reads the Quiet Route choice on each call. */
export const routedFetch: Fetch = router.routedFetch;

let installed = false;

/**
 * Starts at page load, before any other code makes a request. It reads the saved choice, and when Quiet Route is on it
 * (1) brings the tunnel up in the background, (2) diverts every cross-origin fetch of the page, including those made by
 * libraries we use, through the mixnet, and (3) logs any request it cannot divert. It does this even when the choice is
 * off, so "off" and "never ran" never look the same: the ledger always counts.
 */
export function installQuietRoute() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  on = readPref();
  if (on) applyLock(); // normally in place already, from the first script in the page
  status = on ? "connecting" : "off";
  if (on) {
    attempt = tries.attempt();
    watchUse();
  }
  followChoice();
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => router.routedFetch(input as never, init)) as typeof window.fetch;
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    if (router.noteLeak(String(url))) console.error("quiet route: a request could not be diverted and went out directly:", String(url));
    return (open as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof XMLHttpRequest.prototype.open;
  // Read-only counters (hosts and timings, never a request body), so the audit script can check what went where.
  Object.defineProperty(window, "__quietRoute", { get: () => ({ on, status: lost ? "failed" : status, attempt, lost, gaveUp, hosts: router.ledger.hosts, latencies: [...router.ledger.latencies] }) });
  console.info(`quiet route: ${on ? "ON" : "off"}; fails closed; own files and the tunnel bootstrap (${"validator.nymtech.net"}) stay direct`);
  if (on) void ensureTunnel().catch(() => {});
  emit();
}

/**
 * A page that was opened under the other choice must not carry on with it: one brought back by the back button, or one open in
 * another tab. Turning the route on locks such a page at once and loads it again. A tab still routed after the route was turned off
 * elsewhere is safe as it is, and is loaded again only when it is brought back.
 */
function followChoice() {
  const follow = () => {
    const want = readPref();
    if (want === on) return;
    if (want) {
      on = true;
      status = "connecting";
      applyLock();
    }
    window.location.reload();
  };
  window.addEventListener("pageshow", (e) => e.persisted && follow());
  window.addEventListener("storage", (e) => (e.key === PREF_KEY || e.key === null) && !on && follow());
  recoverFromStaleLock(
    [RPC_PRIMARY, RPC_LOGS, RPC_FALLBACK].map((u) => new URL(u).host),
    () => !on,
    () => {
      stuck = true;
      emit();
    },
  );
  // Earlier versions kept the choice in a cookie as well.
  try {
    document.cookie = "qt_route=; path=/; max-age=0; SameSite=Lax";
  } catch {
    /* cookies blocked: there is none */
  }
}

/** Changing the choice reloads the page: encryption runs on the page's main thread only when routed, and the policy changes. */
export function setQuietRoute(next: boolean) {
  writePref(next);
  tries.reset();
  window.location.reload();
}

/** The tunnel can be set up once per page, so trying again means a fresh page: it picks another gateway and exit. */
export function retryQuietRoute() {
  tries.reset();
  window.location.reload();
}

export function useQuietRoute(): Snapshot {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    snapshot,
    () => SERVER_SNAPSHOT,
  );
}

/** For the report and the audit: what went where since the page opened. */
export function routeLedger() {
  return router.ledger;
}
