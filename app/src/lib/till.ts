"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Address, Hex } from "viem";
import { deployments as D } from "./deployments";
import { booksAbi, creditAbi, registryAbi, routerAbi, escrowAbi, deskAbi } from "./abi";
import { useEvents, usePc } from "./chain-read";
import type { TillEvent } from "./events";
import { STATUS_NAMES, type StatusName } from "./format";

export const A = {
  registry: D.registry as Address,
  router: D.router as Address,
  books: D.books as Address,
  credit: D.credit as Address,
  escrow: D.escrow as Address,
  desk: D.desk as Address,
  token: D.token as Address,
  usdc: D.usdc as Address,
};
export { registryAbi, routerAbi, booksAbi, creditAbi, escrowAbi, deskAbi };

export interface MerchantInfo {
  id: bigint;
  owner: Address;
  payout: Address;
  name: string;
}

const lc = (a?: string) => a?.toLowerCase();

export function merchantsFrom(events: TillEvent[] | undefined): MerchantInfo[] {
  return (events ?? [])
    .filter((e) => e.name === "MerchantRegistered")
    .map((e) => ({
      id: e.args.merchantId as bigint,
      owner: e.args.owner as Address,
      payout: e.args.payout as Address,
      name: e.args.name as string,
    }));
}

export function useMyMerchants(address?: Address) {
  const ev = useEvents();
  const mine = useMemo(() => merchantsFrom(ev.data).filter((m) => lc(m.owner) === lc(address)), [ev.data, address]);
  return { ...ev, merchants: mine };
}

export interface InvoiceRow {
  invoiceId: bigint;
  payer: Address;
  created: TillEvent;
  attempts: TillEvent[];
}

export function invoicesFor(events: TillEvent[] | undefined, merchantId: bigint): InvoiceRow[] {
  const rows = new Map<string, InvoiceRow>();
  for (const e of events ?? []) {
    if (e.name === "InvoiceCreated" && (e.args.merchantId as bigint) === merchantId) {
      rows.set(String(e.args.invoiceId), { invoiceId: e.args.invoiceId as bigint, payer: e.args.payer as Address, created: e, attempts: [] });
    }
  }
  for (const e of events ?? []) {
    if (e.name === "InvoicePaid" && (e.args.merchantId as bigint) === merchantId) rows.get(String(e.args.invoiceId))?.attempts.push(e);
  }
  return [...rows.values()].sort((a, b) => Number(b.invoiceId - a.invoiceId));
}

/** Counts only. The app never derives or shows an amount from events. */
export function statsFrom(events: TillEvent[] | undefined) {
  const c = (n: string) => (events ?? []).filter((e) => e.name === n).length;
  return {
    merchants: c("MerchantRegistered"),
    invoices: c("InvoiceCreated"),
    payments: c("InvoicePaid"),
    advances: c("DrawRequested"),
    settlements: c("Settled"),
    checkpoints: c("CheckpointFinalized"),
  };
}

export interface InvoiceData {
  payer: Address;
  exists: boolean;
  amount: Hex;
  paid: Hex;
}

export function useInvoice(merchantId?: bigint, invoiceId?: bigint) {
  const pc = usePc();
  return useQuery({
    queryKey: ["invoice", String(merchantId), String(invoiceId)],
    enabled: merchantId !== undefined && invoiceId !== undefined,
    refetchInterval: 12_000,
    queryFn: async (): Promise<InvoiceData> => {
      const [payer, exists, amount, paid] = (await pc.readContract({ address: A.router, abi: routerAbi, functionName: "invoiceOf", args: [merchantId!, invoiceId!] })) as [Address, boolean, Hex, Hex];
      return { payer, exists, amount, paid };
    },
  });
}

export interface MerchantPublic {
  name: string;
  owner: Address;
  payout: Address;
  active: boolean;
}

export function useMerchantPublic(merchantId?: bigint) {
  const pc = usePc();
  return useQuery({
    queryKey: ["merchant", String(merchantId)],
    enabled: merchantId !== undefined,
    queryFn: async (): Promise<MerchantPublic> => {
      const [name, owner, payout, active] = await Promise.all([
        pc.readContract({ address: A.registry, abi: registryAbi, functionName: "nameOf", args: [merchantId!] }),
        pc.readContract({ address: A.registry, abi: registryAbi, functionName: "merchantOwner", args: [merchantId!] }),
        pc.readContract({ address: A.registry, abi: registryAbi, functionName: "payoutOf", args: [merchantId!] }),
        pc.readContract({ address: A.registry, abi: registryAbi, functionName: "isActive", args: [merchantId!] }),
      ]);
      return { name: name as string, owner: owner as Address, payout: payout as Address, active: active as boolean };
    },
  });
}

export interface TermsData {
  rateBps: number;
  factorBps: number;
  holdbackBps: number;
  windowPeriods: number;
  termCheckpoints: number;
  minDistinctPayers: number;
  checkpointLength: number;
  cap: bigint;
  minRepayment: bigint;
  posted: boolean;
}

export function useTerms() {
  const pc = usePc();
  return useQuery({
    queryKey: ["terms", D.credit],
    queryFn: async () => (await pc.readContract({ address: A.credit, abi: creditAbi, functionName: "termsOf" })) as TermsData,
    refetchInterval: 20_000,
  });
}

export interface AdvanceData {
  status: StatusName;
  pending: boolean;
  checkpointIndex: number;
  behindStreak: number;
  holdbackBps: number;
  termCheckpoints: number;
  checkpointLength: number;
  minRepayment: bigint;
  nextCheckpointAt: bigint;
  pendingBehind: Hex;
  pendingRepaid: Hex;
  pendingClose: Hex;
}

export function useAdvance(merchantId?: bigint) {
  const pc = usePc();
  return useQuery({
    queryKey: ["advance", String(merchantId)],
    enabled: merchantId !== undefined,
    refetchInterval: 10_000,
    queryFn: async (): Promise<AdvanceData> => {
      const a = (await pc.readContract({ address: A.credit, abi: creditAbi, functionName: "advanceOf", args: [merchantId!] })) as unknown as Record<string, unknown>;
      return {
        status: STATUS_NAMES[Number(a.status)] ?? "None",
        pending: a.pending as boolean,
        checkpointIndex: Number(a.checkpointIndex),
        behindStreak: Number(a.behindStreak),
        holdbackBps: Number(a.holdbackBps),
        termCheckpoints: Number(a.termCheckpoints),
        checkpointLength: Number(a.checkpointLength),
        minRepayment: a.minRepayment as bigint,
        nextCheckpointAt: a.nextCheckpointAt as bigint,
        pendingBehind: a.pendingBehind as Hex,
        pendingRepaid: a.pendingRepaid as Hex,
        pendingClose: a.pendingClose as Hex,
      };
    },
  });
}

/** One handle read from a Till contract view. Returns undefined while loading. */
export function useHandle(address: Address, abi: readonly unknown[], fn: string, args: readonly unknown[], enabled = true, refetch = 12_000) {
  const pc = usePc();
  return useQuery({
    queryKey: ["handle", address, fn, args.map(String).join(",")],
    enabled,
    refetchInterval: refetch,
    queryFn: async () => (await pc.readContract({ address, abi: abi as never, functionName: fn as never, args: args as never })) as Hex,
  });
}

export function usePeriod() {
  const pc = usePc();
  return useQuery({
    queryKey: ["period"],
    refetchInterval: 30_000,
    queryFn: async () => (await pc.readContract({ address: A.registry, abi: registryAbi, functionName: "currentPeriod" })) as bigint,
  });
}

export function payLink(origin: string, merchantId: bigint, invoiceId: bigint) {
  return `${origin}/pay/${merchantId}/${invoiceId}`;
}

export interface Bucket {
  period: bigint;
  gross: Hex;
  credit: Hex;
  payers: number;
}

/** Period buckets (newest first). Handles only; the amounts stay encrypted until the owner unlocks them. */
export function useBuckets(merchantId: bigint | undefined, count = 8) {
  const pc = usePc();
  const period = usePeriod();
  const q = useQuery({
    queryKey: ["buckets", String(merchantId), String(period.data), count],
    enabled: merchantId !== undefined && period.data !== undefined,
    refetchInterval: 15_000,
    queryFn: async (): Promise<Bucket[]> => {
      const cur = period.data!;
      const ps = Array.from({ length: count }, (_, i) => cur - BigInt(i)).filter((p) => p >= 0n);
      return Promise.all(
        ps.map(async (p) => {
          const [gross, credit, payers] = await Promise.all([
            pc.readContract({ address: A.books, abi: booksAbi, functionName: "grossRevenue", args: [merchantId!, p] }),
            pc.readContract({ address: A.books, abi: booksAbi, functionName: "creditRevenue", args: [merchantId!, p] }),
            pc.readContract({ address: A.books, abi: booksAbi, functionName: "distinctPayers", args: [merchantId!, p] }),
          ]);
          return { period: p, gross: gross as Hex, credit: credit as Hex, payers: Number(payers) };
        }),
      );
    },
  });
  // The day buckets need the current period first; either read can fail.
  const failed = !q.data && (q.isError || (period.isError && period.data === undefined));
  return { ...q, failed, read: { data: q.data, isError: failed, isFetching: q.isFetching || period.isFetching, refetch: () => (period.data === undefined ? period.refetch() : q.refetch()) } };
}

import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

/** The merchant (of the connected wallet) the pages are working with. The id is public; only the choice is remembered. */
export function useActiveMerchant(address?: Address) {
  const mine = useMyMerchants(address);
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    try {
      setChosen(window.localStorage.getItem(`qt:active:${address?.toLowerCase()}`));
    } catch {
      setChosen(null);
    }
  }, [address]);
  const active = mine.merchants.find((m) => String(m.id) === chosen) ?? mine.merchants[mine.merchants.length - 1];
  const choose = useCallback(
    (id: bigint) => {
      setChosen(String(id));
      try {
        window.localStorage.setItem(`qt:active:${address?.toLowerCase()}`, String(id));
      } catch {
        /* ignore */
      }
    },
    [address],
  );
  return { ...mine, active, choose };
}

/** Forces fresh reads of everything after a write. */
export function useRefreshAll() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries(), [qc]);
}
