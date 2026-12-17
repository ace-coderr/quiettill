# QuietTill

Confidential merchant credit on the Zama FHEVM, live on **BNB Smart Chain testnet (chain id 97)**.

A merchant takes payments from customers in a confidential ERC-7984 token (cUSDCMock). Every amount stays encrypted on chain: invoices, payments, revenue, credit limit, debt. A lender advances money against the merchant's *encrypted* trailing revenue and is repaid automatically out of a share of every payment. The only things that become public are the lender's terms and, once per checkpoint, two yes/no flags (behind / fully repaid).

Status: Phase 0 (FHE stack proven on BSC testnet), Phase 1 (core contracts, tests, live deployment, live smoke test) and Phase 2 (contract fixes and the full web app in `app/`) are done. The app, the contracts and the live smoke run below all point at the same deployment.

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
| Data item | Merchant | Payer | Lender | Anyone running a checkpoint | Public |
|---|---|---|---|---|---|
| Invoice amount | yes | designated payer only | no | no | no |
| Invoice paid flag | yes | designated payer only | no | no | no |
| Payment amount (token transfer) | payout address | sender | no | no | no |
| Gross revenue per day | yes | no | no | no | no |
| Credit revenue per day | yes | no | no | no | no |
| Per-payer counted amount | nobody | nobody | nobody | nobody | nobody |
| Distinct payers per day / window | yes | yes | yes | yes | **public** |
| Lender terms | yes | yes | yes | yes | **public** |
| Credit limit of a draw (and the preview) | yes | no | no | no | no |
| Approved (advance paid out) | yes | no | yes | no | no |
| Debt | yes | no | no | no | no |
| Repaid by one payment (holdback) | yes | no | no | no | no |
| Repaid since last checkpoint | yes | no | no | no | no |
| Behind and repaid flags of a checkpoint | yes | yes | yes | yes | **public** |
| Debt is zero (closing an advance early) | yes | yes | yes | yes | **public** |
| Advance status | yes | yes | yes | yes | **public** |
| Lender deposited total and free liquidity | no | no | yes | no | no |
| Merchant escrow per settlement period | yes | no | no | no | no |
| Pooled escrow of a period | nobody | nobody | nobody | nobody | nobody |
| Settled amount paid to the lender | no | no | yes | no | no |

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
* **Gas usage** of a transaction hints at which branch ran only weakly, because every branch executes the same homomorphic operations (everything runs through `select`).

## Known limitations of the MVP

* Single lender, immutable at deploy.
* An underpayment that is refunded still counts the payer once in the plaintext distinct-payer gate (the contract cannot see whether the payment was good). The per-payer cap bounds the damage: each fake payer adds at most `PER_PAYER_CAP` to credit revenue per period, but the cost of washing is only gas, so the gate is a speed bump, not a wall. A lender should price that in.
* A draw above the limit yields 0 without reverting, which opens a zero-debt advance. The merchant can close it at once with `requestClose` and `closeZeroAdvance`; until then it cannot draw again.
* An open invoice (no designated payer) cannot be read by the customer on chain; the amount travels in the pay link. The contract still enforces it: an underpayment or a second payment is refunded.
* `TillBooks` keeps a plain 64-bit sum of gross revenue; it would wrap only after 2^64 base units in one period and is never used for credit decisions.
* Checkpoint finalization and early close depend on the Zama relayer / KMS for the public decryption.
* Money sent to the router, escrow or credit contract with a plain `confidentialTransfer` (no hook) is not accounted for and cannot be recovered (and is not lendable: free liquidity counts deposits made through the hook only).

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
| TillProbe | [`0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129`](https://testnet.bscscan.com/address/0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129) | [exact match](https://sourcify.dev/#/lookup/0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129) | [verified](https://testnet.bscscan.com/address/0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129#code) |

Token used: cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`. Admin and lender (testnet): `0x5962E4b3aa21ca88FA09f884A25Cc4c97b0e131C`. Parameters: PERIOD 86400s (1 day), per-payer cap 100 cUSDC, settlement window 300s.

`TillRegistry` is reused from the first deployment, so merchants registered earlier survive. 2 earlier set(s) of Books, Credit, Escrow and Router are archived under `previous` in `deployments/bscTestnet.json`; they are still live and verified, and the app does not use them.
<!-- deployed:end -->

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

Next.js (App Router, TypeScript), wagmi + viem with an injected wallet connector, `@zama-fhe/react-sdk` / `@zama-fhe/sdk` for encryption, user decryption and public decryption. No backend, no database, no analytics. Pages: `/` (live split view), `/pay/[merchantId]/[invoiceId]` (checkout), `/merchant` (till), `/merchant/books`, `/merchant/advance`, `/lender`, `/trust`.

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
node scripts/export-abis.mjs   # refresh app/src/lib/abi.ts and deployments.ts after a redeploy
npm run readme             # regenerate the ACL, HCU, address and live-run sections of this file
cd app && npm install && npm run dev     # the web app
```

`.env` (git-ignored; see `.env.example`) needs `PRIVATE_KEY`, `BSC_TESTNET_RPC` and, for BscScan, `ETHERSCAN_API_KEY`. Everything runs on testnet and spends only tBNB. Fees are pinned to 1 gwei in `foundry.toml` and in the scripts, because some public BSC testnet RPCs report a 1 wei estimate that validators never include.

### Stack

Solidity 0.8.24 (cancun), `@fhevm/solidity` 0.14.9 with `ZamaBscConfig`, `@openzeppelin/confidential-contracts` 0.5.3 (ERC-7984), `@zama-fhe/sdk` 3.9.2 against the relayer at `https://relayer.testnet.zama.org`, Foundry with `@fhevm/forge` for tests. Unit tests run against the real OpenZeppelin ERC-7984 implementation; the live run uses the real cUSDCMock, relayer, coprocessor and KMS.
