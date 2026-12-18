"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Address, Hex } from "viem";
import { useReveal, type Clear } from "@/lib/reveal";
import { useEntitled, useWallet } from "@/lib/hooks";
import { ZERO_HANDLE, fmtUnits, shortHandle } from "@/lib/format";

export type SecretKind = "usdc" | "bool" | "count";

export function formatClear(v: Clear, kind: SecretKind, labels?: [string, string]): string {
  if (kind === "bool") {
    const b = typeof v === "boolean" ? v : BigInt(v as bigint) !== 0n;
    return b ? (labels?.[0] ?? "Yes") : (labels?.[1] ?? "No");
  }
  if (kind === "count") return BigInt(v as bigint).toString();
  return `${fmtUnits(BigInt(v as bigint))} cUSDC`;
}

const GLYPHS = "0123456789abcdef#%&";

/** Prints `text` out of scrambled characters, left to right. Instant when the user prefers reduced motion. */
export function PrintOut({ text }: { text: string }) {
  const [shown, setShown] = useState(text);
  const done = useRef(false);
  useEffect(() => {
    if (done.current) {
      setShown(text);
      return;
    }
    done.current = true;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(text);
      return;
    }
    const start = performance.now();
    const dur = 450;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const fixed = Math.floor(p * text.length);
      let s = "";
      for (let i = 0; i < text.length; i++) {
        const c = text[i]!;
        s += i < fixed || c === " " || c === "," || c === "." ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
      }
      setShown(p >= 1 ? text : s);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return <>{shown}</>;
}

/** A short burst of vermilion and cyan chips when a solid block lands. Purely decorative, hidden for reduced motion. */
export function Sparks({ n = 12 }: { n?: number }) {
  return (
    <span className="sparks" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + (i % 2) * 0.3;
        const d = 26 + (i % 3) * 12;
        return <i key={i} style={{ ["--x" as string]: `${Math.round(Math.cos(a) * d)}px`, ["--y" as string]: `${Math.round(Math.sin(a) * d * 0.8)}px`, ["--r" as string]: `${i * 40}deg` } as React.CSSProperties} />;
      })}
    </span>
  );
}

const Lock = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
    <path d="M4 7V5a4 4 0 118 0v2h1v8H3V7h1zm2 0h4V5a2 2 0 10-4 0v2z" />
  </svg>
);

/** The raw ciphertext strip: a shortened, real handle. */
export function Cipher({ handle, working }: { handle?: string; working?: boolean }) {
  const empty = !handle || handle === ZERO_HANDLE;
  return (
    <span className={`cipher${working ? " working" : ""}${empty ? " empty" : ""}`} title={empty ? "Nothing stored yet" : handle}>
      <Lock />
      <span className="h">{empty ? "nothing stored yet" : shortHandle(handle!)}</span>
    </span>
  );
}

interface Props {
  handle?: Hex | string;
  /** The contract that computed the value (the one that holds the permission). */
  contract: Address;
  kind?: SecretKind;
  labels?: [string, string];
  /** Who is allowed to unlock it, in plain words. Shown to everyone else. */
  who: string;
  big?: boolean;
  align?: "left" | "right";
  /** Extra line under the value. */
  note?: ReactNode;
}

/**
 * Every encrypted value in the app goes through this component. Everyone sees the real handle as a redacted strip.
 * Only a wallet the contract has allowed can unlock it; that wallet's browser decrypts it and the strip prints out into the number.
 */
export function Secret({ handle, contract, kind = "usdc", labels, who, big, align = "right", note }: Props) {
  const w = useWallet();
  const h = handle as Hex | undefined;
  const { values, busy, reveal } = useReveal();
  const ent = useEntitled(h, contract, w.address);
  const empty = !h || h === ZERO_HANDLE;
  const value = h ? values[h] : undefined;
  const working = !!h && busy.has(h);

  if (!empty && value !== undefined) {
    return (
      <span className={`secret${align === "left" ? " left" : ""}`}>
        <span className="slamwrap">
          <span className={`figure${big ? " big" : ""}`} aria-live="polite">
            <PrintOut text={formatClear(value, kind, labels)} />
          </span>
          <Sparks />
        </span>
        {note}
      </span>
    );
  }

  return (
    <span className={`secret${align === "left" ? " left" : ""}`}>
      <Cipher handle={h} working={working} />
      {!empty && (
        <span className="actions">
          {ent.entitled ? (
            <button className="btn small ghost" type="button" disabled={working} onClick={() => reveal([{ handle: h!, contract }])}>
              {working ? "Unlocking…" : "Unlock"}
            </button>
          ) : (
            <span className="why">{w.isConnected && ent.loading ? "Checking access…" : `Hidden from you. Only ${who} can unlock this.`}</span>
          )}
        </span>
      )}
      {empty && <span className="why">Nothing recorded yet.</span>}
      {note}
    </span>
  );
}
