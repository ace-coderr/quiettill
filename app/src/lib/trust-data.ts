/** Content of the "How privacy works" page. Mirrors the ACL matrix, HCU table and leak list in the repository README. */

export type Cell = "yes" | "no" | "pub" | "dash" | string;

export const ACL_COLUMNS = ["Merchant", "Payer", "Lender", "Anyone running a checkpoint", "Public"] as const;

export const ACL_ROWS: { item: string; cells: Cell[] }[] = [
  { item: "Invoice amount", cells: ["yes", "designated payer only", "no", "no", "no"] },
  { item: "Invoice paid flag", cells: ["yes", "designated payer only", "no", "no", "no"] },
  { item: "Payment amount (token transfer)", cells: ["payout address", "sender", "no", "no", "no"] },
  { item: "Gross revenue per day", cells: ["yes", "no", "no", "no", "no"] },
  { item: "Credit revenue per day", cells: ["yes", "no", "no", "no", "no"] },
  { item: "Per-payer counted amount", cells: ["dash", "dash", "dash", "dash", "dash"] },
  { item: "Distinct payers per day / window", cells: ["yes", "yes", "yes", "yes", "pub"] },
  { item: "Lender terms", cells: ["yes", "yes", "yes", "yes", "pub"] },
  { item: "Credit limit of a draw (and the preview)", cells: ["yes", "no", "no", "no", "no"] },
  { item: "Approved (advance paid out)", cells: ["yes", "no", "yes", "no", "no"] },
  { item: "Debt", cells: ["yes", "no", "no", "no", "no"] },
  { item: "Repaid by one payment (holdback)", cells: ["yes", "no", "no", "no", "no"] },
  { item: "Repaid since last checkpoint", cells: ["yes", "no", "no", "no", "no"] },
  { item: "Behind and repaid flags of a checkpoint", cells: ["yes", "yes", "yes", "yes", "pub"] },
  { item: "Debt is zero (closing an advance early)", cells: ["yes", "yes", "yes", "yes", "pub"] },
  { item: "Advance status", cells: ["yes", "yes", "yes", "yes", "pub"] },
  { item: "Lender deposited total and free liquidity", cells: ["no", "no", "yes", "no", "no"] },
  { item: "Merchant escrow per settlement period", cells: ["yes", "no", "no", "no", "no"] },
  { item: "Pooled escrow of a period", cells: ["dash", "dash", "dash", "dash", "dash"] },
  { item: "Settled amount paid to the lender", cells: ["no", "no", "yes", "no", "no"] },
];

export const ACL_NOTES = [
  "A dash means nobody: the value only exists as a locked number the contract itself computes with.",
  "The token itself lets the receiving and the sending address read every transfer it computes. That is why the payout address can read the advance amount and the lender can read a settlement payout.",
  "Identical operations on identical inputs give identical locked values, which share the same permissions. This only ever shares equal values, and the tests pin down the multi-merchant case.",
];

export const LEAKS: { title: string; body: string }[] = [
  { title: "Addresses", body: "Who registered as a merchant, each payout address, and who paid whom. Events carry the merchant, the invoice and the payer; the token shows from and to." },
  { title: "Timing and counts", body: "When every payment, advance, checkpoint and payout happened, and how many payments each merchant receives. The number of distinct customers per day is public on purpose." },
  { title: "That an advance is active", body: "The status is public, and a payment during an advance causes an extra transfer to the escrow that shows on the chain. A refunded underpayment shows as a transfer and a transfer back." },
  { title: "One yes or no per check", body: "Behind or not, repaid or not, once per progress check. It is how a lender can rely on you without reading your books." },
  { title: "The lender can estimate revenue", body: "A payout to the lender is the share taken from every sale in that window, pooled over all merchants with an advance. With a single borrower it is exact up to rounding. The lender still cannot read debt, limit, per-merchant escrow, invoices or daily totals." },
  { title: "Gas", body: "A transaction's gas only weakly hints at which branch ran, because every branch runs the same locked operations." },
];

export const LIMITS: string[] = [
  "One lender, fixed when the contracts are deployed.",
  "A refunded underpayment still counts the payer once in the public distinct-customer gate. The per-payer cap bounds the damage, but washing costs only gas, so treat the gate as a speed bump and price it in.",
  "An advance request above the limit resolves to zero without failing, so it cannot be used to probe the limit. The merchant can close that empty advance at once.",
  "Progress checks depend on the Zama relayer and key service for the public decryption.",
  "Money sent to the router, escrow or credit contract with a plain transfer (no hook) is not accounted for and cannot be recovered.",
];

export const HCU: { tx: string; total: string; depth: string; flag?: boolean }[] = [
  { tx: "register / postTerms / finalizeCheckpoint / closeZeroAdvance", total: "0", depth: "0" },
  { tx: "createInvoice", total: "32", depth: "32" },
  { tx: "requestClose", total: "83,000", depth: "83,000" },
  { tx: "checkpoint", total: "201,032", depth: "118,000" },
  { tx: "settle", total: "586,032", depth: "369,000" },
  { tx: "withdrawUnused", total: "967,032", depth: "588,000" },
  { tx: "Lender deposit (token + hook)", total: "1,713,224", depth: "738,000" },
  { tx: "previewLimit", total: "2,071,000", depth: "2,071,000" },
  { tx: "Pay invoice, no advance", total: "3,153,418", depth: "1,025,000" },
  { tx: "Pay invoice, underpayment refunded", total: "3,153,290", depth: "1,025,000" },
  { tx: "requestDraw (worst case window)", total: "6,291,128", depth: "4,762,000", flag: true },
  { tx: "Pay invoice, active advance (holdback path)", total: "6,744,450", depth: "3,422,000", flag: true },
];
