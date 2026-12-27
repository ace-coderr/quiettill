/**
 * The Quiet Route lock: a page policy under which the browser itself refuses every direct connection except the page's own files,
 * the mixnet's topology service and its gateways (wss). A request that goes around the route fails instead of leaking.
 *
 * The page puts the lock on itself, from the saved choice, as the first thing it runs. It is deliberately not a response header:
 * browsers keep the headers of a stored page and reuse them when the server answers "not modified", so a header that depends on the
 * choice outlives the choice. With the same page and the same headers for everyone, no stored copy can carry the wrong policy.
 */
export const PREF_KEY = "qt:route";

// Workers only from blob: URLs, because those inherit this policy. A worker loaded from a file would bring its own, empty one.
export const LOCK_POLICY = "connect-src 'self' data: blob: wss: https://validator.nymtech.net; worker-src blob:";

/** Runs inline at the top of <head>, before any other script. `applyLock` below is the same step for code that runs later. */
export const LOCK_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(PREF_KEY)})==="1"){var m=document.createElement("meta");m.httpEquiv="Content-Security-Policy";m.content=${JSON.stringify(LOCK_POLICY)};document.head.appendChild(m);window.__qtLock=1}}catch(e){}`;

type LockWindow = Window & { __qtLock?: number };

/** Puts the lock on this page now. It cannot be taken off again: only a new page load without it is unlocked. */
export function applyLock() {
  const w = window as LockWindow;
  if (w.__qtLock) return;
  const m = document.createElement("meta");
  m.httpEquiv = "Content-Security-Policy";
  m.content = LOCK_POLICY;
  document.head.appendChild(m);
  w.__qtLock = 1;
}

/**
 * Asks the browser whether the lock really holds, without touching the network: a worker from a data: URL is refused under the
 * lock and starts without it. Anything but a clear refusal counts as "no lock".
 */
export function lockHolds(timeoutMs = 10_000): Promise<boolean> {
  return new Promise((resolve) => {
    let worker: Worker | undefined;
    const done = (held: boolean) => {
      document.removeEventListener("securitypolicyviolation", refused);
      clearTimeout(timer);
      worker?.terminate();
      resolve(held);
    };
    const refused = (e: SecurityPolicyViolationEvent) => e.effectiveDirective === "worker-src" && done(true);
    const timer = setTimeout(() => done(false), timeoutMs);
    document.addEventListener("securitypolicyviolation", refused);
    try {
      worker = new Worker("data:text/javascript,postMessage(1)");
      worker.onmessage = () => done(false);
    } catch {
      /* some browsers throw as well as report; the report decides */
    }
  });
}

const FIX_KEY = "qt:lockfix";
const FIX_PARAM = "_fresh";
const FIX_AGAIN_MS = 5 * 60_000;

/** Takes our own marker back out of the address after a fresh load. */
export function tidyAddress() {
  const u = new URL(window.location.href);
  if (!u.searchParams.has(FIX_PARAM)) return;
  u.searchParams.delete(FIX_PARAM);
  window.history.replaceState(window.history.state, "", u);
}

/**
 * Quiet Route is off, yet the browser refused a chain read: this page is an old stored copy that still carries the lock. Replace the
 * stored copy and load the page once from an address no cache has seen. If that was already tried, `stuck` tells the person.
 */
export function recoverFromStaleLock(hosts: string[], isOff: () => boolean, stuck: () => void) {
  let handled = false;
  document.addEventListener("securitypolicyviolation", (e) => {
    if (handled || !isOff() || e.effectiveDirective !== "connect-src") return;
    let host = "";
    try {
      host = new URL(e.blockedURI).host;
    } catch {
      return;
    }
    if (!hosts.includes(host)) return;
    handled = true;
    let last = Infinity; // storage that cannot remember the attempt could loop, so then only the message is shown
    try {
      last = Number(window.sessionStorage.getItem(FIX_KEY) ?? 0);
      window.sessionStorage.setItem(FIX_KEY, String(Date.now()));
      if (!window.sessionStorage.getItem(FIX_KEY)) last = Infinity;
    } catch {
      last = Infinity;
    }
    if (Date.now() - last < FIX_AGAIN_MS || last === Infinity) return stuck();
    const fresh = new URL(window.location.href);
    fresh.searchParams.set(FIX_PARAM, Date.now().toString(36));
    const go = () => window.location.replace(fresh);
    fetch(window.location.pathname + window.location.search, { cache: "reload" }).then(go, go);
  });
}
