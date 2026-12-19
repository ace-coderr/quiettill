"use client";

import { useQuery } from "@tanstack/react-query";
import { createPublicClient, http, parseAbiItem, type Address, type PublicClient } from "viem";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { RPC_LOGS, RPC_PRIMARY } from "./consts";
import { routedFetch } from "./route";
import { deployments as D } from "./deployments";
import { usePc } from "./hooks";

/**
 * Time-boxed read access to a merchant's books uses the network's own delegated decryption: the merchant's wallet records
 * "this address may read what I may read, on this contract, until this time" in the ACL. It can be revoked at any moment.
 * One entry per contract; the books, the invoices, the advance and the escrow are four contracts.
 */
export const DELEGATED = [
  { key: "books", label: "Daily books", address: D.books },
  { key: "router", label: "Invoices", address: D.router },
  { key: "credit", label: "Advance and debt", address: D.credit },
  { key: "escrow", label: "Escrow", address: D.escrow },
] as const;

export const DURATIONS = [
  { days: 1, label: "1 day" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
] as const;

const delegatedEvent = parseAbiItem(
  "event DelegatedForUserDecryption(address indexed delegator, address indexed delegate, address contractAddress, uint64 delegationCounter, uint64 oldExpirationDate, uint64 newExpirationDate)",
);
const archive = createPublicClient({ transport: http(RPC_LOGS, { fetchFn: routedFetch, timeout: 100_000, retryCount: 1 }) });
const recent = createPublicClient({ transport: http(RPC_PRIMARY) });

type DelegLog = { args: { delegator?: Address; delegate?: Address } };
async function logsIn(client: PublicClient, args: { delegator?: Address; delegate?: Address }, from: bigint, to: bigint): Promise<DelegLog[]> {
  try {
    return await client.getLogs({ address: D.acl, event: delegatedEvent, args, fromBlock: from, toBlock: to });
  } catch (e) {
    if (to > from && /range|limit|exceed|too (many|large)|10000|50000/i.test(String((e as Error)?.message ?? e))) {
      const mid = from + (to - from) / 2n;
      return [...(await logsIn(client, args, from, mid)), ...(await logsIn(client, args, mid + 1n, to))];
    }
    throw e;
  }
}

/** Counterparties that were ever granted or granted access, found from the ACL's own events (indexed by wallet). */
async function scan(args: { delegator?: Address; delegate?: Address }): Promise<Address[]> {
  const head = await archive.getBlockNumber().catch(() => recent.getBlockNumber());
  const out = new Set<Address>();
  const windows: [bigint, bigint][] = [];
  const CHUNK = 4_900n;
  for (let from = BigInt(D.deskBlock); from <= head; from += CHUNK) windows.push([from, from + CHUNK - 1n > head ? head : from + CHUNK - 1n]);
  for (let i = 0; i < windows.length; i += 6) {
    const part = await Promise.all(windows.slice(i, i + 6).map(([f, t]) => logsIn(archive as PublicClient, args, f, t).catch(() => logsIn(recent as PublicClient, args, f, t))));
    for (const logs of part) for (const l of logs) out.add((args.delegator ? l.args.delegate : l.args.delegator) as Address);
  }
  return [...out];
}

export interface GrantContract {
  key: (typeof DELEGATED)[number]["key"];
  label: string;
  active: boolean;
  expiry: number; // unix seconds, 0 = none
}
export interface Grant {
  counterparty: Address;
  contracts: GrantContract[];
  /** Every contract is covered right now. */
  active: boolean;
  /** Earliest expiry across the contracts that still have one. */
  expiry: number;
  /** Something was granted once and is no longer in force. */
  ended: boolean;
}

function summarize(counterparty: Address, contracts: GrantContract[]): Grant {
  const active = contracts.every((c) => c.active);
  const live = contracts.filter((c) => c.active).map((c) => c.expiry);
  const anyEver = contracts.some((c) => c.expiry > 0);
  return { counterparty, contracts, active, expiry: live.length ? Math.min(...live) : Math.max(0, ...contracts.map((c) => c.expiry)), ended: anyEver && !active && live.length === 0 };
}

/** Grants made by `me` (merchant side) or made to `me` (auditor side). */
export function useGrants(me: Address | undefined, side: "given" | "received") {
  const sdk = useZamaSDK();
  return useQuery({
    queryKey: ["grants", side, me],
    enabled: !!me,
    refetchInterval: 20_000,
    queryFn: async (): Promise<Grant[]> => {
      const others = await scan(side === "given" ? { delegator: me } : { delegate: me });
      return Promise.all(
        others.map(async (o) => {
          const delegator = side === "given" ? me! : o;
          const delegate = side === "given" ? o : me!;
          const contracts = await Promise.all(
            DELEGATED.map(async (c): Promise<GrantContract> => {
              const s = await sdk.delegations.getStatus({ contractAddress: c.address as Address, delegatorAddress: delegator, delegateAddress: delegate });
              return { key: c.key, label: c.label, active: s.isActive, expiry: Number(s.expiryTimestamp) };
            }),
          );
          return summarize(o, contracts);
        }),
      );
    },
  });
}

export function useChainTime() {
  const pc = usePc();
  return useQuery({ queryKey: ["chain-time"], refetchInterval: 30_000, queryFn: async () => Number((await pc.getBlock()).timestamp) });
}

export const remaining = (secs: number) => {
  if (secs <= 0) return "ended";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return d > 0 ? `${d}d ${h}h left` : h > 0 ? `${h}h ${m}m left` : `${m}m left`;
};
