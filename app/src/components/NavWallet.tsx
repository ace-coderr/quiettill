"use client";

import { useEffect, useRef, useState } from "react";
import { EXPLORER } from "@/lib/consts";
import { connectWallet, disconnectWallet, startWallet, useWalletState } from "@/lib/walletlite";

const short = (a: string, n = 4) => `${a.slice(0, n)}…${a.slice(-4)}`;

/** The Connect button on a page: same state and same words as the navbar, with the message written under it. */
export function ConnectButton() {
  const w = useWalletState();
  useEffect(() => void startWallet(), []);
  if (w.status === "restoring") return <p className="walletnote" role="status">Restoring your wallet…</p>;
  if (w.status === "connected") return null;
  return (
    <div className="connectbox">
      <button className="btn small" type="button" onClick={() => void connectWallet()}>
        {w.status === "connecting" ? "Waiting for your wallet…" : "Connect wallet"}
      </button>
      {w.message && (
        <p className="walletnote" role="alert">
          {w.message}
        </p>
      )}
    </div>
  );
}

/**
 * The wallet control in the page shell: an outline "Connect" button, or a short address with a small menu (copy, BscScan,
 * disconnect). It carries no wallet library, so it works on every page without loading the wallet stack. `menu` is the larger
 * form used inside the phone menu.
 */
export function NavWallet({ menu = false }: { menu?: boolean }) {
  const { address, status, message, wallet } = useWalletState();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void startWallet();
  }, []);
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
  if (address) {
    if (menu) {
      return (
        <button className="btn ghost small" style={{ textTransform: "none" }} onClick={() => disconnectWallet()} title="Disconnect" type="button">
          {short(address, 6)}
        </button>
      );
    }
    return (
      <div className="navdrop navwallet-box" ref={box}>
        <button type="button" className="navwallet" aria-expanded={open} aria-haspopup="menu" title={address} onClick={() => setOpen((o) => !o)}>
          <i aria-hidden="true" />
          {short(address)}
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
                  setCopyFailed(true);
                }
              }}
            >
              <b>{copied ? "Copied" : copyFailed ? "Could not copy" : "Copy address"}</b>
              <small className="mono">{short(address, 6)}</small>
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
                disconnectWallet();
              }}
            >
              <b>Disconnect</b>
              <small>Forget {wallet?.name ?? "this wallet"} here</small>
            </button>
          </div>
        )}
      </div>
    );
  }
  if (menu) return <ConnectButton />;
  return (
    <div className="navdrop navwallet-box">
      <button
        type="button"
        className="navconnect"
        disabled={status === "restoring"}
        onClick={() => {
          setDismissed(null);
          void connectWallet();
        }}
      >
        {status === "restoring" ? "Restoring your wallet…" : status === "connecting" ? "Waiting…" : "Connect"}
      </button>
      {message && message !== dismissed && (
        <span className="navwallet-err" role="alert">
          {message}
          <button type="button" className="link" onClick={() => setDismissed(message)}>
            Close
          </button>
        </span>
      )}
    </div>
  );
}
