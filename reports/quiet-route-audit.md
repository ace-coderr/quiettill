# Quiet Route browser audit

Generated 2026-12-28T20:28:20.708Z against https://quiettill.vercel.app. Pages: /, /tour, /trust, /verify/1, /docs.

Verdict: **PASS**. With Quiet Route on, no request went from the browser to an RPC or relayer host (zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com, bsc-testnet-rpc.publicnode.com, bsc-prebsc-dataseed.bnbchain.org, data-seed-prebsc-2-s1.bnbchain.org, relayer.testnet.zama.org, ethereum-sepolia-rpc.publicnode.com). With it off, the same pages did, which shows the audit can see such requests.

With the route on, none of these pages needed Zama's key files, so this run does not exercise the site's own copy; nothing was asked of Zama's storage. A payment does need them: see the live pass.


## Quiet Route ON: was each page really routed?

| Page | Tunnel | Attempts | Requests through the mixnet | Requests that failed there (not sent directly) |
|---|---|---:|---:|---:|
| / | up | 1 | 0 | 0 |
| /tour | up | 1 | 0 | 0 |
| /trust | up | 1 | 0 | 0 |
| /verify/1 | up | 1 | 1 | 2 |
| /docs | up | 1 | 0 | 0 |

## Quiet Route ON: every host the browser contacted

| Host | Type | Requests | Class |
|---|---|---:|---|
| quiettill.vercel.app | Script | 70 | the page's own files |
| validator.nymtech.net | Fetch | 35 | mixnet topology (the tunnel itself) |
| validator.nymtech.net | Other | 35 | mixnet topology (the tunnel itself) |
| quiettill.vercel.app | Font | 30 | the page's own files |
| quiettill.vercel.app | Fetch | 21 | the page's own files |
| quiettill.vercel.app | Document | 5 | the page's own files |
| quiettill.vercel.app | Stylesheet | 5 | the page's own files |
| blob: URLs (in the page's own memory) | Script | 5 | in-page data and blob URLs (local) |
| nym-exit.taiwan.nymtech.net.ar:9001 | WebSocket | 2 | websocket to a mixnet gateway (the tunnel itself) |
| exits-nl-13.aurorasky.org:9001 | WebSocket | 2 | websocket to a mixnet gateway (the tunnel itself) |
| ge1.oceanus-nym-vpn-exit.ch:9001 | WebSocket | 2 | websocket to a mixnet gateway (the tunnel itself) |
| nym-exit.tca-node1.nym-node.top:9001 | WebSocket | 2 | websocket to a mixnet gateway (the tunnel itself) |
| nym-exit-cz01.hermes-stakepool.de:9001 | WebSocket | 2 | websocket to a mixnet gateway (the tunnel itself) |
| quiettill.vercel.app | Other | 1 | the page's own files |

## Quiet Route OFF: for comparison

| Host | Type | Requests | Class |
|---|---|---:|---|
| quiettill.vercel.app | Script | 66 | the page's own files |
| quiettill.vercel.app | Font | 30 | the page's own files |
| quiettill.vercel.app | Fetch | 21 | the page's own files |
| bsc-testnet-rpc.publicnode.com | Fetch | 16 | direct (Quiet Route is off) |
| blob: URLs (in the page's own memory) | Script | 13 | in-page data and blob URLs (local) |
| ethereum-sepolia-rpc.publicnode.com | Fetch | 12 | direct (Quiet Route is off) |
| quiettill.vercel.app | Document | 5 | the page's own files |
| quiettill.vercel.app | Stylesheet | 5 | the page's own files |
| quiettill.vercel.app | Other | 5 | the page's own files |
| relayer.testnet.zama.org | Fetch | 3 | direct (Quiet Route is off) |
| relayer.testnet.zama.org | Other | 3 | direct (Quiet Route is off) |
| zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com | Fetch | 2 | direct (Quiet Route is off) |
| data: URLs (in the page's own memory) | Other | 2 | in-page data and blob URLs (local) |
| bsc-testnet-rpc.publicnode.com | Other | 1 | direct (Quiet Route is off) |
| ethereum-sepolia-rpc.publicnode.com | Other | 1 | direct (Quiet Route is off) |

Covers requests the browser makes for the page, its workers and websockets. It does not see a wallet extension's own connection, a hardware wallet, or the DNS lookups of the browser.
