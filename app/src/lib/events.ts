"use client";

import { createPublicClient, decodeEventLog, http, toHex, type Abi, type Hex, type PublicClient } from "viem";
import seed from "./events-seed.json";
import { RPC_LOGS, RPC_PRIMARY } from "./consts";
import { routedFetch } from "./route";
import { deployments as D } from "./deployments";
import { creditAbi, escrowAbi, registryAbi, routerAbi, booksAbi } from "./abi";

const ABI = [...registryAbi, ...routerAbi, ...creditAbi, ...escrowAbi, ...booksAbi].filter((x) => x.type === "event") as unknown as Abi;
const ADDRESSES = [D.registry, D.router, D.credit, D.escrow, D.books] as const;
const CHUNK = 4_900n; // the smallest window public RPCs allow (some cap getLogs at 10,000 blocks); wider windows are not needed with the cache
const KEY = `qt:events:v2:${D.router}`;

export interface TillEvent {
  name: string;
  args: Record<string, unknown>;
  address: string;
  blockNumber: number;
  logIndex: number;
  txHash: Hex;
}

interface RawLog {
  address: string;
  topics: Hex[];
  data: Hex;
  blockNumber: Hex;
  logIndex: Hex;
  transactionHash: Hex;
}

interface Cache {
  lastBlock: number;
  logs: RawLog[];
}

function readCache(): Cache {
  const shipped: Cache = seed.router === D.router.toLowerCase() ? { lastBlock: seed.lastBlock, logs: seed.logs as RawLog[] } : { lastBlock: Number(D.fromBlock) - 1, logs: [] };
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(KEY);
    const own = raw ? (JSON.parse(raw) as Cache) : null;
    if (own && own.lastBlock >= shipped.lastBlock) return own; // an old visit knows less than the copy that comes with the app
  } catch {
    /* ignore a corrupt cache */
  }
  return shipped;
}

function writeCache(c: Cache) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* storage full or blocked: the next load simply rescans */
  }
}

function decode(l: RawLog): TillEvent | null {
  try {
    const d = decodeEventLog({ abi: ABI, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
    return {
      name: String(d.eventName),
      args: (d.args ?? {}) as unknown as Record<string, unknown>,
      address: l.address.toLowerCase(),
      blockNumber: Number(BigInt(l.blockNumber)),
      logIndex: Number(BigInt(l.logIndex)),
      txHash: l.transactionHash,
    };
  } catch {
    return null; // a log from one of our contracts that is not part of the app's event set (for example Ownable)
  }
}

// The archival endpoint keeps full history (the other public endpoint prunes logs after about nine hours).
const archive = createPublicClient({ transport: http(RPC_LOGS, { fetchFn: routedFetch, timeout: 100_000, retryCount: 1 }) });
const recent = createPublicClient({ transport: http(RPC_PRIMARY, { fetchFn: routedFetch, timeout: 100_000, retryCount: 1 }) });

async function fetchRange(client: PublicClient, from: bigint, to: bigint, sizes: bigint[]): Promise<RawLog[]> {
  try {
    return (await client.request({
      method: "eth_getLogs",
      params: [{ address: [...ADDRESSES], fromBlock: toHex(from), toBlock: toHex(to) }],
    })) as unknown as RawLog[];
  } catch (e) {
    // Public RPCs differ in how wide a getLogs window they allow: split the window and try again.
    const msg = String((e as Error)?.message ?? e);
    if (to > from && /range|limit|exceed|too (many|large)|10000|50000/i.test(msg)) {
      const mid = from + (to - from) / 2n;
      const left = await fetchRange(client, from, mid, sizes);
      const right = await fetchRange(client, mid + 1n, to, sizes);
      return [...left, ...right];
    }
    throw e;
  }
}

/** Reads every Till event, scanning only the blocks it has not seen yet (cached in this browser's localStorage). */
export async function loadEvents(_client?: PublicClient): Promise<TillEvent[]> {
  const cache = readCache();
  const head = await archive.getBlockNumber().catch(() => recent.getBlockNumber());
  const windows: [bigint, bigint][] = [];
  for (let from = BigInt(cache.lastBlock) + 1n; from <= head; from += CHUNK) {
    windows.push([from, from + CHUNK - 1n > head ? head : from + CHUNK - 1n]);
  }
  const fresh: RawLog[] = [];
  for (let i = 0; i < windows.length; i += 4) {
    const part = await Promise.all(
      windows.slice(i, i + 4).map(([f, t]) => fetchRange(archive, f, t, []).catch(() => fetchRange(recent, f, t, []))),
    );
    part.forEach((p) => fresh.push(...p));
    // Keep what is done: a reload in the middle of a long scan (switching Quiet Route does one) goes on from here.
    writeCache({ lastBlock: Number(windows[Math.min(i + 3, windows.length - 1)]![1]), logs: [...cache.logs, ...fresh] });
  }
  const all = [...cache.logs, ...fresh];
  return all
    .map(decode)
    .filter((e): e is TillEvent => e !== null)
    .sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
}
