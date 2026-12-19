"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address, Hex } from "viem";
import { Pill } from "@/components/ui";
import { QueryProvider } from "@/components/QueryProvider";
import { usePc } from "@/lib/chain-read";
import { A } from "@/lib/till";
import { booksAbi, creditAbi, routerAbi } from "@/lib/abi";

interface Props {
  handle: Hex;
  tx: Hex;
  read: { contract: "books" | "router" | "credit"; fn: string; args: string[]; pick?: number };
}
const ABIS = { books: booksAbi, router: routerAbi, credit: creditAbi } as const;
const ADDR = { books: A.books, router: A.router, credit: A.credit } as const;

/** Reads the same value from the chain right now, so the page can say whether the recorded handle is still the current one. */
function Line({ handle, tx, read }: Props) {
  const pc = usePc();
  const live = useQuery({
    queryKey: ["tour-current", handle],
    staleTime: 60_000,
    retry: 1,
    enabled: read.fn !== "__event",
    queryFn: async (): Promise<"current" | "changed"> => {
      const args = read.args.map((a) => BigInt(a));
      const res = await pc.readContract({ address: ADDR[read.contract] as Address, abi: ABIS[read.contract] as never, functionName: read.fn as never, args: args as never });
      const now = (read.pick !== undefined ? (res as readonly unknown[])[read.pick] : res) as string;
      return now.toLowerCase() === handle.toLowerCase() ? "current" : "changed";
    },
  });
  void tx;
  return (
    <>
      {live.isLoading ? "Checking the chain…" : live.data === "current" ? <><Pill tone="ok">live</Pill> This is the value the chain holds for this till right now.</> : live.isError ? "Could not reach the chain to double-check." : <><Pill tone="warn">older</Pill> A later payment has replaced this value. What you see is what it was when recorded.</>}
    </>
  );
}

/** The live line of a tour step. Loaded only once a step is on screen, with its own read-only query cache. */
export default function LiveCheck(p: Props) {
  return (
    <QueryProvider>
      <Line {...p} />
    </QueryProvider>
  );
}
