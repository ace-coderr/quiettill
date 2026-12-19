"use client";

import Link from "next/link";
import { Display } from "@/components/Display";
import { Clerk } from "@/components/Clerk";
import { Cipher } from "@/components/cipher";
import { shortHandle } from "@/lib/format";
import { ACL_ROWS } from "@/lib/trust-data";

const HANDLES = { invoice: "0x251534f4b67d377c449cb0ce5c22637bbcff2daa070000000000000000610500", books: "0x556c06a35bd69896d7d0213fb60fc70105f0eb55d5ff00000000000000610500", debt: "0x0015ef91f8220949411ab7d332975d987864499241ff00000000000000610500", approved: "0xbcd426a6025c36d0a0f7d5263957cf993197cd3445ff00000000000000610500" } as const;

/** The four steps, each with a dashed block on a real handle that turns solid as it scrolls in. */
export function Steps4() {
  // Real locked values from the demo bakery's till (the same ones the tour walks through), so the first paint needs no chain read.
  const step = (h: string) => shortHandle(h);
  const items: [string, string, string, string, string][] = [
    ["01", "Pay", "A customer locks the amount on their own device and pays. The chain records a locked number.", step(HANDLES.invoice), "Amount, locked"],
    ["02", "Books", "Each sale lands in a private daily total that only the merchant, or someone they allow, can unlock.", step(HANDLES.books), "Daily total, yours"],
    ["03", "Advance", "The contract sizes a limit from your credit sales, pays the advance and takes a share of later sales.", step(HANDLES.debt), "Debt, yours"],
    ["04", "Prove", "A landlord asks if you clear a level. You answer yes or no, and they never see a figure.", step(HANDLES.approved), "One yes or no"],
  ];
  return (
    <div className="steps4">
      {items.map(([n, t, d, h, label], i) => (
        <div className="stepblock" key={n} data-reveal data-draw style={{ ["--d" as string]: i } as React.CSSProperties}>
          <span className="no">STEP {n}</span>
          <h3>{t}</h3>
          <p>{d}</p>
          <div className="reveal-demo" aria-label={`On the chain: ${h}`}>
            <span className="dash-draw">{h}</span>
            <span className="solid-in">{label}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

const WHO: [string, string][] = [
  ["Invoice amount", "Invoice amount"],
  ["Gross revenue per day", "Daily sales"],
  ["Debt", "Debt on an advance"],
  ["Advance status", "Advance status"],
  ["Revenue proof answer (one yes or no)", "Proof answer"],
];
const WHO_COLS: [number, string][] = [
  [0, "Merchant"],
  [2, "Lender"],
  [5, "Verifier"],
  [4, "Public"],
];

/** Chunky ACL blocks taken from the same table as the privacy page. Dashed = cannot see, solid = can. */
export function WhoSees() {
  return (
    <div className="aclgrid" role="table" aria-label="Who can see what">
      <div className="aclrow" role="row">
        <span />
        {WHO_COLS.map(([, c]) => (
          <span className="aclhead" role="columnheader" key={c}>
            {c}
          </span>
        ))}
      </div>
      {WHO.map(([key, label], ri) => {
        const row = ACL_ROWS.find((r) => r.item === key);
        return (
          <div className="aclrow" role="row" key={key} data-reveal style={{ ["--d" as string]: ri } as React.CSSProperties}>
            <b role="rowheader">{label}</b>
            {WHO_COLS.map(([ci, c]) => {
              const cell = row?.cells[ci] ?? "no";
              const can = cell !== "no" && cell !== "dash";
              return (
                <span key={c} role="cell" className={`blk ${can ? "can" : "cant"}`}>
                  <span className="sr">{c}: </span>
                  {can ? (cell === "pub" ? "public" : "can read") : "locked"}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

const FAQ: [string, React.ReactNode][] = [
  ["Is this a mixer?", <>No. Nothing is pooled or shuffled to hide where money came from. Every payment still shows who paid whom and when. What is locked is the amount and the books, so a business can be paid and borrow without publishing its sales.</>],
  ["Who can see my sales?", <>You, and anyone you allow. An accountant can be given read-only access that ends on its own. A lender sees only whether you are on schedule. The public sees locked blocks. <Link href="/trust">The full list is on the privacy page.</Link></>],
  ["What if I don't repay?", <>A share of each sale goes to repay the advance automatically. If checks show you behind, the status turns Behind and then Default, in public, so the lender can rely on it. The debt itself stays locked either way.</>],
  ["What still leaks?", <>Addresses, timing, how many payments a till gets, that an advance is active, and one yes or no per progress check. We list every channel, and what we did about it, on <Link href="/trust">the privacy page</Link>.</>],
  ["What's Quiet Route?", <>A switch in the top bar. When it is on, reading the chain and unlocking numbers travel through the Nym mixnet, so the servers that answer you do not see your internet address next to your wallet. It is slower. <Link href="/trust#quiet-route">How it works and what it does not cover.</Link></>],
];

export function Faq() {
  return (
    <div className="faq">
      {FAQ.map(([q, a], i) => (
        <details key={q} data-reveal style={{ ["--d" as string]: i } as React.CSSProperties}>
          <summary>
            <span>{q}</span>
            <span className="tog" aria-hidden="true" />
          </summary>
          <div className="ans">{a}</div>
        </details>
      ))}
    </div>
  );
}

export function Closing() {
  return (
    <>
      <section className="sect white" style={{ paddingBottom: 56 }}>
        <div className="inner closing">
          <Display as="h2" text="Open your till." size="xl" fx="assemble" />
        </div>
      </section>
      <div className="ctabar">
        <div className="inner">
          <div className="row" style={{ gap: 18 }}>
            <Clerk size={64} mood="happy" />
            <p>Free test money, five minutes, nothing to install.</p>
          </div>
          <Link prefetch={false} href="/merchant" className="btn seal big">
            Open a till
          </Link>
        </div>
      </div>
    </>
  );
}
