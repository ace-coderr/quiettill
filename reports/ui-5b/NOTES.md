# Phase 5b: readable text, new navbar, Clerk sheet

Before and after: `before-*` are the Phase 5 build, `after-*` are this build (home and docs, 1440px and 375px). `menu-375.png` is the phone menu, `navbar-dropdown-scrolled-1440.png` is the bar after scrolling with a panel open. The robot sheet is `reports/clerk-sheet.png`.

Text rules now in force
- Block glyphs only on display headings (48px minimum on desktop, 36px on phones; long words wrap instead of shrinking) and on the wordmark in the footer. The bar, buttons, labels, badges, tables and numbers use the grotesk or the monospace.
- Body 17px at line-height 1.5, paragraphs and list items capped at 70 characters. Nothing on the site is under 14px.
- Labels and badges: grotesk, uppercase, letter-spaced. Figures and handles: monospace.
- Glyph slits opened from 0.8 to 1.3 units and letter spacing widened.

Contrast (WCAG AA), `scripts/ui-contrast.mjs`
- 16 pages at 1440px and 375px, plus the connected-wallet states of merchant, auditor, verifier and payer pages.
- 3,840 text runs checked on the signed-out pass, 0 failures (large text needs 3:1, the rest 4.5:1). Connected passes: 2,541 more runs, 0 failures. No text under 14px.
- Lowest measured ratio 5.05:1 (bar links, measured against the worst case of a translucent bar over white).
