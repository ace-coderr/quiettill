# Quiet Route routing report

Generated 2026-12-22T12:51:23.937Z on Node 24.20.0, BNB Smart Chain testnet (chain 97), @nymproject/mix-fetch 3.1.2 (Node.js build).
The address of the machine that ran this report is masked (first two parts kept). Mixnet exit addresses belong to Nym infrastructure and are shown in full.

## 1. Outbound flows

| Flow | Destination | Route with Quiet Route on | Why anything is not routed |
|---|---|---|---|
| Contract reads, block number, logs | bsc-testnet-rpc.publicnode.com, bsc-prebsc-dataseed.bnbchain.org | mixnet | |
| Check of the encryption keys against the on-chain record (read-only) | ethereum-sepolia-rpc.publicnode.com | mixnet | |
| Unlock a value (keys, permit, user decrypt) | relayer.testnet.zama.org | mixnet | |
| Encrypt an amount (input proof) | relayer.testnet.zama.org | mixnet | In the web app this needs encryption on the page's main thread; the app switches to that when Quiet Route is on |
| Broadcast of a transaction from the MCP server | bsc-testnet-rpc.publicnode.com (eth_sendRawTransaction) | mixnet | |
| Agent identity lookup (ERC-8004 registry) | bsc-testnet-rpc.publicnode.com, one eth_call | mixnet | |
| Agent identity registration (MCP server) | bsc-testnet-rpc.publicnode.com (reads and eth_sendRawTransaction) | mixnet | |
| Agent registration file on QuietTill's site | quiettill.vercel.app | MCP server: mixnet. Web app: **clearnet** | In the web app it is the same server as the page, so it learns nothing new. |
| Agent registration file on anybody else's server | the host the identity names | mixnet | With Quiet Route off the web app does not request it unless asked to. |
| Public key material of the encryption service, web app | quiettill.vercel.app (a copy checked against Zama's files at build time) | **clearnet** | Two static public files (33 KB and 4.5 MB). Asked of the same server as the page; no third party is contacted. The encryption library checks the bytes against the record on chain. |
| Public key material of the encryption service, MCP server (plain GET, no body) | zama-mpc-*.s3.eu-west-1.amazonaws.com | **clearnet** | The same two files, with no address, wallet or amount in the request. The mixnet could not carry the 4.5 MB inside a request time limit (measured: not finished after 150 s). Counted separately below. |
| Broadcast of a transaction from a browser wallet | the wallet's own RPC | **clearnet** | The wallet sends it with its own connection. Quiet Route cannot change that. |
| Page and scripts of the web app | quiettill.vercel.app | **clearnet** | The page has to load before it can route anything. |
| Topology of the mixnet | validator.nymtech.net | **clearnet** | The tunnel itself: the client needs the topology before it can send a packet. |
| Entry gateway of the mixnet | wss://<gateway>:9001 (this run: exits-nl-25.aurorasky.org) | **clearnet** | The tunnel itself. The gateway sees your address, not where your requests go. |
| Echo service for this report | api.ipify.org | both, to compare | Measures the address a server sees. |

## 2. Address seen by an echo service

The same echo service asked through each route. A different address on the mixnet row shows the request did not leave from the machine's own address.

| Flow | Through the mixnet | Direct (masked) |
|---|---|---|
| books | 128.127.180.85 | 197.210.x.x |
| decrypt | 128.127.180.85 | 197.210.x.x |
| mcp | unavailable | 197.210.x.x |
| identity | 128.127.180.85 | 197.210.x.x |
| register | 40.160.137.75 | 197.210.x.x |

## 3. Bypass check

Method: Node publishes every new TCP client socket on `net.client.socket`. After the tunnel was up, any connection to a host other than the tunnel's own was recorded as a bypass. The direct baseline ran after the routed runs, in its own phase.

Tunnel hosts: validator.nymtech.net, exits-nl-25.aurorasky.org.
Self-test: a deliberate direct request while the tunnel was up was detected.
Result for the report process: **PASS**, no direct connection after the tunnel was up.
MCP server (its own check, in its own process): PASS: no direct connection after the tunnel was up, other than the documented public key files.
Limits: net.client.socket sees new TCP connections only: not reused sockets, UDP or other threads. It detects, it cannot stop.

## 4. Latency and success

Tunnel setup, once per process: 20340 ms. Milliseconds, p50 and p95 over the runs (the p95 of three runs is the slowest run).

| Flow | Mixnet p50 | Mixnet p95 | Mixnet success | Direct p50 | Direct p95 | Direct success |
|---|---:|---:|---|---:|---:|---|
| Reads and getLogs | 3814 | 10744 | 100% (5/5) | 873 | 3409 | 100% (5/5) |
| Unlock a ProofDesk answer | 1932 | 17648 | 100% (3/3) | 428 | 763 | 100% (3/3) |
| MCP create_pay_link and broadcast | 58919 | 58919 | 50% (1/2) | 8845 | 17117 | 100% (2/2) |
| Agent identity lookup | 1485 | 1935 | 100% (5/5) | 235 | 237 | 100% (5/5) |
| MCP register_agent_identity, up to the broadcast | 9559 | 15522 | 100% (2/2) | 1740 | 2173 | 100% (2/2) |

The one registration that was broadcast (2026-12-22, agent #3331, 0xa02f68cdb00936cefaf7877b2ebc5df682ad57da36a22f40fbd84b90ab8e49ad) went through the mixnet: the confirmed call took 14457 ms after a 27586 ms tunnel setup, and the server's bypass check was PASS. It is recorded in reports/agent-registration.json and not repeated by this script.

Runs per flow and route: reads and lookups 5, unlock 3, MCP 2. The MCP routed server's first call, which includes bringing its own tunnel up, took 26588 ms and is not part of the p50 and p95.

## 5. Routed against not routed

| Flow | Requests through the mixnet | Key-material GETs sent directly (documented exception) | Other requests that went direct while routed (a bypass) |
|---|---:|---:|---:|
| books | 19 | 0 | 0 |
| decrypt | 16 | 0 | 0 |
| mcp | 39 | 2 | 0 |
| identity | 6 | 0 | 0 |
| register (quote) | 24 | 0 | 0 |

Test BNB spent on the transactions of flow 3: 0.001355667.

## Errors

* mcp:mixnet: Fetch POST failed. RouteError: The request could not be sent through the mixnet. It was not sent directly. [kind=request] Cause: no answer through the mixnet af

## 2027-01-01: recovering from dead exits

Everything above is the 22 December 2026 run, unchanged. This section was added later and measures something else: how often a fresh page reaches a working route, and how long that takes, before and after the app learned to leave a dead exit by itself. Library: `@nymproject/mix-fetch` 3.1.2, still the newest release. It fixes neither [nymtech/nym#7548](https://github.com/nymtech/nym/issues/7548) (an exit that passes setup and forwards nothing) nor [#7569](https://github.com/nymtech/nym/issues/7569) (uploads over about 11 KB stall).

### How long a working exit takes to answer

Fresh tunnels from Node, setup time not included. The request is `eth_chainId` on the public BSC testnet RPC.

| Run | Tunnels | Answered | Time to first answer | Never answered | Setup failed |
|---|---|---|---|---|---|
| 31 December, one request, a second after it failed | 12 | 9 | 11.8 to 23.7 s | 2 | 1 (gateway) |
| 1 January, a request every 10 s | 20 | 16 | 11.2 to 24.6 s, median 15.1 s | 4 (in 68 s) | 0 |

The tunnels that never answered all reported `ready`. In the 1 January run every answer came to the first request.

Limits chosen from this: 45 s for setup; 35 s for the first answer, with a second request 10 s after the first (the library drops each after about 24 s, so by 35 s neither can still answer). Mid-session, a request that has waited 15 s triggers a check that is allowed 25 s, because the connection is already open.

### 12 fresh page loads with the route on

Each load is a new Chrome context: no stored state. Time runs from opening the page to the chip saying Routed. `scripts/quiet-route-loads.mjs`, raw results in `reports/quiet-route-loads-*.json`.

| 1 January | Reached a working route | Median | Fastest to slowest | Loads needing a second exit |
|---|---|---|---|---|
| Before (old site, live) | 12 of 12 | 35.2 s | 29.9 to 54.2 s | the old code could not switch |
| After (this code, live) | 12 of 12 | 32.5 s | 26.6 to 44.5 s | 0 |

Nym was in good shape during these runs, so the before and after medians are close. Automatic switching changes what happens when an exit is dead, not how fast a good one is.

Also run, not a like-for-like comparison:

- 31 December, old site: the run stopped after 5 loads because the test browser closed. 4 reached a route (median 42.7 s), 1 failed at setup with a gateway error and stayed failed.
- 1 January, new code with a 30 s limit, served locally, side by side with the old site: 12 of 12, median 34.7 s, but two loads gave up on their first exit at 30 s and needed 76.0 and 77.5 s. In the old site's run at the same time, one load's first request was lost and a second succeeded about 40 s in. That is why the limit is now 35 s. It is not proven that those two exits were alive.

### Failure paths, driven in a real browser

| Case | Result |
|---|---|
| Nym directory unreachable | 3 page loads, chip "Finding a working exit, try 2 of 3", then "The mixnet is not responding. Nothing was sent." with Retry and Turn off. No further reload. Retry starts the count again. |
| The same, after pressing a button | 1 page load, no reload, Retry offered. |
| `sessionStorage` blocked | 1 page load, no loop. |
| Working route, then the tunnel stops sending | "Exit silent" after 40 s, the waiting request refused, the next one refused in under 1 ms, no reload. Switch exit reached a working route. Nothing went direct. |

The MCP server's live check (`mcp/scripts/quiet-check.mjs`, run on till 4) passed 7 of 7 with the bypass check **PASS**. The browser audit of the live site was run again on this code and is **PASS** (`reports/quiet-route-audit.md`); on `/verify/1` one request went through the mixnet and two failed there during the audit, and were not sent directly.

### Large uploads

The encryption proof posted to `relayer.testnet.zama.org/v2/input-proof` is 37.8 KB for one value and 38.1 KB for two, well over the 11 KB at which the mixnet client starts losing packets. Payments and pay links are therefore slow through the route. These uploads now have 180 s, at most twice, and are not cut short when a check suspects the exit.

### Still weak

- A dead exit still costs about 45 s (setup plus the limit) before the next try, and three dead ones about 2.5 minutes. How often an exit is dead varies: 0 of 12 to 4 of 20 here.
- The route lock test read through the mixnet in 13 of 16 loads with the switch on; the other 3 were still looking after its 90 s wait.
- A silent exit mid-session is noticed only when something is asked of it, about 40 s later.
- The MCP server needs a restart to get a new exit.
- The upload stall is the library's. Setting `tcpBufferSize: 8192` avoids the packet loss according to #7569; it has not been tried here.

## 2027-01-01, later: tcpBufferSize 8192, measured and not kept

[nymtech/nym#7569](https://github.com/nymtech/nym/issues/7569) suggests `tcpBufferSize: 8192` in `setupMixTunnel` against the upload stall. The figures above are unchanged; the note above that it had not been tried is now answered.

**What the setting changes.** In the tunnel's source (`wasm/smolmix`, `stream.rs`, at the commit the issue cites) the one number sizes both the receive and the send buffer of every TCP connection; the default is 65,535. The send side is what helps uploads: at 8192 at most about six packets are under way, fewer than the eight the bridge sends per tick, so none are dropped. The receive side is the download window: every answer, on every connection, arrives at most 8 KB per round trip.

**How it was measured.** `scripts/quiet-route-buffer.mjs`, Node, `@nymproject/mix-fetch` 3.1.2, raw results in `reports/quiet-route-buffer.json`. One fresh tunnel at a time, alternating between the two settings, the order flipping each round. Each tunnel did a small read (`eth_blockNumber`), a history read (`eth_getLogs`, 100,850 bytes) and an upload of 37,961 bytes that the node answers with its hash, so a complete upload can be told from a broken one. No transaction. Each request had 180 s.

| Request | Default: succeeded | Median | Slowest | 8192: succeeded | Median | Slowest |
|---|---|---|---|---|---|---|
| Upload, 38 KB | 10 of 10 | 15.7 s | 20.3 s | 10 of 10 | 9.8 s | 11.5 s |
| Small read | 10 of 10 | 0.7 s | 1.0 s | 10 of 10 | 1.2 s | 2.9 s |
| History read, 100 KB | 8 of 10 | 6.4 s | 8.3 s | 7 of 10 | 17.6 s | 23.2 s |

Every run, in order, in seconds:

| Request | Default | 8192 |
|---|---|---|
| Upload | 7.0, 10.8, 13.2, 18.3, 16.7, 16.9, 12.6, 14.8, 20.3, 16.6 | 9.1, 6.9, 10.7, 9.1, 9.4, 11.5, 9.3, 10.1, 10.3, 10.5 |
| Small read | 0.6, 0.7, 0.9, 0.7, 1.0, 0.6, 0.6, 0.7, 0.8, 0.8 | 1.1, 0.8, 1.2, 0.7, 2.2, 2.6, 0.5, 0.8, 2.9, 2.3 |
| History read | 5.2, 5.8, 5.4, 5.9, 7.9, 8.3, failed, 6.9, 8.3, failed | 23.2, 13.4, 20.7, 14.7, 20.0, 16.0, failed, failed, 17.6, failed |

**Failures.** All five failed history reads were the RPC node answering "pruned history unavailable" within about 2 s: its answer arrived, so they say nothing about either setting. 21 tunnels were opened for the 20 that worked; one default tunnel never answered its opening request.

**Decision: not kept.** The rule was to keep it only if uploads were clearly faster or more reliable and reads not noticeably slower or less reliable. Uploads were clearly faster (median 15.7 s to 9.8 s, slowest 20.3 s to 11.5 s) and no more reliable, since both settings completed every one. The large read took nearly three times as long. The app and the MCP server are unchanged and use the default. Only 8192 was tried, and the app's own history reads are usually much smaller than the one measured here.

### Proposal, not built: a new exit for the MCP server without a restart

The library sets a tunnel up once per module instance, so today the server asks to be restarted when its exit goes silent. It could run the tunnel in a worker thread and replace the worker, which brings a new instance and so a new exit, while the server stays connected to the agent. Conditions: only when no transaction is being sent, still nothing direct while there is no tunnel, and the bypass check would have to be installed inside the worker too, since it watches only the thread it runs in.
