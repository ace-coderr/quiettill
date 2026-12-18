"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useAccount } from "wagmi";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { A } from "@/lib/till";

type State = "warming" | "ready" | "failed";

// The state is also shared, so a phone can show it as a line under the page header (see WarmLine) instead of a floating toast.
let shared: State | "idle" = "idle";
const subs = new Set<() => void>();
const publish = (s: State | "idle") => {
  shared = s;
  subs.forEach((f) => f());
};

/** A thin status line for phones, placed under a page header. It shows only while the engine is warming, and CSS shows it under 640px only. */
export function WarmLine() {
  const st = useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => shared,
    () => "idle" as const,
  );
  if (st !== "warming") return null;
  return (
    <p className="warmline" role="status">
      <span className="dot-live" />
      Preparing encryption…
    </p>
  );
}

// One warm-up per page load, shared by every component that mounts.
let started: Promise<number> | undefined;

/**
 * Loads the encryption engine and the network's public keys in the background as soon as any page opens, by encrypting a
 * throwaway zero. The first real encryption then no longer waits for the engine to start. Nothing here is ever sent on chain.
 */
export function Warmup() {
  const sdk = useZamaSDK();
  const { address } = useAccount();
  // Pages that never encrypt (home, docs, privacy, tour) skip the 7 MB engine and key download until a page needs it.
  const wants = /^\/(pay|merchant|lender|proofs|verify|try)/.test(usePathname());
  const [state, setState] = useState<State>("warming");
  const [ms, setMs] = useState<number>();

  useEffect(() => {
    publish(wants ? state : "idle");
  }, [wants, state]);
  useEffect(() => () => publish("idle"), []);

  useEffect(() => {
    if (!wants) return;
    let alive = true;
    const t = window.setTimeout(() => {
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
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [sdk, wants]);

  // Once a wallet is connected, also prepare the decryption key pair.
  useEffect(() => {
    if (address && wants) sdk.permits.warmTransportKeyPair().catch(() => {});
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
