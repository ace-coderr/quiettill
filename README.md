# QuietTill

**Get paid, borrow against your sales and prove you are doing well, without anyone seeing your numbers.** Live on **BNB Smart Chain testnet (chain id 97)** with the Zama confidential-computing library for the EVM. Live app: <https://quiettill.vercel.app>.

## In 30 seconds

* A merchant opens a till and sends customers a pay link. Customers pay in a **confidential token**, so every invoice, payment, daily total, credit limit and debt is an **encrypted value on the chain**. The contracts compute on them without opening them.
* A **lender** advances money against the merchant's encrypted sales and is repaid automatically from a share of each sale. The lender never reads the books: at each progress check the chain publishes one yes or no (behind or not, repaid or not).
* A **landlord or supplier** can ask one fixed-ladder revenue question ("at least 1,000 over the last 7 days?") and get a single yes or no, only if the merchant approves.
* An **accountant** can be let in for 1 to 30 days, then loses access by itself.
* A verifier or auditor agent can carry an on-chain **ERC-8004 identity**, so the merchant sees who is asking. Merchants are never offered one.
* Nothing is mocked. Every figure you can unlock in the app comes from a real transaction on BSC testnet. An **MCP server** lets an AI agent use the same till under the same rules, and **Quiet Route** sends app and agent network traffic through the Nym mixnet so the RPC provider cannot link your IP to your wallet.

| Look | Where |
|---|---|
| See it first, no wallet | [Guided tour](https://quiettill.vercel.app/tour): real values from three live tills, seen from three seats |
| Do it yourself in 5 minutes | [Try it yourself](https://quiettill.vercel.app/try) |
| Who can read what | [Privacy page](https://quiettill.vercel.app/trust) and the ACL matrix below |
| Short docs | [/docs](https://quiettill.vercel.app/docs) |

## The problem

A small business that takes payments on a public chain shows every sale to its competitors, its landlord and its lender. Lenders normally fix this by asking for statements, which is slow and leaky. QuietTill keeps the numbers locked and still gives each party exactly the answer it needs: the merchant everything, the payer its own invoice, the lender one yes or no per check, a verifier one yes or no per question, an auditor what the merchant granted until the grant ends.

## Try it in 5 minutes

1. Open the [app](https://quiettill.vercel.app/try) and connect a wallet. The page adds BNB Smart Chain testnet for you.
2. Get free test BNB from the [official faucet](https://www.bnbchain.org/en/testnet-faucet).
3. Press **Get test dollars**. It mints free test dollars and locks them (turns them into the confidential token).
4. Open a till, create an invoice with an amount, copy the link.
5. Switch to a second account in your wallet, open the link and pay. Then look at **Books**: only your wallet can unlock the figure. Anyone else sees locked strips.

Prefer to look first? The [tour](https://quiettill.vercel.app/tour) needs no wallet.

## Built on the BNB stack

<!-- bnb:start -->
* **BNB Smart Chain testnet (chain 97).** Every contract, sale, advance, check and proof happens here. Fees are paid in test BNB.
  [TillRegistry deployed](https://testnet.bscscan.com/tx/0x01a95fef2b5dac0d5a34ce936a7b33896675637334885e75b1f03fbc2bd0a0cf) · [TillBooks deployed](https://testnet.bscscan.com/tx/0x6cddd78ddd2c79aa1b2ba9d7266d3d3e2ce713779d628c331d82957b1be66e3c) · [TillCredit deployed](https://testnet.bscscan.com/tx/0x9db0aaca54438e2853968536e2f393003ee15e80b46a0b2ac3b7d5a30499d876) · [TillEscrow deployed](https://testnet.bscscan.com/tx/0x89fa4e37cdba362aaa423b6127f6a5b0924e953d87414c7d0011fc5d793cf50f) · [TillRouter deployed](https://testnet.bscscan.com/tx/0x6e9868f1e32ae758aeb06f1c2be162782c614a38d61b52c03effb3c45a7b53b7) · [ProofDesk deployed](https://testnet.bscscan.com/tx/0x4e9570544faf97c5099b3b50533ab98e87fb39b97941eb195536e43f39e713dc)
* **BNB Chain RPC.** bsc-prebsc-dataseed.bnbchain.org serves the event history, and data-seed-prebsc-2-s1.bnbchain.org is the fallback for reads. Everyday reads use a third-party public endpoint (publicnode).
* **ERC-8004 Identity Registry.** An optional on-chain identity for verifier and auditor agents, shown to a merchant next to a proof request. QuietTill uses the official testnet registry and deploys nothing of its own for it.
  [Registry contract](https://testnet.bscscan.com/address/0x8004A818BFB912233c491871b3d84c89A494BD9e) · [Demo verifier registered as agent #3331](https://testnet.bscscan.com/tx/0xa02f68cdb00936cefaf7877b2ebc5df682ad57da36a22f40fbd84b90ab8e49ad)
* **Verified contracts.** The source of every QuietTill contract is verified on BscScan and Sourcify, so what runs can be read.
  [TillRouter](https://testnet.bscscan.com/address/0x73d6fd90045ed39986fea18252b842ac3c584b65) · [TillCredit](https://testnet.bscscan.com/address/0xfd85a0ed11c31545aeedb051a034bcc5a8dd590e) · [ProofDesk](https://testnet.bscscan.com/address/0xb49b336c1d33852ed179da9c1eed66a21c9cd96c)
<!-- bnb:end -->

## Tests

Run `forge test` for the contracts and the identity lookup helper (**223 tests**, including fuzz tests, a red-team suite and a legacy-contract regression), `cd mcp && npm test` for the MCP safety, routing and identity tests (15: hostile metadata, private addresses, found, not found, registry down), `npm run test:route` for the Quiet Route unit tests (11: on, off, failure asks the user, retries stay on the mixnet, the direct exception, bring-up) and `npm run test:app` for the app's identity lookup with routing on and off and the key-file checks (9). With the app running (`BASE=http://localhost:3000`), `npm run test:lock` switches Quiet Route on and off in a real Chrome with a normal cache and checks every page load after it, and `npm run test:wallet` runs the wallet flows against a stand-in that behaves like an extension: windows that wait, get rejected or are already pending, a locked wallet, wrong and missing networks, two wallets, and failed chain reads. The Zama test tools run the real encrypted operations locally and measure the HCU costs shown below. `npm run phase1` and `scripts/phase3.ts` run the same flows against the live testnet through the real relayer and key service.

```powershell
npm install
forge test
cd mcp; npm install; npm test
cd ..; npm run test:route; npm run test:app
```

## How it works

```mermaid
flowchart LR
    Payer([Payer]) -- "confidentialTransferAndCall(amount, merchantId+invoiceId)" --> Token[(cUSDCMock<br/>ERC-7984)]
    Token -- "onConfidentialTransferReceived" --> Router[TillRouter]
    Router -- "ok = amount >= invoice and not already paid" --> Router
    Router -- "book(gross, credit)" --> Books[TillBooks<br/>encrypted period buckets]
    Router -- "applyRepayment(amount, ok)" --> Credit[TillCredit<br/>terms, draw, debt, checkpoints]
    Router -- "net" --> Payout([Merchant payout])
    Router -- "holdback" --> Escrow[TillEscrow<br/>per-epoch pool]
    Router -- "ok (false = token refunds payer)" --> Token
    Credit -- "trailingCreditRevenue" --> Books
    Credit -- "advance" --> Payout
    Lender([Lender]) -- "deposit + public terms" --> Credit
    Escrow -- "settle(): pooled holdbacks" --> Lender
    Anyone([Anyone]) -- "checkpoint(), finalizeCheckpoint(proof)" --> Credit
    Registry[TillRegistry<br/>merchants, PERIOD, per-payer cap] --- Router
    Registry --- Books
    Registry --- Credit
```

1. **Register.** A merchant registers a name and a payout address in `TillRegistry`.
2. **Invoice.** The merchant creates an invoice with an *encrypted* amount (`externalEuint64` plus input proof). With a designated payer, only the merchant and that payer can decrypt it and only that wallet can pay it. With no payer (`address(0)`) the invoice is open: anyone can pay it, only the merchant can decrypt it, and the merchant shares the amount with the customer in the pay link (the app puts it in the URL fragment, which is never sent to a server). A paying wallet of an open invoice gets its own `ok` flag to read the outcome.
3. **Pay.** The payer calls `cUSDCMock.confidentialTransferAndCall(router, amount, abi.encode(merchantId, invoiceId))`. The router computes, on ciphertexts, `ok = amount >= invoiceAmount && !alreadyPaid`. Every state change goes through `select(ok, x, 0)`, and `ok` is returned to the token: an underpayment or a second payment is refunded in full by the token itself.
4. **Book.** The gross amount is added to the merchant's encrypted bucket for the current period. A *wash guard* limits how much one payer can add to **credit revenue** per period: `credited = min(amount, PER_PAYER_CAP - counted)`.
5. **Preview and draw.** The lender deposits liquidity and posts public terms. `previewLimit(merchantId)` computes the current encrypted limit under the same gates as a draw and lets only the merchant decrypt it, so the app can say "you can borrow up to X" first. The merchant then requests an encrypted draw. If the plaintext distinct-payer count over the window is high enough and there is no active advance, the contract computes `limit = min(trailingCreditRevenue * rateBps / 10000, cap)` and `approved = draw <= limit ? draw : 0`. A draw above the limit yields 0, it does not revert, so draws cannot be used to probe the limit. `debt = approved * factorBps / 10000`. The draw is also capped by the pool's free liquidity (deposits minus advances minus withdrawals), tracked as an encrypted counter, so a draw can never use money that was withdrawn or merely donated.
6. **Repay.** While an advance is active, every payment is split: `holdback = min(amount * holdbackBps / 10000, debt)`, `net = amount - holdback`. Net goes to the payout address, the holdback goes to `TillEscrow` and `debt -= holdback`. The holdback handle is emitted in a `Holdback` event and readable by the merchant, which gives the app a repayment history.
7. **Checkpoint.** After every checkpoint length anyone may call `checkpoint(merchantId)`. It computes `behind = repaidThisCheckpoint < minRepayment` and `repaid = debt == 0`, marks only those two booleans publicly decryptable and emits their handles. Anyone fetches the public decryption from the relayer and calls `finalizeCheckpoint`, which verifies the KMS signatures with `FHE.checkSignatures` and stores the public status: `OnSchedule`, `Behind`, `Repaid` or `Default` (two `Behind` in a row, or debt left at the end of the term). A merchant whose draw resolved to zero debt (or who repaid early) does not have to wait for the next checkpoint: `requestClose` publishes `eq(debt, 0)` for public decryption and `closeZeroAdvance(merchantId, isZero, proof)` verifies it the same way and closes the advance as `Repaid`.
8. **Settle.** Once per settlement window anyone calls `TillEscrow.settle()`: the pooled holdbacks of the closing epoch move to the lender in one transfer, and the lender can decrypt that settled amount only.
9. **Withdraw.** `withdrawUnused(encrypted amount)` lets the lender take back liquidity that is not lent out: `wanted = min(amount, free)`, the token transfer returns what actually moved, and `free` drops by exactly that. It can never exceed free liquidity.

### Contracts

| Contract | Role | Admin powers |
|---|---|---|
| `TillRegistry` | Merchant onboarding, immutable `PERIOD` and `PER_PAYER_CAP` | pause registrations, suspend / reinstate a merchant |
| `TillRouter` | ERC-7984 receiver hook (callable only by cUSDCMock), invoices, payment split | pause |
| `TillBooks` | Encrypted gross / credit revenue buckets, per-payer counters, distinct payers | wire router and credit once |
| `TillCredit` | Single lender: public terms, draw, debt, checkpoints, public flags | pause, wire router once |
| `TillEscrow` | Holdback pool per settlement epoch, settlement to the lender | pause, wire router and credit once |
| `ProofDesk` | Revenue proofs: a yes or no against a fixed ladder, rate limited | none (no owner, no admin) |

Admin roles (all held by the deployer EOA on testnet; use a multisig on mainnet): pause / unpause, suspend a merchant, and the one-time wiring after deployment. The admin cannot move funds, change terms, change `PERIOD` or the per-payer cap, or decrypt anything. Pausing the router or suspending a merchant blocks new payments (the token reverts the transfer, so payers keep their money); it cannot touch money already settled.

### Period length

`PERIOD` is set at deploy time and is immutable. The testnet deployment uses **1 day**, so a demo shows several real revenue buckets within a week. A mainnet deployment should use **1 week** (`604800`) so that the trailing window smooths out weekly seasonality. Deploy with `TILL_PERIOD=604800 npm run deploy`.

### What is public and why

All lender terms are public (`rateBps`, `factorBps`, `holdbackBps`, `cap`, `windowPeriods`, `minDistinctPayers`, `checkpointLength`, `termCheckpoints`, `minRepayment`). They are the contract the merchant agrees to, so the merchant must be able to read exactly what it signed up for, and a lender's rate card is not a secret from the party it prices.

`minRepayment` in particular is **plaintext on purpose**:

* the merchant must know the exact obligation per checkpoint, otherwise it cannot plan or dispute a `Behind` flag;
* comparing an encrypted counter with a plaintext scalar is cheaper than comparing two ciphertexts (`lt(euint64, uint64)` is 149k HCU against 219k for the two-ciphertext forms);
* the result (`behind`) is published at every checkpoint anyway, so hiding the threshold would protect almost nothing.

The distinct-payer count is plaintext too: it is the gate that decides whether a draw is allowed at all, and a failed gate must be a clear revert, not an encrypted zero.

## ACL matrix

Who can decrypt what. "nobody" means the value only exists as a ciphertext the contract itself computes with. This table is generated from the same data the web app renders on `/trust` (`npm run readme`).

<!-- acl:start -->
| Data item | Merchant | Payer | Lender | Anyone running a checkpoint | Public | Verifier | Auditor (time-boxed) |
|---|---|---|---|---|---|---|---|
| Invoice amount | yes | designated payer only | no | no | no | no | yes |
| Invoice paid flag | yes | designated payer only | no | no | no | no | yes |
| Payment amount (token transfer) | payout address | sender | no | no | no | no | no |
| Gross revenue per day | yes | no | no | no | no | no | yes |
| Credit revenue per day | yes | no | no | no | no | no | yes |
| Per-payer counted amount | nobody | nobody | nobody | nobody | nobody | nobody | nobody |
| Distinct payers per day / window | yes | yes | yes | yes | **public** | yes | yes |
| Lender terms | yes | yes | yes | yes | **public** | yes | yes |
| Credit limit of a draw (and the preview) | yes | no | no | no | no | no | yes |
| Approved (advance paid out) | yes | no | yes | no | no | no | yes |
| Debt | yes | no | no | no | no | no | yes |
| Repaid by one payment (holdback) | yes | no | no | no | no | no | yes |
| Repaid since last checkpoint | yes | no | no | no | no | no | yes |
| Behind and repaid flags of a checkpoint | yes | yes | yes | yes | **public** | yes | yes |
| Debt is zero (closing an advance early) | yes | yes | yes | yes | **public** | yes | yes |
| Advance status | yes | yes | yes | yes | **public** | yes | yes |
| Lender deposited total and free liquidity | no | no | yes | no | no | no | no |
| Merchant escrow per settlement period | yes | no | no | no | no | no | yes |
| Pooled escrow of a period | nobody | nobody | nobody | nobody | nobody | nobody | nobody |
| Revenue proof: who asked, which till, window, threshold, status | yes | yes | yes | yes | **public** | yes | yes |
| Revenue proof answer (one yes or no) | yes | no | no | no | no | the asker only | no |
| A daily credit total, as granted to ProofDesk | yes | no | no | no | no | no | yes |
| Settled amount paid to the lender | no | no | yes | no | no | no | no |

* ProofDesk is the one contract that is let in on a daily credit total, and only on the exact value the merchant approved that day. Its code can compare it with a fixed threshold and nothing else. The verifier is never allowed on it, and a new payment replaces the value, which ends that permission.
* The auditor column is a time-boxed read grant made with the network's delegated decryption, on the books, invoices, advance and escrow contracts. It ends by itself and can be taken back at any time. It never covers the token, so balances stay private, and it cannot change anything.
* A dash means nobody: the value only exists as a locked number the contract itself computes with.
* The token itself lets the receiving and the sending address read every transfer it computes. That is why the payout address can read the advance amount and the lender can read a settlement payout.
* Identical operations on identical inputs give identical locked values, which share the same permissions. This only ever shares equal values, and the tests pin down the multi-merchant case.
<!-- acl:end -->

Notes:

* "Delegated later": auditor access (ACL delegation to a third party) is not part of this version.

## HCU (homomorphic complexity units)

Measured by the Zama Foundry test stack on the full transactions (token transfer plus hook). The live BSC testnet limits, read from the HCU limit contract, are **20,000,000 per transaction and 5,000,000 of sequential depth per transaction**.

<!-- hcu:start -->
| Transaction | Tx HCU | Depth HCU | Over 5M tx? |
|---|---:|---:|:---:|
| register / postTerms / finalizeCheckpoint / closeZeroAdvance | 0 | 0 |  |
| createInvoice | 32 | 32 |  |
| requestClose | 83,000 | 83,000 |  |
| ProofDesk request / decline | 0 | 0 |  |
| ProofDesk approve (1 day of sales) | 179,000 | 160,000 |  |
| ProofDesk approve (8 days of sales) | 1,313,000 | 646,000 |  |
| checkpoint | 201,032 | 118,000 |  |
| settle | 586,032 | 369,000 |  |
| withdrawUnused | 967,032 | 588,000 |  |
| Lender deposit (token + hook) | 1,713,224 | 738,000 |  |
| previewLimit | 2,071,000 | 2,071,000 |  |
| Pay invoice, no advance | 3,153,418 | 1,025,000 |  |
| Pay invoice, underpayment refunded | 3,153,290 | 1,025,000 |  |
| requestDraw (worst case window) | 6,291,128 | 4,762,000 | **flag** |
| Pay invoice, active advance (holdback path) | 6,744,450 | 3,422,000 | **flag** |
<!-- hcu:end -->

Two transactions are above 5M total HCU; both are well under the 20M transaction cap, and `requestDraw` has a longest dependent chain of 4.76M, under the 5M depth cap. `previewLimit` runs the same limit maths without the transfer and costs 2.07M. `mulDiv` on an `euint64` costs 1,921,000 HCU, which is why those two paths are the heavy ones (the draw uses it twice, the holdback path once). It was kept over `mul` + `div` (365k + 715k) because it widens internally: the product cannot overflow, which is what keeps the holdback and debt math exact for any 64-bit amount.

Depth work done to stay under the cap: the trailing revenue is a tree sum (depth log2 n, not n), the debt is computed next to the advance transfer instead of after it, and the trailing window is limited to 8 periods. Per-operation costs, for reference (`test/TillOpCost.t.sol`): add / sub 162k, `min(x, y)` 219k, `min(x, scalar)` 150k, `le` / `ge` ~150k, `eq(x, scalar)` 83k, `select` 55k, `mul(x, scalar)` 365k, `div(x, scalar)` 715k, `mulDiv` 1,921k.

## What still leaks

Confidential does not mean invisible. With this design an observer, the lender, or a block explorer can still see:

* **Addresses**: who registered as a merchant, each payout address, who paid whom (the `InvoicePaid` and `Booked` events carry merchant, invoice and payer; the token emits `ConfidentialTransfer(from, to, handle)`).
* **Timestamps and counts**: when every payment, draw, checkpoint and settlement happened, and how many payments each merchant receives, per payer and per period (the distinct-payer counts are plaintext).
* **That an advance is active**: the status is public, and a payment during an active advance causes an extra token transfer to the escrow, which shows on chain. A refunded underpayment shows as a transfer followed by a transfer back.
* **One bit per checkpoint** (behind / not behind, repaid / not repaid), by design.
* **The lender learns approximate revenue over the loan term.** The lender can read each settled amount, which is `holdbackBps` of the gross revenue collected during that settlement window (summed over all merchants with an advance, so with a single borrower it is exact up to rounding). Together with the public checkpoint flags this gives the lender a good estimate of the merchant's average revenue while the advance is open. It cannot read debt, limit, per-merchant escrow, invoices or revenue buckets.
* **A registered identity links requests.** A verifier or auditor that registers an ERC-8004 identity ties a name to its wallet permanently: every proof it has asked for, past and future, and every merchant that granted it access, can be read as that name's. Quiet Route hides the network address, not this.
* **A coarse revenue bucket, by design.** Each approved ProofDesk answer tells one verifier whether revenue clears one rung of a public ladder. Over days and rungs a verifier can place revenue between two rungs, never closer, and only with the merchant's approval each time.
* **Your network address.** Without Quiet Route, the RPC provider and the Zama relayer see your IP address next to your wallet address. With Quiet Route on, the app's reads, unlocks and encryption and all traffic of the MCP server go through the Nym mixnet, so they see a mixnet exit. Not covered: the transaction your browser wallet broadcasts through its own RPC, and the page itself (with the public key files the same server hands out). The MCP server also fetches the two public Zama key files directly. See [Quiet Route (Nym)](#quiet-route-nym).
* **Gas usage** of a transaction hints at which branch ran only weakly, because every branch executes the same homomorphic operations (everything runs through `select`).

### Every channel we checked

<!-- inference:start -->
| Channel | What it shows | Where we stand |
|---|---|---|
| Event fields | Booked, InvoicePaid and the token transfer name the merchant, invoice, payer and token addresses. They never carry an amount or a flag. A designated invoice also shows who may pay it. | Kept: the contracts and indexers need them. Open invoices keep the payer unnamed until paid. |
| Timing and counts | When each payment, advance, checkpoint and proof request happened, and how many payments a till gets. | Cannot be hidden on a public chain. Documented. |
| Success versus refund | A payment that is too small is refunded in the same transaction instead of reverting, so a stranger cannot tell paid from underpaid by trying. | Fixed by design. Gas and the locked operations are the same on both paths, and tests compare them. |
| Which functions ran | A payment during an advance causes an extra transfer to the escrow and a Holdback event, so it is public that an advance is running. | Kept: the advance status is public on purpose. |
| Reverts | Rule checks that depend only on public data revert with a reason (limits, closed inbox, not the owner). None depends on a hidden value. | Checked: no revert depends on a locked value. |
| Handle reuse | The same operation on the same inputs gives the same handle. Zero totals share one empty handle, so an empty day looks the same everywhere. Each approved proof gets a masked, unique handle, so two answers cannot be compared. | Tested for ProofDesk and the multi-merchant case. |
| Approve, decline, ignore | The merchant's choice on a request is public. Declining only when the answer is no leaks the answer. | Documented. Advice on this page and in the app. |
| Gas | Gas hints only weakly at the branch because every branch runs the same locked operations. | Documented. |
| Network address | Your wallet's RPC provider and the Zama relayer see your IP address next to your wallet address. | Addressed for routed flows by Quiet Route (see the Quiet Route section). Your wallet still sends its own transaction. |
<!-- inference:end -->

## Quiet Route (Nym)

On a public chain, the servers you talk to see your internet address next to your wallet address: the RPC provider that answers every read, and the Zama relayer that helps you lock and unlock numbers. **Quiet Route** sends that traffic through the [Nym mixnet](https://nym.com/docs/developers/mix-fetch), so those servers see a mixnet exit and not you. It is a switch in the top bar of every page of the app (status chip: off, connecting, routed, not connected; median latency; a plain explainer; the choice is remembered in the browser), and an environment variable for the MCP server.

**What is routed.** With Quiet Route on, the app's reads of the chain (contract reads, event logs, receipts), the history indexer, the unlock round trip with the relayer (keys, signed permit, user decrypt) and the encryption round trip (input proof) go through the mixnet. Every viem transport takes `fetchFn` from one switch, and the app also diverts the page's own `fetch`, which the Zama SDK uses for the relayer. Encryption runs on the page's main thread while the switch is on, because a worker has its own network stack that the page cannot reach. The MCP server does the same for **all** its traffic (`QUIET_ROUTE=1`): RPC reads, `eth_sendRawTransaction`, and the relayer.

**What is not, and why** (every one is also on the privacy page and in the report):

| Flow | Route | Why |
|---|---|---|
| Your browser wallet's broadcast of a transaction | clearnet | Your wallet (MetaMask or another) sends it with its own connection, which no web page can change. The app says so next to every action while Quiet Route is on. Choose a private RPC in your wallet if it matters to you. |
| Zama's public key files, web app (`quiettill.vercel.app/zama-keys/`) | clearnet | Two static files (33 KB and 4.5 MB), asked of the same server as the page, so no third party is contacted. See below. |
| Zama's public key files, MCP server (`zama-*.s3.*.amazonaws.com`, a plain GET) | clearnet | The same two files. The request has no address, wallet or amount in it. The mixnet could not carry the 4.5 MB inside a request time limit (measured: not finished after 150 s). Counted separately. |
| QuietTill's own agent registration files, web app | clearnet | Same server as the page. The MCP server reads them through the mixnet. |
| The page and its scripts (`quiettill.vercel.app`) | clearnet | The page has to load before it can route anything. |
| Mixnet topology (`validator.nymtech.net`) and the entry gateway (wss, port 9001) | clearnet | This is the tunnel itself. The gateway sees your address, not where your requests go. |

**Zama's key files from our own origin.** The build step `app/scripts/fetch-keys.mjs` downloads the two files from Zama, checks each against the SHA-256 pinned in `app/src/lib/key-files.json`, and fails the build with the reason if Zama's relayer now lists a different file or a hash differs (`npm run keys:update` in `app/` re-pins after a key rotation). With Quiet Route on, the route answers the library's request for those two addresses from our copy. The library still checks the bytes against the digests on chain: in a test, a copy with one flipped bit was rejected (`FheEncryptionKeyVerificationError`). If Zama rotates the key while the site is running, encryption with Quiet Route on fails with a plain message and nothing goes direct. The SDK's own `fheEncryptionKey` option was not used because it needs the bytes before the encryption client is built, which would have made every wallet page wait for 4.5 MB.

**A new mixnet client on every page load.** The library would otherwise keep one identity and one gateway in the browser. When that gateway refused the client back, every later load failed until site data was cleared (found on the deployed site: a pay link failed three times in a row after the route had been used once). A kept identity would also let a gateway tie visits together. Connecting still fails sometimes (2 of 7 loads in the test after the fix); nothing is sent, and Try again reloads with another gateway.

**It never falls back silently.** If the mixnet cannot be reached, nothing is sent: the chip turns to "Not connected" and a panel offers **Try again** or **Turn it off and continue directly**, with a sentence saying what going direct reveals. A routed request that fails is tried again through the mixnet and, failing that, refused with a plain message. It is never retried over the clearnet. (`app/src/lib/route-core.ts` holds this logic with no browser or Nym code in it; the unit tests in `app/test/route-core.test.ts` cover on, off, failure, retry and the exception; `app/test/key-files.test.ts` covers the key copy.)

**Detecting an accidental bypass.**
1. In the browser a page policy (`Content-Security-Policy: connect-src 'self' data: blob: wss: https://validator.nymtech.net`, which the page puts on itself before any other script when Quiet Route is on) makes the browser itself refuse any direct request to an RPC or relayer host. A request that goes around the route fails instead of leaking. It is not a response header, because browsers reuse the headers of a stored page and the lock could then outlive the choice. The page checks that the lock really holds before it connects, and sends nothing if it does not. A guard also counts requests it cannot divert (XHR).
2. In Node (the MCP server and the report script) every new TCP connection is observed on the `net.client.socket` diagnostics channel. Anything after the tunnel is up that is not the tunnel's own host is reported as a bypass. Limits: it sees new connections only (not reused sockets, UDP or other threads), and it detects, it cannot stop.
3. `scripts/quiet-route-audit.mjs` opens the app in a real browser with Quiet Route on and off and lists every host the browser contacted (page, workers, websockets): `reports/quiet-route-audit.md`.

**The routing report** (`npm run quiet-route:report`) runs five real flows against BNB Smart Chain testnet, each directly and through the mixnet: reading the books with `getLogs`, unlocking a ProofDesk answer through the relayer, the MCP server creating a pay link and broadcasting the transaction, the agent identity lookup, and the MCP server preparing an identity registration (every step up to the broadcast; the one real registration, sent through the mixnet, is recorded in `reports/agent-registration.json`). It records the address an echo service saw through each route (our own address is masked), p50 and p95 latency, success rate, and routed against not routed calls. Output: `reports/quiet-route.md` and `reports/quiet-route.json`. The latest numbers are on the [privacy page](https://quiettill.vercel.app/trust#quiet-route) and below.

<!-- route:start -->
Latest run (2026-12-22, Node 24.20.0, tunnel setup 20.3 s, bypass check **PASS**, detector self-test: a deliberate direct request while the tunnel was up was detected). Our own address is masked (first two parts only); mixnet exit addresses belong to Nym and are shown in full.

| Flow | Address the echo service saw (mixnet / direct) | Mixnet p50 / p95 | Direct p50 / p95 | Success (mixnet / direct) | Requests routed / key GETs direct / bypassed |
|---|---|---|---|---|---|
| Read the books and the logs | 128.127.180.85 / 197.210.x.x | 3.8 s / 10.7 s | 0.9 s / 3.4 s | 5/5 / 5/5 | 19 / 0 / 0 |
| Unlock a ProofDesk answer through the relayer | 128.127.180.85 / 197.210.x.x | 1.9 s / 17.6 s | 0.4 s / 0.8 s | 3/3 / 3/3 | 16 / 0 / 0 |
| MCP: create a pay link and broadcast it | unavailable / 197.210.x.x | 58.9 s / 58.9 s | 8.8 s / 17.1 s | 1/2 / 2/2 | 39 / 2 / 0 |
| Look up an agent identity | 128.127.180.85 / 197.210.x.x | 1.5 s / 1.9 s | 0.2 s / 0.2 s | 5/5 / 5/5 | 6 / 0 / 0 |
| MCP: register an identity, up to the broadcast | 40.160.137.75 / 197.210.x.x | 9.6 s / 15.5 s | 1.7 s / 2.2 s | 2/2 / 2/2 | 24 / 0 / 0 |

Reports: [`reports/quiet-route.md`](reports/quiet-route.md), [`reports/quiet-route.json`](reports/quiet-route.json), [`reports/quiet-route-audit.md`](reports/quiet-route-audit.md).
<!-- route:end -->

**Use it with the MCP server**

```json
{ "mcpServers": { "quiettill": { "command": "node", "args": ["mcp/dist/index.js"], "env": { "QUIET_ROUTE": "1", "QUIETTILL_PRIVATE_KEY": "0x..." } } } }
```

It starts the tunnel when the server starts and refuses every call until it is up (needs Node 22.17+ or 24.2+ and an https RPC address). The tool `quiet_route_status` reports hosts and counts (never keys or amounts) and, with `echo: true`, the address a public echo service sees for this server. `npm run quiet:check` in `mcp/` is the live check: it reads a till and decrypts through the relayer and fails if anything went direct.

**Honest costs.** The mixnet is slow: the first connection takes 10 to 60 seconds, a request takes seconds, and about one connection in a few picks an exit that does not carry traffic (the app then shows "Not connected" and Try again reloads the page, which picks another route). That is the price of an address that cannot be traced.

## Red-team results

Phase 4 attacked the contracts, the app and the MCP server. Each row has a test; fixed rows have a test that failed first. Run them with `forge test --match-contract "TillRedTeam|TillProofDesk"` and `cd mcp && npm test`. The recorded live MCP attack run is `deployments/mcp-redteam.txt` (26 outputs checked against 7 secret values, none found).

<!-- redteam:start -->
| No. | Where | Severity | Finding | Outcome |
|---|---|---|---|---|
| RT-A | ProofDesk | medium | Limits counted calendar days, so a verifier could be answered twice within minutes across midnight UTC. | Fixed: rolling 24 hour windows. The old contract is kept in the tests and still fails the new check. |
| RT-B | ProofDesk | medium | Anyone could flood a merchant's inbox with requests and bury real ones. | Fixed: one open request per verifier and till, an inbox switch, per-till lists. |
| RT-C | Router and credit | medium | The lender can change the terms between a merchant's preview and draw. | Documented, with the exact fix on the mainnet list. The app re-reads terms right before a draw. |
| RT-D | Admin | medium | Pausing only the router makes tills miss checkpoints and default. Suspending a till with an advance does the same. | Documented as a runbook. The mainnet list skips suspended tills. |
| RT-E | Counters | low | The distinct-payer count counts attempts, including zero-balance wallets. | By design: counting only successes would reveal success. The per-payer cap bounds the damage. |
| RT-F | Books | low | Gross sales can wrap past 2^64 on recycled volume. | Documented: credit stays exact because supply bounds a single payment. |
| RT-G | Tokens | low | A plain transfer to a contract is not accounted for and is stuck. | Documented. It also means the admin has no way to take funds. |
| RT-H | MCP server | medium | A merchant could put instructions in a till name and steer an agent that reads it. | Fixed: names are marked untrusted data in tool output. |
| RT-I | MCP server | medium | An RPC address with a key in it could be echoed in an error. | Fixed: errors are scrubbed. A recorded run checks 26 outputs against 7 keys and finds none. |
| RT-J | MCP server | low | A key with no access saw empty rows instead of being refused when every value was empty. | Fixed: access is checked before anything else. Recorded run shows the refusal. |
| RT-K | App | medium | A wallet switched during a decryption could show the first wallet's number to the second. | Fixed: results are dropped if the wallet changed while they were running. |
| RT-L | App | medium | An open invoice carries its amount in the link, so a tampered link could make a payer overpay. | Fixed: the pay page warns that the amount comes from the link and asks to confirm large ones. |
| RT-M | App | low | Rejected signatures and wrong-network errors were shown as raw text. | Fixed: plain messages for cancelled, wrong network, disconnected and unreachable. |
<!-- redteam:end -->

The five core contracts (Registry, Books, Credit, Escrow, Router) were **not** changed in this pass, because live tills depend on them and the findings in them are limits, not exploits. They are pinned by tests and carried on the mainnet list below. Only ProofDesk, which is independent, was fixed and redeployed.

## Admin powers, emergency stop and the road to mainnet

<!-- admin:start -->
| Contract | Held by | Can | Cannot |
|---|---|---|---|
| TillRegistry | owner | Pause new tills. Mark a till inactive (it cannot take payments or draw). | Read any locked value. Move funds. Change a till's owner or payout. |
| TillBooks | owner | Wire the router and credit contract, once. | Wire again. Read or edit books. |
| TillCredit | owner and the lender | Owner: pause, wire once. Lender (fixed forever): post terms, withdraw free liquidity. | Read debts or limits. Take money lent to a merchant. Change a running advance. |
| TillEscrow | owner | Pause, wire once. Settling is open to anyone. | Redirect escrow. It pays the lender only. |
| TillRouter | owner | Pause payments. | Read invoices. Change an amount. |
| ProofDesk | nobody | Nothing. It has no owner, no pause and no upgrade. | Anything. |
| Tokens | nobody | The test token is free to mint by design, for the testnet only. | Mainnet uses a real wrapped token with its own rules. |

**Emergency stop, in this order:**

1. Pause the router and the credit contract in the same block, never the router alone: a paused router stops repayments while checkpoints keep running, and two missed checkpoints make a default.
2. Tell merchants and the lender. Nobody's money can be taken by the pause: unpaid invoices simply wait.
3. Fix or investigate. Funds in escrow and free liquidity stay where they are.
4. Unpause the router first so repayments can flow again.
5. Keep the credit contract paused for one checkpoint length, then unpause it, so no merchant is marked behind for time the router was stopped.
6. Record the events and the reason publicly.
<!-- admin:end -->

### Mainnet deploy

`scripts/deploy-network.ts <config.json>` deploys the whole set to any chain Zama supports from a config file (token, admin, lender, periods, caps). It dry-runs by default and refuses a plain key as admin when the config says a Safe is required. The contracts hold no network address: they pick the Zama addresses from `block.chainid`, which already includes BNB Smart Chain mainnet (56). Start from `deployments/config/bscMainnet.example.json`.

```powershell
npx tsx --env-file=.env scripts/deploy-network.ts deployments/config/bscMainnet.json            # dry run
npx tsx --env-file=.env scripts/deploy-network.ts deployments/config/bscMainnet.json --execute
```

### Before real money

<!-- mainnet:start -->
* **Admin keys become a multisig.** Owner and lender move to a Safe with a threshold, plus a timelock for posting terms, unpausing and marking a till inactive. Ownable becomes two-step so a wrong address cannot be set.
* **Terms cannot move under a draw.** The draw request carries the terms it was computed under and fails if they changed. Today the app re-reads them just before sending, but a lender could still change them between preview and draw.
* **Checkpoints skip suspended tills.** A till the admin marked inactive should not collect strikes while it cannot trade.
* **Real tokens and a real key service.** The deploy script reads the chain, token, lender, admin and limits from a config file. Nothing in the contracts is tied to the testnet: they pick the Zama addresses from the chain id and support BNB Smart Chain mainnet.
* **Independent audit and bug bounty.** An outside review of the five core contracts and the delegation flow before any mainnet money.
<!-- mainnet:end -->

## Known limitations of the MVP

* Single lender, immutable at deploy.
* An underpayment that is refunded still counts the payer once in the plaintext distinct-payer gate (the contract cannot see whether the payment was good). The per-payer cap bounds the damage: each fake payer adds at most `PER_PAYER_CAP` to credit revenue per period, but the cost of washing is only gas, so the gate is a speed bump, not a wall. A lender should price that in.
* A draw above the limit yields 0 without reverting, which opens a zero-debt advance. The merchant can close it at once with `requestClose` and `closeZeroAdvance`; until then it cannot draw again.
* An open invoice (no designated payer) cannot be read by the customer on chain; the amount travels in the pay link. The contract still enforces it: an underpayment or a second payment is refunded.
* `TillBooks` keeps a plain 64-bit sum of gross revenue; it would wrap only after 2^64 base units in one period and is never used for credit decisions.
* ProofDesk limits are rolling 24 hour windows per till: a fresh verifier address bypasses the per-verifier limit (not the per-till one). A verifier can hold only one open request per till, and the merchant can close the inbox, so spam cannot bury real requests. The merchant approving each request is the real gate, and approving or declining is itself public.
* Auditor access is recorded per wallet and contract, so a grant covers every till the merchant wallet owns, lasts at least one hour, and cannot recall values an auditor already unlocked on screen.
* The web app lists the newest 50 ProofDesk requests of each till from a per-till index, so one till's spam never hides another's.
* Checkpoint finalization and early close depend on the Zama relayer / KMS for the public decryption.
* Money sent to the router, escrow or credit contract with a plain `confidentialTransfer` (no hook) is not accounted for and cannot be recovered (and is not lendable: free liquidity counts deposits made through the hook only).

## Terms: testnet timing and mainnet defaults

The lender's terms are public and are snapshotted into every advance when it is drawn (`holdbackBps`, `termCheckpoints`, `checkpointLength`, `minRepayment`, and the repayment factor baked into the debt). Posting new terms changes only advances drawn afterwards; `test/TillTermsSnapshot.t.sol` pins that down.

| Setting | Testnet (live now) | Mainnet default |
|---|---|---|
| Revenue bucket (`PERIOD`, immutable) | 1 day | 1 week |
| Progress check every (`checkpointLength`) | 6 hours | 1 week |
| Checks in a term (`termCheckpoints`) | 8, a 2 day term | 8 to 12, a 2 to 3 month term |
| Least repayment per check | 1 cUSDC | a share of the expected weekly holdback |
| Advance up to | 50% of the trailing 7 day credit sales, cap 100 cUSDC | set by the lender per market |

The earlier demo terms (checks every 2 minutes) made a till drift into default minutes after a draw, which is a bad thing to show. The app also keeps the "Run the check" button off until the contract would accept it, with a live countdown.

Tills on the testnet deployment and what state they are in:

| Till | Terms | State |
|---|---|---|
| #5 QuietTill Demo Bakery | realistic terms (6 h checks, 8 checks) | **On schedule**, healthy, debt 14 after one holdback |
| #2 | old 2-minute terms | Repaid |
| #3 | old 2-minute terms, drawn before the realistic terms existed | On schedule, never checked (its third check would default it, so it is left alone) |
| #4 | old 2-minute terms | Default (kept as the default example) |
| #1 | n/a | no advance (one refunded underpayment on record) |

## ProofDesk: prove your revenue without showing it

A landlord, supplier or marketplace (the *verifier*) asks one question of a till: is its verified revenue over the last N days at least T? The merchant approves or declines. On approval the contract computes `ge(trailing credit revenue, T)` on ciphertexts and only the verifier and the merchant can decrypt that one boolean. Nobody learns the revenue.

* **Fixed ladder.** T is one of 100, 250, 500, 1,000, 2,500, 5,000, 10,000 cUSDC (`ProofDesk.ladder(rung)`); the window is 1 to 8 days. There is no way to ask an arbitrary number, so a verifier cannot bisect to an exact figure.
* **Credit revenue, not gross.** The sum is of `TillBooks.creditRevenue` buckets, which are capped per payer, so one buyer paying again and again cannot lift the answer.
* **Anti binary search, enforced by the contract** (constants set at deploy, readable on chain):
  * at most **1 approved proof per verifier per till per epoch** (epoch = 24 h, counted as `timestamp / 86400`);
  * at most **3 approved proofs per till per epoch**, whoever asks (`maxPerEpoch`);
  * a request that is not approved within **48 h** expires (`requestTtl`);
  * the merchant approves every request; a decline costs no allowance.
* **What is bounded and what is not.** A fresh verifier address gets round the per-verifier rule but never the per-till rule. Request spam is limited only by gas (and the merchant, who simply does not approve). Epochs are fixed calendar windows, so two answers can land either side of a boundary. Over several days a patient verifier, or several cooperating ones, can place revenue between two ladder rungs: that coarse bucket is disclosed by design.
* **Each answer is a fresh handle.** The boolean is XOR-ed with a random bit twice so two approvals of the same question on unchanged books do not share a handle (which would have revealed "nothing changed" and shared permissions). This was found in the audit; the first deployment (`previousProofDesk` in the record) did not have it.
* **How the contract reads the books without a new permission on TillBooks.** `TillBooks` only lets `TillCredit` sum buckets, and redeploying it would have wiped the live tills. A bucket's handle already has the merchant on its ACL, so the merchant's wallet calls `ACL.allow(handle, proofDesk)` for the current handle of each non-empty day in the window (`ProofDesk.missingGrants(merchantId, window)` lists them) and then `approve`. The desk requires every non-empty bucket to be granted (`NotGranted(period)`), and its code can only compare the sum with the ladder value. A new payment replaces a bucket's handle, so a stale permission simply fails and the app asks again. The web app does these steps in one click.

Pages: `/proofs` (merchant inbox: who asked, which threshold and window, approve or decline, history), `/verify` (verifier: pick a till, window and threshold, send, track, decrypt) and `/verify/[proofId]` (a shareable receipt: the question and the public status for everybody, a decrypt button that only works for the verifier and the merchant).

Tests (`test/TillProofDesk.t.sol`, 26): approve, decline, expiry (and the last second still works), the fixed ladder and window bounds, credit-versus-gross, window sums, inclusive threshold, ACL (verifier and merchant can read the bit; lender, payer, outsider and the public cannot; the verifier never gets the revenue handle), grants (missing, stale after another payment, only the merchant can grant), per-verifier and per-till limits per epoch (a new address does not escape the per-till limit, declines cost nothing), unique handles, and HCU.

## Auditor access: let my accountant see my books for 7 days

`/merchant/access` gives an address time-boxed, read-only access (1, 7 or 30 days), lists active grants with the time left, and revokes any of them. `/audit` lists the tills that granted your wallet access and decrypts the books (daily totals, invoices, advance and debt, escrow) in your own browser, with a CSV export that never leaves the device. Expired or revoked grants show "Access ended".

This is the network's **delegated user decryption** (`sdk.delegations.delegateDecryption` with an expiry, `revokeDelegation`, `sdk.decryption.delegatedDecryptValues`), not a permanent `FHE.allow`. A delegation is recorded in the ACL per (delegator, delegate, contract), so one grant is four transactions: books, invoices (router), advance and debt (credit) and escrow. The token is deliberately not covered, so cUSDC balances stay private. Things to know:

* The network requires an expiry at least **one hour** ahead, so the shortest possible grant is one hour.
* A grant covers every till the merchant wallet owns (the ACL records wallets, not tills).
* Values an auditor already unlocked stay on their screen until they close the page; access ends for new reads.
* `scripts/phase3.ts delegation` and `delegation-after` prove it live: the auditor decrypts within the grant, is refused after a revoke, and is refused after expiry (see the Phase 3 run below).

## Use QuietTill from any MCP client

`mcp/` is a [Model Context Protocol](https://modelcontextprotocol.io) server over stdio, built on the official TypeScript SDK and the Zama SDK's node transport. Any MCP client can start it and call its tools.

**Setup**

```powershell
cd mcp
npm install
npm run build        # writes dist/index.js
```

**Environment** (set in the client's server definition; nothing is stored or logged by the server, and no tool ever returns the key)

| Variable | Meaning |
|---|---|
| `QUIETTILL_PRIVATE_KEY` | The key of the wallet acting: the merchant, a verifier or an auditor. Optional for the public tools. Use a throwaway testnet key. |
| `QUIETTILL_RPC` | BNB Smart Chain testnet RPC (default: a public endpoint) |
| `QUIETTILL_APP_URL` | Base of the pay links (default: `https://quiettill.vercel.app`) |
| `QUIETTILL_READ_ONLY` | `1` disables every tool that sends a transaction |
| `QUIETTILL_MAX_INVOICE`, `QUIETTILL_MAX_WRITES` | Largest invoice (default 10000 cUSDC) and most transactions per server process (default 20) |
| `QUIET_ROUTE` | `1` sends all of the server's traffic through the Nym mixnet |

**Example client configuration** (the exact file name and location depend on the client)

```json
{
  "mcpServers": {
    "quiettill": {
      "command": "node",
      "args": ["C:/path/to/quiettill/mcp/dist/index.js"],
      "env": {
        "QUIETTILL_PRIVATE_KEY": "0x… your testnet key, from your own environment",
        "QUIETTILL_RPC": "https://bsc-testnet-rpc.publicnode.com"
      }
    }
  }
}
```

**Tools**

| Tool | What it does | Key needed |
|---|---|---|
| `get_lender_terms` | The public advance terms | no |
| `get_till_status(merchantId)` | Owner, payout, advance status and schedule; public flags only | no |
| `create_pay_link(merchantId, amount, payer?)` | Locks the amount, records the invoice, returns the real pay link | the till owner's |
| `list_invoices(merchantId)` | Public status; amounts and paid flags only for the owner (or a valid delegate) | optional |
| `request_revenue_proof(merchantId, windowDays, thresholdCUSDC)` | Sends a ProofDesk request; the threshold must be on the ladder | a verifier's |
| `check_revenue_proof(proofId)` | Status; the yes or no only for the verifier or the merchant | optional |
| `summarize_books(merchantId)` | Totals per day; only with the owner's key or a valid delegated auditor key | the owner's or an auditor's |
| `get_agent_identity(address?)` | Whether an address has an ERC-8004 identity, and what it says about itself (untrusted text) | no, unless looking up your own |
| `register_agent_identity(role, metadataUrl?, confirm?)` | Registers this wallet as a verifier or auditor agent. Without `confirm` it only shows the cost | a verifier's or auditor's |
| `quiet_route_status(echo?)` | Where this server's traffic went | no |

**Agent identity (ERC-8004).** The registry is the official one on BSC testnet, [`0x8004A818BFB912233c491871b3d84c89A494BD9e`](https://testnet.bscscan.com/address/0x8004A818BFB912233c491871b3d84c89A494BD9e), listed in [erc-8004/erc-8004-contracts](https://github.com/erc-8004/erc-8004-contracts) and used by [bnb-chain/bnbagent-sdk](https://github.com/bnb-chain/bnbagent-sdk); `npx tsx scripts/check-registry.ts` confirms its code and interface on chain.

To register an agent:

1. Set `QUIETTILL_PRIVATE_KEY` in the server's environment to the verifier's or auditor's key (never a merchant's: the tool refuses a wallet that owns or is paid by a till), and `QUIET_ROUTE=1` to send it through the mixnet.
2. Host a registration file at a public https address. It is JSON with `type` `https://eips.ethereum.org/EIPS/eip-8004#registration-v1`, a `name`, a `description` and your `services`; [`app/public/agents/verifier.json`](app/public/agents/verifier.json) is an example.
3. Call `register_agent_identity` with `role` and `metadataUrl`. Read the cost, then call it again with `confirm: true`.
4. Add the returned agent id to your file under `registrations`.

The lookup asks the registry one question with a single read-only call (a small helper, [`scripts/lens/AgentLens.sol`](scripts/lens/AgentLens.sol), sent with `eth_call` and never deployed). An address counts as registered only when it both holds the identity and is its verified agent wallet, so nobody can push a name onto a stranger's address. Registered means it has an on-chain identity; it does not mean QuietTill vouches for it. Metadata is treated as hostile: plain text, length limits, no images, a size limit and a deadline; the MCP server refuses private and internal addresses; and the web app asks somebody else's server for a file only through the mixnet, or when you press the button.

Every tool returns a plain error instead of failing: no key, wrong key ("No access"), an expired or revoked grant ("Access ended"), a wrong network, a threshold off the ladder, an unknown till.

**Example conversation**

> **You:** What is the lender offering, and is the Bakery till healthy?
> **Assistant:** *(calls `get_lender_terms` and `get_till_status` with merchantId 5)* The lender advances up to 50% of recent credit sales, up to 100 cUSDC, repaid with 20% of each sale. The Bakery's advance is on schedule: 0 of 8 checks done, the next one due in a few hours.
> **You:** Make a pay link for 12.5 for a customer.
> **Assistant:** *(calls `create_pay_link`)* Here is the link: `https://quiettill.vercel.app/pay/5/5#amount=12.5`. The invoice is on chain with the amount locked.
> **You:** A landlord wants to know if we make at least 100 a week. Ask through ProofDesk.
> **Assistant:** *(with the landlord's key: `request_revenue_proof`, then later `check_revenue_proof`)* Request 10 is sent. Once the merchant approves it the answer is "Yes, at or above the threshold", and only that wallet can read it.
> **You:** My accountant has a 7 day grant. Summarise the books.
> **Assistant:** *(with the accountant's key: `summarize_books`)* Totals per day and in all, read through the grant. After the grant ends the same call returns "Access ended".

**Real outputs.** Every tool run once against the live contracts (keys come from local environment variables and are not shown; amounts shown are the user's own data):

<!-- mcprun:start -->
```text
> no key calls get_lender_terms {}
{
  "posted": true,
  "borrowUpTo": "50% of recent credit sales",
  "lookbackDays": 7,
  "biggestAdvance": "100 cUSDC",
  "repayTotal": "110% of what is drawn",
  "takenFromEachSale": "20%",
  "progressCheckEverySeconds": 21600,
  "checksInTerm": 8,
  "leastToRepayPerCheck": "1 cUSDC",
  "differentPayersNeeded": 3
}

> no key calls get_till_status {"merchantId":5}
{
  "merchantId": 5,
  "name": "QuietTill Demo Bakery",
  "owner": "0x10eA64bE1a8f4575c935D227296314288B3663aE",
  "payout": "0x5c13E321bE3d653e05ff1332Ecb0d631A1e2319a",
  "active": true,
  "differentPayersToday": 3,
  "advance": {
    "status": "OnSchedule",
    "checkInProgress": false,
    "checksDone": 0,
    "checksInTerm": 8,
    "nextCheckAt": "2026-12-18T03:03:05.000Z",
    "nextCheckDue": false,
    "checkEverySeconds": 21600
  }
}

> no key calls get_till_status {"merchantId":2}
{
  "merchantId": 2,
  "name": "QuietTill Demo Coffee",
  "owner": "0x10eA64bE1a8f4575c935D227296314288B3663aE",
  "payout": "0x5c13E321bE3d653e05ff1332Ecb0d631A1e2319a",
  "active": true,
  "differentPayersToday": 3,
  "advance": {
    "status": "Repaid",
    "checksDone": 1,
    "checksInTerm": 3
  }
}

> no key calls get_till_status {"merchantId":99}
ERROR: There is no till 99. Valid ids are 1 to 5.

> no key calls list_invoices {"merchantId":5,"limit":2}
{
  "merchantId": 5,
  "totalInvoices": 7,
  "decrypted": false,
  "note": "Amounts and paid flags are private. Use the till owner's key (or a key with a valid delegation from the owner) to read them.",
  "invoices": [
    {
      "invoiceId": 7,
      "payer": "anyone",
      "amount": "private",
      "paid": "private"
    },
    {
      "invoiceId": 6,
      "payer": "anyone",
      "amount": "private",
      "paid": "private"
    }
  ]
}

> no key calls summarize_books {"merchantId":5,"days":1}
ERROR: No key configured. Set QUIETTILL_PRIVATE_KEY in the environment of this server to read books (the owner's key, or an auditor key with a valid grant).

> merchant calls create_pay_link {"merchantId":5,"amount":"12.5"}
{
  "merchantId": 5,
  "invoiceId": 8,
  "payLink": "https://quiettill.vercel.app/pay/5/8#amount=12.5",
  "onlyPayer": "anyone with the link (the amount rides in the part of the link after #, which browsers never send to a server)",
  "tx": "0x014121b9901f4c93cf729ba26e308639a947318fbc08f4e4b5cca672d0bf37b8"
}

> merchant calls list_invoices {"merchantId":5,"limit":3}
{
  "merchantId": 5,
  "totalInvoices": 8,
  "decrypted": true,
  "note": "Amounts and paid flags decrypted with the configured key.",
  "invoices": [
    {
      "invoiceId": 8,
      "payer": "anyone",
      "amount": "12.5 cUSDC",
      "paid": false
    },
    {
      "invoiceId": 7,
      "payer": "anyone",
      "amount": "12.5 cUSDC",
      "paid": false
    },
    {
      "invoiceId": 6,
      "payer": "anyone",
      "amount": "12.5 cUSDC",
      "paid": false
    }
  ]
}

> merchant calls summarize_books {"merchantId":5,"days":2}
{
  "merchantId": 5,
  "readAs": "owner",
  "perDay": [
    {
      "day": "2026-12-17",
      "differentPayers": 3,
      "allSales": "160 cUSDC",
      "creditSales": "160 cUSDC"
    },
    {
      "day": "2026-12-16",
      "differentPayers": 0,
      "allSales": "0 cUSDC",
      "creditSales": "0 cUSDC"
    }
  ],
  "totalAllSales": "160 cUSDC",
  "totalCreditSales": "160 cUSDC"
}

> verifier calls create_pay_link {"merchantId":5,"amount":"10"}
ERROR: No access: the configured key is not the owner of this till, so it cannot create invoices for it.

> verifier calls request_revenue_proof {"merchantId":3,"windowDays":7,"thresholdCUSDC":123}
ERROR: The threshold must be one of 100, 250, 500, 1000, 2500, 5000, 10000 cUSDC.

> payer2 calls request_revenue_proof {"merchantId":3,"windowDays":7,"thresholdCUSDC":250}
{
  "proofId": 10,
  "question": "Is verified revenue over the last 7 day(s) at least 250 cUSDC?",
  "status": "Pending: waiting for the merchant to approve",
  "receipt": "https://quiettill.vercel.app/verify/10",
  "tx": "0xe97db75ed94e94771199be4586651b773b3e290dcd1f677af2be2ba4241a4726"
}

> payer2 calls check_revenue_proof {"proofId":10}
{
  "proofId": 10,
  "merchantId": 3,
  "verifier": "0x6827dD3F1a9Fc83FA38aDFacF6f84661996c03f0",
  "question": "Is verified revenue over the last 7 day(s) at least 250 cUSDC?",
  "status": "Pending",
  "receipt": "https://quiettill.vercel.app/verify/10"
}

(the merchant approves request 10 in the web app; here the same step is run from a script)
approve-proof 10: 0x7ca46e7f7a660e720050b54a3f11aa260bc82d682fe625a2cb94a648a04b7958 (gas 318937)
(node:28012) [DEP0190] DeprecationWarning: Passing args to a child process with shell option true can lead to security vulnerabilities, as the arguments are not escaped, only concatenated.

> payer2 calls check_revenue_proof {"proofId":10}
{
  "proofId": 10,
  "merchantId": 3,
  "verifier": "0x6827dD3F1a9Fc83FA38aDFacF6f84661996c03f0",
  "question": "Is verified revenue over the last 7 day(s) at least 250 cUSDC?",
  "status": "Approved",
  "receipt": "https://quiettill.vercel.app/verify/10",
  "answer": "No, below the threshold"
}

> payer3 calls check_revenue_proof {"proofId":10}
{
  "proofId": 10,
  "merchantId": 3,
  "verifier": "0x6827dD3F1a9Fc83FA38aDFacF6f84661996c03f0",
  "question": "Is verified revenue over the last 7 day(s) at least 250 cUSDC?",
  "status": "Approved",
  "receipt": "https://quiettill.vercel.app/verify/10",
  "answer": "private: only the verifier and the merchant can read it"
}

> auditor calls summarize_books {"merchantId":5,"days":2}
{
  "merchantId": 5,
  "readAs": "auditor (delegated, read only)",
  "perDay": [
    {
      "day": "2026-12-17",
      "differentPayers": 3,
      "allSales": "160 cUSDC",
      "creditSales": "160 cUSDC"
    },
    {
      "day": "2026-12-16",
      "differentPayers": 0,
      "allSales": "0 cUSDC",
      "creditSales": "0 cUSDC"
    }
  ],
  "totalAllSales": "160 cUSDC",
  "totalCreditSales": "160 cUSDC"
}

> payer3 calls summarize_books {"merchantId":5,"days":1}
ERROR: No access: this key is not the merchant's and holds no delegated read access to the merchant's books.

# After the 1 hour grant expired (same key, same call):

> auditor calls summarize_books {"merchantId":5,"days":2}
ERROR: Access ended: the grant from the merchant to this key expired or was revoked (it ran until 2026-12-17T22:10:12.000Z).
```
<!-- mcprun:end -->

## Deployed addresses (BNB Smart Chain testnet, chain id 97)

See `deployments/bscTestnet.json` for the machine-readable record (addresses, deploy and wiring transactions, parameters, verification). Phase 0 record: `deployments/phase0-run.json`; latest live run: `deployments/phase1-run.json`.

<!-- deployed:start -->
| Contract | Address | Sourcify | BscScan |
|---|---|---|---|
| TillRouter | [`0x73D6fd90045Ed39986fEa18252B842aC3C584b65`](https://testnet.bscscan.com/address/0x73D6fd90045Ed39986fEa18252B842aC3C584b65) | [exact match](https://sourcify.dev/#/lookup/0x73D6fd90045Ed39986fEa18252B842aC3C584b65) | [verified](https://testnet.bscscan.com/address/0x73D6fd90045Ed39986fEa18252B842aC3C584b65#code) |
| TillCredit | [`0xfd85a0Ed11C31545aeedB051a034bCC5A8Dd590e`](https://testnet.bscscan.com/address/0xfd85a0Ed11C31545aeedB051a034bCC5A8Dd590e) | [exact match](https://sourcify.dev/#/lookup/0xfd85a0Ed11C31545aeedB051a034bCC5A8Dd590e) | [verified](https://testnet.bscscan.com/address/0xfd85a0Ed11C31545aeedB051a034bCC5A8Dd590e#code) |
| TillBooks | [`0xf742390F8FA63A61ffb89Af0A795BDaA0982ad4C`](https://testnet.bscscan.com/address/0xf742390F8FA63A61ffb89Af0A795BDaA0982ad4C) | [exact match](https://sourcify.dev/#/lookup/0xf742390F8FA63A61ffb89Af0A795BDaA0982ad4C) | [verified](https://testnet.bscscan.com/address/0xf742390F8FA63A61ffb89Af0A795BDaA0982ad4C#code) |
| TillEscrow | [`0x013c3D9FC010dE3fd2906db7DE803F8293456814`](https://testnet.bscscan.com/address/0x013c3D9FC010dE3fd2906db7DE803F8293456814) | [exact match](https://sourcify.dev/#/lookup/0x013c3D9FC010dE3fd2906db7DE803F8293456814) | [verified](https://testnet.bscscan.com/address/0x013c3D9FC010dE3fd2906db7DE803F8293456814#code) |
| TillRegistry | [`0x6767eD069Dd130A8E200a54D8426DD54630676F9`](https://testnet.bscscan.com/address/0x6767eD069Dd130A8E200a54D8426DD54630676F9) | [exact match](https://sourcify.dev/#/lookup/0x6767eD069Dd130A8E200a54D8426DD54630676F9) | [verified](https://testnet.bscscan.com/address/0x6767eD069Dd130A8E200a54D8426DD54630676F9#code) |
| ProofDesk | [`0xB49b336C1D33852Ed179Da9c1eEd66a21C9CD96c`](https://testnet.bscscan.com/address/0xB49b336C1D33852Ed179Da9c1eEd66a21C9CD96c) | [exact match](https://sourcify.dev/#/lookup/0xB49b336C1D33852Ed179Da9c1eEd66a21C9CD96c) | [verified](https://testnet.bscscan.com/address/0xB49b336C1D33852Ed179Da9c1eEd66a21C9CD96c#code) |
| TillProbe | [`0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129`](https://testnet.bscscan.com/address/0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129) | [exact match](https://sourcify.dev/#/lookup/0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129) | [verified](https://testnet.bscscan.com/address/0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129#code) |

Token used: cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`. Admin and lender (testnet): `0x5962E4b3aa21ca88FA09f884A25Cc4c97b0e131C`. Parameters: PERIOD 86400s (1 day), per-payer cap 100 cUSDC, settlement window 300s.

ProofDesk is verified on both. BscScan refused it for a long time with error 10003 when submitted through `forge verify-contract`; submitting the standard JSON input with `scripts/verify-bscscan-json.mjs` worked. Three earlier ProofDesk contracts are archived as `previousProofDesk` in the deployment record (the first before the answer mask, the second with calendar-day limits, the third replaced before use); the app uses only the current one.

`TillRegistry` is reused from the first deployment, so merchants registered earlier survive. 2 earlier set(s) of Books, Credit, Escrow and Router are archived under `previous` in `deployments/bscTestnet.json`; they are still live and verified, and the app does not use them.
<!-- deployed:end -->

### Phase 3 live run (scripts/phase3.ts)

<!-- phase3:start -->
| What | Result | Transaction |
|---|---|---|
| New public terms | checkpoint every 21600 s (6 h), 8 checks, least repayment 1 cUSDC | [`0xdbc6b716…`](https://testnet.bscscan.com/tx/0xdbc6b716f5f3e5efbab6f47b3e464ef038daf5e7dc1f7ea4b28c27c9d30572c3) |
| New till #5 registered | QuietTill Demo Bakery | [`0x9140d948…`](https://testnet.bscscan.com/tx/0x9140d948212f47564557be2cb8db0355336023b254ff2c1898dc0890f3932b68) |
| Three different payers, 40 each | [`0x62895158…`](https://testnet.bscscan.com/tx/0x62895158ca264c782f7a6d3196b20f5d47fe1e04342aa8f876ebb247f6a7d68d), [`0x7a2d0d18…`](https://testnet.bscscan.com/tx/0x7a2d0d181cc414b2f3162c441d5035e760e5c583d607ee1fd2914debccba9cea), [`0x482777e8…`](https://testnet.bscscan.com/tx/0x482777e8c184a08be265abb4ec43d160b2464c73d74aebad6f4a800386c07964) | |
| `previewLimit` | limit 60 cUSDC | [`0xb878b1c8…`](https://testnet.bscscan.com/tx/0xb878b1c83f42791524381857caca4662ce292a42692b848615b7c761ee05de73) |
| Draw of 20 | status OnSchedule, debt 22, 8 checks of 21600 s | [`0xba36be66…`](https://testnet.bscscan.com/tx/0xba36be661d681a3d49bc0424d15cd82f34081a1b78955c171a7f8a5b3bec80e6) |
| 4th sale of 40 with holdback | debt 22 -> 14 | [`0x83218919…`](https://testnet.bscscan.com/tx/0x832189196eee4aee50647d2633c110277bb459a61be4feb5aac8be11eafbb08f) |
| ProofDesk: >= 100 asked and approved | verifier and merchant both decrypt **yes**; lender, an unrelated wallet and the public are refused | [`0xe88ce72e…`](https://testnet.bscscan.com/tx/0xe88ce72e4389bd51228f4f5ad59950118b9e6fdd593db2401a942103bab3fb1d) |
| ProofDesk: >= 250 asked by a second verifier | decrypts **no** (160 of credit sales) | [`0xf0ee69d9…`](https://testnet.bscscan.com/tx/0xf0ee69d98f6355cbe457f71a9cf483d8dfd9d7af44a613c438a5b05e3e03e9ee) |
| ProofDesk: a request is declined | the merchant spends none of the day's allowance | [`0x0c1c5c5a…`](https://testnet.bscscan.com/tx/0x0c1c5c5afe6a5261663c5cdf20b871d217ee1cb325ea4298827e704b2d3e3daa) |
| ProofDesk: same verifier again the same day | refused by the contract (1 per verifier per till per day) | n/a |
| ProofDesk: 4th answer of the day, new address | refused by the contract (3 per till per day) | n/a |
| ProofDesk: a threshold off the ladder, or a 9 day window | refused by the contract | n/a |
| Auditor access, before any grant | refused: no active delegation | n/a |
| Auditor access, grant on 4 contracts | decrypts today's credit sales: **160 cUSDC** | [`0x01b5c659…`](https://testnet.bscscan.com/tx/0x01b5c65991721a1b83a5724e7a241098d69dca587cfa5d76e76054cc6e3fb581) |
| Auditor access, after the merchant revokes | refused | [`0x9239c85c…`](https://testnet.bscscan.com/tx/0x9239c85c686a7e72dd8c71c5e1ee2fb50a9a8c9516a60dde1408005b2193eeb2) |
| Auditor access, after a 1 hour grant expires | refused: Delegation from 0x10eA64bE1a8f4575c935D227296314288B3663aE to 0xf21550E0bF2049ba1361b8329E | n/a |

The ProofDesk rows above ran on the first ProofDesk contract (archived). The current one changed its limits to rolling windows; its tests are in `test/TillProofDesk.t.sol`.

Delegated decryption needs an expiry at least one hour ahead, so the expiry check is a real one-hour wait, not a simulated clock.
<!-- phase3:end -->

#### Live pass of the web pages

<!-- livepass:start -->
Every new page driven in a real browser against https://quiettill.vercel.app with throwaway wallets: ProofDesk request, approval, receipt (the verifier unlocks **yes**; an unrelated wallet and a visitor with no wallet see only the redacted strip), the 7 day grant, the auditor unlocking the books of till 5 in their own browser, a 1 day grant revoked and then shown as "Access ended", the advance check button disabled with a countdown ("Not due yet · in 4h 42m"), and the 375 px layout of every page.

* ProofDesk request from /verify (till 2, 7 days, >= 100): [`0xe7ba5422…`](https://testnet.bscscan.com/tx/0xe7ba54224ed6bd31a3a0e3edfa8fa5afcfed7f61a58e7864e40dd49104f20437)
* ProofDesk approve from /proofs: [`0xef7df480…`](https://testnet.bscscan.com/tx/0xef7df4808facebf92cd8847434d8735d065bc374d48cb36e736b8689eb54a202)
* Grant 7 days to the auditor from /merchant/access (books, invoices, advance, escrow): [`0x8dcc3fb5…`](https://testnet.bscscan.com/tx/0x8dcc3fb5d85cbe02279e6cda126fa25ed73dd5e66e144ec584cc0a4e1927248b), [`0x3995aa96…`](https://testnet.bscscan.com/tx/0x3995aa963007b3865bbf1738a33f6c2e3bbaf5179fba8795b37bc9ea83f45978), [`0xe214e4df…`](https://testnet.bscscan.com/tx/0xe214e4df43d604bbf2a41122c73f17d9a29306e66809ca1aaa7cc9aec039a7b5), [`0x5f519ae3…`](https://testnet.bscscan.com/tx/0x5f519ae306713a59df2c5bc8e13184eadcd4f5e08c953707c16cae9af7e8ab07)
* Grant 1 day to a second wallet: [`0x45f30fd4…`](https://testnet.bscscan.com/tx/0x45f30fd4667592a9263ac18e1569f50aa2916671e04e4ed42757597f513610d8), [`0x016a0b3b…`](https://testnet.bscscan.com/tx/0x016a0b3b9ba801f82fdd48cf7471ab1394a2ad2cc24c2d457b9bf48e76852b83), [`0x5b374510…`](https://testnet.bscscan.com/tx/0x5b374510ff302e671f3a6cf69095138029300bd09df7dd0c8b8571444610c6d8), [`0xae1f6889…`](https://testnet.bscscan.com/tx/0xae1f6889b470cabed022df1ae33c76f4032b80c74e3427521fba3e788f55a8e6)
* Revoke that grant: [`0x44838998…`](https://testnet.bscscan.com/tx/0x44838998962560cce7fa2850f02ed2469442d7a874b66eb43f4e91ff26a50067), [`0xb3e72af9…`](https://testnet.bscscan.com/tx/0xb3e72af9b61ad1f4fa985c1f661bcd6a0e3c760c138303eceb711f4263471cec), [`0x388e07ca…`](https://testnet.bscscan.com/tx/0x388e07ca5cd408e82f32e67248af11e4382612e2c4ee26d406ed52da5e88831c), [`0xf4aa4c7d…`](https://testnet.bscscan.com/tx/0xf4aa4c7dec0bbd1b146c0c2b814179eba98641ce7cbb6b5c34f406eaadfea647)
<!-- livepass:end -->

### Live smoke test (scripts/phase1.ts), result: GREEN

<!-- run:start -->
Real transactions through the live Zama relayer, coprocessor and KMS, against the deployment above. Merchant id 4, three payer wallets, 0.00440079759 tBNB sent to throwaway wallets, 0.00189356605 tBNB of gas in total.

| Step | Result (decrypted by the party that is entitled to see it) |
|---|---|
| Underpayment (10 of 30) | payer balance unchanged at 110, invoice still unpaid |
| Three invoices paid (20, 30, 130) | payout address holds 180 cUSDC |
| Merchant books | gross 180, credit revenue 150 (payer 3 capped at 100), 3 distinct payers |
| `previewLimit` | the merchant reads a limit of 75 before drawing |
| Draw of 100, above the limit | approved 0, debt 0; closed at once with `requestClose` + public decryption of `eq(debt, 0)` + `closeZeroAdvance`, status `Repaid` |
| Draw of 60 | limit 75, approved 60, debt 66; the lender also reads approved = 60 |
| 4th invoice (40) with the advance active | merchant receives 32, holdback 8 into escrow, debt 66 -> 58 |
| Checkpoint 120 s later | public flags behind=false, repaid=false, status OnSchedule |
| Settlement | lender decrypts 8 cUSDC |
| `withdrawUnused` | free liquidity 90 -> 50 after withdrawing 40 |
| Negative ACL | the lender is refused when decrypting the merchant's debt, limit, gross revenue |

Transactions:

* register: [`0x8104471425c688a88c9b84700f563206c2d7cd35d5fcef5e56f169b28709d1f7`](https://testnet.bscscan.com/tx/0x8104471425c688a88c9b84700f563206c2d7cd35d5fcef5e56f169b28709d1f7)
* lenderMintUSDC: [`0x7665068046004f207047c38f641bf0dc6da05d94427ef9d4dca049ca4149f92b`](https://testnet.bscscan.com/tx/0x7665068046004f207047c38f641bf0dc6da05d94427ef9d4dca049ca4149f92b)
* lenderShield: [`0x9f0aba57e90d4c292d2f94134382d0e78705646c46889bdf815ce2ec2a2cd04e`](https://testnet.bscscan.com/tx/0x9f0aba57e90d4c292d2f94134382d0e78705646c46889bdf815ce2ec2a2cd04e)
* lenderDeposit: [`0x93f9ccf190e83ef9f87a30e0928b3935301b40fdb0bf066988ed6550bad2cf45`](https://testnet.bscscan.com/tx/0x93f9ccf190e83ef9f87a30e0928b3935301b40fdb0bf066988ed6550bad2cf45)
* postTerms: [`0xdbc54ff4e7773df848e6da4a10f66dfb9d945ec23fba660f736cbe391241c119`](https://testnet.bscscan.com/tx/0xdbc54ff4e7773df848e6da4a10f66dfb9d945ec23fba660f736cbe391241c119)
* payer1MintUSDC: [`0xe1453f08966374a18df13b97b8c8b51be7c6c3ac474dc60babb0c1ee9128e7c7`](https://testnet.bscscan.com/tx/0xe1453f08966374a18df13b97b8c8b51be7c6c3ac474dc60babb0c1ee9128e7c7)
* payer1Shield: [`0x319db4d51225d2732f5e8c3932530e05cc6339133fed2842d5e50f801de39f74`](https://testnet.bscscan.com/tx/0x319db4d51225d2732f5e8c3932530e05cc6339133fed2842d5e50f801de39f74)
* payer2MintUSDC: [`0xc3264e8ab4de946f6478329ba854e0ebe6f432f28625acee5ab73ddcc360d361`](https://testnet.bscscan.com/tx/0xc3264e8ab4de946f6478329ba854e0ebe6f432f28625acee5ab73ddcc360d361)
* payer2Shield: [`0xfbb3f6f836d209bad74af9b0f12129bc315f4f7f7407f12513254746e15c7dd8`](https://testnet.bscscan.com/tx/0xfbb3f6f836d209bad74af9b0f12129bc315f4f7f7407f12513254746e15c7dd8)
* payer3MintUSDC: [`0x7550dd2b828b88d59cb9de9a0c9965596f632ec2e296c96f8a900039104a61b3`](https://testnet.bscscan.com/tx/0x7550dd2b828b88d59cb9de9a0c9965596f632ec2e296c96f8a900039104a61b3)
* payer3Shield: [`0x30ad6941aa9651c61da32efaa4e6276a1cca128c22963bae9edd5ee2d08988b7`](https://testnet.bscscan.com/tx/0x30ad6941aa9651c61da32efaa4e6276a1cca128c22963bae9edd5ee2d08988b7)
* createInvoice(payer1,20): [`0xf7f7fcc5636dc74ba3ae6dc4aea81d0869ca6887ba0182515013c15253c8ad6e`](https://testnet.bscscan.com/tx/0xf7f7fcc5636dc74ba3ae6dc4aea81d0869ca6887ba0182515013c15253c8ad6e)
* createInvoice(payer2,30): [`0x5463a71517183c2bc1be24905758d2fd05229fd7a748b4480453fb2d870d6e08`](https://testnet.bscscan.com/tx/0x5463a71517183c2bc1be24905758d2fd05229fd7a748b4480453fb2d870d6e08)
* createInvoice(payer3,130): [`0x8761c162df18c7e5c3370209dbf8a8f278c6af7f41f785e2151c4e7a1a785adc`](https://testnet.bscscan.com/tx/0x8761c162df18c7e5c3370209dbf8a8f278c6af7f41f785e2151c4e7a1a785adc)
* payer2UnderpaysInvoice: [`0x55bef84a7c82f5a7d506023443a924cab80019d31005cd7e10358d00216aa343`](https://testnet.bscscan.com/tx/0x55bef84a7c82f5a7d506023443a924cab80019d31005cd7e10358d00216aa343)
* payer1PaysInvoice: [`0xfe6de4ea0efd93a420f9e594f6702b4cf6140ac9f871e273e49e499db93020c1`](https://testnet.bscscan.com/tx/0xfe6de4ea0efd93a420f9e594f6702b4cf6140ac9f871e273e49e499db93020c1)
* payer2PaysInvoice: [`0x9d677fc4b8ef39012c49804e44a5925a0dd8def6186688427487aeacbaed39b9`](https://testnet.bscscan.com/tx/0x9d677fc4b8ef39012c49804e44a5925a0dd8def6186688427487aeacbaed39b9)
* payer3PaysInvoice: [`0x6c46e0438b518ef8f32abf54c174395c9831765a8872988311bab201b8cebb24`](https://testnet.bscscan.com/tx/0x6c46e0438b518ef8f32abf54c174395c9831765a8872988311bab201b8cebb24)
* previewLimit: [`0x0bf9a883f432702e86eb083320479cc924b3d2f4f754f3a660f9c947af07700a`](https://testnet.bscscan.com/tx/0x0bf9a883f432702e86eb083320479cc924b3d2f4f754f3a660f9c947af07700a)
* requestDrawTooBig: [`0xf6785221228f2028fcf546a86995beaff0c6c1d5deb43e410f61c554923b3174`](https://testnet.bscscan.com/tx/0xf6785221228f2028fcf546a86995beaff0c6c1d5deb43e410f61c554923b3174)
* requestClose: [`0x00efe4f83c582e02568453ae274aff58acad1c469d16317b01ab309d84bafa56`](https://testnet.bscscan.com/tx/0x00efe4f83c582e02568453ae274aff58acad1c469d16317b01ab309d84bafa56)
* closeZeroAdvance(by payer2: anyone can): [`0xf9d4ce171d7328a44c22adbf504f00f8ec655fa5a6f62a274e96cfa5ea13f7fd`](https://testnet.bscscan.com/tx/0xf9d4ce171d7328a44c22adbf504f00f8ec655fa5a6f62a274e96cfa5ea13f7fd)
* requestDraw: [`0x797f9c028fcf862cc380cb8b79d17c03c1b1e360c961ff53d28c6a9ed6103c6e`](https://testnet.bscscan.com/tx/0x797f9c028fcf862cc380cb8b79d17c03c1b1e360c961ff53d28c6a9ed6103c6e)
* createInvoice(payer1,40): [`0x02ec6027edee2a61eda4a494fd989ed454b4deeb20813b0fdc76b84d275d36c0`](https://testnet.bscscan.com/tx/0x02ec6027edee2a61eda4a494fd989ed454b4deeb20813b0fdc76b84d275d36c0)
* payer1PaysInvoice4WithAdvance: [`0x7e8f235c831d9df6be4102dd9e53b5703696b6df415928f5c860e711b5ec2691`](https://testnet.bscscan.com/tx/0x7e8f235c831d9df6be4102dd9e53b5703696b6df415928f5c860e711b5ec2691)
* checkpoint(by payer3: anyone can): [`0x392b85f125178211a9bf4201dd8f74989bdb01b5e05f3180f0897a4b36e374db`](https://testnet.bscscan.com/tx/0x392b85f125178211a9bf4201dd8f74989bdb01b5e05f3180f0897a4b36e374db)
* finalizeCheckpoint(by payer2: anyone can): [`0xb312b45b53ba94403f3264a0d38460b35f0f61eae98393ff510017f3d098f65f`](https://testnet.bscscan.com/tx/0xb312b45b53ba94403f3264a0d38460b35f0f61eae98393ff510017f3d098f65f)
* settle(by payer1: anyone can): [`0x8a2978dfdd88718e260c405f16d4006088fdb581f268819abb485e45a9e4b77c`](https://testnet.bscscan.com/tx/0x8a2978dfdd88718e260c405f16d4006088fdb581f268819abb485e45a9e4b77c)
* withdrawUnused: [`0xd1e384521af8540e44a98afae7038c2c94e30e979c21a9f1f7ad4e1079456bf2`](https://testnet.bscscan.com/tx/0xd1e384521af8540e44a98afae7038c2c94e30e979c21a9f1f7ad4e1079456bf2)
<!-- run:end -->

## The web app (`app/`)

Next.js (App Router, TypeScript), wagmi + viem with an injected wallet connector, `@zama-fhe/react-sdk` / `@zama-fhe/sdk` for encryption, user decryption and public decryption. No backend, no database, no analytics. Pages: `/` (live split view), `/pay/[merchantId]/[invoiceId]` (checkout), `/merchant` (till), `/merchant/books`, `/merchant/advance`, `/merchant/access` (time-boxed auditor access), `/proofs` (ProofDesk inbox), `/verify` and `/verify/[proofId]` (ask and receipt), `/audit` (read shared books), `/lender`, `/trust`.

* Every encrypted value is rendered through one component: everybody sees the real handle as a redacted strip, and only a wallet that the contracts have allowed can unlock it. The unlock happens in that browser; the number prints out of the strip.
* Events are read with `eth_getLogs` from public RPCs and cached in `localStorage`; a snapshot (`app/src/lib/events-seed.json`, public logs only) means a fresh browser only scans the blocks after it. Refresh it with `node scripts/export-events-seed.mjs` before deploying.
* The app never sees a key: reads use public key-less RPC endpoints, writes are signed by the user's wallet with fees pinned to 1 gwei, and decrypted values live in memory only (permits are kept in memory, so closing the tab forgets them).
* The ABIs and addresses in `app/src/lib` are generated from the build output and `deployments/bscTestnet.json` by `node scripts/export-abis.mjs`.

Deploy on Vercel: import the repository and set **Root Directory** to `app`. The framework preset (Next.js) and the build command come from `app/vercel.json`; no environment variables are needed.

## Develop

### Before every deploy (runbook)

1. `forge test` and `npm run phase1` against the live deployment, then `node scripts/export-abis.mjs` (refreshes the ABIs and addresses in `app/src/lib`).
2. **Re-run `node scripts/export-events-seed.mjs`** so the baked-in event snapshot (`app/src/lib/events-seed.json`, public logs only) is current. Without it a fresh browser has to scan more blocks on first load.
3. `cd app && npx tsc --noEmit && npm run build`, then commit and push. Vercel builds from root directory `app`.
4. `npm run readme` to refresh the generated sections of this file.


```powershell
npm install
forge build
forge test                 # unit, ACL, access-control, fuzz and HCU tests on the cleartext FHEVM stack
forge test --match-contract TillHCUTest -vv     # prints the HCU table
npm run deploy             # deploys, wires, writes deployments/bscTestnet.json (1 gwei)
bash scripts/verify.sh     # Sourcify + BscScan
npm run phase1             # live smoke test (real transactions through the Zama relayer)
npx tsx --env-file=.env scripts/deploy-proofdesk.ts   # ProofDesk, next to the existing contracts
npx tsx --env-file=.env scripts/phase3.ts proofs      # also: fund, terms, till, delegation, delegation-after, approve-proof <id>
cd mcp && npm install && npm run build && node scripts/demo.mjs all   # the MCP server and its live demo
node scripts/export-abis.mjs   # refresh app/src/lib/abi.ts and deployments.ts after a redeploy
npm run readme             # regenerate the ACL, HCU, address and live-run sections of this file
cd app && npm install && npm run dev     # the web app
```

`.env` (git-ignored; see `.env.example`) needs `PRIVATE_KEY`, `BSC_TESTNET_RPC` and, for BscScan, `ETHERSCAN_API_KEY`. Everything runs on testnet and spends only tBNB. Fees are pinned to 1 gwei in `foundry.toml` and in the scripts, because some public BSC testnet RPCs report a 1 wei estimate that validators never include.

### Stack

Solidity 0.8.24 (cancun), `@fhevm/solidity` 0.14.9 with `ZamaBscConfig`, `@openzeppelin/confidential-contracts` 0.5.3 (ERC-7984), `@zama-fhe/sdk` 3.9.2 against the relayer at `https://relayer.testnet.zama.org`, Foundry with `@fhevm/forge` for tests. Unit tests run against the real OpenZeppelin ERC-7984 implementation; the live run uses the real cUSDCMock, relayer, coprocessor and KMS.
