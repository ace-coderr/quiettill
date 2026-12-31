# Round lock amounts: live check, 31 December 2026

Both flows were driven through a production build of the app against BNB Smart Chain testnet. `run.json` has the hashes.

## Payment: invoice #2 on till #8, 48.50, from a wallet with nothing locked

| Step | Public amount | Transaction |
|---|---|---|
| Invoice created | none | `0x346f67f814e3d137d3022395351b2356914b2cf60430962498c8f9f066d78127` |
| Mint | 100 | `0xd0e0244aca3294d8b0ae4f62c250d435c62ae907315621b4dd0988eae22d18e2` |
| Approve | 100 | `0x212659abe1bc54d248e90d1a134dc7d86c8a2ec4418e4e11bd86a9d03da3b1ac` |
| Lock | 100 | `0x807d6859026ee88a206f480eb7c863121539d7048b4a5f674f40904e395272e1` |
| Pay | none | `0x9a33d2f35d196c1d1aba30e5b36ae030f69805d4c0eb8023ac200af68ba47eb4` |

48.50 does not appear in the calldata or logs of any of the five.

## Lender: 207 added while holding 206.50 locked, then withdrawn

Mint, approve and lock each show 100. The deposit and the withdrawal show no amount.

## What an outside watcher can still work out

* The payment is at most 100 plus whatever the wallet already had locked. For a wallet that had nothing locked, that is at most 100.
* The lock came seconds before the payment, so the two are easy to link.
* For a step above 100, the price is also above the step below (a lock of 500 means more than 100).
* Across several payments, a wallet that only pays cannot have sent more than it locked, and a new lock shows the balance did not cover the next price.
* Payments and lender deposits made before this change locked the exact amount. That includes the demo sales behind the tour.
* An open invoice can still be probed by paying it, as documented before.

All of these are on the privacy page and in the main README.
