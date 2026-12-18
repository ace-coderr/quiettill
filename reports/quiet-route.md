# Quiet Route routing report

Generated 2026-12-18T14:25:24.590Z on Node 24.20.0, BNB Smart Chain testnet (chain 97), @nymproject/mix-fetch 3.1.2 (Node.js build).
The address of the machine that ran this report is masked (first two parts kept). Mixnet exit addresses belong to Nym infrastructure and are shown in full.

## 1. Outbound flows

| Flow | Destination | Route with Quiet Route on | Why anything is not routed |
|---|---|---|---|
| Contract reads, block number, logs | bsc-testnet-rpc.publicnode.com, bsc-prebsc-dataseed.bnbchain.org | mixnet | |
| Unlock a value (keys, permit, user decrypt) | relayer.testnet.zama.org | mixnet | |
| Encrypt an amount (input proof) | relayer.testnet.zama.org | mixnet | In the web app this needs encryption on the page's main thread; the app switches to that when Quiet Route is on |
| Broadcast of a transaction from the MCP server | bsc-testnet-rpc.publicnode.com (eth_sendRawTransaction) | mixnet | |
| Public key material of the encryption service (plain GET, no body) | zama-mpc-*.s3.eu-west-1.amazonaws.com | **clearnet** | Two static public files (a 33 KB key and a 4.5 MB common reference string) that are the same for everybody and carry no address, wallet or amount. The mixnet could not carry the 4.5 MB inside a request time limit (measured: not finished after 150 s). Counted separately below. |
| Broadcast of a transaction from a browser wallet | the wallet's own RPC | **clearnet** | The wallet sends it with its own connection. Quiet Route cannot change that. |
| Page and scripts of the web app | quiettill.vercel.app | **clearnet** | The page has to load before it can route anything. |
| Topology of the mixnet | validator.nymtech.net | **clearnet** | The tunnel itself: the client needs the topology before it can send a packet. |
| Entry gateway of the mixnet | wss://<gateway>:9001 (validator.nymtech.net, nym-exit.ua28.bhsysmx.st) | **clearnet** | The tunnel itself. The gateway sees your address, not where your requests go. |
| Echo service for this report | api.ipify.org | both, to compare | Measures the address a server sees. |

## 2. Address seen by an echo service

The same echo service asked through each route. A different address on the mixnet row shows the request did not leave from the machine's own address.

| Flow | Through the mixnet | Direct (masked) |
|---|---|---|
| books | 185.246.188.218 | 102.90.x.x |
| decrypt | 185.246.188.218 | 102.90.x.x |
| mcp | 132.243.172.123 | 102.90.x.x |

## 3. Bypass check

Method: Node publishes every new TCP client socket on `net.client.socket`. After the tunnel was up, any connection to a host other than the tunnel's own was recorded as a bypass. The direct baseline ran after the routed runs, in its own phase.

Tunnel hosts: validator.nymtech.net, nym-exit.ua28.bhsysmx.st.
Self-test: a deliberate direct request while the tunnel was up was detected.
Result for the report process: **PASS**, no direct connection after the tunnel was up.
MCP server (its own check, in its own process): PASS: no direct connection after the tunnel was up, other than the documented public key files.
Limits: net.client.socket sees new TCP connections only: not reused sockets, UDP or other threads. It detects, it cannot stop.

## 4. Latency and success

Tunnel setup, once per process: 26022 ms. Milliseconds, p50 and p95 over the runs (the p95 of three runs is the slowest run).

| Flow | Mixnet p50 | Mixnet p95 | Mixnet success | Direct p50 | Direct p95 | Direct success |
|---|---:|---:|---|---:|---:|---|
| Reads and getLogs | 5995 | 16901 | 100% (5/5) | 888 | 2928 | 80% (4/5) |
| Unlock a ProofDesk answer | 3128 | 24439 | 100% (3/3) | 679 | 738 | 100% (3/3) |
| MCP create_pay_link and broadcast | 25193 | 86540 | 100% (3/3) | 9218 | 17311 | 100% (3/3) |

Runs per flow and route: reads 5, unlock 3, MCP 3. The MCP routed server's first call, which includes bringing its own tunnel up, took 31868 ms and is not part of the p50 and p95.

## 5. Routed against not routed

| Flow | Requests through the mixnet | Key-material GETs sent directly (documented exception) | Other requests that went direct while routed (a bypass) |
|---|---:|---:|---:|
| books | 20 | 0 | 0 |
| decrypt | 16 | 0 | 0 |
| mcp | 61 | 2 | 0 |

Test BNB spent on the transactions of flow 3: 0.00271137.

## Errors

* books:direct: HTTP request failed.
