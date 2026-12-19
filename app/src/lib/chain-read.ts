"use client";

/**
 * Reading the chain without a wallet: one shared viem client over the same routed transports the wallet stack uses. Pages that
 * only read (the tour, the live tiles on the home page) use this and never load wagmi or the encryption SDK.
 */
import { createPublicClient, fallback, http, type PublicClient } from "viem";
import { useQuery } from "@tanstack/react-query";
import { bscTestnet } from "./chain";
import { RPC_FALLBACK, RPC_LOGS, RPC_PRIMARY } from "./consts";
import { readPref, routedFetch } from "./route";
import { loadEvents, type TillEvent } from "./events";
import { deployments as D } from "./deployments";

/** Every read goes through routedFetch: direct when Quiet Route is off, through the mixnet (never directly) when it is on. */
export function chainTransport() {
  return fallback([
    http(RPC_PRIMARY, { fetchFn: routedFetch, timeout: 100_000, retryCount: 1 }),
    // the second host is on port 443 while Quiet Route is on: the mixnet exit only carries standard web ports
    http(readPref() ? RPC_LOGS : RPC_FALLBACK, { fetchFn: routedFetch, timeout: 100_000, retryCount: 1 }),
  ]);
}

let client: PublicClient | undefined;
export function getPublicClient(): PublicClient {
  return (client ??= createPublicClient({ chain: bscTestnet, transport: chainTransport() }) as PublicClient);
}

export function usePc(): PublicClient {
  return getPublicClient();
}

export function useEvents() {
  const pc = usePc();
  return useQuery<TillEvent[]>({
    queryKey: ["till-events", D.router],
    queryFn: () => loadEvents(pc),
    refetchInterval: 20_000,
    staleTime: 10_000,
  });
}
