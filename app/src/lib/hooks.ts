"use client";

import { useCallback, useState } from "react";
import { useAccount, useBalance, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { parseAbi, type Abi, type Address, type Hex } from "viem";
import { bscTestnet, FEES } from "./chain";
import { loadEvents, type TillEvent } from "./events";
import { deployments as D } from "./deployments";
import { ZERO_HANDLE } from "./format";

export const ACL_ADDRESS = "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36" as const;
const aclAbi = parseAbi(["function persistAllowed(bytes32 handle, address account) view returns (bool)"]);
export const erc20Abi = parseAbi(["function balanceOf(address) view returns (uint256)", "function mint(address to, uint256 amount)"]);

export function usePc() {
  const pc = usePublicClient({ chainId: bscTestnet.id });
  if (!pc) throw new Error("public client unavailable");
  return pc;
}

/** Wallet state in one place. `ready` means connected on BNB Smart Chain testnet. */
export function useWallet() {
  const { address, isConnected, chainId, status } = useAccount();
  const { switchChainAsync, isPending: switching } = useSwitchChain();
  const wrongNetwork = isConnected && chainId !== bscTestnet.id;
  return {
    address: address as Address | undefined,
    isConnected,
    connecting: status === "connecting" || status === "reconnecting",
    wrongNetwork,
    ready: isConnected && !wrongNetwork,
    switching,
    switchToBsc: () => switchChainAsync({ chainId: bscTestnet.id }),
  };
}

export function useTbnb(address?: Address) {
  const q = useBalance({ address, chainId: bscTestnet.id, query: { enabled: !!address, refetchInterval: 15_000 } });
  return { value: q.data?.value, loading: q.isLoading, low: q.data ? q.data.value < 3_000_000_000_000_000n : false };
}

/** Does this wallet hold a persistent ACL entry on the handle, and does the contract that computed it? Needed to decrypt. */
export function useEntitled(handle: Hex | undefined, contract: Address, user: Address | undefined) {
  const enabled = !!handle && handle !== ZERO_HANDLE && !!user;
  const mine = useReadContract({
    address: ACL_ADDRESS,
    abi: aclAbi,
    functionName: "persistAllowed",
    args: [handle as Hex, user as Address],
    chainId: bscTestnet.id,
    query: { enabled },
  });
  const ctr = useReadContract({
    address: ACL_ADDRESS,
    abi: aclAbi,
    functionName: "persistAllowed",
    args: [handle as Hex, contract],
    chainId: bscTestnet.id,
    query: { enabled },
  });
  return { entitled: mine.data === true && ctr.data === true, loading: enabled && (mine.isLoading || ctr.isLoading), known: enabled };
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

/** Sends a transaction with fees pinned to 1 gwei and waits for it to be mined. */
export function useSend() {
  const { writeContractAsync } = useWriteContract();
  const pc = usePc();
  return useCallback(
    async (p: { address: Address; abi: Abi | readonly unknown[]; functionName: string; args?: readonly unknown[]; onHash?: (h: Hex) => void }) => {
      const hash = await writeContractAsync({
        address: p.address,
        abi: p.abi as Abi,
        functionName: p.functionName,
        args: (p.args ?? []) as unknown[],
        chainId: bscTestnet.id,
        ...FEES,
      });
      p.onHash?.(hash);
      const receipt = await pc.waitForTransactionReceipt({ hash, timeout: 180_000 });
      if (receipt.status !== "success") throw new Error("The transaction was mined but reverted.");
      return { hash, receipt };
    },
    [writeContractAsync, pc],
  );
}

/** Small helper for buttons: runs an async action, tracks pending and error. */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>, onErr: (e: unknown) => string): Promise<T | undefined> => {
    setPending(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(onErr(e));
      return undefined;
    } finally {
      setPending(false);
    }
  }, []);
  return { pending, error, run, clear: () => setError(null) };
}
