"use client";

import { Clerk } from "./Clerk";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useWallet, useTbnb } from "@/lib/hooks";
import { EXPLORER, FAUCET_URL } from "@/lib/chain";
import { shortAddr } from "@/lib/format";
import { useQuietRoute } from "@/lib/route";

/** The wallet control in the top bar: an outline "Connect" button, or a short address with a small menu. */
export function NavWallet() {
  const { address, isConnected } = useAccount();
  const { connectors, connectAsync, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  useEffect(() => {
    if (!err) return;
    const t = window.setTimeout(() => setErr(null), 6000);
    return () => window.clearTimeout(t);
  }, [err]);

  if (isConnected && address) {
    const short = `${address.slice(0, 4)}…${address.slice(-4)}`;
    return (
      <div className="navdrop navwallet-box" ref={box}>
        <button type="button" className="navwallet" aria-expanded={open} aria-haspopup="menu" title={address} onClick={() => setOpen((o) => !o)}>
          <i aria-hidden="true" />
          {short}
          <span className="caret" aria-hidden="true" />
        </button>
        {open && (
          <div className="navmenu walletmenu" role="menu">
            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(address);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                } catch {
                  setErr("Could not copy.");
                }
              }}
            >
              <b>{copied ? "Copied" : "Copy address"}</b>
              <small className="mono">{shortAddr(address)}</small>
            </button>
            <a role="menuitem" href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">
              <b>View on BscScan</b>
              <small>Opens in a new tab</small>
            </a>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                disconnect();
              }}
            >
              <b>Disconnect</b>
              <small>Forget this wallet here</small>
            </button>
          </div>
        )}
      </div>
    );
  }
  const injected = connectors[0];
  return (
    <div className="navdrop navwallet-box">
      <button
        type="button"
        className="navconnect"
        disabled={isPending}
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
        {isPending ? "Connecting…" : "Connect"}
      </button>
      {err && (
        <span className="navwallet-err" role="alert">
          {err}
        </span>
      )}
    </div>
  );
}

export function WalletButton() {
  const { address, isConnected } = useAccount();
  const { connectors, connectAsync, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const [err, setErr] = useState<string | null>(null);

  if (isConnected && address) {
    return (
      <button className="btn ghost small" onClick={() => disconnect()} title="Disconnect" type="button">
        {shortAddr(address)}
      </button>
    );
  }
  const injected = connectors[0];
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
