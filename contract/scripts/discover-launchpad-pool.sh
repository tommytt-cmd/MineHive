#!/usr/bin/env bash
# Read-only discovery. stdout contains shell exports; no transactions are sent.
set -euo pipefail
trap 'echo "Pool discovery failed at line $LINENO. Check the chain, token, factory and launch receipt." >&2' ERR
: "${HIVE_RPC_URL:?Set HIVE_RPC_URL}"
: "${HIVE_CHAIN_ID:?Set HIVE_CHAIN_ID}"
: "${HIVE_TOKEN_ADDRESS:?Set HIVE_TOKEN_ADDRESS}"
: "${LAUNCHPAD_FACTORY:?Set LAUNCHPAD_FACTORY}"
: "${HIVE_LAUNCH_TX:?Set HIVE_LAUNCH_TX}"
command -v jq >/dev/null
command -v cast >/dev/null
test "$(cast chain-id --rpc-url "$HIVE_RPC_URL")" = "$HIVE_CHAIN_ID"
ZERO_ADDRESS=0x0000000000000000000000000000000000000000
POOL_MANAGER_ADDRESS=$(cast call "$LAUNCHPAD_FACTORY" 'poolManager()(address)' --rpc-url "$HIVE_RPC_URL")
FACTORY_HOOK=$(cast call "$LAUNCHPAD_FACTORY" 'hook()(address)' --rpc-url "$HIVE_RPC_URL")
set -euo pipefail
receipt=$(cast receipt "$HIVE_LAUNCH_TX" --json --rpc-url "$HIVE_RPC_URL" | jq '.data // .')
test "$(jq -r '.status' <<< "$receipt")" = 0x1
test "$(cast call "$LAUNCHPAD_FACTORY" 'isLaunchToken(address)(bool)' \
  "$HIVE_TOKEN_ADDRESS" --rpc-url "$HIVE_RPC_URL")" = true
signature=$(cast keccak 'Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)')
token_topic=$(cast abi-encode 'f(address)' "$HIVE_TOKEN_ADDRESS")
events=$(jq --arg manager "${POOL_MANAGER_ADDRESS,,}" \
  --arg signature "${signature,,}" --arg token "${token_topic,,}" \
  '[.logs[] | select((.address | ascii_downcase) == $manager)
    | select((.topics[0] | ascii_downcase) == $signature)
    | select((.topics[2] | ascii_downcase) == $token or
             (.topics[3] | ascii_downcase) == $token)]' <<< "$receipt")
test "$(jq 'length' <<< "$events")" = 1
event=$(jq '.[0]' <<< "$events")
# Treasury supports only native currency0 / HIVE currency1.
zero_topic=$(cast abi-encode 'f(address)' "$ZERO_ADDRESS")
test "$(jq -r '.topics[2] | ascii_downcase' <<< "$event")" = "${zero_topic,,}"
test "$(jq -r '.topics[3] | ascii_downcase' <<< "$event")" = "${token_topic,,}"
LAUNCH_POOL_ID=$(jq -r '.topics[1]' <<< "$event")
decoded=$(cast abi-decode --json 'f()(uint24,int24,address,uint160,int24)' \
  "$(jq -r '.data' <<< "$event")" | jq 'if type == "object" then .data else . end')
POOL_FEE_PIPS=$(jq -r '.[0]' <<< "$decoded")
POOL_TICK_SPACING=$(jq -r '.[1]' <<< "$decoded")
POOL_HOOKS=$(jq -r '.[2]' <<< "$decoded")
test "${POOL_HOOKS,,}" = "${FACTORY_HOOK,,}"
POOL_KEY="($ZERO_ADDRESS,$HIVE_TOKEN_ADDRESS,$POOL_FEE_PIPS,$POOL_TICK_SPACING,$POOL_HOOKS)"
COMPUTED_POOL_ID=$(cast keccak "$(cast abi-encode \
  'f((address,address,uint24,int24,address))' "$POOL_KEY")")
test "${COMPUTED_POOL_ID,,}" = "${LAUNCH_POOL_ID,,}"
EXPECTED_TOKEN_SUPPLY=$(cast call "$HIVE_TOKEN_ADDRESS" 'totalSupply()(uint256)' --rpc-url "$HIVE_RPC_URL" | awk '{print $1}')
test "$(cast call "$HIVE_TOKEN_ADDRESS" 'decimals()(uint8)' --rpc-url "$HIVE_RPC_URL")" = 18
test "$(cast call "$POOL_HOOKS" 'poolManager()(address)' --rpc-url "$HIVE_RPC_URL" | tr '[:upper:]' '[:lower:]')" = "${POOL_MANAGER_ADDRESS,,}"
for name in POOL_MANAGER_ADDRESS LAUNCH_POOL_ID POOL_FEE_PIPS POOL_TICK_SPACING POOL_HOOKS POOL_KEY EXPECTED_TOKEN_SUPPLY; do
  printf 'export %s=%q\n' "$name" "${!name}"
done

