/**
 * Quiet Route, the part that decides. No browser or Nym code in here: everything it touches is passed in, so the same
 * rules run in the app, in the tests and in the report script.
 *
 * The rule that matters: when Quiet Route is ON a request goes through the mixnet or it does not go. There is no
 * fallback to a direct request. A failure is reported to the caller and the person decides what to do.
 */

export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export type RouteStatus = "off" | "connecting" | "routed" | "failed";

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

export function createRouter(o: RouterOptions) {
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
    const t0 = now();
    let last: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        // A routed request is bounded in time: an aborted mixFetch does not cancel inside the tunnel, so the bound only stops waiting.
        const res = await withTimeout(mix(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(timeoutMs) }), timeoutMs);
        bump(ledger, host, "routed");
        ledger.latencies.push(now() - t0);
        if (ledger.latencies.length > 50) ledger.latencies.shift();
        o.onChange?.();
        return res;
      } catch (e) {
        last = e;
        if (init?.signal?.aborted) break;
      }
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
