#!/usr/bin/env bash
# Verifies the Phase 1 contracts on Sourcify and BscScan (testnet). Usage: bash scripts/verify.sh [sourcify|etherscan|both]
# Reads deployments/bscTestnet.json and ETHERSCAN_API_KEY from .env. BscScan queues jobs: the job ids are printed.
set -uo pipefail
cd "$(dirname "$0")/.."
which="${1:-both}"
set -a; . <(tr -d '\r' < .env); set +a

get() { node -e "const j=require('./deployments/bscTestnet.json');const p=process.argv[1].split('.');let v=j;for(const k of p)v=v[k];console.log(v)" "$1"; }

ADMIN=$(get admin); LENDER=$(get lender); TOKEN=$(get token)
REG=$(get TillRegistry); BOOKS=$(get TillBooks); CREDIT=$(get TillCredit); ESCROW=$(get TillEscrow); ROUTER=$(get TillRouter)
PERIOD=$(get params.periodSeconds); CAP=$(get params.perPayerCap); WINDOW=$(get params.settlementWindowSeconds)

declare -A ARGS
ARGS[TillRegistry]=$(cast abi-encode "constructor(address,uint64,uint64)" "$ADMIN" "$PERIOD" "$CAP")
ARGS[TillBooks]=$(cast abi-encode "constructor(address,address)" "$REG" "$ADMIN")
ARGS[TillCredit]=$(cast abi-encode "constructor(address,address,address,address,address)" "$TOKEN" "$REG" "$BOOKS" "$LENDER" "$ADMIN")
ARGS[TillEscrow]=$(cast abi-encode "constructor(address,address,address,uint64)" "$TOKEN" "$REG" "$ADMIN" "$WINDOW")
ARGS[TillRouter]=$(cast abi-encode "constructor(address,address,address,address,address,address)" "$TOKEN" "$REG" "$BOOKS" "$CREDIT" "$ESCROW" "$ADMIN")
declare -A ADDR=([TillRegistry]=$REG [TillBooks]=$BOOKS [TillCredit]=$CREDIT [TillEscrow]=$ESCROW [TillRouter]=$ROUTER)

for name in TillRegistry TillBooks TillCredit TillEscrow TillRouter; do
  for verifier in sourcify etherscan; do
    [[ "$which" != both && "$which" != "$verifier" ]] && continue
    echo "--- $name on $verifier (${ADDR[$name]})"
    forge verify-contract "${ADDR[$name]}" "src/$name.sol:$name" --chain 97 --verifier "$verifier" \
      --compiler-version 0.8.24 --evm-version cancun --num-of-optimizations 200 \
      --constructor-args "${ARGS[$name]}" 2>&1 | grep -viE "api.?key" | tail -6
  done
done
