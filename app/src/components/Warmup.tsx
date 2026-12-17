"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { A } from "@/lib/till";

type State = "warming" | "ready" | "failed";

// One warm-up per page load, shared by every component that mounts.
let started: Promise<number> | undefined;

/**
 * Loads the encryption engine and the network's public keys in the background as soon as any page opens, by encrypting a
 * throwaway zero. The first real encryption then no longer waits for the engine to start. Nothing here is ever sent on chain.
 */
export function Warmup() {
  const sdk = useZamaSDK();
  const { address } = useAccount();
  const [state, setState] = useState<State>("warming");
  const [ms, setMs] = useState<number>();

  useEffect(() => {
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
  }, [sdk]);

  // Once a wallet is connected, also prepare the decryption key pair.
  useEffect(() => {
    if (address) sdk.permits.warmTransportKeyPair().catch(() => {});
  }, [address, sdk]);

  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (state !== "ready") return;
    const t = window.setTimeout(() => setHidden(true), 2500);
    return () => window.clearTimeout(t);
  }, [state]);

  if (hidden || state === "failed") return null;
  return (
    <div className={`warm ${state}`} role="status" aria-live="polite" data-state={state} data-ms={ms}>
      <span className="dot-live" />
      {state === "warming" ? "Preparing encryption…" : "Encryption ready"}
    </div>
  );
}
