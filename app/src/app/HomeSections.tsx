"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useAccount } from "wagmi";
import { BlockText } from "@/components/BlockText";
import { Clerk } from "@/components/Clerk";
import { Secret, Cipher } from "@/components/Secret";
import { KV, Receipt, StatusPill, Loading } from "@/components/ui";
import { A, creditAbi, merchantsFrom, statsFrom, useAdvance, useBuckets, useHandle, useInvoice, useMerchantPublic } from "@/lib/till";
import { useEvents } from "@/lib/hooks";
import { useProof } from "@/lib/proofs";
import { ZERO_HANDLE, shortHandle } from "@/lib/format";
import { ACL_ROWS } from "@/lib/trust-data";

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
          Merchant <b>{merchant.data?.name ?? "…"}</b>. These blocks are the real values stored on the chain. Without permission they stay empty.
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
        <p className="muted small">{mine ? "This is your till. Unlock any block to read it on your screen only." : "Connect the merchant's wallet to unlock these. Everyone else keeps seeing the empty blocks."}</p>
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

function useFocus() {
  const ev = useEvents();
  const focus = useMemo(() => {
    const events = ev.data ?? [];
    const merchants = merchantsFrom(events);
    const paid = [...events].reverse().find((e) => e.name === "InvoicePaid");
    if (paid) return { m: paid.args.merchantId as bigint, i: paid.args.invoiceId as bigint };
    const last = merchants[merchants.length - 1];
    return last ? { m: last.id, i: undefined } : undefined;
  }, [ev.data]);
  return { ev, focus };
}

function useProofStats() {
  const desk = useProof(1n);
  return desk;
}

/** Four tiles counted from real chain events. Counts only, never amounts. */
export function LiveTiles() {
  const ev = useEvents();
  const stats = useMemo(() => statsFrom(ev.data), [ev.data]);
  const proofs = useProofCount();
  const tiles: [number | string, string][] = [
    [stats.payments, "payments processed"],
    [stats.advances, "advances funded"],
    [proofs ?? "…", "proofs answered"],
    [stats.settlements, "settlements"],
  ];
  return (
    <div>
      <div className="tiles">
        {ev.isLoading
          ? [0, 1, 2, 3].map((i) => <div className="tile" key={i}><b>…</b><span>reading the chain</span></div>)
          : tiles.map(([n, l], i) => (
              <div className="tile" key={l} data-reveal style={{ ["--d" as string]: i } as React.CSSProperties}>
                <b>{n}</b>
                <span>{l}</span>
              </div>
            ))}
      </div>
      <p className="small" style={{ marginTop: 14, color: "#595959" }}>
        Counted from events on the BNB testnet. We count; we never add up money, because nobody can, and that is the point.
      </p>
    </div>
  );
}

import { useQuery } from "@tanstack/react-query";
import { usePc } from "@/lib/hooks";
import { deskAbi } from "@/lib/abi";
import { deployments as D } from "@/lib/deployments";

/** Answered proofs: requests the desk has approved or declined. */
function useProofCount() {
  const pc = usePc();
  const q = useQuery({
    queryKey: ["home-proof-count", D.desk],
    refetchInterval: 30_000,
    queryFn: async () => {
      const total = Number((await pc.readContract({ address: D.desk, abi: deskAbi, functionName: "proofCount" })) as bigint);
      if (total === 0) return 0;
      const ids = Array.from({ length: Math.min(total, 200) }, (_, i) => BigInt(i + 1));
      const rows = (await pc.multicall({ contracts: ids.map((id) => ({ address: D.desk, abi: deskAbi, functionName: "proofOf", args: [id] }) as const), allowFailure: true })) as { status: string; result?: { status: number } }[];
      return rows.filter((r) => r.status === "success" && (r.result?.status === 2 || r.result?.status === 3)).length;
    },
  });
  void useProofStats;
  return q.data;
}

/** The four steps, each with a dashed block on a real handle that turns solid as it scrolls in. */
export function Steps4() {
  const { focus } = useFocus();
  const m = focus?.m;
  const inv = useInvoice(m, focus?.i);
  const buckets = useBuckets(m, 3);
  const debt = useHandle(A.credit, creditAbi, "debtOf", [m ?? 0n]);
  const proof = useProof(1n);
  const bucket = buckets.data?.find((b) => b.gross !== ZERO_HANDLE);
  const step = (h?: string) => (h && h !== ZERO_HANDLE ? shortHandle(h) : "no value yet");
  const items: [string, string, string, string, string][] = [
    ["01", "Pay", "A customer locks the amount on their own device and pays. The chain records a locked number.", step(inv.data?.amount), "Amount, locked"],
    ["02", "Books", "Each sale lands in a private daily total that only the merchant, or someone they allow, can unlock.", step(bucket?.gross), "Daily total, yours"],
    ["03", "Advance", "The contract sizes a limit from your credit sales, pays the advance and takes a share of later sales.", step(debt.data), "Debt, yours"],
    ["04", "Prove", "A landlord asks if you clear a level. You answer yes or no, and they never see a figure.", step(proof.data?.answer), "One yes or no"],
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

export function Split() {
  const { ev, focus } = useFocus();
  return ev.isLoading ? (
    <Loading label="Finding a merchant to show…" />
  ) : focus ? (
    <SplitView merchantId={focus.m} invoiceId={focus.i} />
  ) : (
    <div className="plain">
      <p>
        No merchant has opened a till yet. Be the first: <Link href="/merchant">open a till</Link>.
      </p>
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
          <BlockText as="h2" text="Open your till." size="xl" fx="assemble" />
        </div>
      </section>
      <div className="ctabar">
        <div className="inner">
          <div className="row" style={{ gap: 18 }}>
            <Clerk size={64} mood="happy" />
            <p>Free test money, five minutes, nothing to install.</p>
          </div>
          <Link href="/merchant" className="btn seal big">
            Open a till
          </Link>
        </div>
      </div>
    </>
  );
}
