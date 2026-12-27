import { EXPLORER } from "./consts";
import { WalletProblem, isPending } from "./wallet-errors";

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
  if (!/^\d{1,13}(\.\d{1,6})?$/.test(t)) return undefined;
  const [w, f = ""] = t.split(".");
  const v = BigInt(w!) * 1_000_000n + BigInt(f.padEnd(6, "0"));
  return v <= 0xffffffffffffffffn ? v : undefined; // an encrypted amount is a 64-bit number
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
  VerifierLimit: "This verifier already got an answer from this till in the last 24 hours. It can be answered again later.",
  MerchantLimit: "This till has reached its limit of approved proofs for the last 24 hours. The next one frees up later.",
  AlreadyPending: "You already have an open request on this till. Wait for the merchant to answer it.",
  InboxIsClosed: "This merchant is not taking new requests right now.",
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
function isRouteError(e: unknown): boolean {
  return typeof e === "object" && e !== null && ((e as { name?: string }).name === "RouteError" || isRouteError((e as { cause?: unknown }).cause));
}

export function errorText(e: unknown): string {
  if (isRouteError(e)) return "Quiet Route is on and the mixnet did not answer, so nothing was sent. Open Quiet Route in the top bar to try again, or turn it off to continue directly.";
  const err = e as { shortMessage?: string; message?: string; name?: string; cause?: { shortMessage?: string; message?: string }; walk?: (f: (x: unknown) => boolean) => unknown };
  if (e instanceof WalletProblem) return e.message;
  if (isPending(e)) return "Open your wallet, a request is waiting.";
  const m = err?.shortMessage ?? err?.cause?.shortMessage ?? err?.message ?? String(e);
  if (/user rejected|user denied|denied|rejected|ACTION_REJECTED|code.?4001|cancell?ed/i.test(m)) return "You cancelled the request in your wallet. Nothing was sent.";
  if (/does not match the target chain|ChainMismatch|chain mismatch|wrong (chain|network)|unrecognized chain|chain.*not configured|network changed/i.test(m)) return "Your wallet is on a different network. Switch to BNB Smart Chain testnet and try again.";
  if (/disconnected|not connected|connector not connected|ConnectorNotConnected|no account/i.test(m)) return "Your wallet disconnected. Connect it again and try once more.";
  if (/Failed to fetch|NetworkError|HttpRequestError|fetch failed|timed out|timeout/i.test(m)) return "Could not reach the network. Check your connection (or turn Quiet Route off) and try again.";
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
