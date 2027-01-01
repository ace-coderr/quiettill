"use client";

import { useEffect, useRef, useState } from "react";
import { Clerk } from "./Clerk";
import { LOCK_FAILED, retryQuietRoute, setQuietRoute, useQuietRoute } from "@/lib/route";

/** One sentence on what a failed route means for the person, shared with the notice on narrow screens. */
export function routeAdvice(r: { error: string | null; lost: boolean; gaveUp: boolean; tries: number }) {
  if (r.lost) return "Nothing is sent directly. A request already on its way may not have arrived. Switching reloads the page and picks another exit.";
  if (r.error === LOCK_FAILED) return "Nothing was sent. Reading the chain and unlocking numbers are paused while Quiet Route is on.";
  if (r.gaveUp) return `${r.tries} exits were tried. Reading the chain and unlocking numbers are paused while Quiet Route is on.`;
  return "The page was not reloaded, so nothing you started is lost. Retry reloads it and picks another exit.";
}

export function routeHeadline(r: { error: string | null; lost: boolean; gaveUp: boolean }) {
  if (r.error === LOCK_FAILED) return LOCK_FAILED;
  if (r.lost) return "The mixnet exit stopped answering.";
  return r.gaveUp ? "The mixnet is not responding. Nothing was sent." : "The mixnet exit did not answer. Nothing was sent.";
}

const LABEL = { off: "Off", connecting: "Connecting…", routed: "Routed", failed: "Not connected" } as const;

/** The Quiet Route switch for the navbar: a toggle, a status chip, the median latency and a plain explainer. */
export function QuietRoute() {
  const r = useQuietRoute();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // `useQuietRoute` is a server-safe snapshot; show nothing until the saved choice has been read.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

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
    if (r.status === "failed") setOpen(true);
  }, [r.status]);

  if (!ready) return <span className="qroute qroute-ph" aria-hidden="true" />;
  const hosts = Object.entries(r.hosts);
  const routed = hosts.reduce((n, [, h]) => n + h.routed, 0);
  const direct = hosts.reduce((n, [, h]) => n + h.direct, 0);
  return (
    <div className="qroute" ref={box}>
      <button type="button" className={`qroute-chip ${r.status}`} aria-expanded={open} aria-controls="qr-panel" onClick={() => setOpen((o) => !o)} data-status={r.status} title="Quiet Route">
        <Clerk size={30} crop="head" mood={r.status === "failed" ? "sad" : r.status === "routed" ? "happy" : "idle"} />
        <i aria-hidden="true" />
        <span className="qlong">Quiet Route</span>
        <span className="qshort">Route</span>
        {r.status === "connecting" && r.attempt > 1 ? (
          <b className="qtry" role="status">
            Finding a working
            <br />
            exit, try {r.attempt} of {r.tries}
          </b>
        ) : (
          <b>{r.lost ? "Exit silent" : LABEL[r.status]}</b>
        )}
        {r.status === "routed" && r.latencyMs !== undefined && <small>{(r.latencyMs / 1000).toFixed(1)}s</small>}
      </button>
      {open && (
        <div className="qroute-panel" id="qr-panel" role="dialog" aria-label="Quiet Route">
          {r.status === "failed" ? (
            <div className="stack">
              <p>
                <b>{routeHeadline(r)}</b>
              </p>
              <p className="small">{routeAdvice(r)}</p>
              {r.error && r.error !== LOCK_FAILED && !r.lost && (
                <details className="qroute-details">
                  <summary>Details</summary>
                  <p>{r.error}</p>
                </details>
              )}
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <button className="btn small seal" type="button" onClick={retryQuietRoute}>
                  {r.lost ? "Switch exit" : "Retry"}
                </button>
                <button className="btn small ghost" type="button" onClick={() => setQuietRoute(false)}>
                  Turn it off and continue directly
                </button>
              </div>
              <p className="small muted">Going direct shows your network address to the RPC provider and the encryption service, next to your wallet address.</p>
            </div>
          ) : (
            <div className="stack">
              <label className="qroute-switch">
                <input type="checkbox" checked={r.on} onChange={(e) => setQuietRoute(e.target.checked)} />
                <span>Send my network traffic through the Nym mixnet</span>
              </label>
              <p className="small">
                Normally the servers that answer this page&apos;s requests see your internet address next to your wallet address. With Quiet Route on, reading the chain, loading history and unlocking numbers travel through the Nym mixnet, so they see a mixnet exit instead of you. It is slower: expect a few seconds per request, and about ten seconds to connect the first time.
              </p>
              <p className="small">
                <b>Your wallet sends this transaction itself.</b> When you confirm in your wallet, the wallet uses its own connection, which Quiet Route cannot change. Choose a private RPC in your wallet if that matters to you.
              </p>
              {r.on && (
                <p className="small muted">
                  {r.status === "connecting" ? (r.attempt > 1 ? `Finding a working exit, try ${r.attempt} of ${r.tries}. Nothing is sent until one answers.` : "Connecting to the mixnet…") : `Connected${r.setupMs ? ` in ${(r.setupMs / 1000).toFixed(1)}s` : ""}.`} Requests so far: {routed} through the mixnet, {direct} direct (the page&apos;s own files).
                </p>
              )}
              <p className="small muted">Changing this reloads the page. Your choice is remembered in this browser.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
