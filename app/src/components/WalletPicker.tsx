"use client";

import { useEffect, useRef } from "react";
import { closeChooser, connectWallet, useWalletState } from "@/lib/walletlite";

/** With more than one wallet in the browser, the person says which one to use. Mounted once, opened by any Connect button. */
export function WalletPicker() {
  const { choosing, wallets, lastUsed } = useWalletState();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!choosing) return;
    first.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && closeChooser();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [choosing]);
  if (!choosing) return null;
  const list = [...wallets].sort((a, b) => Number(b.id === lastUsed) - Number(a.id === lastUsed));
  return (
    <>
      <div className="scrim" onClick={closeChooser} />
      <div className="walletpick" role="dialog" aria-modal="true" aria-label="Choose a wallet">
        <h2>Which wallet?</h2>
        <p className="muted">You have more than one. We remember your choice and use only that one, to read your account and to sign.</p>
        <div className="stack">
          {list.map((w, i) => (
            <button key={w.id} ref={i === 0 ? first : undefined} type="button" className="walletrow" onClick={() => void connectWallet(w.id)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- an icon the wallet itself hands over as a data URL */}
              {w.icon ? <img src={w.icon} alt="" width={32} height={32} /> : <span className="noicon" aria-hidden="true" />}
              <b>{w.name}</b>
              {w.id === lastUsed && <small>Used last time</small>}
            </button>
          ))}
        </div>
        <button className="btn ghost small" type="button" onClick={closeChooser}>
          Cancel
        </button>
      </div>
    </>
  );
}
