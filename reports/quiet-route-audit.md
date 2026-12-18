# Quiet Route browser audit

Generated 2026-12-18T15:12:33.089Z against https://quiettill.vercel.app. Pages: /, /tour, /trust, /verify/1, /docs.

Verdict: **PASS**. With Quiet Route on, no request went from the browser to an RPC or relayer host (bsc-testnet-rpc.publicnode.com, bsc-prebsc-dataseed.bnbchain.org, data-seed-prebsc-2-s1.bnbchain.org, relayer.testnet.zama.org, ethereum-sepolia-rpc.publicnode.com). With it off, the same pages did, which shows the audit can see such requests.

## Quiet Route ON: every host the browser contacted

| Host | Type | Requests | Class |
|---|---|---:|---|
| quiettill.vercel.app | Script | 108 | the page's own files |
| quiettill.vercel.app | Fetch | 83 | the page's own files |
| validator.nymtech.net | Fetch | 31 | mixnet topology (the tunnel itself) |
| validator.nymtech.net | Other | 31 | mixnet topology (the tunnel itself) |
| quiettill.vercel.app | Font | 25 | the page's own files |
| nym-exit.hkg2.craftdome.app:9001 | WebSocket | 6 | websocket to a mixnet gateway (the tunnel itself) |
| quiettill.vercel.app | Document | 5 | the page's own files |
| quiettill.vercel.app | Stylesheet | 5 | the page's own files |
| blob: URLs (in the page's own memory) | Script | 5 | in-page data and blob URLs (local) |
| quiettill.vercel.app | Other | 1 | the page's own files |

## Quiet Route OFF: for comparison

| Host | Type | Requests | Class |
|---|---|---:|---|
| quiettill.vercel.app | Script | 83 | the page's own files |
| quiettill.vercel.app | Fetch | 63 | the page's own files |
| blob: URLs (in the page's own memory) | Script | 52 | in-page data and blob URLs (local) |
| ethereum-sepolia-rpc.publicnode.com | Fetch | 43 | direct (Quiet Route is off) |
| bsc-testnet-rpc.publicnode.com | Fetch | 39 | direct (Quiet Route is off) |
| quiettill.vercel.app | Font | 20 | the page's own files |
| quiettill.vercel.app | Other | 17 | the page's own files |
| relayer.testnet.zama.org | Fetch | 10 | direct (Quiet Route is off) |
| zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com | Fetch | 8 | public Zama key files (documented exception) |
| data: URLs (in the page's own memory) | Other | 8 | in-page data and blob URLs (local) |
| bsc-prebsc-dataseed.bnbchain.org | Fetch | 7 | direct (Quiet Route is off) |
| quiettill.vercel.app | Document | 5 | the page's own files |
| relayer.testnet.zama.org | Other | 5 | direct (Quiet Route is off) |
| quiettill.vercel.app | Stylesheet | 4 | the page's own files |
| data: URLs (in the page's own memory) | Image | 2 | in-page data and blob URLs (local) |
| bsc-prebsc-dataseed.bnbchain.org | Other | 1 | direct (Quiet Route is off) |
| bsc-testnet-rpc.publicnode.com | Other | 1 | direct (Quiet Route is off) |
| ethereum-sepolia-rpc.publicnode.com | Other | 1 | direct (Quiet Route is off) |

Covers requests the browser makes for the page, its workers and websockets. It does not see a wallet extension's own connection, a hardware wallet, or the DNS lookups of the browser.
