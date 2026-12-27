"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { useWalletState } from "@/lib/walletlite";
import { A } from "@/lib/till";
import { publishWarm } from "@/lib/warm";

type State = "warming" | "ready" | "failed";

/**
 * Runs `fn` once the page has finished loading and settled: at the first sign of the visitor (a tap, a key, a scroll) or after
 * a few quiet seconds, whichever comes first. The engine start is heavy, so it must not compete with the first paint and the
 * page's own scripts, and a page nobody has touched yet does not need it at once. Returns a cleanup.
 */
function whenSettled(fn: () => void, quietMs = 5000) {
  let done = false;
  let timer = 0;
  const events = ["pointerdown", "keydown", "touchstart", "wheel", "scroll"] as const;
  const go = () => {
    if (done) return;
    done = true;
    cleanup();
    fn();
  };
  const cleanup = () => {
    window.clearTimeout(timer);
    window.removeEventListener("load", onLoad);
    events.forEach((e) => window.removeEventListener(e, go));
  };
  const onLoad = () => {
    timer = window.setTimeout(go, quietMs);
  };
  events.forEach((e) => window.addEventListener(e, go, { passive: true, once: true }));
  if (document.readyState === "complete") onLoad();
  else window.addEventListener("load", onLoad, { once: true });
  return cleanup;
}

// One warm-up per page load, shared by every component that mounts.
let started: Promise<number> | undefined;

/**
 * Loads the encryption engine and the network's public keys in the background as soon as any page opens, by encrypting a
 * throwaway zero. The first real encryption then no longer waits for the engine to start. Nothing here is ever sent on chain.
 */
export function Warmup() {
  const sdk = useZamaSDK();
  const { address } = useWalletState();
  // Pages that never encrypt (home, docs, privacy, tour) skip the 7 MB engine and key download until a page needs it.
  const wants = /^\/(pay|merchant|lender|proofs|verify|try)/.test(usePathname());
  const [state, setState] = useState<State>("warming");
  const [ms, setMs] = useState<number>();

  useEffect(() => {
    publishWarm(wants ? state : "idle");
  }, [wants, state]);
  useEffect(() => () => publishWarm("idle"), []);

  useEffect(() => {
    if (!wants) return;
    let alive = true;
    const stop = whenSettled(() => {
      started ??= (async () => {
        const t0 = performance.now();
        await sdk.encrypt({ values: [{ value: 0n, type: "euint64" }], contractAddress: A.router, userAddress: "0x000000000000000000000000000000000000dEaD" });
        return Math.round(performance.now() - t0);
      })();
      started
        .then((d) => alive && (setMs(d), setState("ready")))
        .catch(() => {
          started = undefined;
          if (alive) setState("failed");
        });
    });
    return () => {
      alive = false;
      stop();
    };
  }, [sdk, wants]);

  // Once a wallet is connected, also prepare the decryption key pair.
  useEffect(() => {
    if (!address || !wants) return;
    return whenSettled(() => void sdk.permits.warmTransportKeyPair().catch(() => {}), 6000);
  }, [address, sdk, wants]);

  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (state !== "ready") return;
    const t = window.setTimeout(() => setHidden(true), 2500);
    return () => window.clearTimeout(t);
  }, [state]);

  if (!wants || hidden || state === "failed") return null;
  return (
    <div className={`warm ${state}`} role="status" aria-live="polite" data-state={state} data-ms={ms}>
      <span className="dot-live" />
      {state === "warming" ? "Preparing encryption…" : "Encryption ready"}
    </div>
  );
}
