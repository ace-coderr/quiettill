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
