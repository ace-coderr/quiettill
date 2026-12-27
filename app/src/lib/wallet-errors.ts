/** What browser wallets answer when something goes wrong, in plain English. No library, so the page shell can use it. */

/** An error whose message is already written for people. */
export class WalletProblem extends Error {
  override name = "WalletProblem";
}

type Raw = { code?: unknown; message?: unknown; data?: { code?: unknown; originalError?: unknown }; cause?: unknown };

/** Every code in the error and in the errors wrapped inside it. */
function codes(e: unknown, depth = 0): number[] {
  if (!e || typeof e !== "object" || depth > 4) return [];
  const r = e as Raw;
  return [Number(r.code), Number(r.data?.code), ...codes(r.data?.originalError, depth + 1), ...codes(r.cause, depth + 1)].filter((n) => Number.isFinite(n) && n !== 0);
}
const text = (e: unknown) => String((e as Raw)?.message ?? e ?? "");

export const isRejected = (e: unknown) => codes(e).includes(4001) || /user (rejected|denied|cancell?ed)/i.test(text(e));
export const isPending = (e: unknown) => codes(e).includes(-32002) || /already (pending|processing)/i.test(text(e));
/** 4902, or a wallet that has no way to switch and may still be able to add. */
export const isUnknownChain = (e: unknown) => codes(e).some((c) => c === 4902 || c === -32601 || c === 4200) || /unrecognized chain|unknown chain|has not been added|try adding the chain/i.test(text(e));

export function walletText(e: unknown, wallet: string): string {
  if (e instanceof WalletProblem) return e.message;
  if (isPending(e)) return `Open ${wallet}, a request is waiting.`;
  if (isRejected(e)) return `You closed the request in ${wallet}.`;
  const c = codes(e);
  if (c.includes(4100)) return `${wallet} has not allowed this site yet. Open it, unlock it and connect again.`;
  if (c.includes(4900) || c.includes(4901)) return `${wallet} is offline right now. Open it and check that it can reach its network.`;
  if (c.includes(4200) || c.includes(-32601)) return `${wallet} does not support this request.`;
  const said = text(e).replace(/\s+/g, " ").trim().slice(0, 160);
  return said ? `${wallet} answered: ${said.replace(/[.!]$/, "")}.` : `${wallet} did not say what went wrong.`;
}
