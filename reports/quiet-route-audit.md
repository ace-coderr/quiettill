# Quiet Route browser audit

Generated 2026-12-18T14:49:30.320Z against http://localhost:3311. Pages: /, /tour, /trust, /verify/1, /docs.

Verdict: **PASS**. With Quiet Route on, no request went from the browser to an RPC or relayer host (bsc-testnet-rpc.publicnode.com, bsc-prebsc-dataseed.bnbchain.org, data-seed-prebsc-2-s1.bnbchain.org, relayer.testnet.zama.org, ethereum-sepolia-rpc.publicnode.com). With it off, the same pages did, which shows the audit can see such requests.

## Quiet Route ON: every host the browser contacted

| Host | Type | Requests | Class |
|---|---|---:|---|
| localhost:3311 | Script | 108 | the page's own files |
| localhost:3311 | Fetch | 83 | the page's own files |
| validator.nymtech.net | Fetch | 31 | mixnet topology (the tunnel itself) |
| validator.nymtech.net | Other | 31 | mixnet topology (the tunnel itself) |
| localhost:3311 | Font | 25 | the page's own files |
| fr2.oceanus-nym-vpn-exit.ch:9001 | WebSocket | 6 | websocket to a mixnet gateway (the tunnel itself) |
| localhost:3311 | Document | 5 | the page's own files |
| localhost:3311 | Stylesheet | 5 | the page's own files |
| blob: URLs (in the page's own memory) | Script | 5 | in-page data and blob URLs (local) |
| zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com | Fetch | 4 | public Zama key files (documented exception) |
| localhost:3311 | Other | 1 | the page's own files |

## Quiet Route OFF: for comparison

| Host | Type | Requests | Class |
|---|---|---:|---|
| localhost:3311 | Script | 104 | the page's own files |
| localhost:3311 | Fetch | 80 | the page's own files |
| blob: URLs (in the page's own memory) | Script | 65 | in-page data and blob URLs (local) |
| ethereum-sepolia-rpc.publicnode.com | Fetch | 60 | direct (Quiet Route is off) |
| bsc-testnet-rpc.publicnode.com | Fetch | 50 | direct (Quiet Route is off) |
| localhost:3311 | Font | 25 | the page's own files |
| localhost:3311 | Other | 21 | the page's own files |
| relayer.testnet.zama.org | Fetch | 15 | direct (Quiet Route is off) |
| zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com | Fetch | 10 | public Zama key files (documented exception) |
| data: URLs (in the page's own memory) | Other | 10 | in-page data and blob URLs (local) |
| bsc-prebsc-dataseed.bnbchain.org | Fetch | 8 | direct (Quiet Route is off) |
| relayer.testnet.zama.org | Other | 7 | direct (Quiet Route is off) |
| localhost:3311 | Document | 5 | the page's own files |
| localhost:3311 | Stylesheet | 5 | the page's own files |
| bsc-prebsc-dataseed.bnbchain.org | Other | 1 | direct (Quiet Route is off) |
| bsc-testnet-rpc.publicnode.com | Other | 1 | direct (Quiet Route is off) |
| ethereum-sepolia-rpc.publicnode.com | Other | 1 | direct (Quiet Route is off) |

Covers requests the browser makes for the page, its workers and websockets. It does not see a wallet extension's own connection, a hardware wallet, or the DNS lookups of the browser.
