"use client";

import { useEffect, useRef, useState } from "react";
import { EXPLORER } from "@/lib/consts";
import { NoWalletError, connectLite, disconnectLite, useLiteWallet, verifyRemembered } from "@/lib/walletlite";

const short = (a: string, n = 4) => `${a.slice(0, n)}…${a.slice(-4)}`;

/**
 * The wallet control in the page shell: an outline "Connect" button, or a short address with a small menu (copy, BscScan,
 * disconnect). It carries no wallet library: it talks to the browser wallet directly and remembers the account, so it works on
 * every page without loading the wallet stack. `menu` is the larger form used inside the phone menu.
 */
export function NavWallet({ menu = false }: { menu?: boolean }) {
  const { address, connecting } = useLiteWallet();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void verifyRemembered();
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
  useEffect(() => {
    if (!err) return;
    const t = window.setTimeout(() => setErr(null), 6000);
    return () => window.clearTimeout(t);
  }, [err]);

  if (address) {
    if (menu) {
      return (
        <button className="btn ghost small" style={{ textTransform: "none" }} onClick={() => disconnectLite()} title="Disconnect" type="button">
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
                  setErr("Could not copy.");
                }
              }}
            >
              <b>{copied ? "Copied" : "Copy address"}</b>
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
                disconnectLite();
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
  return (
    <div className={menu ? undefined : "navdrop navwallet-box"} style={menu ? { position: "relative" } : undefined}>
      <button
        type="button"
        className={menu ? "btn small" : "navconnect"}
        disabled={connecting}
        onClick={async () => {
          setErr(null);
          try {
            await connectLite();
          } catch (e) {
            setErr(e instanceof NoWalletError ? e.message : "Connection cancelled.");
          }
        }}
      >
        {connecting ? "Connecting…" : menu ? "Connect wallet" : "Connect"}
      </button>
      {err && (
        <span className="navwallet-err" role="alert">
          {err}
        </span>
      )}
    </div>
  );
}
