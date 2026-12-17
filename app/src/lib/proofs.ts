"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address, Hex } from "viem";
import { deployments as D } from "./deployments";
import { A, deskAbi } from "./till";
import { usePc } from "./hooks";

/** The only thresholds a verifier can ask about, in whole cUSDC. Mirrors ProofDesk.ladder(). */
export const LADDER = [100, 250, 500, 1000, 2500, 5000, 10000] as const;
export const MAX_WINDOW = 8;
export const PROOF_EPOCH = D.proofEpochSeconds;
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

/** Every request on the desk, newest first. Only public facts live here: who asked, which till, the question and its status. */
export function useProofs() {
  const pc = usePc();
  return useQuery({
    queryKey: ["proofs", D.desk],
    refetchInterval: 12_000,
    queryFn: async (): Promise<ProofRow[]> => {
      const count = (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "proofCount" })) as bigint;
      const from = count > 150n ? count - 149n : 1n;
      const ids: bigint[] = [];
      for (let i = count; i >= from && i >= 1n; i--) ids.push(i);
      const now = Math.floor(Date.now() / 1000);
      return Promise.all(
        ids.map(async (id) => toRow(id, (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "proofOf", args: [id] })) as unknown as Record<string, unknown>, now)),
      );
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

/** Today's usage of the rate limits for one till and one verifier (public counters). */
export function useQuota(merchantId?: bigint, verifier?: Address) {
  const pc = usePc();
  return useQuery({
    queryKey: ["quota", String(merchantId), verifier],
    enabled: merchantId !== undefined,
    refetchInterval: 15_000,
    queryFn: async () => {
      const epoch = (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "currentEpoch" })) as bigint;
      const used = (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "approvedInEpoch", args: [merchantId!, epoch] })) as number;
      const verifierUsed = verifier
        ? ((await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "verifierUsed", args: [merchantId!, verifier, epoch] })) as boolean)
        : false;
      return { epoch, used: Number(used), verifierUsed };
    },
  });
}
