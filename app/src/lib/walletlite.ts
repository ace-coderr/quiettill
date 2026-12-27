"use client";

/**
 * The one wallet state of the app. The navbar, the pages and wagmi all read it, so they cannot disagree. No wallet library is
 * behind it: it finds the browser's wallets (EIP-6963), talks to the chosen one directly (EIP-1193) and remembers the choice, so the
 * page shell stays light and the wagmi and encryption stack, where a page needs it, signs through this same provider.
 *
 * Rule: only `connectWallet` and `switchToBsc`, both called from a click, may make the wallet open a window. Everything that runs on
 * its own (page load, focus, wallet events) uses `eth_accounts` and `eth_chainId`, which never prompt.
 */
import { useSyncExternalStore } from "react";
import { BSC_CHAIN_ID, CHAIN_PARAMS } from "./consts";
import { WalletProblem, isPending, isRejected, isUnknownChain, walletText } from "./wallet-errors";

const ACCOUNT_KEY = "qt:acct";
const WALLET_KEY = "qt:wallet";
const LEGACY = "window.ethereum";
const QUIET_MS = 5_000;

export interface Eip1193 {
  request(a: { method: string; params?: unknown }): Promise<unknown>;
  on?(ev: string, fn: (...a: never[]) => void): unknown;
  removeListener?(ev: string, fn: (...a: never[]) => void): unknown;
}
export interface WalletInfo {
  /** The wallet's reverse domain name, e.g. io.metamask: stable between visits. */
  id: string;
  name: string;
  icon: string | null;
}
interface Found extends WalletInfo {
  provider: Eip1193;
}

export interface WalletState {
  status: "idle" | "restoring" | "connecting" | "connected";
  address: `0x${string}` | null;
  /** Always the wallet's own latest answer to eth_chainId; null while it is being asked. */
  chainId: number | null;
  /** The wallet did not answer the network question. */
  chainUnread: boolean;
  switching: boolean;
  wallet: WalletInfo | null;
  /** The person has to pick one of `wallets`. */
  choosing: boolean;
  wallets: WalletInfo[];
  lastUsed: string | null;
  message: string | null;
}

const EMPTY: WalletState = { status: "idle", address: null, chainId: null, chainUnread: false, switching: false, wallet: null, choosing: false, wallets: [], lastUsed: null, message: null };
let state = EMPTY;
const subs = new Set<() => void>();
function set(p: Partial<WalletState>) {
  state = { ...state, ...p };
  subs.forEach((f) => f());
}

export const subscribeWallet = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const getWallet = () => state;
export const useWalletState = () => useSyncExternalStore(subscribeWallet, getWallet, () => EMPTY);

const read = (k: string) => {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) window.localStorage.removeItem(k);
    else window.localStorage.setItem(k, v);
  } catch {
    /* storage blocked: just not remembered */
  }
};

/* ------------------------------------------------------------------ finding the wallets */

const found = new Map<string, Found>();
const info = ({ id, name, icon }: WalletInfo): WalletInfo => ({ id, name, icon });

function announced(e: Event) {
  const d = (e as CustomEvent<{ info?: { rdns?: string; name?: string; icon?: string }; provider?: Eip1193 }>).detail;
  if (!d?.info?.rdns || typeof d.provider?.request !== "function" || found.has(d.info.rdns)) return;
  const icon = d.info.icon && /^data:image\//.test(d.info.icon) ? d.info.icon : null; // never load an icon from somebody's server
  found.set(d.info.rdns, { id: d.info.rdns, name: String(d.info.name ?? "Browser wallet").slice(0, 40), icon, provider: d.provider });
  set({ wallets: [...found.values()].map(info) });
}

/** Wallets that announce themselves; an older one that only sets window.ethereum counts when nothing else is there. */
function available(): Found[] {
  if (found.size) return [...found.values()];
  const e = (window as unknown as { ethereum?: Eip1193 & { isRabby?: boolean; isMetaMask?: boolean } }).ethereum;
  return e?.request ? [{ id: LEGACY, name: e.isRabby ? "Rabby" : e.isMetaMask ? "MetaMask" : "Your wallet", icon: null, provider: e }] : [];
}

const ask = () => window.dispatchEvent(new Event("eip6963:requestProvider"));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Extensions can be slower than the page. Waits for the wanted wallet, or for any wallet when none is wanted. */
async function waitFor(id: string | null, ms: number): Promise<Found[]> {
  const until = Date.now() + ms;
  for (;;) {
    const list = available();
    const want = id && list.find((w) => w.id === id);
    if (want) return [want];
    if (Date.now() >= until) return list;
    if (!id && list.length) {
      await sleep(150); // a second wallet may still be announcing itself
      return available();
    }
    ask();
    await sleep(100);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", announced);
  ask();
}

/* ------------------------------------------------------------------ the connected wallet */

let current: Found | null = null;
/** The wallet whose accounts we accept: the connected one, or the one asked last. Cleared by Disconnect. */
let wanted: Found | null = null;

/** The provider every signature goes through. */
export const currentProvider = (): Eip1193 | null => current?.provider ?? null;

/** A question that never opens a window, with a deadline: a wallet that is starting up can leave it unanswered. */
function quiet<T>(w: Found, method: string): Promise<T> {
  return Promise.race([
    w.provider.request({ method }) as Promise<T>,
    sleep(QUIET_MS).then(() => {
      throw new WalletProblem(`${w.name} did not answer.`);
    }),
  ]);
}

let chainAsk = 0;
/** Reads the network from the wallet itself. The answer is the only thing `chainId` is ever set from. */
export async function refreshChain(): Promise<number | null> {
  const w = current;
  if (!w) return null;
  const mine = ++chainAsk;
  try {
    const id = Number(await quiet<string>(w, "eth_chainId"));
    if (mine === chainAsk && w === current && (state.chainId !== id || state.chainUnread)) set({ chainId: id, chainUnread: false });
    return id;
  } catch {
    if (mine === chainAsk && w === current) set({ chainId: null, chainUnread: true });
    return null;
  }
}

const watched = new WeakSet<object>();
function watch(w: Found) {
  if (watched.has(w.provider) || typeof w.provider.on !== "function") return;
  watched.add(w.provider);
  w.provider.on("accountsChanged", ((list: string[]) => {
    if (wanted?.provider !== w.provider) return;
    if (list?.[0]) void adopt(w, list[0]);
    else if (current) released(w);
  }) as never);
  const chain = () => current?.provider === w.provider && void refreshChain();
  w.provider.on("chainChanged", chain as never);
  w.provider.on("connect", chain as never);
}

/** The wallet took its account back: it was locked, or the site was disconnected there. Unlocking brings it back by itself. */
function released(w: Found) {
  current = null;
  set({ status: "idle", address: null, chainId: null, chainUnread: false, wallet: null, message: `${w.name} is locked or no longer shares an account with this site. Unlock it, or connect again.` });
}

async function adopt(w: Found, account: string) {
  const other = current?.provider !== w.provider;
  current = w;
  wanted = w;
  watch(w);
  write(ACCOUNT_KEY, account);
  write(WALLET_KEY, w.id);
  if (!other && state.status === "connected" && state.address === account) return;
  set({ status: "connected", address: account as `0x${string}`, wallet: info(w), lastUsed: w.id, choosing: false, message: null, ...(other ? { chainId: null, chainUnread: false } : {}) });
  await refreshChain();
}

/** Missed an event? Asks the connected wallet again, without prompting. Runs when the person comes back to the page. */
async function resync() {
  const w = current;
  if (!w) return;
  void refreshChain();
  try {
    const list = await quiet<string[]>(w, "eth_accounts");
    if (w !== current) return;
    if (list[0]) void adopt(w, list[0]);
    else released(w);
  } catch {
    /* no answer: keep what we know */
  }
}

let started = false;
/** Once per page load: finds the remembered wallet and takes its account back, without a prompt. */
export async function startWallet() {
  if (started) return;
  started = true;
  window.addEventListener("focus", () => void resync());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void resync());
  try {
    Object.keys(window.localStorage) // what wagmi kept in earlier versions
      .filter((k) => k.startsWith("wagmi."))
      .forEach((k) => window.localStorage.removeItem(k));
  } catch {
    /* nothing to tidy */
  }

  const savedAccount = read(ACCOUNT_KEY)?.toLowerCase();
  const savedWallet = read(WALLET_KEY);
  set({ lastUsed: savedWallet });
  if (!savedAccount || state.status !== "idle") return;
  set({ status: "restoring", message: null });
  const list = await waitFor(savedWallet, 3_000);
  const waiting = () => getWallet().status === "restoring";
  if (!waiting()) return; // the person connected in the meantime
  const exact = !!savedWallet && list.some((w) => w.id === savedWallet);
  let problem = list.length ? "" : "Your wallet was not found in this browser. Turn its extension on, or connect another one.";
  for (const w of list) {
    let accounts: string[] = [];
    try {
      accounts = await quiet<string[]>(w, "eth_accounts").catch(async () => (await sleep(300), quiet<string[]>(w, "eth_accounts")));
    } catch {
      problem ||= `${w.name} did not answer. Open it, then connect again.`;
      continue;
    }
    if (!waiting()) return;
    // Without a remembered wallet (or when it is gone) only the one that still holds the same account counts.
    if (accounts[0] && (exact || accounts.some((a) => a.toLowerCase() === savedAccount))) return void adopt(w, accounts[0]);
    if (exact || list.length === 1) {
      wanted = w; // unlocking it connects again by itself
      watch(w);
      problem ||= `${w.name} is locked or no longer shares an account with this site. Unlock it, or connect again.`;
    }
  }
  set({ status: "idle", message: problem || "Your last wallet did not share its account. Connect again." });
}

/* ------------------------------------------------------------------ from a click only */

/** Asks the wallet for an account. With several wallets and none named, it asks the person which one first. */
export async function connectWallet(id?: string): Promise<void> {
  set({ message: null });
  const list = await waitFor(null, 600);
  if (!list.length) return set({ status: "idle", choosing: false, message: "No wallet found. Install MetaMask or open this page in a wallet browser." });
  if (!id && list.length > 1) return set({ choosing: true, wallets: list.map(info) });
  const w = list.find((x) => x.id === id) ?? list[0]!;
  wanted = w;
  watch(w);
  set({ status: "connecting", choosing: false, wallet: info(w), message: `Open ${w.name} and approve the request.` });
  const stillMine = () => wanted === w && state.status !== "connected";
  try {
    const accounts = (await w.provider.request({ method: "eth_requestAccounts" })) as string[];
    if (wanted !== w) return;
    if (!accounts?.[0]) throw new WalletProblem(`${w.name} did not share an account.`);
    await adopt(w, accounts[0]);
  } catch (e) {
    if (!stillMine()) return;
    set({ status: "idle", wallet: null, message: isRejected(e) ? `You closed the request in ${w.name}. Nothing was connected.` : walletText(e, w.name) });
  }
}

export const closeChooser = () => set({ choosing: false });

export function disconnectWallet() {
  current = null;
  wanted = null;
  write(ACCOUNT_KEY, null);
  set({ status: "idle", address: null, chainId: null, chainUnread: false, wallet: null, message: null });
}

/** Moves the wallet to BNB Smart Chain testnet, adding the network when the wallet does not have it. Throws a plain-English WalletProblem. */
export async function switchToBsc(): Promise<void> {
  const w = current;
  if (!w) throw new WalletProblem("Your wallet disconnected. Connect it again.");
  const chainId = CHAIN_PARAMS.chainId;
  const there = async () => {
    // the wallet can answer the request a moment before it has moved
    for (let i = 0; i < 6; i++) {
      if ((await refreshChain()) === BSC_CHAIN_ID) return true;
      await sleep(300);
    }
    return false;
  };
  const change = () => w.provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  set({ switching: true });
  try {
    if ((await refreshChain()) === BSC_CHAIN_ID) return;
    try {
      await change();
    } catch (e) {
      if (!isUnknownChain(e)) throw e;
      await w.provider.request({ method: "wallet_addEthereumChain", params: [CHAIN_PARAMS] });
      if (!(await there())) await change(); // some wallets add a network without moving to it
    }
    if (!(await there())) throw new WalletProblem(`${w.name} answered, but it is still on another network.`);
  } catch (e) {
    if ((await refreshChain()) === BSC_CHAIN_ID) return;
    throw new WalletProblem(isRejected(e) ? `You declined the network change in ${w.name}.` : isPending(e) ? walletText(e, w.name) : `${walletText(e, w.name)} You can also switch by hand, with the steps below.`);
  } finally {
    set({ switching: false });
  }
}
