"use client";

import type { ReactNode } from "react";
import { STATUS_LABEL, type StatusName } from "@/lib/format";
import { Display } from "./Display";
import { Clerk } from "./Clerk";
import { WarmLine } from "./WarmLine";

/** The one-line "what is this page for" under every page title. */
export function PageFor({ children }: { children: ReactNode }) {
  return (
    <p className="pagefor">
      <b>What this page is for</b>
      <span>{children}</span>
    </p>
  );
}

/** The black page header: block-glyph title, the existing lede and the one-line "what this page is for". */
export function PageHead({ eyebrow, title, lede, children }: { eyebrow: string; title: string; lede?: ReactNode; children?: ReactNode }) {
  return (
    <header className="pagehead">
      <div className="inner">
        <span className="eyebrow">{eyebrow}</span>
        <Display as="h1" text={title} size="m" fx="wipe" tone="paper" />
        {lede && <p className="lede">{lede}</p>}
        {children && <PageFor>{children}</PageFor>}
        <WarmLine />
      </div>
    </header>
  );
}

export function Pill({ tone, children, pulse }: { tone: "ok" | "warn" | "bad" | "seal" | "idle"; children: ReactNode; pulse?: boolean }) {
  return (
    <span className={`pill ${tone}${pulse ? " pulse" : ""}`}>
      <i />
      {children}
    </span>
  );
}

export function StatusPill({ status }: { status: StatusName }) {
  const tone = status === "OnSchedule" ? "ok" : status === "Behind" ? "warn" : status === "Default" ? "bad" : status === "Repaid" ? "seal" : "idle";
  return (
    <Pill tone={tone} pulse={status === "OnSchedule" || status === "Behind"}>
      {STATUS_LABEL[status]}
    </Pill>
  );
}

export function KV({ k, hint, children, i = 0 }: { k: ReactNode; hint?: ReactNode; children: ReactNode; i?: number }) {
  return (
    <div className="kv line" style={{ ["--i" as string]: i }}>
      <div className="k">
        {k}
        {hint && <small>{hint}</small>}
      </div>
      <div className="v">{children}</div>
    </div>
  );
}

export function Receipt({ title, tag, children, className = "" }: { title: string; tag?: string; children: ReactNode; className?: string }) {
  return (
    <div className={`receipt-wrap ${className}`} data-reveal>
      <section className="receipt">
        <div className="head">
          <span>{title}</span>
          {tag && <span>{tag}</span>}
        </div>
        {children}
      </section>
    </div>
  );
}

export function Steps({ items }: { items: { title: string; detail?: string; state: "todo" | "now" | "done" | "fail" }[] }) {
  return (
    <ol className="steps">
      {items.map((s, i) => (
        <li key={s.title} className={s.state}>
          <span className="n">{s.state === "done" ? "✓" : s.state === "fail" ? "!" : i + 1}</span>
          <span>
            <span className="t">{s.title}</span>
            {s.detail && <span className="d" style={{ display: "block" }}>{s.detail}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="clerkbox">
      <Clerk size={96} mood="work" />
      <div className="bar" style={{ width: "min(260px,80%)" }} />
      <p className="muted small">{label}</p>
    </div>
  );
}

export function ErrorNote({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <div className="callout bad" role="alert">
      <p>{text}</p>
    </div>
  );
}

/** The parts of a query these need, so any hook that reads the chain fits. */
export interface ChainRead<T = unknown> {
  data?: T;
  isError: boolean;
  isFetching?: boolean;
  refetch: () => unknown;
}

/** A read that failed says so and offers another try. It is never shown as a zero, an empty list or a missing thing. */
export function ChainError({ q }: { q: ChainRead | ChainRead[] }) {
  const all = Array.isArray(q) ? q : [q];
  const busy = all.some((x) => x.isFetching);
  return (
    <span className="unread" role="alert">
      Couldn&apos;t read the chain.{" "}
      <button className="link" type="button" disabled={busy} onClick={() => all.forEach((x) => (x.isError || x.data === undefined) && void x.refetch())}>
        {busy ? "Trying…" : "Try again"}
      </button>
    </span>
  );
}

/** The same, for a whole section that has nothing to show without the read. */
export function ChainErrorBox({ q }: { q: ChainRead | ChainRead[] }) {
  return (
    <div className="callout bad">
      <p>
        <ChainError q={q} />
      </p>
    </div>
  );
}

/** One value from the chain: loading, the value, or "couldn't read". */
export function ChainValue<T>({ q, children }: { q: ChainRead<T>; children: (v: T) => ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  return q.isError ? <ChainError q={q} /> : <span role="status">reading…</span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="plain">
      <div className="clerkbox">
        <Clerk size={104} look />
        <h3>{title}</h3>
        <div className="muted">{children}</div>
      </div>
    </div>
  );
}

export function copy(text: string) {
  return navigator.clipboard?.writeText(text);
}
