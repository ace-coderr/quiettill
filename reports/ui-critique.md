# Blockprint redesign: before and after

Screenshots: `reports/ui-before/` (the live site before this phase) and `reports/ui-after/` (local production build of this commit, reduced motion so every reveal is visible). Each page has a 1440px and a 375px shot. Glyph test sheet: `reports/blockfont-test-sheet.png`.

The redesign is visual only. No contract, flow or data change. Every number on every page is still read from the chain.

## System-wide

| Before | After |
| --- | --- |
| White cards with rounded corners and soft shadows, one accent colour, sentence-case headings. | Black, paper white and vermilion `#ff4a1c`, with cyan `#22d3ee` only for "decrypted / yours". Chamfered panels and buttons (one cut corner), square tabs, hairlines, no shadows. |
| Plain system-style headings. | Original block glyph set (A–Z, 0–9, symbols), heavy, one large 45° cut per glyph, used for the wordmark and every page title. Real text stays in the page for screen readers. |
| Encrypted values were grey pills. | Every locked value is an empty dashed block with corner ticks and its short handle. When the entitled wallet decrypts, a solid cyan block slams in with sparks and the number appears. Others keep the dashed block. |
| Spinners and bare "Loading…". | Clerk, the till-robot mascot: loading, empty, error, 404 and success states. |
| Headings appeared at once. | Block-wipe reveals, giant headings assemble block by block, dashed outlines draw on enter, cards slide up with a stagger. Transform and opacity only, 400 ms or less, full reduced-motion support. |
| Header with a flat link row. | Black bar, block Q mark and wordmark, role dropdowns (Merchant, Customer, Lender, Verifier, Auditor), Tour, Docs, Quiet Route chip, vermilion CTA. At 375px a full-screen block menu slams in. |
| Small footer. | Giant block wordmark, links grouped by role, the live contract addresses, "Live on BNB Smart Chain testnet". |

## Per page

| Page | Before | After |
| --- | --- | --- |
| Home | Text hero and feature cards. | 3D hero: QUIET / TILL assembles from dashed blueprint outlines, Clerk flies in and scans each letter, solid blocks slam in with spark and receipt confetti. Mobile and reduced motion get the static settled poster (no WebGL). Then white "GET PAID. STAY QUIET." with four live stat tiles from chain events, black "HOW IT WORKS", a scroll-driven slanted-bar band, vermilion "WHO SEES WHAT", FAQ accordion, closing "OPEN YOUR TILL." |
| Pay | Plain invoice card. | Page header, chamfered invoice panel, dashed handle blocks, happy Clerk beside the paid stamp. |
| Till | Form and list cards. | Block header, chamfered panels, block status badges. |
| Books | Row list with grey locks. | Dashed encrypted blocks per day, one signature slams them all in as cyan figures. |
| Advance | Cards and a table. | Chunky hairline tables, ON SCHEDULE / BEHIND / REPAID / DEFAULT badges, dashed-to-solid figures. |
| Access | Grant list. | Chamfered grant panels with the same encrypted-block motif. |
| Lender | Console table. | Chunky table, block status badges, locked terms as dashed blocks. |
| Proofs | Form and result cards. | Block header, dashed result blocks that resolve when decided. |
| Verify, receipt | Plain page. | Header with the proof number in block glyphs, receipt as a chamfered panel that reveals. |
| Audit | Table. | Auditor view with dashed blocks that solidify for entitled wallets. |
| Tour, Try | Step cards. | Same system, real handles shown as dashed blocks. |
| Docs, Trust | Long prose. | Black header with block title, wipe-in section headings, chamfered callouts, same lines of explanation. |
| 404 | Default page. | Sad Clerk and a way home. |

## Performance (Lighthouse, mobile, Lighthouse 13.9)

| | Performance | LCP | TBT | CLS |
| --- | --- | --- | --- | --- |
| Live site before | 64 | 2.1 s | 6,320 ms | 0.033 |
| Live site after (`reports/lh/after.json`) | 78 | 1.8 s | 850 ms | 0.001 |
| Local production build, same code | 84 | 0.9 s | 650 ms | 0 |

The before score was low because of app scripts, not looks: the encryption engine and its 7 MB of key files loaded on every page. The engine now loads only on pages that encrypt or decrypt (pay, merchant, lender, proofs, verify, try). The 3D hero loads after first paint, desktop only. The live run is 2 points under the brief's 80 mark; local runs of the same build score 80 to 85, so the gap is network and run-to-run noise plus the remaining style/layout work on a throttled phone.

## Live pass on https://quiettill.vercel.app

Done with throwaway test wallets, signing in a real browser. Gas used about 0.0027 tBNB for the invoice flow plus four approvals for the access grant, far under the 0.02 cap. Screenshots in `reports/live-pass/`.

- Books: the merchant's signature unlocked till 5's books (12-17: 160, 3 payers) and the cyan total slammed in.
- Quiet Route ON, create and pay: the merchant created invoice 20 on till 1 (tx `0x81cd675edd3093a53f3772fadd29a2355195d358636e0217b03fc639eff8a48f`), the payer minted test dollars, locked them and paid 1 cUSDC; the page showed PAID. Wallet transactions: mint `0x4f56b6c0e7a1b3e4a25beca6cc0cf6f757d4d3008a65912782192746eede8e64`, approval `0xa8499d856ea2a182bd4c4fbc6b40b17c49394129d2f67eb546c944722efa6dbb`, lock `0x06933b3f6af9363983b9f76e804b63d3b631af0baec1cda13bb12a1d08ab76a3`, pay `0x590707b01f9d552d8350db3f176dc37cbc7fcf81efdd9ffb66c57512ec380298`. The mixnet connected in 54 s.
- Access and audit: the merchant gave the auditor 1 day of read access (4 approvals), the auditor's page listed all five tills and unlocked the daily books.
- Proofs: the verifier unlocked the answer to proof 1 (APPROVED).
- Read-only pages loaded for lender, advance, access, proofs, verify, tour and try.
- Tills 5, 2 and 4 were left in their states; till 5's progress check was not run.
