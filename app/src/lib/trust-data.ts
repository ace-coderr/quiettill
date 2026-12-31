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
  "An invoice with no named customer keeps the amount's permission to the merchant alone, but it does not keep the amount secret: anyone may pay it, read the result of their own attempt, and raise the amount until one succeeds.",
  "A read permission given by a contract is permanent: it cannot be revoked for a value that already exists. That is why auditors are given an expiring delegation instead.",
  "The token itself lets the receiving and the sending address read every transfer it computes. That is why the payout address can read the advance amount and the lender can read a settlement payout.",
  "Identical operations on identical inputs give identical locked values, which share the same permissions. This only ever shares equal values, and the tests pin down the multi-merchant case.",
];

export const PROOF_RULES: { title: string; body: string }[] = [
  { title: "Fixed thresholds", body: "A verifier can only ask about 100, 250, 500, 1,000, 2,500, 5,000 or 10,000 cUSDC, over 1 to 8 days. There is no way to ask an arbitrary number, so a verifier cannot bisect to an exact revenue by choosing thresholds." },
  { title: "One answer per verifier a day", body: "A verifier wallet gets at most one approved answer per till in any rolling 24 hours, counted from its last approval. An earlier version counted calendar days and could be asked twice within minutes across midnight UTC. That was found in the red-team pass and fixed." },
  { title: "Three answers per till a day", body: "Whoever asks, a till gives at most 3 approved answers in any rolling 24 hours. A fresh wallet gets round the one-per-verifier rule but never this one. Both limits are public constants set when the contract was deployed." },
  { title: "One open request, and a switch", body: "A verifier can have only one open request per till, so a flood cannot bury real ones. The merchant can also close the inbox altogether with one tap, and each till's requests are listed separately." },
  { title: "The merchant decides", body: "Every request needs the till owner's approval. Declining costs nothing and does not use the allowance. Unanswered requests expire after 48 hours." },
  { title: "Credit revenue only", body: "The comparison uses the credit total (capped per payer), the same number the lender sees as the basis for a limit, never the gross figure. One buyer paying many times cannot lift the answer past the cap." },
  { title: "What is not bounded", body: "Anyone can send requests, the only cost is gas. A patient verifier, or several cooperating ones, can learn which ladder rung the revenue sits under over several days. That is the coarse bucket this feature discloses by design. The contract limits how fast, and the merchant limits whether." },
];

export const LEAKS: { title: string; body: string }[] = [
  { title: "Locking and unlocking show their amount", body: "Turning public test dollars into private ones (locking), or back (unlocking), shows the amount on chain. The app locks round steps (100, 500, 1,000, 5,000, 10,000, then multiples of 10,000), so a watcher learns only a range: the price is above the step below and, for a wallet that had nothing locked, at most the step. The timing next to a payment can still link the two. Across several payments, a wallet that only pays cannot have sent more than it has locked, and a new lock shows that its balance did not cover the next price. Locking earlier, or keeping a locked balance, is better. Payments and lender deposits made before this change on 31 December 2026 locked the exact amount, so theirs can be read from the lock beside them." },
  { title: "Open invoices can be probed", body: "An invoice with no named customer can be paid by anyone. Underpayments are refunded and each sender can read its own result, so someone determined can raise the amount until one payment succeeds and learn it. Naming the customer's wallet stops this." },
  { title: "Read permissions are permanent", body: "FHE.allow grants cannot be revoked for a locked value that already exists. Whoever was allowed to read it can always read that value. This is why auditors get an expiring delegation instead." },
  { title: "Addresses", body: "Who registered as a merchant, each payout address, and who paid whom. Events carry the merchant, the invoice and the payer; the token shows from and to." },
  { title: "Timing and counts", body: "When every payment, advance, checkpoint and payout happened, and how many payments each merchant receives. The number of distinct customers per day is public on purpose." },
  { title: "That an advance is active", body: "The status is public, and a payment during an advance causes an extra transfer to the escrow that shows on the chain. A refunded underpayment shows as a transfer and a transfer back." },
  { title: "One yes or no per check", body: "Behind or not, repaid or not, once per progress check. It is how a lender can rely on you without reading your books." },
  { title: "The lender can estimate revenue", body: "A payout to the lender is the share taken from every sale in that window, pooled over all merchants with an advance. With a single borrower it is exact up to rounding. The lender still cannot read debt, limit, per-merchant escrow, invoices or daily totals." },
  { title: "A coarse revenue bucket, by design", body: "When a merchant approves a proof, the verifier learns a yes or no for one rung of a public ladder. Over several days and rungs a verifier can place revenue between two rungs. Nothing finer, and only with the merchant's approval each time." },
  { title: "Gas", body: "A transaction's gas only weakly hints at which branch ran, because every branch runs the same locked operations." },
  { title: "A registered identity links requests", body: "A verifier or auditor that registers an ERC-8004 identity ties a name to its wallet for good. Every proof it has asked for, past and future, and every merchant who granted it access, can then be read as that name's. Quiet Route hides the network address, not this." },
];

export const LIMITS: string[] = [
  "One lender, fixed when the contracts are deployed.",
  "A refunded underpayment still counts the payer once in the public distinct-customer gate. The per-payer cap bounds the damage, but washing costs only gas, so treat the gate as a speed bump and price it in.",
  "An advance request above the limit resolves to zero without failing, so it cannot be used to probe the limit. The merchant can close that empty advance at once.",
  "Progress checks depend on the Zama relayer and key service for the public decryption.",
  "Access given to an auditor covers every till the merchant wallet owns, because the network records it per wallet and contract, not per till. It ends at the chosen time, but values the auditor already read on screen stay in their browser until the page is closed.",
  "Network access grants last at least one hour, so the shortest possible access window is one hour.",
  "Which requests a merchant approves or declines is public. A merchant who declines only when the honest answer would be no is telling the verifier no. Decide on who is asking, not on the answer.",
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
  { tx: "requestDraw (worst case window)", total: "5,450,128", depth: "3,921,000", flag: true },
  { tx: "Pay invoice, active advance (holdback path)", total: "6,744,450", depth: "3,422,000", flag: true },
];

/** How an outsider could still infer something, and why we stopped where we did. */
export const INFERENCE: { channel: string; what: string; status: string }[] = [
  { channel: "Locking and unlocking", what: "Moving test dollars between public and private shows the amount on chain. A lock just before a payment hints at its size.", status: "The app locks round steps, so a watcher learns only a range, and timing can still link the two. Locking earlier, or keeping a balance, is better. Before 31 December 2026 the app locked the exact amount." },
  { channel: "Event fields", what: "Booked, InvoicePaid and the token transfer name the merchant, invoice, payer and token addresses. They never carry an amount or a flag. A designated invoice also shows who may pay it.", status: "Kept: the contracts and indexers need them. Open invoices keep the payer unnamed until paid." },
  { channel: "Timing and counts", what: "When each payment, advance, checkpoint and proof request happened, and how many payments a till gets.", status: "Cannot be hidden on a public chain. Documented." },
  { channel: "Success versus refund", what: "A payment that is too small is refunded in the same transaction instead of reverting, so someone watching cannot tell paid from underpaid. The sender of an attempt can read its own result, so on an open invoice anyone can raise the amount until one succeeds.", status: "Watchers: gas and the locked operations are the same on both paths, and tests compare them. Senders: name the customer's wallet on the invoice; an open invoice can be probed." },
  { channel: "Which functions ran", what: "A payment during an advance causes an extra transfer to the escrow and a Holdback event, so it is public that an advance is running.", status: "Kept: the advance status is public on purpose." },
  { channel: "Reverts", what: "Rule checks that depend only on public data revert with a reason (limits, closed inbox, not the owner). None depends on a hidden value.", status: "Checked: no revert depends on a locked value." },
  { channel: "Handle reuse", what: "The same operation on the same inputs gives the same handle. Zero totals share one empty handle, so an empty day looks the same everywhere. Each approved proof gets a masked, unique handle, so two answers cannot be compared.", status: "Tested for ProofDesk and the multi-merchant case." },
  { channel: "Approve, decline, ignore", what: "The merchant's choice on a request is public. Declining only when the answer is no leaks the answer.", status: "Documented. Advice on this page and in the app." },
  { channel: "Gas", what: "Gas hints only weakly at the branch because every branch runs the same locked operations.", status: "Documented." },
  { channel: "Network address", what: "Your wallet's RPC provider and the Zama relayer see your IP address next to your wallet address.", status: "Addressed for routed flows by Quiet Route (see the Quiet Route section). Your wallet still sends its own transaction." },
];

/** Every power an admin key holds today, and what it cannot do. */
export const ADMIN: { contract: string; who: string; can: string; cannot: string }[] = [
  { contract: "TillRegistry", who: "owner", can: "Pause new tills. Mark a till inactive (it cannot take payments or draw).", cannot: "Read any locked value. Move funds. Change a till's owner or payout." },
  { contract: "TillBooks", who: "owner", can: "Wire the router and credit contract, once.", cannot: "Wire again. Read or edit books." },
  { contract: "TillCredit", who: "owner and the lender", can: "Owner: pause, wire once. Lender (fixed forever): post terms, withdraw free liquidity.", cannot: "Read debts or limits. Take money lent to a merchant. Change a running advance." },
  { contract: "TillEscrow", who: "owner", can: "Pause, wire once. Settling is open to anyone.", cannot: "Redirect escrow. It pays the lender only." },
  { contract: "TillRouter", who: "owner", can: "Pause payments.", cannot: "Read invoices. Change an amount." },
  { contract: "ProofDesk", who: "nobody", can: "Nothing. It has no owner, no pause and no upgrade.", cannot: "Anything." },
  { contract: "Tokens", who: "nobody", can: "The test token is free to mint by design, for the testnet only.", cannot: "Mainnet uses a real wrapped token with its own rules." },
];

/** The exact order for an emergency stop. Pausing only one of the two silently defaults merchants. */
export const RUNBOOK: string[] = [
  "Pause the router and the credit contract in the same block, never the router alone: a paused router stops repayments while checkpoints keep running, and two missed checkpoints make a default.",
  "Tell merchants and the lender. Nobody's money can be taken by the pause: unpaid invoices simply wait.",
  "Fix or investigate. Funds in escrow and free liquidity stay where they are.",
  "Unpause the router first so repayments can flow again.",
  "Keep the credit contract paused for one checkpoint length, then unpause it, so no merchant is marked behind for time the router was stopped.",
  "Record the events and the reason publicly.",
];

/** What changes before real money. */
export const MAINNET: { title: string; body: string }[] = [
  { title: "Admin keys become a multisig", body: "Owner and lender move to a Safe with a threshold, plus a timelock for posting terms, unpausing and marking a till inactive. Ownable becomes two-step so a wrong address cannot be set." },
  { title: "Terms cannot move under a draw", body: "The draw request carries the terms it was computed under and fails if they changed. Today the app re-reads them just before sending, but a lender could still change them between preview and draw." },
  { title: "Checkpoints skip suspended tills", body: "A till the admin marked inactive should not collect strikes while it cannot trade." },
  { title: "Real tokens and a real key service", body: "The deploy script reads the chain, token, lender, admin and limits from a config file. Nothing in the contracts is tied to the testnet: they pick the Zama addresses from the chain id and support BNB Smart Chain mainnet." },
  { title: "The token's transfer callback is changing", body: "OpenZeppelin confidential contracts v0.6.0-rc.0 removes the automatic refund: the receiver callback returns a bytes4 selector, a receiver that returns an ebool makes the transfer revert, and a receiver has to refund by itself. TillRouter and TillCredit would need that change, and the deploy script stops if the token is not the ebool version. Which token version and token list BSC mainnet will have, and when, is not announced. FHEVM also has a contract allowlist, inactive today, that may apply." },
  { title: "Independent audit and bug bounty", body: "An outside review of the five core contracts and the delegation flow before any mainnet money." },
];

/** What the red-team pass found. Evidence names the test that fails before the fix or pins the behaviour. */
export const FINDINGS: { id: string; area: string; severity: "medium" | "low" | "info"; finding: string; outcome: string }[] = [
  { id: "RT-A", area: "ProofDesk", severity: "medium", finding: "Limits counted calendar days, so a verifier could be answered twice within minutes across midnight UTC.", outcome: "Fixed: rolling 24 hour windows. The old contract is kept in the tests and still fails the new check." },
  { id: "RT-B", area: "ProofDesk", severity: "medium", finding: "Anyone could flood a merchant's inbox with requests and bury real ones.", outcome: "Fixed: one open request per verifier and till, an inbox switch, per-till lists." },
  { id: "RT-C", area: "Router and credit", severity: "medium", finding: "The lender can change the terms between a merchant's preview and draw.", outcome: "Documented, with the exact fix on the mainnet list. The app re-reads terms right before a draw." },
  { id: "RT-D", area: "Admin", severity: "medium", finding: "Pausing only the router makes tills miss checkpoints and default. Suspending a till with an advance does the same.", outcome: "Documented as a runbook. The mainnet list skips suspended tills." },
  { id: "RT-E", area: "Counters", severity: "low", finding: "The distinct-payer count counts attempts, including zero-balance wallets.", outcome: "By design: counting only successes would reveal success. The per-payer cap bounds the damage." },
  { id: "RT-F", area: "Books", severity: "low", finding: "Gross sales can wrap past 2^64 on recycled volume.", outcome: "Documented: credit stays exact because supply bounds a single payment." },
  { id: "RT-G", area: "Tokens", severity: "low", finding: "A plain transfer to a contract is not accounted for and is stuck.", outcome: "Documented. It also means the admin has no way to take funds." },
  { id: "RT-H", area: "MCP server", severity: "medium", finding: "A merchant could put instructions in a till name and steer an agent that reads it.", outcome: "Fixed: names are marked untrusted data in tool output." },
  { id: "RT-I", area: "MCP server", severity: "medium", finding: "An RPC address with a key in it could be echoed in an error.", outcome: "Fixed: errors are scrubbed. A recorded run checks 26 outputs against 7 keys and finds none." },
  { id: "RT-J", area: "MCP server", severity: "low", finding: "A key with no access saw empty rows instead of being refused when every value was empty.", outcome: "Fixed: access is checked before anything else. Recorded run shows the refusal." },
  { id: "RT-K", area: "App", severity: "medium", finding: "A wallet switched during a decryption could show the first wallet's number to the second.", outcome: "Fixed: results are dropped if the wallet changed while they were running." },
  { id: "RT-L", area: "App", severity: "medium", finding: "An open invoice carries its amount in the link, so a tampered link could make a payer overpay.", outcome: "Fixed: the pay page warns that the amount comes from the link and asks to confirm large ones." },
  { id: "RT-M", area: "App", severity: "low", finding: "Rejected signatures and wrong-network errors were shown as raw text.", outcome: "Fixed: plain messages for cancelled, wrong network, disconnected and unreachable." },
];

/** Quiet Route: every outbound flow, whether it goes through the Nym mixnet, and why anything does not. Mirrors reports/quiet-route.md. */
export const ROUTE_FLOWS: { flow: string; to: string; route: "mixnet" | "clearnet"; why: string }[] = [
  { flow: "Contract reads, block number, event logs", to: "BSC testnet RPC (bsc-testnet-rpc.publicnode.com, bsc-prebsc-dataseed.bnbchain.org)", route: "mixnet", why: "" },
  { flow: "Agent identity lookup (ERC-8004 registry)", to: "BSC testnet RPC, one read-only call", route: "mixnet", why: "" },
  { flow: "Register an agent identity (MCP server)", to: "BSC testnet RPC (eth_sendRawTransaction)", route: "mixnet", why: "" },
  { flow: "Agent registration file on somebody else's server", to: "Whatever host the identity names", route: "mixnet", why: "With Quiet Route off the web app does not request it unless you ask it to." },
  { flow: "QuietTill's own agent registration files (web app)", to: "quiettill.vercel.app", route: "clearnet", why: "Same server as the page you are reading, so it learns nothing new. The MCP server reads them through the mixnet." },
  { flow: "Unlock a value (keys, signed permit, user decrypt)", to: "Zama relayer (relayer.testnet.zama.org)", route: "mixnet", why: "" },
  { flow: "Encrypt an amount (input proof)", to: "Zama relayer and its host chain RPC", route: "mixnet", why: "The web app runs encryption on the page's own thread while Quiet Route is on, so the route can carry it." },
  { flow: "Check the encryption keys against Zama's on-chain record", to: "Ethereum Sepolia RPC (ethereum-sepolia-rpc.publicnode.com), read-only", route: "mixnet", why: "" },
  { flow: "Broadcast a transaction from the MCP server", to: "BSC testnet RPC (eth_sendRawTransaction)", route: "mixnet", why: "" },
  { flow: "Broadcast a transaction from your browser wallet", to: "Your wallet's own RPC", route: "clearnet", why: "Your wallet sends it with its own connection. Quiet Route cannot change that. Pick a private RPC in your wallet if it matters." },
  { flow: "Public key files of the encryption service (web app)", to: "quiettill.vercel.app, a copy checked against Zama's files at build time", route: "clearnet", why: "Two static public files, the same for everybody (33 KB and 4.5 MB). Asked of the same server as the page, so nobody new learns anything; the encryption library still checks the bytes against the record on chain." },
  { flow: "Public key files of the encryption service (MCP server)", to: "zama-*.s3.eu-west-1.amazonaws.com (plain GET)", route: "clearnet", why: "The same two files, with no address, wallet or amount in the request. The mixnet could not carry the 4.5 MB in a request time limit. Counted separately in every report." },
  { flow: "The page and its scripts", to: "quiettill.vercel.app", route: "clearnet", why: "The page has to load before it can route anything." },
  { flow: "Mixnet topology", to: "validator.nymtech.net", route: "clearnet", why: "The tunnel itself: the client needs the topology before it can send a single packet." },
  { flow: "Entry gateway of the mixnet", to: "wss gateway on port 9001", route: "clearnet", why: "The tunnel itself. The gateway sees your address, not where your requests go." },
];
