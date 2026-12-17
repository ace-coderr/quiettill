# QuietTill

Confidential merchant credit on the Zama FHEVM, live on **BNB Smart Chain testnet (chain id 97)**.

A merchant takes payments from customers in a confidential ERC-7984 token (cUSDCMock). Every amount stays encrypted on chain: invoices, payments, revenue, credit limit, debt. A lender advances money against the merchant's *encrypted* trailing revenue and is repaid automatically out of a share of every payment. The only things that become public are the lender's terms and, once per checkpoint, two yes/no flags (behind / fully repaid).

Status: Phase 0 (FHE stack proven on BSC testnet) and Phase 1 (core contracts, tests, live deployment, live smoke test) are done. No UI yet.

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
2. **Invoice.** The merchant creates an invoice for a designated payer with an *encrypted* amount (`externalEuint64` plus input proof). Only the merchant and that payer can decrypt it.
3. **Pay.** The payer calls `cUSDCMock.confidentialTransferAndCall(router, amount, abi.encode(merchantId, invoiceId))`. The router computes, on ciphertexts, `ok = amount >= invoiceAmount && !alreadyPaid`. Every state change goes through `select(ok, x, 0)`, and `ok` is returned to the token: an underpayment or a second payment is refunded in full by the token itself.
4. **Book.** The gross amount is added to the merchant's encrypted bucket for the current period. A *wash guard* limits how much one payer can add to **credit revenue** per period: `credited = min(amount, PER_PAYER_CAP - counted)`.
5. **Draw.** The lender deposits liquidity and posts public terms. The merchant requests an encrypted draw. If the plaintext distinct-payer count over the window is high enough and there is no active advance, the contract computes `limit = min(trailingCreditRevenue * rateBps / 10000, cap)` and `approved = draw <= limit ? draw : 0`. A draw above the limit yields 0, it does not revert, so draws cannot be used to probe the limit. `debt = approved * factorBps / 10000`.
6. **Repay.** While an advance is active, every payment is split: `holdback = min(amount * holdbackBps / 10000, debt)`, `net = amount - holdback`. Net goes to the payout address, the holdback goes to `TillEscrow` and `debt -= holdback`.
7. **Checkpoint.** After every checkpoint length anyone may call `checkpoint(merchantId)`. It computes `behind = repaidThisCheckpoint < minRepayment` and `repaid = debt == 0`, marks only those two booleans publicly decryptable and emits their handles. Anyone fetches the public decryption from the relayer and calls `finalizeCheckpoint`, which verifies the KMS signatures with `FHE.checkSignatures` and stores the public status: `OnSchedule`, `Behind`, `Repaid` or `Default` (two `Behind` in a row, or debt left at the end of the term).
8. **Settle.** Once per settlement window anyone calls `TillEscrow.settle()`: the pooled holdbacks of the closing epoch move to the lender in one transfer, and the lender can decrypt that settled amount only.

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

Who can decrypt what. "—" means nobody (the value only exists as a ciphertext the contract itself computes with).

| Data item | Merchant | Payer | Lender | Verifier (anyone who runs a checkpoint) | Auditor | Public |
|---|---|---|---|---|---|---|
| Invoice amount | yes | designated payer only | no | no | delegated later | no |
| Invoice paid flag | yes | designated payer only | no | no | delegated later | no |
| Payment amount (token transfer) | payout address | sender | no | no | delegated later | no |
| Gross revenue per period | yes | no | no | no | delegated later | no |
| Credit revenue per period | yes | no | no | no | delegated later | no |
| Per-payer counted amount | — | — | — | — | — | — |
| Distinct payers per period / window | yes | yes | yes | yes | yes | **yes (plaintext)** |
| Lender terms | yes | yes | yes | yes | yes | **yes (plaintext)** |
| Credit limit of a draw | yes | no | no | no | delegated later | no |
| Approved (advance paid out) | yes | no | yes | no | delegated later | no |
| Debt | yes | no | **no** | no | delegated later | no |
| Repaid since last checkpoint | yes | no | no | no | delegated later | no |
| `behind` and `repaid` flags of a checkpoint | yes | yes | yes | yes | yes | **yes (public decryption)** |
| Advance status (`OnSchedule`/`Behind`/`Repaid`/`Default`) | yes | yes | yes | yes | yes | **yes (plaintext)** |
| Lender deposited total | no | no | yes | no | no | no |
| Merchant escrow per epoch | yes | no | **no** | no | delegated later | no |
| Pooled escrow of an epoch | — | — | — | — | — | — |
| Settled amount paid to lender | no | no | yes | no | no | no |

Notes:

* The token itself grants the *receiving address* and the *sending address* access to every transfer amount it computes. That is why the payout address can read the advance amount and the lender can read the settlement transfer.
* Deterministic handles: identical operations on identical operand handles produce the same handle, hence the same ACL entry. This only ever shares equal values (for example the pool and a merchant's escrow are the same handle while that merchant is the pool's only contributor) and the test suite pins down the multi-merchant case.
* The token holds the handles of its own transfers (it computed them); nothing else outside the table has persistent access to any stored handle.
* "Delegated later": auditor access (ACL delegation to a third party) is not part of Phase 1.

## HCU (homomorphic complexity units)

Measured by the Zama Foundry test stack on the full transactions (token transfer plus hook). The live BSC testnet limits, read from the HCU limit contract, are **20,000,000 per transaction and 5,000,000 of sequential depth per transaction**.

| Transaction | Tx HCU | Depth HCU | Over 5M tx? |
|---|---:|---:|:---:|
| `TillRegistry.register` | 0 | 0 | |
| `TillCredit.postTerms` | 0 | 0 | |
| `TillCredit.finalizeCheckpoint` (signature check only) | 0 | 0 | |
| `TillRouter.createInvoice` | 32 | 32 | |
| Lender deposit (token + `TillCredit` hook) | 1,551,192 | 738,000 | |
| Pay invoice, no advance (token + router hook) | 3,153,418 | 1,025,000 | |
| Pay invoice, underpayment refunded | 3,153,290 | 1,025,000 | |
| `TillCredit.checkpoint` | 201,032 | 118,000 | |
| `TillEscrow.settle` | 586,032 | 369,000 | |
| `TillCredit.requestDraw` (7 revenue buckets, worst case) | 5,955,128 | 4,737,000 | **flag** |
| Pay invoice, active advance (holdback path) | 6,744,450 | 3,422,000 | **flag** |

Two transactions are above 5M total HCU; both are well under the 20M transaction cap and under the 5M depth cap. `mulDiv` on an `euint64` costs 1,921,000 HCU, which is why those two paths are the heavy ones (the draw uses it twice, the holdback path once). It was kept over `mul` + `div` (365k + 715k) because it widens internally: the product cannot overflow, which is what keeps the holdback and debt math exact for any 64-bit amount.

Depth work done to stay under the cap: the trailing revenue is a tree sum (depth log2 n, not n), the debt is computed next to the advance transfer instead of after it, and the trailing window is limited to 8 periods. Per-operation costs, for reference (`test/TillOpCost.t.sol`): add / sub 162k, `min(x, y)` 219k, `min(x, scalar)` 150k, `le` / `ge` ~150k, `eq(x, scalar)` 83k, `select` 55k, `mul(x, scalar)` 365k, `div(x, scalar)` 715k, `mulDiv` 1,921k.

## What still leaks

Confidential does not mean invisible. With this design an observer, the lender, or a block explorer can still see:

* **Addresses**: who registered as a merchant, each payout address, who paid whom (the `PaymentReceived` and `Booked` events carry merchant, invoice and payer; the token emits `ConfidentialTransfer(from, to, handle)`).
* **Timestamps and counts**: when every payment, draw, checkpoint and settlement happened, and how many payments each merchant receives, per payer and per period (the distinct-payer counts are plaintext).
* **That an advance is active**: the status is public, and a payment during an active advance causes an extra token transfer to the escrow, which shows on chain. A refunded underpayment shows as a transfer followed by a transfer back.
* **One bit per checkpoint** (behind / not behind, repaid / not repaid), by design.
* **The lender learns approximate revenue over the loan term.** The lender can read each settled amount, which is `holdbackBps` of the gross revenue collected during that settlement window (summed over all merchants with an advance, so with a single borrower it is exact up to rounding). Together with the public checkpoint flags this gives the lender a good estimate of the merchant's average revenue while the advance is open. It cannot read debt, limit, per-merchant escrow, invoices or revenue buckets.
* **Gas usage** of a transaction hints at which branch ran only weakly, because every branch executes the same homomorphic operations (everything runs through `select`).

## Known limitations of the MVP

* Single lender, immutable at deploy. A lender cannot withdraw unused liquidity from `TillCredit` yet.
* An underpayment that is refunded still counts the payer once in the plaintext distinct-payer gate (the contract cannot see whether the payment was good). The per-payer cap bounds the damage: each fake payer adds at most `PER_PAYER_CAP` to credit revenue per period, but the cost of washing is only gas, so the gate is a speed bump, not a wall. A lender should price that in.
* A draw above the limit yields 0 without reverting, which opens a zero-debt advance that closes (as `Repaid`) at the next checkpoint. Until then the merchant cannot draw again.
* `TillBooks` keeps a plain 64-bit sum of gross revenue; it would wrap only after 2^64 base units in one period and is never used for credit decisions.
* Checkpoint finalization depends on the Zama relayer / KMS for the public decryption.
* Money sent to the router, escrow or credit contract with a plain `confidentialTransfer` (no hook) is not accounted for and cannot be recovered.

## Deployed addresses (BNB Smart Chain testnet, chain id 97)

See `deployments/bscTestnet.json` for the machine-readable record (addresses, deploy and wiring transactions, parameters). Phase 0 record: `deployments/phase0-run.json`; Phase 1 live run: `deployments/phase1-run.json`.

| Contract | Address | Sourcify | BscScan |
|---|---|---|---|
| TillRouter | [`0x9E0920d290f76778F88dac405d30113F5517FBF4`](https://testnet.bscscan.com/address/0x9E0920d290f76778F88dac405d30113F5517FBF4) | [exact match](https://sourcify.dev/#/lookup/0x9E0920d290f76778F88dac405d30113F5517FBF4) | [submitted (job pending in BscScan queue)](https://testnet.bscscan.com/address/0x9E0920d290f76778F88dac405d30113F5517FBF4#code) |
| TillCredit | [`0x903f28875BA79DC9DA352878D1d58EABa9541710`](https://testnet.bscscan.com/address/0x903f28875BA79DC9DA352878D1d58EABa9541710) | [exact match](https://sourcify.dev/#/lookup/0x903f28875BA79DC9DA352878D1d58EABa9541710) | [submitted (job pending in BscScan queue)](https://testnet.bscscan.com/address/0x903f28875BA79DC9DA352878D1d58EABa9541710#code) |
| TillBooks | [`0x1271141C10145da96089E85ffbdBe3aaAdccbd57`](https://testnet.bscscan.com/address/0x1271141C10145da96089E85ffbdBe3aaAdccbd57) | [exact match](https://sourcify.dev/#/lookup/0x1271141C10145da96089E85ffbdBe3aaAdccbd57) | [submitted (job pending in BscScan queue)](https://testnet.bscscan.com/address/0x1271141C10145da96089E85ffbdBe3aaAdccbd57#code) |
| TillEscrow | [`0x6a7EF2Fc05051a128C1ABa0cC071A87803F2873E`](https://testnet.bscscan.com/address/0x6a7EF2Fc05051a128C1ABa0cC071A87803F2873E) | [exact match](https://sourcify.dev/#/lookup/0x6a7EF2Fc05051a128C1ABa0cC071A87803F2873E) | [submitted (job pending in BscScan queue)](https://testnet.bscscan.com/address/0x6a7EF2Fc05051a128C1ABa0cC071A87803F2873E#code) |
| TillRegistry | [`0x6767eD069Dd130A8E200a54D8426DD54630676F9`](https://testnet.bscscan.com/address/0x6767eD069Dd130A8E200a54D8426DD54630676F9) | [exact match](https://sourcify.dev/#/lookup/0x6767eD069Dd130A8E200a54D8426DD54630676F9) | [submitted (job pending in BscScan queue)](https://testnet.bscscan.com/address/0x6767eD069Dd130A8E200a54D8426DD54630676F9#code) |
| TillProbe | [`0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129`](https://testnet.bscscan.com/address/0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129) | [exact match](https://sourcify.dev/#/lookup/0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129) | [verified](https://testnet.bscscan.com/address/0x86EDe3aeaA169c1C35220CDE7E97F523E4d12129#code) |

Token used: cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`. Admin and lender (testnet): `0x5962E4b3aa21ca88FA09f884A25Cc4c97b0e131C`. Parameters: PERIOD 86400s (1 day), per-payer cap 100 cUSDC, settlement window 300s.

BscScan verification job ids (BscScan's queue is slow; Sourcify finished at once):

* TillRegistry: `gkjpzmjdq2p9ezsaatiu74dsthpfcgkqluuffteacvrezyhquv`
* TillBooks: `dbyzfditwhxer8gzplfcvhezsbcysw1ybhdarcngxlxwdx5jxz`
* TillCredit: `awbhawxrg52jtshztjwx9bxyf9jhwuxu2su5nu7hdsxjfnjvf5`
* TillEscrow: `wmesrqycdscfwlzyi1yckzcniifdjrqecsrafaav6bhgwywkb8`
* TillRouter: `6ixujwjr89jltlcx4dmpi8r37agwjllv2clxh9ywsqtsljhx4x`

### Live smoke test (scripts/phase1.ts), result: GREEN

Real transactions through the live Zama relayer, coprocessor and KMS. Merchant id 1, three payer wallets, 0.04 tBNB sent to the throwaway wallets, 0.0017 tBNB of gas in total.

| Step | Result (decrypted by the party that is entitled to see it) |
|---|---|
| Underpayment (10 of 30) | payer balance unchanged at 50, invoice still unpaid |
| Three invoices paid (20, 30, 130) | payout address holds 180 cUSDC |
| Merchant books | gross 180, credit revenue 150 (payer 3 capped at 100), 3 distinct payers |
| Draw of 60 | limit 75, approved 60, debt 66; the lender also reads approved = 60 |
| 4th invoice (40) with the advance active | merchant receives 32, holdback 8 into escrow, debt 66 -> 58 |
| Checkpoint 120 s later | public flags behind=false, repaid=false, status OnSchedule |
| Settlement | lender decrypts 8 cUSDC |
| Negative ACL | the lender is refused when decrypting the merchant's debt, limit and gross revenue |

Transactions:

* register: [`0x8f670ecc27965f424eb24c6fb48008e31520bfb5bd600926e05a2ea5473e2e7a`](https://testnet.bscscan.com/tx/0x8f670ecc27965f424eb24c6fb48008e31520bfb5bd600926e05a2ea5473e2e7a)
* lenderMintUSDC: [`0x65c7e5857db0212913c783243a8ce8ef38211b7a68ee2c4dd2bc35550412ca35`](https://testnet.bscscan.com/tx/0x65c7e5857db0212913c783243a8ce8ef38211b7a68ee2c4dd2bc35550412ca35)
* lenderShield: [`0x11c3681d8de9b081593b916a2289e698915e0847b75aa2411f4d700ea918f170`](https://testnet.bscscan.com/tx/0x11c3681d8de9b081593b916a2289e698915e0847b75aa2411f4d700ea918f170)
* lenderDeposit: [`0xd27adbf7f2c4722eae656726aa28cfd89392cfb5bc62f0bff12285a5e8fbab84`](https://testnet.bscscan.com/tx/0xd27adbf7f2c4722eae656726aa28cfd89392cfb5bc62f0bff12285a5e8fbab84)
* postTerms: [`0xd7b10b4ff9ae416b32d3410bfaec652158a0b0c242510c043cb46af3b6aba08d`](https://testnet.bscscan.com/tx/0xd7b10b4ff9ae416b32d3410bfaec652158a0b0c242510c043cb46af3b6aba08d)
* payer1MintUSDC: [`0x2b41f63963023532f39dabc0e88166cb5f106d77f890d033f541890e52d12b30`](https://testnet.bscscan.com/tx/0x2b41f63963023532f39dabc0e88166cb5f106d77f890d033f541890e52d12b30)
* payer1Shield: [`0x8e788565be20dcb572b159686f278bcb47374083d0679f5b0b489b162601554e`](https://testnet.bscscan.com/tx/0x8e788565be20dcb572b159686f278bcb47374083d0679f5b0b489b162601554e)
* payer2MintUSDC: [`0x62307b551ddf7efe119b315807e13d448dc08f18141bc61cfb5ef0ca09f29dc7`](https://testnet.bscscan.com/tx/0x62307b551ddf7efe119b315807e13d448dc08f18141bc61cfb5ef0ca09f29dc7)
* payer2Shield: [`0xfb4e683db1d6f1037f5f82b0e937a2fc8b5294f318bbbe7f4cc36146f3560a34`](https://testnet.bscscan.com/tx/0xfb4e683db1d6f1037f5f82b0e937a2fc8b5294f318bbbe7f4cc36146f3560a34)
* payer3MintUSDC: [`0x18b1db373b535020e8c285570f51f480643075d66b109506f07d4dcb033daaf8`](https://testnet.bscscan.com/tx/0x18b1db373b535020e8c285570f51f480643075d66b109506f07d4dcb033daaf8)
* payer3Shield: [`0x33495499a4095f0717d6179198eb3925a351a0f140b4d45323eda3e84121e56c`](https://testnet.bscscan.com/tx/0x33495499a4095f0717d6179198eb3925a351a0f140b4d45323eda3e84121e56c)
* createInvoice(payer1,20): [`0xd4b1a8b07a6d3bf3edc54e00a0c492637cd88ef7a0ec936f7dce8bde34f783d5`](https://testnet.bscscan.com/tx/0xd4b1a8b07a6d3bf3edc54e00a0c492637cd88ef7a0ec936f7dce8bde34f783d5)
* createInvoice(payer2,30): [`0xde38f19b9003ffea9bc39ed48f3e91c2f28a90b841980fd82c33d9b1f9420044`](https://testnet.bscscan.com/tx/0xde38f19b9003ffea9bc39ed48f3e91c2f28a90b841980fd82c33d9b1f9420044)
* createInvoice(payer3,130): [`0xd6d030e53019a4999b07d5ea1fc5d50d964a4f8f2b23755ac90f7b4536974186`](https://testnet.bscscan.com/tx/0xd6d030e53019a4999b07d5ea1fc5d50d964a4f8f2b23755ac90f7b4536974186)
* payer2UnderpaysInvoice: [`0x2e1b617d6fca5b3c86d5ceaf1e666859565fb92e2df66de9bad5e11d0e6a97c6`](https://testnet.bscscan.com/tx/0x2e1b617d6fca5b3c86d5ceaf1e666859565fb92e2df66de9bad5e11d0e6a97c6)
* payer1PaysInvoice: [`0x23036be44a64aaf267556be72ed1d48e0cce62cf3ceaff0471cf2719d7d9d895`](https://testnet.bscscan.com/tx/0x23036be44a64aaf267556be72ed1d48e0cce62cf3ceaff0471cf2719d7d9d895)
* payer2PaysInvoice: [`0xc3e49d9e70627425cfd313e7bf96aa73e7673760e66c57369d7e674f195300bf`](https://testnet.bscscan.com/tx/0xc3e49d9e70627425cfd313e7bf96aa73e7673760e66c57369d7e674f195300bf)
* payer3PaysInvoice: [`0x604d9f3e9f5c6cca40ab4dd92132b4c4e5c039e4653db6cb00c95df2d36e00fe`](https://testnet.bscscan.com/tx/0x604d9f3e9f5c6cca40ab4dd92132b4c4e5c039e4653db6cb00c95df2d36e00fe)
* requestDraw: [`0xa90e8ab9be96eb5cb810e432fd6256e2a2e0daff993e91f61add150fc4102d7f`](https://testnet.bscscan.com/tx/0xa90e8ab9be96eb5cb810e432fd6256e2a2e0daff993e91f61add150fc4102d7f)
* createInvoice(payer1,40): [`0x9f52db199205a2893d94e30824a090662f929ffcc442df94ada1377cf1164601`](https://testnet.bscscan.com/tx/0x9f52db199205a2893d94e30824a090662f929ffcc442df94ada1377cf1164601)
* payer1PaysInvoice4WithAdvance: [`0xf9713bdb61079271bbddee2867f800429a7ae96c558726ab6b6378a72e979853`](https://testnet.bscscan.com/tx/0xf9713bdb61079271bbddee2867f800429a7ae96c558726ab6b6378a72e979853)
* checkpoint(by payer3: anyone can): [`0x20332aba5d5b1702e1abeb55855ee661fd9b458e2bd0626f416088a6415e7a12`](https://testnet.bscscan.com/tx/0x20332aba5d5b1702e1abeb55855ee661fd9b458e2bd0626f416088a6415e7a12)
* finalizeCheckpoint(by payer2: anyone can): [`0x2c252739cd4f6fb07e3fe329175c7610c3d1e38bc24ceeeef8e0066f1dd9957d`](https://testnet.bscscan.com/tx/0x2c252739cd4f6fb07e3fe329175c7610c3d1e38bc24ceeeef8e0066f1dd9957d)
* settle(by payer1: anyone can): [`0xfbb62340a5bb2d7faf4db84347362876fcd65121e5f148a30552bcd08dc07a5f`](https://testnet.bscscan.com/tx/0xfbb62340a5bb2d7faf4db84347362876fcd65121e5f148a30552bcd08dc07a5f)

## Develop

```powershell
npm install
forge build
forge test                 # unit, ACL, access-control, fuzz and HCU tests on the cleartext FHEVM stack
forge test --match-contract TillHCUTest -vv     # prints the HCU table
npm run deploy             # deploys, wires, writes deployments/bscTestnet.json (1 gwei)
bash scripts/verify.sh     # Sourcify + BscScan
npm run phase1             # live smoke test (real transactions through the Zama relayer)
```

`.env` (git-ignored; see `.env.example`) needs `PRIVATE_KEY`, `BSC_TESTNET_RPC` and, for BscScan, `ETHERSCAN_API_KEY`. Everything runs on testnet and spends only tBNB. Fees are pinned to 1 gwei in `foundry.toml` and in the scripts, because some public BSC testnet RPCs report a 1 wei estimate that validators never include.

### Stack

Solidity 0.8.24 (cancun), `@fhevm/solidity` 0.14.9 with `ZamaBscConfig`, `@openzeppelin/confidential-contracts` 0.5.3 (ERC-7984), `@zama-fhe/sdk` 3.9.2 against the relayer at `https://relayer.testnet.zama.org`, Foundry with `@fhevm/forge` for tests. Unit tests run against the real OpenZeppelin ERC-7984 implementation; the live run uses the real cUSDCMock, relayer, coprocessor and KMS.
