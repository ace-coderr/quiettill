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
| Local production build after | 84 | 0.9 s | 650 ms | 0 |

The before score was low because of app scripts, not looks: the encryption engine and its 7 MB of key files loaded on every page. The engine now loads only on pages that encrypt or decrypt (pay, merchant, lender, proofs, verify, try). The 3D hero loads after first paint, desktop only. The "after" row is a local build because the live site is currently behind a Vercel Security Checkpoint that blocks Lighthouse (HTTP 403).
