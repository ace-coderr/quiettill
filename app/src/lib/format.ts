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

const REVERTS: Record<string, string> = {
  AdvanceNotAllowed: "An advance is already running for this till, or the last one defaulted, so a new one cannot be requested.",
  NotEnoughDistinctPayers: "Not enough different customers have paid this till yet.",
  TermsNotPosted: "The lender has not posted terms yet.",
  CheckpointNotDue: "The next progress check is not due yet.",
  CheckpointPending: "A progress check is already waiting for its result.",
  NoCheckpointPending: "There is no progress check waiting.",
  NoActiveAdvance: "There is no running advance on this till.",
  ClosePending: "A close request is already waiting for its result.",
  NoClosePending: "There is no close request waiting.",
  OnlyMerchantOwner: "Only the wallet that owns this till can do that.",
  OnlyLender: "Only the lender wallet can do that.",
  MerchantInactive: "This till is switched off.",
  BadTerms: "Those terms are not allowed. Check each number.",
  NotGranted: "The books changed since the last permission step. Run it again and the answer will be computed.",
  VerifierLimit: "This verifier already got an answer from this till today. Another can be approved tomorrow.",
  MerchantLimit: "This till has reached today's limit of approved proofs. Try again tomorrow.",
  RequestExpired: "This request ran out of time. Ask the verifier to send a new one.",
  NotPending: "This request has already been answered.",
  BadWindow: "Pick between 1 and 8 days.",
  BadRung: "Pick one of the listed thresholds.",
  DelegationExpirationTooSoon: "Access has to last at least one hour.",
  DelegationSelfNotAllowed: "You cannot give access to your own wallet.",
  DelegationNotFoundError: "There is no access to remove for that address.",
  EnforcedPause: "The contracts are paused.",
};

/** Plain-English text for anything that can go wrong. Never includes amounts. */
export function errorText(e: unknown): string {
  const err = e as { shortMessage?: string; message?: string; name?: string; cause?: { shortMessage?: string; message?: string }; walk?: (f: (x: unknown) => boolean) => unknown };
  const m = err?.shortMessage ?? err?.cause?.shortMessage ?? err?.message ?? String(e);
  if (/user rejected|denied|rejected the request/i.test(m)) return "You cancelled the request in your wallet.";
  const found = typeof err?.walk === "function" ? (err.walk((x) => typeof (x as { data?: { errorName?: string } })?.data?.errorName === "string") as { data?: { errorName?: string } } | null) : null;
  const name = found?.data?.errorName ?? Object.keys(REVERTS).find((k) => m.includes(k));
  if (name && REVERTS[name]) return REVERTS[name];
  if (/DelegationExpired|delegation.*(expired|not found|inactive)|not (allowed|authorized) to decrypt/i.test(m)) return "Access has ended or was taken back, so this cannot be unlocked any more.";
  if (/insufficient funds/i.test(m)) return "Your wallet does not have enough BNB for the network fee. The faucet link above can top it up.";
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
