"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Secret, Cipher } from "@/components/Secret";
import { KV, PageFor, Receipt, StatusPill, Loading } from "@/components/ui";
import { A, creditAbi, merchantsFrom, statsFrom, useAdvance, useBuckets, useHandle, useInvoice, useMerchantPublic } from "@/lib/till";
import { useEvents } from "@/lib/hooks";
import { ZERO_HANDLE } from "@/lib/format";
import { useAccount } from "wagmi";

function Stat({ n, label, i }: { n: number | string; label: string; i: number }) {
  return (
    <div className="stat line" style={{ ["--i" as string]: i }}>
      <b>{n}</b>
      <span>{label}</span>
    </div>
  );
}

function SplitView({ merchantId, invoiceId }: { merchantId: bigint; invoiceId?: bigint }) {
  const { address } = useAccount();
  const merchant = useMerchantPublic(merchantId);
  const advance = useAdvance(merchantId);
  const buckets = useBuckets(merchantId, 3);
  const inv = useInvoice(merchantId, invoiceId);
  const debt = useHandle(A.credit, creditAbi, "debtOf", [merchantId]);
  const bucket = buckets.data?.find((b) => b.gross !== ZERO_HANDLE);
  const mine = merchant.data && address && merchant.data.owner.toLowerCase() === address.toLowerCase();

  const rows: { k: string; hint: string; handle?: string; contract: `0x${string}`; kind: "usdc" | "bool"; labels?: [string, string] }[] = [
    { k: "Latest invoice amount", hint: "What the customer owes", handle: inv.data?.amount, contract: A.router, kind: "usdc" },
    { k: "Latest invoice paid?", hint: "Whether it was paid in full", handle: inv.data?.paid, contract: A.router, kind: "bool", labels: ["Paid", "Not paid"] },
    { k: "Sales in the latest day", hint: "Everything customers paid", handle: bucket?.gross, contract: A.books, kind: "usdc" },
    { k: "Sales that arrived on credit", hint: "Used to size an advance", handle: bucket?.credit, contract: A.books, kind: "usdc" },
    { k: "Debt on the advance", hint: "What is still owed to the lender", handle: debt.data, contract: A.credit, kind: "usdc" },
  ];

  return (
    <div className="cmp">
      <Receipt title="What the public chain sees" tag="anyone">
        <p className="muted small">
          Merchant <b>{merchant.data?.name ?? "…"}</b>. These strips are the real values stored on the chain. Without permission they are just noise.
        </p>
        {rows.map((r, i) => (
          <KV key={r.k} k={r.k} hint={r.hint} i={i}>
            <Cipher handle={r.handle} />
          </KV>
        ))}
        <KV k="Advance status" hint="Public on purpose, so a lender can rely on it" i={rows.length}>
          {advance.data ? <StatusPill status={advance.data.status} /> : <span className="muted">…</span>}
        </KV>
      </Receipt>
      <Receipt title="What the merchant sees" tag={mine ? "you" : "owner only"}>
        <p className="muted small">
          {mine ? "This is your till. Unlock any strip to read it on your screen only." : "Connect the merchant's wallet to unlock these. Everyone else keeps seeing the strips."}
        </p>
        {rows.map((r, i) => (
          <KV key={r.k} k={r.k} hint={r.hint} i={i}>
            <Secret handle={r.handle} contract={r.contract} kind={r.kind} labels={r.labels} who={`${merchant.data?.name ?? "the merchant"}`} />
          </KV>
        ))}
        <KV k="Advance status" hint="Same for everyone" i={rows.length}>
          {advance.data ? <StatusPill status={advance.data.status} /> : <span className="muted">…</span>}
        </KV>
      </Receipt>
    </div>
  );
}

export default function Home() {
  const ev = useEvents();
  const stats = useMemo(() => statsFrom(ev.data), [ev.data]);
  const focus = useMemo(() => {
    const events = ev.data ?? [];
    const merchants = merchantsFrom(events);
    const paid = [...events].reverse().find((e) => e.name === "InvoicePaid");
    if (paid) return { m: paid.args.merchantId as bigint, i: paid.args.invoiceId as bigint };
    const last = merchants[merchants.length - 1];
    return last ? { m: last.id, i: undefined } : undefined;
  }, [ev.data]);

  return (
    <div className="wrap page">
      <section className="hero grid2" style={{ alignItems: "center" }}>
        <div className="stack">
          <span className="eyebrow">Private payments · private books · private credit</span>
          <h1>
            Get paid. Borrow against it. <em>Show no one.</em>
          </h1>
          <p className="lede">
            QuietTill is a till for merchants whose sales are nobody else&apos;s business. Customers pay with locked dollars, you borrow against your own sales, and a lender can see only whether you are on schedule.
          </p>
          <PageFor>The front door: see what the public chain shows next to what the merchant sees, then take the tour or open a till.</PageFor>
          <div className="row">
            <Link className="btn seal" href="/merchant">
              Open a till
            </Link>
            <Link className="btn" href="/lender">
              Lend
            </Link>
            <Link className="btn ghost" href="/tour">
              Take the tour
            </Link>
            <Link className="btn ghost" href="/trust">
              See what stays hidden
            </Link>
          </div>
          <p className="small muted">
            Customers: you will get a pay link from the merchant. Open it, connect, pay. <Link href="/trust">How is this private?</Link>
          </p>
        </div>
        <div className="receipt-wrap print">
          <div className="receipt">
            <div className="head">
              <span>Live on the chain</span>
              <span>counts only</span>
            </div>
            {ev.isLoading ? (
              <Loading label="Reading the chain…" />
            ) : (
              <div className="grid2" style={{ gap: 18 }}>
                <Stat i={0} n={stats.payments} label="payments processed" />
                <Stat i={1} n={stats.invoices} label="invoices issued" />
                <Stat i={2} n={stats.advances} label="advances drawn" />
                <Stat i={3} n={stats.settlements} label="settlements" />
              </div>
            )}
            <div className="total small muted">We count events. We never add up money, because nobody can, and that is the point.</div>
          </div>
        </div>
      </section>

      <section style={{ marginTop: 44 }}>
        <div className="stack">
          <span className="eyebrow">Same data, two views</span>
          <h2>The chain holds the receipt. Only the owner can read it.</h2>
        </div>
        <div style={{ marginTop: 20 }}>
          {ev.isLoading ? (
            <Loading label="Finding a merchant to show…" />
          ) : focus ? (
            <SplitView merchantId={focus.m} invoiceId={focus.i} />
          ) : (
            <div className="plain">
              <p>No merchant has opened a till yet. Be the first: <Link href="/merchant">open a till</Link>.</p>
            </div>
          )}
        </div>
      </section>

      <section className="grid3" style={{ marginTop: 56 }}>
        {[
          ["Merchants", "Create an invoice, share a link, see your books, and draw an advance sized on your own sales.", "/merchant"],
          ["Customers", "Get some test dollars, lock them, and pay. The merchant learns it was paid. The public learns nothing.", "/trust"],
          ["Lenders", "Fund a pool, set the terms, and watch only a status. Repayments arrive on their own.", "/lender"],
        ].map(([t, d, h], i) => (
          <div key={t} className="plain line" style={{ ["--i" as string]: i }}>
            <h3>{t}</h3>
            <p className="muted">{d}</p>
            <Link href={h!} className="btn small ghost">
              Go
            </Link>
          </div>
        ))}
      </section>
    </div>
  );
}
