"use client";

/**
 * Client-side decryption state. Every decrypted value lives only in this React tree (memory): nothing is persisted,
 * logged, or sent anywhere except to the Zama relayer as part of the decryption request itself.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { useWalletState } from "@/lib/walletlite";
import type { Address, Hex } from "viem";
import { ZERO_HANDLE, errorText } from "./format";

export type Clear = bigint | boolean | number | string;
export interface RevealItem {
  handle: Hex;
  contract: Address;
}

interface RevealCtx {
  values: Record<string, Clear>;
  busy: Set<string>;
  error: string | null;
  reveal: (items: RevealItem[]) => Promise<Record<string, Clear>>;
  clearError: () => void;
}

const Ctx = createContext<RevealCtx | null>(null);

export function RevealProvider({ children }: { children: ReactNode }) {
  const sdk = useZamaSDK();
  const { address } = useWalletState();
  const [values, setValues] = useState<Record<string, Clear>>({});
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const inflight = useRef<Set<string>>(new Set());
  // Counts wallet changes. A decryption that finishes after the wallet changed belongs to the previous wallet and is dropped.
  const session = useRef(0);

  // A different wallet must never see a previous wallet's plaintext.
  useEffect(() => {
    session.current += 1;
    inflight.current = new Set();
    setValues({});
    setBusy(new Set());
    setError(null);
  }, [address]);

  const reveal = useCallback(
    async (items: RevealItem[]) => {
      const wanted = items.filter((i) => i.handle !== ZERO_HANDLE && !inflight.current.has(i.handle));
      const unique = [...new Map(wanted.map((i) => [i.handle, i])).values()];
      if (unique.length === 0) return {};
      const mine = session.current;
      unique.forEach((i) => inflight.current.add(i.handle));
      setBusy((b) => new Set([...b, ...unique.map((i) => i.handle)]));
      setError(null);
      try {
        const out = await sdk.decryption.decryptValues(unique.map((i) => ({ encryptedValue: i.handle, contractAddress: i.contract })));
        if (mine !== session.current) return {}; // the wallet changed while this was running: never show it to the new wallet
        setValues((v) => ({ ...v, ...(out as Record<string, Clear>) }));
        return out as Record<string, Clear>;
      } catch (e) {
        if (mine === session.current) setError(errorText(e));
        return {};
      } finally {
        if (mine === session.current) {
          unique.forEach((i) => inflight.current.delete(i.handle));
          setBusy((b) => {
            const n = new Set(b);
            unique.forEach((i) => n.delete(i.handle));
            return n;
          });
        }
      }
    },
    [sdk],
  );

  const value = useMemo(() => ({ values, busy, error, reveal, clearError: () => setError(null) }), [values, busy, error, reveal]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useReveal(): RevealCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useReveal outside RevealProvider");
  return c;
}

