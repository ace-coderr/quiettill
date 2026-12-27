"use client";

import { useEffect, useRef, useState } from "react";
import type { Clear } from "@/lib/reveal";
import { ZERO_HANDLE, fmtUnits, shortHandle } from "@/lib/format";

export type SecretKind = "usdc" | "bool" | "count";

export const asBool = (v: Clear) => (typeof v === "boolean" ? v : BigInt(v as bigint) !== 0n);

export function formatClear(v: Clear, kind: SecretKind, labels?: [string, string]): string {
  if (kind === "bool") {
    return asBool(v) ? (labels?.[0] ?? "Yes") : (labels?.[1] ?? "No");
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

export const Lock = () => (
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
