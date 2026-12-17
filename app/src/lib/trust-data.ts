/** Content of the "How privacy works" page. Mirrors the ACL matrix, HCU table and leak list in the repository README. */

export type Cell = "yes" | "no" | "pub" | "dash" | string;

export const ACL_COLUMNS = ["Merchant", "Payer", "Lender", "Anyone running a checkpoint", "Public", "Verifier", "Auditor (time-boxed)"] as const;

export const ACL_ROWS: { item: string; cells: Cell[] }[] = [
  { item: "Invoice amount", cells: ["yes", "designated payer only", "no", "no", "no", "no", "yes"] },
  { item: "Invoice paid flag", cells: ["yes", "designated payer only", "no", "no", "no", "no", "yes"] },
  { item: "Payment amount (token transfer)", cells: ["payout address", "sender", "no", "no", "no", "no", "no"] },
  { item: "Gross revenue per day", cells: ["yes", "no", "no", "no", "no", "no", "yes"] },
  { item: "Credit revenue per day", cells: ["yes", "no", "no", "no", "no", "no", "yes"] },
  { item: "Per-payer counted amount", cells: ["dash", "dash", "dash", "dash", "dash", "dash", "dash"] },
  { item: "Distinct payers per day / window", cells: ["yes", "yes", "yes", "yes", "pub", "yes", "yes"] },
  { item: "Lender terms", cells: ["yes", "yes", "yes", "yes", "pub", "yes", "yes"] },
  { item: "Credit limit of a draw (and the preview)", cells: ["yes", "no", "no", "no", "no", "no", "yes"] },
  { item: "Approved (advance paid out)", cells: ["yes", "no", "yes", "no", "no", "no", "yes"] },
  { item: "Debt", cells: ["yes", "no", "no", "no", "no", "no", "yes"] },
  { item: "Repaid by one payment (holdback)", cells: ["yes", "no", "no", "no", "no", "no", "yes"] },
  { item: "Repaid since last checkpoint", cells: ["yes", "no", "no", "no", "no", "no", "yes"] },
  { item: "Behind and repaid flags of a checkpoint", cells: ["yes", "yes", "yes", "yes", "pub", "yes", "yes"] },
  { item: "Debt is zero (closing an advance early)", cells: ["yes", "yes", "yes", "yes", "pub", "yes", "yes"] },
  { item: "Advance status", cells: ["yes", "yes", "yes", "yes", "pub", "yes", "yes"] },
  { item: "Lender deposited total and free liquidity", cells: ["no", "no", "yes", "no", "no", "no", "no"] },
  { item: "Merchant escrow per settlement period", cells: ["yes", "no", "no", "no", "no", "no", "yes"] },
  { item: "Pooled escrow of a period", cells: ["dash", "dash", "dash", "dash", "dash", "dash", "dash"] },
  { item: "Revenue proof: who asked, which till, window, threshold, status", cells: ["yes", "yes", "yes", "yes", "pub", "yes", "yes"] },
  { item: "Revenue proof answer (one yes or no)", cells: ["yes", "no", "no", "no", "no", "the asker only", "no"] },
  { item: "A daily credit total, as granted to ProofDesk", cells: ["yes", "no", "no", "no", "no", "no", "yes"] },
  { item: "Settled amount paid to the lender", cells: ["no", "no", "yes", "no", "no", "no", "no"] },
];

export const ACL_NOTES = [
  "ProofDesk is the one contract that is let in on a daily credit total, and only on the exact value the merchant approved that day. Its code can compare it with a fixed threshold and nothing else. The verifier is never allowed on it, and a new payment replaces the value, which ends that permission.",
  "The auditor column is a time-boxed read grant made with the network's delegated decryption, on the books, invoices, advance and escrow contracts. It ends by itself and can be taken back at any time. It never covers the token, so balances stay private, and it cannot change anything.",
  "A dash means nobody: the value only exists as a locked number the contract itself computes with.",
  "The token itself lets the receiving and the sending address read every transfer it computes. That is why the payout address can read the advance amount and the lender can read a settlement payout.",
  "Identical operations on identical inputs give identical locked values, which share the same permissions. This only ever shares equal values, and the tests pin down the multi-merchant case.",
];

export const PROOF_RULES: { title: string; body: string }[] = [
  { title: "Fixed thresholds", body: "A verifier can only ask about 100, 250, 500, 1,000, 2,500, 5,000 or 10,000 cUSDC, over 1 to 8 days. There is no way to ask an arbitrary number, so a verifier cannot bisect to an exact revenue by choosing thresholds." },
  { title: "One answer per verifier a day", body: "Each verifier wallet gets at most one approved answer per till per day (the contract counts in 24 hour epochs)." },
  { title: "Three answers per till a day", body: "Whoever asks, a till gives at most 3 approved answers per day. A fresh wallet gets round the one-per-verifier rule but never this one. Both limits are public constants set when the contract was deployed." },
  { title: "The merchant decides", body: "Every request needs the till owner's approval. Declining costs nothing and does not use the daily allowance. Unanswered requests expire after 48 hours." },
  { title: "Credit revenue only", body: "The comparison uses the credit total (capped per payer), the same number the lender sees as the basis for a limit, never the gross figure. One buyer paying many times cannot lift the answer past the cap." },
  { title: "What is not bounded", body: "Anyone can send requests, the only cost is gas. A patient verifier, or several cooperating ones, can learn which ladder rung the revenue sits under over several days. That is the coarse bucket this feature discloses by design. The contract limits how fast, and the merchant limits whether." },
];

export const LEAKS: { title: string; body: string }[] = [
  { title: "Addresses", body: "Who registered as a merchant, each payout address, and who paid whom. Events carry the merchant, the invoice and the payer; the token shows from and to." },
  { title: "Timing and counts", body: "When every payment, advance, checkpoint and payout happened, and how many payments each merchant receives. The number of distinct customers per day is public on purpose." },
  { title: "That an advance is active", body: "The status is public, and a payment during an advance causes an extra transfer to the escrow that shows on the chain. A refunded underpayment shows as a transfer and a transfer back." },
  { title: "One yes or no per check", body: "Behind or not, repaid or not, once per progress check. It is how a lender can rely on you without reading your books." },
  { title: "The lender can estimate revenue", body: "A payout to the lender is the share taken from every sale in that window, pooled over all merchants with an advance. With a single borrower it is exact up to rounding. The lender still cannot read debt, limit, per-merchant escrow, invoices or daily totals." },
  { title: "A coarse revenue bucket, by design", body: "When a merchant approves a proof, the verifier learns a yes or no for one rung of a public ladder. Over several days and rungs a verifier can place revenue between two rungs. Nothing finer, and only with the merchant's approval each time." },
  { title: "Gas", body: "A transaction's gas only weakly hints at which branch ran, because every branch runs the same locked operations." },
];

export const LIMITS: string[] = [
  "One lender, fixed when the contracts are deployed.",
  "A refunded underpayment still counts the payer once in the public distinct-customer gate. The per-payer cap bounds the damage, but washing costs only gas, so treat the gate as a speed bump and price it in.",
  "An advance request above the limit resolves to zero without failing, so it cannot be used to probe the limit. The merchant can close that empty advance at once.",
  "Progress checks depend on the Zama relayer and key service for the public decryption.",
  "Access given to an auditor covers every till the merchant wallet owns, because the network records it per wallet and contract, not per till. It ends at the chosen time, but values the auditor already read on screen stay in their browser until the page is closed.",
  "Network access grants last at least one hour, so the shortest possible access window is one hour.",
  "ProofDesk needs the merchant to renew a permission each time a payment changes the day's total, so an approval can ask for one or two short extra confirmations.",
  "Money sent to the router, escrow or credit contract with a plain transfer (no hook) is not accounted for and cannot be recovered.",
];

export const HCU: { tx: string; total: string; depth: string; flag?: boolean }[] = [
  { tx: "register / postTerms / finalizeCheckpoint / closeZeroAdvance", total: "0", depth: "0" },
  { tx: "createInvoice", total: "32", depth: "32" },
  { tx: "requestClose", total: "83,000", depth: "83,000" },
  { tx: "ProofDesk request / decline", total: "0", depth: "0" },
  { tx: "ProofDesk approve (1 day of sales)", total: "179,000", depth: "160,000" },
  { tx: "ProofDesk approve (8 days of sales)", total: "1,313,000", depth: "646,000" },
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
