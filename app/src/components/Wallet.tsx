"use client";

import { Clerk } from "./Clerk";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { useState, type ReactNode } from "react";
import { useWallet, useTbnb } from "@/lib/hooks";
import { FAUCET_URL } from "@/lib/chain";
import { shortAddr } from "@/lib/format";
import { useQuietRoute } from "@/lib/route";

export function WalletButton({ quiet = false }: { quiet?: boolean } = {}) {
  const { address, isConnected } = useAccount();
  const { connectors, connectAsync, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const [err, setErr] = useState<string | null>(null);

  if (isConnected && address) {
    return (
      <button className={quiet ? "navwallet" : "btn ghost small"} onClick={() => disconnect()} title="Disconnect" type="button">
        {shortAddr(address)}
      </button>
    );
  }
  const injected = connectors[0];
  if (quiet) return null;
  return (
    <span style={{ position: "relative" }}>
      <button
        className="btn small"
        disabled={isPending}
        type="button"
        onClick={async () => {
          setErr(null);
          if (!injected || typeof window === "undefined" || !("ethereum" in window)) {
            setErr("No wallet found. Install MetaMask or open this page in a wallet browser.");
            return;
          }
          try {
            await connectAsync({ connector: injected });
          } catch {
            setErr("Connection cancelled.");
          }
        }}
      >
        {isPending ? "Connecting…" : "Connect wallet"}
      </button>
      {err && (
        <span className="small" role="alert" style={{ position: "absolute", right: 0, top: 44, width: 230, background: "#fff", border: "1px solid var(--bad)", padding: 8, zIndex: 5 }}>
          {err}
        </span>
      )}
    </span>
  );
}

/** Wraps a page section: asks to connect, switch network, or top up gas before showing children. */
export function Gate({ children, needGas = true }: { children: ReactNode; needGas?: boolean }) {
  const w = useWallet();
  const route = useQuietRoute();
  const gas = useTbnb(w.address);
  if (!w.isConnected) {
    return (
      <div className="plain stack">
        <Clerk size={64} />
        <h3>Connect your wallet</h3>
        <p className="muted">You need a wallet to continue. Nothing is shared until you approve it.</p>
        <WalletButton />
      </div>
    );
  }
  if (w.wrongNetwork) {
    return (
      <div className="callout warn stack">
        <p>
          <b>Wrong network.</b> QuietTill runs on BNB Smart Chain testnet.
        </p>
        <button className="btn" disabled={w.switching} onClick={() => w.switchToBsc().catch(() => {})} type="button">
          {w.switching ? "Switching…" : "Switch to BNB testnet"}
        </button>
      </div>
    );
  }
  return (
    <>
      {route.on && (
        <p className="small muted" style={{ marginTop: 0 }}>
          Quiet Route is on: reading and unlocking go through the mixnet. <b>Your wallet sends this transaction itself</b>, over its own connection.
        </p>
      )}
      {needGas && gas.low && !gas.loading && (
        <div className="callout warn" style={{ marginBottom: 16 }}>
          <p>
            <b>You are almost out of testnet BNB.</b> Transactions need a tiny amount for fees. It is free:{" "}
            <a href={FAUCET_URL} target="_blank" rel="noreferrer">
              get test BNB from the official faucet
            </a>
            .
          </p>
        </div>
      )}
      {children}
    </>
  );
}
