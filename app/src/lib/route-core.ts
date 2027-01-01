/**
 * Quiet Route, the part that decides. No browser or Nym code in here: everything it touches is passed in, so the same
 * rules run in the app, in the tests and in the report script.
 *
 * The rule that matters: when Quiet Route is ON a request goes through the mixnet or it does not go. There is no
 * fallback to a direct request. A failure is reported to the caller and the person decides what to do.
 */

export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export type RouteStatus = "off" | "connecting" | "routed" | "failed";

/*
 * Time limits, from the measurements in reports/quiet-route.md.
 * A Nym exit can pass setup and then forward nothing (github.com/nymtech/nym/issues/7548), so only a real request proves it.
 */
/** Setting the tunnel up: gateway and exit handshake. */
export const SETUP_LIMIT_MS = 45_000;
/** From the first probe until an answer must have arrived. A second goes out beside it; the library drops each after about 24 s. */
export const PROBE_LIMIT_MS = 35_000;
export const SECOND_PROBE_AFTER_MS = 10_000;
/** Page loads that may be spent looking for a working exit before the person is asked. */
export const MAX_TRIES = 3;
/** A routed request that has waited this long makes us ask whether the exit is still there. */
export const SLOW_MS = 15_000;
/** How long that check may take. Shorter than at start: the connection is already open, so an answer comes much sooner. */
export const SILENT_LIMIT_MS = 25_000;
/** Uploads above this stall in the mixnet client (github.com/nymtech/nym/issues/7569): the encryption proof is about 38 KB. */
export const UPLOAD_BYTES = 11_000;
export const UPLOAD_TIMEOUT_MS = 180_000;

/** What the mixnet library says about its tunnel. */
export interface TunnelState {
  state: string;
  reason?: { kind?: string };
}

export class RouteError extends Error {
  readonly kind: "tunnel" | "request";
  constructor(kind: "tunnel" | "request", message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RouteError";
    this.kind = kind;
  }
}

/** Hosts the tunnel itself must reach directly. They carry no request of ours: the topology and the mixnet's own entry. */
export const TUNNEL_HOSTS = ["validator.nymtech.net"];

/**
 * The one kind of request that may be sent directly while Quiet Route is on, and only for a plain GET without a body.
 * The web app does not use it: it has its own copy of these files (see `mirror` below) and asks its own server for them.
 * The MCP server does, and counts it on its own:
 *  - the public FHE key material of the Zama network (a 33 KB public key and a 4.5 MB common reference string, the same
 *    static files for everybody). They carry no address, no wallet and no amount, and the mixnet cannot move 4.5 MB inside
 *    a request time limit. The files are cached by the encryption service after the first download.
 */
export const KEY_MATERIAL_HOST = /^zama-[a-z0-9-]+\.s3\.[a-z0-9-]+\.amazonaws\.com$/;

export interface HostCounts {
  routed: number;
  direct: number;
  /** A direct request that is one of the listed exceptions (public key material). */
  exception: number;
  blocked: number;
  /** A direct request noticed while Quiet Route was on, from code we do not control (not diverted). */
  leaked: number;
}

export interface Ledger {
  hosts: Record<string, HostCounts>;
  /** Milliseconds of the most recent routed requests, newest last. */
  latencies: number[];
}

export interface RouterOptions {
  isOn: () => boolean;
  nativeFetch: Fetch;
  /** Brings the tunnel up (once) and gives back its fetch. Rejects when the mixnet cannot be reached. */
  getMix: () => Promise<Fetch>;
  /** The page's own origin: its own files are not part of the route. */
  origin?: string;
  /**
   * Own copy of the public key files. Given the address a library asks for, returns the address of the copy, or null when
   * there is no copy of that file (Zama changed its key). With a mirror the direct exception is never used.
   */
  mirror?: (url: string) => string | null;
  now?: () => number;
  timeoutMs?: number;
  uploadTimeoutMs?: number;
  slowMs?: number;
  /** Watches the exit after start-up, so a silent one is reported in seconds instead of after every retry. */
  exit?: Exit;
  /** What the person can do when the exit has gone silent, added to the error. */
  lostHint?: string;
  /** How many more times a routed request is tried through the mixnet after a failure. Never a direct attempt. */
  retries?: number;
  onChange?: () => void;
}

export function hostOf(input: string | URL | Request, base?: string): string | null {
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return new URL(raw, base).host;
  } catch {
    return null;
  }
}

/** mixFetch does not always stop when it is aborted, so the wait is bounded here as well. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer through the mixnet after ${Math.round(ms / 1000)} s`)), ms);
  });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

export function emptyLedger(): Ledger {
  return { hosts: {}, latencies: [] };
}

function bump(l: Ledger, host: string, key: keyof HostCounts) {
  const h = (l.hosts[host] ??= { routed: 0, direct: 0, exception: 0, blocked: 0, leaked: 0 });
  h[key] += 1;
}

export function median(xs: number[]): number | undefined {
  if (xs.length === 0) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1]! + s[m]!) / 2);
}

function bodyBytes(body: unknown): number {
  if (typeof body === "string") return body.length;
  const b = body as { byteLength?: number; size?: number } | null | undefined;
  return b?.byteLength ?? b?.size ?? 0;
}

export function createRouter(o: RouterOptions) {
  let uploading = 0;
  const ledger = emptyLedger();
  const now = o.now ?? (() => Date.now());
  const timeoutMs = o.timeoutMs ?? 60_000;
  const originHost = o.origin ? hostOf(o.origin) : null;
  const retries = o.retries ?? 2;
  const isPlainGet = (input: string | URL | Request, init?: RequestInit) => {
    const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
    return method === "GET" && init?.body == null;
  };

  /** Everything except the page's own files and the tunnel's own bootstrap is part of the route. */
  const isRoutedHost = (host: string | null) => !!host && host !== originHost && !TUNNEL_HOSTS.includes(host);

  const routedFetch: Fetch = async (input, init) => {
    const host = hostOf(input, o.origin) ?? "unknown";
    if (o.isOn() && KEY_MATERIAL_HOST.test(host) && isPlainGet(input, init)) {
      if (o.mirror) {
        const copy = o.mirror(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
        if (copy) {
          bump(ledger, originHost ?? "own site", "direct");
          o.onChange?.();
          return o.nativeFetch(copy, init);
        }
        bump(ledger, host, "blocked");
        o.onChange?.();
        throw new RouteError("request", "Zama's encryption key files have changed and this site's copy is out of date. Nothing was sent. Turn Quiet Route off to continue.");
      }
      bump(ledger, host, "exception");
      o.onChange?.();
      return o.nativeFetch(input, init);
    }
    if (!o.isOn() || !isRoutedHost(host)) {
      bump(ledger, host, "direct");
      o.onChange?.();
      return o.nativeFetch(input, init);
    }
    let mix: Fetch;
    try {
      mix = await o.getMix();
    } catch (e) {
      bump(ledger, host, "blocked");
      o.onChange?.();
      throw new RouteError("tunnel", "Quiet Route is on but the mixnet is not connected. Nothing was sent.", { cause: e });
    }
    const exit = o.exit;
    const upload = bodyBytes(init?.body) > UPLOAD_BYTES;
    const limit = upload ? (o.uploadTimeoutMs ?? UPLOAD_TIMEOUT_MS) : timeoutMs;
    const lost = (cause?: unknown) => {
      bump(ledger, host, "blocked");
      o.onChange?.();
      return new RouteError("tunnel", `The mixnet exit stopped answering. Nothing was sent directly. ${o.lostHint ?? ""}`.trim(), { cause });
    };
    if (exit?.isLost()) {
      void exit.suspect(); // it may have come back: this finds out for the next request
      throw lost();
    }
    const t0 = now();
    let last: unknown;
    for (let attempt = 0; attempt <= (upload ? Math.min(retries, 1) : retries); attempt++) {
      // A large upload is slow by itself and holds back what is behind it, so while one is on its way waiting says nothing about the exit.
      const slow = exit && !upload ? setTimeout(() => uploading || void exit.suspect(), o.slowMs ?? SLOW_MS) : undefined;
      if (upload) uploading += 1;
      try {
        // A routed request is bounded in time: an aborted mixFetch does not cancel inside the tunnel, so the bound only stops waiting.
        const sent = withTimeout(mix(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(limit) }), limit);
        const res = await (exit && !upload ? Promise.race([sent, exit.whenLost()]) : sent); // a payment's proof is never cut short on a guess
        exit?.answered();
        bump(ledger, host, "routed");
        ledger.latencies.push(now() - t0);
        if (ledger.latencies.length > 50) ledger.latencies.shift();
        o.onChange?.();
        return res;
      } catch (e) {
        last = e;
        if (init?.signal?.aborted) break;
        if (!upload && exit?.isLost()) throw lost(e);
        if (!uploading) void exit?.suspect();
      } finally {
        clearTimeout(slow);
        if (upload) uploading -= 1;
      }
    }
    if (exit && !init?.signal?.aborted) {
      if (!uploading) await exit.suspect();
      if (exit.isLost()) throw lost(last);
    }
    bump(ledger, host, "blocked");
    o.onChange?.();
    throw new RouteError("request", "The request could not be sent through the mixnet. It was not sent directly.", { cause: last });
  };

  /** For a request seen by the leak guard that we cannot divert (XHR, or code that kept its own fetch). */
  const noteLeak = (input: string | URL | Request) => {
    const host = hostOf(input, o.origin);
    if (!o.isOn() || !isRoutedHost(host)) return false;
    bump(ledger, host!, "leaked");
    o.onChange?.();
    return true;
  };

  return { routedFetch, noteLeak, ledger, isRoutedHost };
}

export type Router = ReturnType<typeof createRouter>;

/**
 * Brings the tunnel up and proves it carries traffic before anyone relies on it. Setup is retried when it throws (the
 * mixnet picks a gateway at random and one in a while is unreachable). Then a small JSON-RPC request is sent through the
 * tunnel until it is answered: the first requests after setup are often slow. If none is answered, the tunnel is torn down
 * and built again, which picks another gateway and exit. Nothing here is ever sent directly.
 */
export async function bringUp(o: {
  setup: () => Promise<void>;
  probe: () => Promise<unknown>;
  /** Tears the tunnel down so that setup can pick a different route. */
  reset?: () => Promise<void>;
  setupAttempts?: number;
  probeAttempts?: number;
  rounds?: number;
  log?: (m: string) => void;
}) {
  const setupAttempts = o.setupAttempts ?? 3;
  const probeAttempts = o.probeAttempts ?? 3;
  const rounds = o.reset ? (o.rounds ?? 3) : 1;
  let last: unknown;
  for (let round = 1; round <= rounds; round++) {
    let up = false;
    for (let i = 1; i <= setupAttempts && !up; i++) {
      try {
        await o.setup();
        up = true;
      } catch (e) {
        last = e;
        o.log?.(`mixnet setup attempt ${i}/${setupAttempts} failed`);
        if (o.reset) await o.reset().catch(() => {});
      }
    }
    if (!up) continue;
    for (let i = 1; i <= probeAttempts; i++) {
      try {
        await o.probe();
        return;
      } catch (e) {
        last = e;
        o.log?.(`mixnet probe ${i}/${probeAttempts} failed (round ${round}/${rounds})`);
      }
    }
    if (o.reset && round < rounds) {
      o.log?.("building the tunnel again through another route");
      await o.reset().catch(() => {});
    }
  }
  throw last;
}

/**
 * Is the exit forwarding traffic? "ready" does not say: a dead exit passes setup. One small request, a second one beside it
 * if the first is slow or fails, and one limit over both. Gives up at once if the library itself calls the tunnel failed.
 */
export function proveExit(o: { probe: () => Promise<unknown>; state?: () => Promise<TunnelState>; limitMs?: number; secondAfterMs?: number; stateEveryMs?: number }): Promise<void> {
  const limitMs = o.limitMs ?? PROBE_LIMIT_MS;
  return new Promise((resolve, reject) => {
    let done = false;
    let started = 0;
    let failed = 0;
    let poll: ReturnType<typeof setInterval> | undefined;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const end = (error?: unknown) => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      clearInterval(poll);
      if (error === undefined) resolve();
      else reject(error);
    };
    const start = () => {
      if (done || started >= 2) return;
      started += 1;
      o.probe().then(
        () => end(),
        (e) => {
          failed += 1;
          if (started < 2) start();
          else if (failed >= started) end(e);
        },
      );
    };
    timers.push(setTimeout(() => end(new Error(`no answer through the mixnet after ${Math.round(limitMs / 1000)} s`)), limitMs));
    timers.push(setTimeout(start, o.secondAfterMs ?? SECOND_PROBE_AFTER_MS));
    const state = o.state;
    if (state) {
      poll = setInterval(() => {
        state().then(
          (s) => s.state === "failed" && end(new Error(`the tunnel failed: ${s.reason?.kind ?? "no reason given"}`)),
          () => {},
        );
      }, o.stateEveryMs ?? 2_000);
    }
    start();
  });
}

/** Where the number of automatic tries is kept between page loads (sessionStorage in the app). */
export interface TryStore {
  read: () => string | null;
  write: (value: string) => void;
  remove: () => void;
}

/** What to do after a start that failed: load the page again for another exit, offer Retry, or stop. */
export type Recovery = "switch" | "offer" | "give-up";

export function createTries(store: TryStore, max = MAX_TRIES) {
  /** Automatic reloads already spent. */
  const spent = () => {
    try {
      const n = Number(store.read());
      return Number.isInteger(n) && n > 0 ? n : 0;
    } catch {
      return 0;
    }
  };
  return {
    /** Which try this page load is, starting at 1. */
    attempt: () => Math.min(spent() + 1, max),
    afterFailure(busy: boolean): Recovery {
      const n = spent();
      if (n >= max - 1) return "give-up";
      if (busy) return "offer";
      // No reload unless the count is surely kept: without it a dead mixnet would reload the page for ever.
      try {
        store.write(String(n + 1));
        return store.read() === String(n + 1) ? "switch" : "offer";
      } catch {
        return "offer";
      }
    },
    reset() {
      try {
        store.remove();
      } catch {
        /* nothing was kept */
      }
    },
  };
}

/**
 * The exit after start-up. `suspect` sends one small request to find out, `whenLost` rejects as soon as the exit is found
 * silent, and any answer brings it back. `fail` is for the library's own verdict, which is final.
 */
export function watchExit(o: { probe: () => Promise<unknown>; onChange?: (lost: boolean) => void }) {
  let lost = false;
  let final = false;
  let answers = 0;
  let checking: Promise<void> | undefined;
  let reject: (e: Error) => void = () => {};
  const arm = () => {
    const p = new Promise<never>((_, r) => (reject = r));
    p.catch(() => {});
    return p;
  };
  let signal = arm();
  const set = (next: boolean) => {
    if (next === lost) return;
    lost = next;
    if (next) reject(new Error("the mixnet exit stopped answering"));
    else signal = arm();
    o.onChange?.(next);
  };
  const answered = () => {
    answers += 1;
    if (!final) set(false);
  };
  return {
    isLost: () => lost,
    whenLost: () => signal,
    answered,
    suspect(): Promise<void> {
      if (final) return Promise.resolve();
      const before = answers;
      checking ??= o
        .probe()
        .then(answered, () => {
          if (answers === before) set(true);
        })
        .finally(() => {
          checking = undefined;
        });
      return checking;
    },
    fail() {
      final = true;
      set(true);
    },
  };
}

export type Exit = ReturnType<typeof watchExit>;

export type Start = { ok: true } | { ok: false; next: Recovery; error: Error };

/**
 * One page's attempt at a working exit: set the tunnel up, prove it forwards, and if it does not, say what to do. The caller
 * does the reload, so that nothing here touches the page.
 */
export async function startExit(o: {
  setup: () => Promise<unknown>;
  probe: () => Promise<unknown>;
  state?: () => Promise<TunnelState>;
  tries: ReturnType<typeof createTries>;
  /** Has the person started something a reload would throw away? Asked at the moment of failure. */
  busy: () => boolean;
  setupLimitMs?: number;
  probeLimitMs?: number;
  secondAfterMs?: number;
}): Promise<Start> {
  try {
    await within(o.setup(), o.setupLimitMs ?? SETUP_LIMIT_MS);
    await proveExit({ probe: o.probe, state: o.state, limitMs: o.probeLimitMs, secondAfterMs: o.secondAfterMs });
    o.tries.reset();
    return { ok: true };
  } catch (e) {
    return { ok: false, next: o.tries.afterFailure(o.busy()), error: e instanceof Error ? e : new Error(String(e)) };
  }
}

/** `p`, or an error after `ms`. For waits that have no limit of their own, such as setting the tunnel up. */
export function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return withTimeout(p, ms);
}
