"use client";

/**
 * The wallet state the page shell needs (the Connect button and the address pill), with no wallet library behind it. It talks to
 * the browser wallet directly (EIP-1193) and remembers the account in this browser, so the state survives navigation and the
 * heavy wallet stack (wagmi and the encryption SDK) only loads on pages that use it. Once those pages load, the bridge in
 * ChainProviders connects wagmi to the same account and mirrors every change back here.
 */
import { useSyncExternalStore } from "react";

const KEY = "qt:acct";

interface Eip1193 {
  request(a: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(ev: string, fn: (...a: never[]) => void): void;
}
const eth = (): Eip1193 | undefined => (typeof window === "undefined" ? undefined : (window as unknown as { ethereum?: Eip1193 }).ethereum);

let account: string | null = null;
let connecting = false;
let listening = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

try {
  if (typeof window !== "undefined") account = window.localStorage.getItem(KEY);
} catch {
  /* storage blocked: the account just is not remembered */
}

function remember(a: string | null) {
  account = a;
  try {
    if (a) window.localStorage.setItem(KEY, a);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* not remembered */
  }
  emit();
}

function listen() {
  if (listening || !eth()?.on) return;
  listening = true;
  eth()!.on!("accountsChanged", ((a: string[]) => remember(a[0] ?? null)) as never);
}

/** After a reload, check quietly (no prompt) that the remembered account is still the one the wallet exposes. */
let checked = false;
export async function verifyRemembered() {
  if (checked || !account || !eth()) return;
  checked = true;
  listen();
  try {
    const list = (await eth()!.request({ method: "eth_accounts" })) as string[];
    if (!list.length) remember(null);
    else if (list[0]!.toLowerCase() !== account.toLowerCase()) remember(list[0]!);
  } catch {
    /* leave it as it is */
  }
}

export class NoWalletError extends Error {}

export async function connectLite(): Promise<string> {
  const e = eth();
  if (!e) throw new NoWalletError("No wallet found. Install MetaMask or open this page in a wallet browser.");
  connecting = true;
  emit();
  try {
    const list = (await e.request({ method: "eth_requestAccounts" })) as string[];
    if (!list[0]) throw new Error("No account was shared.");
    listen();
    checked = true;
    remember(list[0]);
    return list[0];
  } finally {
    connecting = false;
    emit();
  }
}

export function disconnectLite() {
  // wagmi keeps its own memory of the last connection; forget it too so a later wallet page does not reconnect on its own
  try {
    Object.keys(window.localStorage)
      .filter((k) => k.startsWith("wagmi."))
      .forEach((k) => window.localStorage.removeItem(k));
  } catch {
    /* nothing to forget */
  }
  remember(null);
}

/** Used by the wallet bridge to mirror wagmi's account into this store. */
export function setLiteAccount(a: string | null) {
  if ((a ?? null) !== account) remember(a);
}

export const getLiteAccount = () => account;

/** The remembered account (or null). Server and first client render say null so the markup matches; it fills in right after. */
export function useLiteWallet() {
  const acct = useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => account,
    () => null,
  );
  const busy = useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => connecting,
    () => false,
  );
  return { address: acct as `0x${string}` | null, connecting: busy };
}
