"use client";

import { useCallback, useState } from "react";
import { useBalance, useReadContract, useWriteContract } from "wagmi";
import { parseAbi, type Abi, type Address, type Hex } from "viem";
import { bscTestnet, FEES } from "./chain";
import { usePc } from "./chain-read";
import { ZERO_HANDLE } from "./format";
import { switchToBsc, useWalletState } from "./walletlite";

export const ACL_ADDRESS = "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36" as const;
const aclAbi = parseAbi(["function persistAllowed(bytes32 handle, address account) view returns (bool)"]);
export const erc20Abi = parseAbi(["function balanceOf(address) view returns (uint256)", "function mint(address to, uint256 amount)"]);

export { usePc, useEvents } from "./chain-read";

/** Wallet state in one place, the same one the navbar shows. `ready` means connected on BNB Smart Chain testnet. */
export function useWallet() {
  const s = useWalletState();
  const isConnected = s.status === "connected" && !!s.address;
  return {
    address: s.address ?? undefined,
    isConnected,
    restoring: s.status === "restoring",
    /** The wallet has not said which network it is on yet, or would not say. */
    checkingNetwork: isConnected && s.chainId === null && !s.chainUnread,
    networkUnread: isConnected && s.chainUnread,
    wrongNetwork: isConnected && s.chainId !== null && s.chainId !== bscTestnet.id,
    ready: isConnected && s.chainId === bscTestnet.id,
    switching: s.switching,
    switchToBsc,
  };
}

/** Enough test BNB for a few transactions. */
export const MIN_GAS = 3_000_000_000_000_000n;

/** `low` is only true when the balance was read and really is too low: a failed read says so in `failed` instead. */
export function useTbnb(address?: Address) {
  const q = useBalance({ address, chainId: bscTestnet.id, query: { enabled: !!address, refetchInterval: 15_000 } });
  const value = q.data?.value;
  const enough = value !== undefined && value >= MIN_GAS;
  return { value, enough, low: value !== undefined && !enough && !q.isError, failed: q.isError && !enough, read: { data: q.isError ? undefined : value, isError: q.isError, isFetching: q.isFetching, refetch: q.refetch } };
}

/** Reads again and gives the fresh value, or fails: money is never moved on a balance that could not be read. */
export async function mustRead<T>(read: { refetch: () => Promise<{ data?: T; isError: boolean }> }, what: string): Promise<T> {
  const r = await read.refetch();
  if (r.isError || r.data === undefined) throw new Error(`Couldn't read ${what} from the chain, so nothing was sent. Try again.`);
  return r.data;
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
  return {
    entitled: mine.data === true && ctr.data === true,
    loading: enabled && (mine.isLoading || ctr.isLoading),
    known: enabled,
    read: {
      data: mine.data !== undefined && ctr.data !== undefined ? true : undefined,
      isError: enabled && ((mine.isError && mine.data === undefined) || (ctr.isError && ctr.data === undefined)),
      isFetching: mine.isFetching || ctr.isFetching,
      refetch: () => Promise.all([mine.refetch(), ctr.refetch()]),
    },
  };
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
