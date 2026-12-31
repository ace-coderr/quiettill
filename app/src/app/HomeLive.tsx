"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWalletState } from "@/lib/walletlite";
import { Cipher } from "@/components/cipher";
import { Secret } from "@/components/Secret";
import { ChainProviders } from "@/components/ChainProviders";
import { QueryProvider } from "@/components/QueryProvider";
import { ChainErrorBox, ChainValue, KV, Receipt, StatusPill, Loading, type ChainRead } from "@/components/ui";
import { A, creditAbi, merchantsFrom, statsFrom, useAdvance, useBuckets, useHandle, useInvoice, useMerchantPublic } from "@/lib/till";
import { useEvents, usePc } from "@/lib/chain-read";
import { useProof } from "@/lib/proofs";
import { ZERO_HANDLE } from "@/lib/format";
import { deskAbi } from "@/lib/abi";
import { deployments as D } from "@/lib/deployments";

function SplitView({ merchantId, invoiceId }: { merchantId: bigint; invoiceId?: bigint }) {
  const { address } = useWalletState();
  const merchant = useMerchantPublic(merchantId);
  const advance = useAdvance(merchantId);
  const buckets = useBuckets(merchantId, 3);
  const inv = useInvoice(merchantId, invoiceId);
  const debt = useHandle(A.credit, creditAbi, "debtOf", [merchantId]);
  const bucket = buckets.data?.find((b) => b.gross !== ZERO_HANDLE);
  const mine = merchant.data && address && merchant.data.owner.toLowerCase() === address.toLowerCase();

  const rows: { k: string; hint: string; read: ChainRead; handle?: string; contract: `0x${string}`; kind: "usdc" | "bool"; labels?: [string, string] }[] = [
    { k: "Latest invoice amount", hint: "What the customer owes", handle: invoiceId === undefined ? ZERO_HANDLE : inv.data?.amount, read: inv, contract: A.router, kind: "usdc" },
    { k: "Latest invoice paid?", hint: "Whether it was paid in full", handle: invoiceId === undefined ? ZERO_HANDLE : inv.data?.paid, read: inv, contract: A.router, kind: "bool", labels: ["Paid", "Not paid"] },
    { k: "Sales in the latest day", hint: "Everything customers paid", handle: buckets.data && (bucket?.gross ?? ZERO_HANDLE), read: buckets.read, contract: A.books, kind: "usdc" },
    { k: "Sales that arrived on credit", hint: "Used to size an advance", handle: buckets.data && (bucket?.credit ?? ZERO_HANDLE), read: buckets.read, contract: A.books, kind: "usdc" },
    { k: "Debt on the advance", hint: "What is still owed to the lender", handle: debt.data, read: debt, contract: A.credit, kind: "usdc" },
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
          <ChainValue q={advance}>{(a) => <StatusPill status={a.status} />}</ChainValue>
        </KV>
      </Receipt>
      <Receipt title="What the merchant sees" tag={mine ? "you" : "owner only"}>
        <p className="muted small">{mine ? "This is your till. Unlock any block to read it on your screen only." : "Connect the merchant's wallet to unlock these. Everyone else keeps seeing the empty blocks."}</p>
        {rows.map((r, i) => (
          <KV key={r.k} k={r.k} hint={r.hint} i={i}>
            <Secret read={r.read} handle={r.handle} contract={r.contract} kind={r.kind} labels={r.labels} who={`${merchant.data?.name ?? "the merchant"}`} />
          </KV>
        ))}
        <KV k="Advance status" hint="Same for everyone" i={rows.length}>
          <ChainValue q={advance}>{(a) => <StatusPill status={a.status} />}</ChainValue>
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
  if (ev.isError && !ev.data) return <ChainErrorBox q={ev} />;
  const tiles: [number | string, string][] = [
    [stats.payments, "payments processed"],
    [stats.advances, "advances funded"],
    [proofs.data ?? (proofs.isError ? "not read" : "…"), "proofs answered"],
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
        Counted from events on the BNB testnet. We count; we never add up money, because those events carry no amounts, and that is the point.
      </p>
    </div>
  );
}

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
  return q;
}

export function Split() {
  const { ev, focus } = useFocus();
  return ev.isLoading ? (
    <Loading label="Finding a merchant to show…" />
  ) : !ev.data ? (
    <ChainErrorBox q={ev} />
  ) : focus ? (
    <SplitView merchantId={focus.m} invoiceId={focus.i} />
  ) : (
    <div className="plain">
      <p>
        No merchant has opened a till yet. Be the first: <Link prefetch={false} href="/merchant">open a till</Link>.
      </p>
    </div>
  );
}


/** The live tiles read the chain only (no wallet, no encryption SDK), in their own read-only query cache. */
export function LiveTilesPanel() {
  return (
    <QueryProvider>
      <LiveTiles />
    </QueryProvider>
  );
}

/** The two-seat comparison can unlock values for the owner's wallet, so it brings the full wallet and encryption stack. */
export function SplitPanel() {
  return (
    <ChainProviders>
      <Split />
    </ChainProviders>
  );
}
