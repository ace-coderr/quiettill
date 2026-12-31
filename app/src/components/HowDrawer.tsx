"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";

const Ctx = createContext<{ open: () => void }>({ open: () => {} });
export const useHow = () => useContext(Ctx);

export function HowDrawerProvider({ children }: { children: ReactNode }) {
  const [show, setShow] = useState(false);
  const open = useCallback(() => setShow(true), []);
  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setShow(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);
  return (
    <Ctx.Provider value={{ open }}>
      {children}
      {show && (
        <>
          <div className="scrim" onClick={() => setShow(false)} />
          <aside className="drawer" role="dialog" aria-modal="true" aria-label="How this works">
            <div className="spread">
              <span className="eyebrow">How this works</span>
              <button className="btn ghost small" onClick={() => setShow(false)} type="button">
                Close
              </button>
            </div>
            <h2 style={{ marginTop: 12 }}>A till that keeps its numbers to itself</h2>
            <p>
              Every amount here is locked before it leaves your device. The blockchain stores the locked version, shown as a dark strip like this one:{" "}
              <span className="cipher">
                <span className="h">0x4f1c…a09e</span>
              </span>
            </p>
            <ol>
              <li>
                <b>Paying.</b> A customer pays an invoice with locked dollars. The payment shows no figure on the chain, and nothing says what the invoice was for.
              </li>
              <li>
                <b>Your books.</b> Only you can unlock your totals. Your wallet signs once, and the numbers appear on your screen only.
              </li>
              <li>
                <b>Borrowing.</b> A lender sets the terms in the open. The lender can see that you are on schedule or behind, and nothing else about your sales.
              </li>
              <li>
                <b>Repaying.</b> A fixed share of each sale goes to repay the advance automatically, so there is nothing to chase.
              </li>
            </ol>
            <p>Locking dollars is public, so we lock round amounts. Locking well before you pay hides more.</p>
            <p className="muted small">If you are not allowed to unlock a value, it stays a dark strip. That is the point.</p>
            <Link href="/trust" className="btn small" onClick={() => setShow(false)}>
              Read the full privacy breakdown
            </Link>
          </aside>
        </>
      )}
    </Ctx.Provider>
  );
}
