import { EXPLORER } from "./chain";

export const ZERO_HANDLE = "0x0000000000000000000000000000000000000000000000000000000000000000" as const;

export function shortHandle(h: string): string {
  return h.length > 14 ? `${h.slice(0, 8)}…${h.slice(-6)}` : h;
}

export function shortAddr(a: string): string {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

/** Token base units (6 decimals) to a plain decimal string without trailing zeros: 12500000n -> "12.5". */
export function fmtUnits(v: bigint): string {
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  const w = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${w}${frac ? "." + frac : ""}`;
}

/** "12.5" -> 12500000n. Returns undefined for anything that is not a plain non-negative amount with <= 6 decimals. */
export function parseUnits6(s: string): bigint | undefined {
  const t = s.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(t)) return undefined;
  const [w, f = ""] = t.split(".");
  return BigInt(w!) * 1_000_000n + BigInt(f.padEnd(6, "0"));
}

export const addrUrl = (a: string) => `${EXPLORER}/address/${a}`;
export const txUrl = (h: string) => `${EXPLORER}/tx/${h}`;

export function errorText(e: unknown): string {
  const err = e as { shortMessage?: string; message?: string; name?: string; cause?: { shortMessage?: string; message?: string } };
  const m = err?.shortMessage ?? err?.cause?.shortMessage ?? err?.message ?? String(e);
  if (/user rejected|denied|rejected the request/i.test(m)) return "You cancelled the request in your wallet.";
  return m.length > 220 ? m.slice(0, 220) + "…" : m;
}

export const STATUS_NAMES = ["None", "OnSchedule", "Behind", "Repaid", "Default"] as const;
export type StatusName = (typeof STATUS_NAMES)[number];

export const STATUS_LABEL: Record<StatusName, string> = {
  None: "No advance",
  OnSchedule: "On schedule",
  Behind: "Behind",
  Repaid: "Repaid",
  Default: "Default",
};
