"use client";

import { useMemo } from "react";
import { Gate } from "@/components/Wallet";
import { MerchantBar } from "@/components/MerchantBar";
import { Cipher } from "@/components/Secret";
import { Empty, ErrorNote, Loading, Receipt, PageFor } from "@/components/ui";
import { useWallet } from "@/lib/hooks";
import { useReveal } from "@/lib/reveal";
import { A, useActiveMerchant, useBuckets } from "@/lib/till";
import { deployments as D } from "@/lib/deployments";
import { ZERO_HANDLE, fmtUnits } from "@/lib/format";

function label(period: bigint) {
  const d = new Date(Number(period) * D.periodSeconds * 1000);
  return d.toISOString().slice(5, 10);
}

function Books() {
  const w = useWallet();
  const m = useActiveMerchant(w.address);
  const buckets = useBuckets(m.active?.id, 8);
  const { values, busy, reveal, error } = useReveal();

  const list = buckets.data ?? [];
  const handles = useMemo(() => list.flatMap((b) => [b.gross, b.credit]).filter((h) => h !== ZERO_HANDLE), [list]);
  const unlocked = handles.length > 0 && handles.every((h) => values[h] !== undefined);
  const working = handles.some((h) => busy.has(h));
  const amount = (h: string) => (h === ZERO_HANDLE ? 0n : (values[h] as bigint | undefined));
  const max = unlocked ? list.reduce((mx, b) => (amount(b.gross)! > mx ? amount(b.gross)! : mx), 1n) : 1n;
  const totals = unlocked
    ? list.reduce((t, b) => ({ gross: t.gross + amount(b.gross)!, credit: t.credit + amount(b.credit)! }), { gross: 0n, credit: 0n })
    : undefined;

  if (m.isLoading) return <Loading label="Finding your till…" />;
  if (m.isError) return <ErrorNote text="Could not read the chain right now. Check your connection and reload the page." />;
  if (!m.active) return <Empty title="Open a till first">Your books appear once you have a till. <a href="/merchant">Open one</a>.</Empty>;

  function exportCsv() {
    const rows = ["day_utc,payers,gross_cusdc,credit_cusdc"];
    for (const b of [...list].reverse()) {
      const day = new Date(Number(b.period) * D.periodSeconds * 1000).toISOString().slice(0, 10);
      rows.push(`${day},${b.payers},${fmtUnits(amount(b.gross)!).replace(/,/g, "")},${fmtUnits(amount(b.credit)!).replace(/,/g, "")}`);
    }
    const url = URL.createObjectURL(new Blob([rows.join("\n") + "\n"], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `quiettill-books-${m.active!.name.replace(/\W+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="stack">
      <MerchantBar merchants={m.merchants} active={m.active} choose={m.choose} />
      <Receipt title="Private books" tag={`last ${list.length} days`}>
        {buckets.isLoading ? (
          <Loading label="Reading your daily totals…" />
        ) : handles.length === 0 ? (
          <Empty title="No sales recorded yet">Once a customer pays an invoice, the day&apos;s total shows up here.</Empty>
        ) : (
          <div className="stack">
            {!unlocked && (
              <div className="callout">
                <p>
                  Your totals are locked. One signature opens all of them on this screen. <b>Nothing is sent anywhere.</b>
                </p>
                <button className="btn seal" type="button" disabled={working} onClick={() => reveal(handles.map((h) => ({ handle: h as `0x${string}`, contract: A.books })))}>
                  {working ? "Opening your books…" : "Open my books"}
                </button>
                {working && <div className="bar" style={{ marginTop: 12 }} />}
              </div>
            )}
            <ErrorNote text={error} />
            <div className="legend">
              <span>
                <i />
                All sales
              </span>
              <span>
                <i className="s" />
                Sales on credit
              </span>
            </div>
            <div className="bars">
              {list.map((b, i) => (
                <div className="barrow line" style={{ ["--i" as string]: i }} key={String(b.period)}>
                  <span>{label(b.period)}</span>
                  <span className="track">
                    {unlocked ? (
                      <>
                        <span className="b" style={{ width: `${Math.max(1, Number((amount(b.gross)! * 100n) / max))}%` }} />
                        <span className="b credit" style={{ width: `${Math.max(amount(b.credit)! === 0n ? 0 : 1, Number((amount(b.credit)! * 100n) / max))}%` }} />
                        <span className="lab">
                          <span className="mono">{fmtUnits(amount(b.gross)!)}</span>
                          <span className="mono muted">{fmtUnits(amount(b.credit)!)} credit · {b.payers} payer{b.payers === 1 ? "" : "s"}</span>
                        </span>
                      </>
                    ) : (
                      <>
                        <Cipher handle={b.gross} />
                        <span className="small muted">{b.payers} payer{b.payers === 1 ? "" : "s"}</span>
                      </>
                    )}
                  </span>
                </div>
              ))}
            </div>
            {totals && (
              <div className="total">
                <div className="spread">
                  <span>Total, {list.length} days</span>
                  <span className="figure big">{fmtUnits(totals.gross)} cUSDC</span>
                </div>
                <div className="spread small muted">
                  <span>of which on credit</span>
                  <span className="mono">{fmtUnits(totals.credit)} cUSDC</span>
                </div>
                <div style={{ marginTop: 14 }}>
                  <button className="btn ghost small" type="button" onClick={exportCsv}>
                    Download CSV (stays on your device)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Receipt>
      <p className="small muted">The number of different customers per day is public on purpose: a lender needs to know your sales are not all one person. The amounts never are.</p>
    </div>
  );
}

export default function BooksPage() {
  return (
    <div className="wrap page">
      <div className="stack" style={{ marginBottom: 22 }}>
        <span className="eyebrow">Merchant · Private books</span>
        <h1>Your books, only for you</h1>
        <p className="lede">Daily sales, split into everything and sales that count towards credit.</p>
        <PageFor>Your private daily sales and invoices. Only your wallet can unlock the numbers.</PageFor>
      </div>
      <Gate>
        <Books />
      </Gate>
    </div>
  );
}
