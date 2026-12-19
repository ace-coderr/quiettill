"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address, Hex } from "viem";
import { deployments as D } from "./deployments";
import { A, deskAbi } from "./till";
import { usePc } from "./chain-read";

/** The only thresholds a verifier can ask about, in whole cUSDC. Mirrors ProofDesk.ladder(). */
export const LADDER = [100, 250, 500, 1000, 2500, 5000, 10000] as const;
export const MAX_WINDOW = 8;
/** Length of the rolling window both rate limits use, in seconds. */
export const PROOF_WINDOW = D.proofEpochSeconds;
export const PROOF_MAX_PER_EPOCH = D.proofMaxPerEpoch;
export const PROOF_TTL = D.proofTtlSeconds;

export type ProofState = "Pending" | "Expired" | "Approved" | "Declined";

export interface ProofRow {
  id: bigint;
  verifier: Address;
  merchantId: bigint;
  createdAt: number;
  decidedAt: number;
  window: number;
  rung: number;
  state: ProofState;
  answer: Hex;
}

const STATES = ["None", "Pending", "Approved", "Declined"] as const;

export function toRow(id: bigint, p: Record<string, unknown>, now = Math.floor(Date.now() / 1000)): ProofRow {
  const status = STATES[Number(p.status)] ?? "None";
  const createdAt = Number(p.createdAt);
  const state: ProofState = status === "Pending" ? (now > createdAt + PROOF_TTL ? "Expired" : "Pending") : status === "Approved" ? "Approved" : "Declined";
  return {
    id,
    verifier: p.verifier as Address,
    merchantId: p.merchantId as bigint,
    createdAt,
    decidedAt: Number(p.decidedAt),
    window: Number(p.window),
    rung: Number(p.rung),
    state,
    answer: p.answer as Hex,
  };
}

export const question = (r: Pick<ProofRow, "window" | "rung">) =>
  `Is verified revenue over the last ${r.window} day${r.window === 1 ? "" : "s"} at least ${LADDER[r.rung]?.toLocaleString("en-US")} cUSDC?`;

const PAGE = 50n;

async function loadRows(pc: ReturnType<typeof usePc>, ids: bigint[]): Promise<ProofRow[]> {
  if (ids.length === 0) return [];
  const now = Math.floor(Date.now() / 1000);
  const res = await pc.multicall({ contracts: ids.map((id) => ({ address: A.desk, abi: deskAbi, functionName: "proofOf", args: [id] }) as const), allowFailure: false });
  return res.map((p, i) => toRow(ids[i]!, p as unknown as Record<string, unknown>, now));
}

/** The newest requests on one till, read from the desk's own per-till index, so another till's flood never buries them. */
export function useMerchantProofs(merchantId?: bigint) {
  const pc = usePc();
  return useQuery({
    queryKey: ["proofs", "merchant", D.desk, String(merchantId)],
    enabled: merchantId !== undefined,
    refetchInterval: 12_000,
    queryFn: async () => {
      const ids = (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "proofIdsOfMerchant", args: [merchantId!, 0n, PAGE] })) as readonly bigint[];
      const total = (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "merchantProofCount", args: [merchantId!] })) as bigint;
      return { rows: await loadRows(pc, [...ids]), total: Number(total) };
    },
  });
}

/** The newest requests one verifier wallet has sent. */
export function useVerifierProofs(verifier?: Address) {
  const pc = usePc();
  return useQuery({
    queryKey: ["proofs", "verifier", D.desk, verifier],
    enabled: !!verifier,
    refetchInterval: 12_000,
    queryFn: async () => {
      const ids = (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "proofIdsOfVerifier", args: [verifier!, 0n, PAGE] })) as readonly bigint[];
      return loadRows(pc, [...ids]);
    },
  });
}

export function useProof(id?: bigint) {
  const pc = usePc();
  return useQuery({
    queryKey: ["proof", String(id)],
    enabled: id !== undefined,
    refetchInterval: 10_000,
    retry: 0,
    queryFn: async (): Promise<ProofRow> =>
      toRow(id!, (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "proofOf", args: [id!] })) as unknown as Record<string, unknown>),
  });
}

/** Where the two rate limits stand for one till and one verifier (public counters over a rolling window). */
export function useQuota(merchantId?: bigint, verifier?: Address) {
  const pc = usePc();
  return useQuery({
    queryKey: ["quota", String(merchantId), verifier],
    enabled: merchantId !== undefined,
    refetchInterval: 15_000,
    queryFn: async () => {
      const used = (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "approvedRecently", args: [merchantId!] })) as number;
      const merchantAt = (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "merchantAvailableAt", args: [merchantId!] })) as bigint;
      const verifierAt = verifier
        ? ((await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "verifierAvailableAt", args: [merchantId!, verifier] })) as bigint)
        : 0n;
      const closed = (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "closed", args: [merchantId!] })) as boolean;
      const now = Math.floor(Date.now() / 1000);
      return { used: Number(used), merchantAt: Number(merchantAt), verifierAt: Number(verifierAt), closed, verifierBlocked: Number(verifierAt) > now, merchantBlocked: Number(used) >= PROOF_MAX_PER_EPOCH && Number(merchantAt) > now };
    },
  });
}
