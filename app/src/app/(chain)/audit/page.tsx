"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Address, Hex } from "viem";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { Gate } from "@/components/Wallet";
import { Cipher } from "@/components/Secret";
import { ChainErrorBox, ChainValue, Empty, ErrorNote, KV, Loading, Pill, Receipt, StatusPill, PageFor, PageHead } from "@/components/ui";
import { useAction, useEvents, usePc, useWallet } from "@/lib/hooks";
import { A, booksAbi, creditAbi, escrowAbi, invoicesFor, merchantsFrom, routerAbi, usePeriod, useAdvance, type MerchantInfo } from "@/lib/till";
import { remaining, useChainTime, useGrants } from "@/lib/delegation";
import { deployments as D } from "@/lib/deployments";
import { ZERO_HANDLE, errorText, fmtUnits, shortAddr } from "@/lib/format";

type Plan = { handle: Hex; contract: Address };

interface BookData {
  buckets: { period: bigint; gross: Hex; credit: Hex; payers: number }[];
  invoices: { id: bigint; payer: Address; amount: Hex; paid: Hex }[];
  debt: Hex;
  approved: Hex;
  limit: Hex;
  escrow: { epoch: bigint; handle: Hex }[];
  holdbacks: { block: number; handle: Hex }[];
}

function useBook(merchantId: bigint | undefined) {
  const pc = usePc();
  const period = usePeriod();
  const events = useEvents();
  const q = useQuery({
    queryKey: ["audit-book", String(merchantId), String(period.data), events.dataUpdatedAt],
    enabled: merchantId !== undefined && period.data !== undefined && !!events.data,
    queryFn: async (): Promise<BookData> => {
      const id = merchantId!;
      const cur = period.data!;
      const periods = Array.from({ length: 8 }, (_, i) => cur - BigInt(i)).filter((p) => p >= 0n);
      const buckets = await Promise.all(
        periods.map(async (p) => {
          const [gross, credit, payers] = await Promise.all([
            pc.readContract({ address: A.books, abi: booksAbi, functionName: "grossRevenue", args: [id, p] }),
            pc.readContract({ address: A.books, abi: booksAbi, functionName: "creditRevenue", args: [id, p] }),
            pc.readContract({ address: A.books, abi: booksAbi, functionName: "distinctPayers", args: [id, p] }),
          ]);
          return { period: p, gross: gross as Hex, credit: credit as Hex, payers: Number(payers) };
        }),
      );
      const rows = invoicesFor(events.data, id).slice(0, 30);
      const invoices = await Promise.all(
        rows.map(async (r) => {
          const [payer, , amount, paid] = (await pc.readContract({ address: A.router, abi: routerAbi, functionName: "invoiceOf", args: [id, r.invoiceId] })) as [Address, boolean, Hex, Hex];
          return { id: r.invoiceId, payer, amount, paid };
        }),
      );
      const [debt, approved, limit] = await Promise.all(
        (["debtOf", "approvedOf", "limitOf"] as const).map((fn) => pc.readContract({ address: A.credit, abi: creditAbi, functionName: fn, args: [id] }) as Promise<Hex>),
      );
      const epochs = [...new Set((events.data ?? []).filter((e) => e.name === "Recorded" && (e.args.merchantId as bigint) === id).map((e) => e.args.epoch as bigint))];
      const escrow = await Promise.all(epochs.map(async (epoch) => ({ epoch, handle: (await pc.readContract({ address: A.escrow, abi: escrowAbi, functionName: "escrowOf", args: [id, epoch] })) as Hex })));
      const holdbacks = (events.data ?? [])
        .filter((e) => e.name === "Holdback" && (e.args.merchantId as bigint) === id)
        .map((e) => ({ block: e.blockNumber, handle: e.args.holdbackHandle as Hex }));
      return { buckets, invoices, debt, approved, limit, escrow, holdbacks };
    },
  });
  const failed = !q.data && (q.isError || (period.isError && period.data === undefined) || (events.isError && !events.data));
  return { ...q, failed, read: { data: q.data, isError: failed, isFetching: q.isFetching || period.isFetching || events.isFetching, refetch: () => (period.data === undefined ? period.refetch() : events.data === undefined ? events.refetch() : q.refetch()) } };
}

const dayLabel = (p: bigint) => new Date(Number(p) * D.periodSeconds * 1000).toISOString().slice(0, 10);

function Books({ till, delegator }: { till: MerchantInfo; delegator: Address }) {
  const sdk = useZamaSDK();
  const book = useBook(till.id);
  const adv = useAdvance(till.id);
  const act = useAction();
  const [clear, setClear] = useState<Record<string, bigint | boolean>>({});

  const plan = useMemo<Plan[]>(() => {
    const b = book.data;
    if (!b) return [];
    const p: Plan[] = [];
    b.buckets.forEach((x) => p.push({ handle: x.gross, contract: A.books }, { handle: x.credit, contract: A.books }));
    b.invoices.forEach((x) => p.push({ handle: x.amount, contract: A.router }, { handle: x.paid, contract: A.router }));
    p.push({ handle: b.debt, contract: A.credit }, { handle: b.approved, contract: A.credit }, { handle: b.limit, contract: A.credit });
    b.escrow.forEach((x) => p.push({ handle: x.handle, contract: A.escrow }));
    b.holdbacks.forEach((x) => p.push({ handle: x.handle, contract: A.credit }));
    const seen = new Set<string>();
    return p.filter((x) => x.handle !== ZERO_HANDLE && !seen.has(x.handle) && !!seen.add(x.handle));
  }, [book.data]);

  const unlocked = plan.length > 0 && plan.every((p) => clear[p.handle] !== undefined);

  async function unlock() {
    await act.run(async () => {
      const inputs = plan.map((p) => ({ encryptedValue: p.handle, contractAddress: p.contract }));
      let out: Record<string, bigint | boolean | string | number>;
      try {
        out = (await sdk.decryption.delegatedDecryptValues(inputs, delegator)) as typeof out;
      } catch (e) {
        // If one request cannot span several contracts, ask for each contract on its own.
        if (/ended|expired|not found|DelegationExpired/i.test(String((e as Error)?.message))) throw e;
        out = {};
        for (const c of [A.books, A.router, A.credit, A.escrow]) {
          const part = inputs.filter((i) => i.contractAddress === c);
          if (part.length) Object.assign(out, await sdk.decryption.delegatedDecryptValues(part, delegator));
        }
      }
      setClear((v) => ({ ...v, ...(out as Record<string, bigint | boolean>) }));
    }, errorText);
  }

  const n = (h: Hex): bigint | undefined => (h === ZERO_HANDLE ? 0n : (clear[h] as bigint | undefined));

  if (book.isLoading) return <Loading label="Reading the books on the chain…" />;
  if (!book.data) return book.failed ? <ChainErrorBox q={book.read} /> : <Loading label="Reading the books on the chain…" />;
  const b = book.data;
  const a = adv.data;

  /** Every value is unlocked before the download is offered; one that is not is left out rather than written as zero. */
  const plain = (h: Hex) => {
    const v = n(h);
    return v === undefined ? "locked" : fmtUnits(v).replace(/,/g, "");
  };

  function csv() {
    const rows = ["section,key,value_cusdc"];
    b.buckets.forEach((x) => rows.push(`day ${dayLabel(x.period)},all sales,${plain(x.gross)}`, `day ${dayLabel(x.period)},credit sales,${plain(x.credit)}`));
    b.invoices.forEach((x) => rows.push(`invoice ${x.id},amount,${plain(x.amount)}`, `invoice ${x.id},paid,${clear[x.paid] === true ? "yes" : "no"}`));
    rows.push(`advance,debt,${plain(b.debt)}`, `advance,paid out,${plain(b.approved)}`);
    b.escrow.forEach((x) => rows.push(`escrow epoch ${x.epoch},held back,${plain(x.handle)}`));
    const url = URL.createObjectURL(new Blob([rows.join("\n") + "\n"], { type: "text/csv" }));
    const el = document.createElement("a");
    el.href = url;
    el.download = `quiettill-audit-${till.name.replace(/\W+/g, "-").toLowerCase()}.csv`;
    el.click();
    URL.revokeObjectURL(url);
  }

  const cell = (h: Hex) => {
    const v = n(h);
    return v === undefined ? <Cipher handle={h} /> : <span className="mono">{fmtUnits(v)}</span>;
  };

  return (
    <div className="stack">
      {!unlocked && (
        <div className="callout">
          <p>
            You have read access to this till&apos;s books. One signature unlocks everything on this screen. <b>Nothing is sent anywhere, and nothing can be changed.</b>
          </p>
          <ErrorNote text={act.error} />
          <button className="btn seal" type="button" disabled={act.pending || plan.length === 0} onClick={unlock}>
            {act.pending ? "Unlocking the books…" : "Unlock the books"}
          </button>
          {act.pending && <div className="bar" style={{ marginTop: 12 }} />}
        </div>
      )}

      <Receipt title="Daily books" tag="cUSDC">
        {b.buckets.map((x, i) => (
          <KV key={String(x.period)} i={i} k={dayLabel(x.period)} hint={`${x.payers} payer${x.payers === 1 ? "" : "s"}`}>
            <div className="stack" style={{ gap: 2, textAlign: "right" }}>
              <div>all sales {cell(x.gross)}</div>
              <div className="muted">on credit {cell(x.credit)}</div>
            </div>
          </KV>
        ))}
      </Receipt>

      <div className="grid2">
        <Receipt title="Advance and debt" tag={a ? `#${String(till.id)}` : ""}>
          <KV k="Status" hint="Public"><ChainValue q={adv}>{(x) => <StatusPill status={x.status} />}</ChainValue></KV>
          <KV k="Debt left">{cell(b.debt)}</KV>
          <KV k="Paid out">{cell(b.approved)}</KV>
          <KV k="Limit at the time">{cell(b.limit)}</KV>
          <h3 style={{ marginTop: 12 }}>Repaid from sales</h3>
          {b.holdbacks.length === 0 ? <p className="muted small">Nothing yet.</p> : b.holdbacks.map((x, i) => <KV key={`${x.block}-${i}`} k={`Block ${x.block}`}>{cell(x.handle)}</KV>)}
        </Receipt>
        <Receipt title="Escrow" tag="held back for the lender">
          {b.escrow.length === 0 ? <p className="muted small">Nothing held back yet.</p> : b.escrow.map((x) => <KV key={String(x.epoch)} k={`Round ${String(x.epoch)}`}>{cell(x.handle)}</KV>)}
        </Receipt>
      </div>

      <Receipt title="Invoices" tag={`${b.invoices.length}`}>
        {b.invoices.length === 0 ? (
          <p className="muted">No invoices yet.</p>
        ) : (
          b.invoices.map((x) => (
            <KV key={String(x.id)} k={`Invoice ${String(x.id)}`} hint={x.payer === "0x0000000000000000000000000000000000000000" ? "Anyone can pay" : `Payer ${shortAddr(x.payer)}`}>
              <div className="stack" style={{ gap: 2, textAlign: "right" }}>
                <div>{cell(x.amount)}</div>
                <div className="muted small">{clear[x.paid] === undefined ? <Cipher handle={x.paid} /> : clear[x.paid] ? "paid" : "not paid"}</div>
              </div>
            </KV>
          ))
        )}
      </Receipt>

      {unlocked && (
        <div>
          <button className="btn ghost small" type="button" onClick={csv}>
            Download CSV (stays on your device)
          </button>
        </div>
      )}
    </div>
  );
}

function Audit() {
  const w = useWallet();
  const grants = useGrants(w.address, "received");
  const events = useEvents();
  const time = useChainTime();
  const [pick, setPick] = useState<string>("");

  if (grants.isLoading || events.isLoading) return <Loading label="Looking for books shared with you…" />;
  if (!grants.data || !events.data) return <ChainErrorBox q={[grants, events]} />;

  const now = time.data ?? Math.floor(Date.now() / 1000);
  const tills = merchantsFrom(events.data);
  const rows = (grants.data ?? []).flatMap((g) => tills.filter((t) => t.owner.toLowerCase() === g.counterparty.toLowerCase()).map((t) => ({ g, t, live: g.active && g.expiry > now })));
  const live = rows.filter((r) => r.live);
  const ended = rows.filter((r) => !r.live);
  const sel = live.find((r) => String(r.t.id) === pick) ?? live[0];

  return (
    <div className="stack">
      <Receipt title="Books shared with you" tag={`${live.length}`}>
        {rows.length === 0 ? (
          <Empty title="Nothing has been shared with you">Ask the merchant to give your wallet access under Access. It shows up here as soon as they do.</Empty>
        ) : (
          rows.map(({ g, t, live: isLive }, i) => (
            <KV key={`${g.counterparty}-${String(t.id)}`} i={i} k={<>{t.name} <span className="muted mono">#{String(t.id)}</span></>} hint={`From ${shortAddr(g.counterparty)}`}>
              {isLive ? <Pill tone="ok" pulse>{remaining(g.expiry - now)}</Pill> : <Pill tone="idle">Access ended</Pill>}
            </KV>
          ))
        )}
      </Receipt>

      {live.length > 1 && (
        <label className="field" style={{ maxWidth: 360 }}>
          Which till
          <select className="input" value={sel ? String(sel.t.id) : ""} onChange={(e) => setPick(e.target.value)}>
            {live.map((r) => (
              <option key={String(r.t.id)} value={String(r.t.id)}>
                {r.t.name} (#{String(r.t.id)})
              </option>
            ))}
          </select>
        </label>
      )}

      {sel ? <Books key={String(sel.t.id)} till={sel.t} delegator={sel.g.counterparty} /> : ended.length > 0 && <p className="callout bad">Access ended. Ask the merchant for a new grant if you still need to see the books.</p>}
    </div>
  );
}

export default function AuditPage() {
  return (
    <div className="wrap page">
      <PageHead eyebrow="Auditor · Read only" title="Read the books you were given" lede={<>Merchants can give your wallet time-boxed, read-only access. You unlock the figures in your own browser. When access ends, so does this page.</>}>Read a merchant's books as an accountant or auditor, for as long as they allowed. You can look at everything and change nothing.</PageHead>
      <Gate>
        <Audit />
      </Gate>
    </div>
  );
}
