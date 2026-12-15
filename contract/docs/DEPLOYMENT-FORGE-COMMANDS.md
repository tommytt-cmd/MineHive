For the experimental oracle for an existing v4 pool, see [V4SampledOracle deployment and keeper setup](V4-SAMPLED-ORACLE.md). It requires history warmup and is not a production security certification.

# HIVE Forge Deployment Runbook

Run every command below from `/root/web3_projects/MineHive/contract` unless stated otherwise. Forge and Cast deployment transactions are real. Do not continue after a failed receipt. Do not redeploy or initialize contracts that have already succeeded.

## 1. Prepare the network and signer

```bash
cd /root/web3_projects/MineHive/contract
export PATH=/root/.foundry/bin:$PATH

# Copy ../.env.network.example to ../.env.network once, then edit the chain ID/RPC.
set -a
source ../.env.network
set +a

export HIVE_ACCOUNT=evm-testnet
export DEPLOYER_ADDRESS="$(cast wallet address --account "$HIVE_ACCOUNT")"
export OPERATIONS_ADDRESS="$DEPLOYER_ADDRESS"
export EXECUTOR_ADDRESS="$DEPLOYER_ADDRESS"

# These must agree with the selected network.
test "$(cast chain-id --rpc-url "$HIVE_RPC_URL")" = "$HIVE_CHAIN_ID"
cast balance "$DEPLOYER_ADDRESS" --rpc-url "$HIVE_RPC_URL"
```

Enter the keystore password locally only when prompted.

## 2. Build and test

```bash
forge build
forge test --no-match-contract 'Testnet.*ForkTest'
```

## 3. Set test deployment parameters

```bash
export POOL_FEE_PIPS=3000
export POOL_TICK_SPACING=60
export POOL_INITIAL_SQRT_PRICE_X96=25054144837504793118641380156960
export POOL_TICK_LOWER=113940
export POOL_TICK_UPPER=116340
export POOL_LIQUIDITY=100000000000000000
export POOL_NATIVE_INPUT_WEI=2000000000000000
export POOL_MAX_TOKEN_INPUT_WEI=250000000000000000000
export BUYBACK_THRESHOLD_WEI=10000000000000
export REWARD_FUNDING=100000000000000000000000000
export ZERO_ADDRESS=0x0000000000000000000000000000000000000000
export ZERO_SALT=0x0000000000000000000000000000000000000000000000000000000000000000
export DEPLOYMENT_MODE=mock
export POOL_HOOK_ADDRESS=$ZERO_ADDRESS

set_address() {
  local name="$1" value code
  read -r -p "$name (confirmed Deployed to address): " value
  [[ "$value" =~ ^0x[0-9a-fA-F]{40}$ ]] || return 1
  [[ "$value" != 0x0000000000000000000000000000000000000000 ]] || return 1
  code=$(cast code "$value" --rpc-url "$HIVE_RPC_URL") || return 1
  [[ "$code" != 0x && -n "$code" ]] || return 1
  printf -v "$name" '%s' "$value"
  export "$name"
}
```

## 4. Check chain support before deploying

```bash
PROBE_CODE=$(forge inspect src/testnet/NetworkProbe.sol:NetworkProbe bytecode)
VERIFIER_CODE=$(forge inspect src/DrandVerifier.sol:DrandVerifier bytecode)
PROBE_ARGS=$(cast abi-encode 'constructor(bytes)' "$VERIFIER_CODE")
cast call --rpc-url "$HIVE_RPC_URL" --gas-limit 12000000 \
  --create "${PROBE_CODE}${PROBE_ARGS#0x}"
```

The result should be a 32-byte word ending in `01`. Stop if this check fails.

## 5. Choose the deployment mode

Choose one of the following options before deploying any protocol contracts.

### Option A: Deploy a fresh mock token and pool

Use this option for isolated testnet/development deployments. Continue with the
mock token, fresh PoolManager, liquidity helper and mock oracle steps below.

Set:

```bash
export DEPLOYMENT_MODE=mock
```

### Option B: Use a token and Uniswap v4 pool already launched by a launchpad

Use this option when HIVE has already launched and already has a native/HIVE pool.
Do not deploy `LaunchpadHiveMock`, deploy a new `PoolManager`, or initialize a
second pool. The existing token and pool are production/testnet assets and must
be identified explicitly.

Before proceeding, confirm all launchpad and pool properties:

- The HIVE ERC-20 address and decimals.
- The exact canonical or launchpad PoolManager address.
- The pool fee in pips.
- The pool tick spacing.
- The exact pool hooks address.
- Whether native currency or wrapped native currency is used as currency0.
- The launchpad's mint, pause, blacklist, transfer-fee and upgrade capabilities.
- Whether the pool hook supports or restricts normal Uniswap v4 swaps.
- Existing pool liquidity, observation history and TWAP maturity.

Set the existing assets and pool parameters:

```bash
export DEPLOYMENT_MODE=launched

read -r -p "Launched HIVE token address: " HIVE_TOKEN_ADDRESS
export HIVE_TOKEN_ADDRESS=0x69dc2209138b1eC5284cD0291331f00DaA0091FD

read -r -p "Launched Uniswap v4 PoolManager address: " POOL_MANAGER_ADDRESS
export POOL_MANAGER_ADDRESS=0x62D81f7e973486e37cdC66ad5Af7114C6e542692

# Obtain these values from the launchpad's PoolManager Initialize event, not from
# the token address or launchpad UI. Save the launch transaction hash.
read -r -p "Launched pool creation transaction hash: " LAUNCH_TX_HASH
export LAUNCH_TX_HASH=0x9e06815a315edac7cab22ccef2ae9b969e99f0b10192d1d2d1386636106b6c93

read -r -p "Launched pool fee pips: " POOL_FEE_PIPS
export POOL_FEE_PIPS=30000

read -r -p "Launched pool tick spacing: " POOL_TICK_SPACING
export POOL_TICK_SPACING=200

read -r -p "Launched pool hooks address (use zero for no hooks): " POOL_HOOK_ADDRESS
export POOL_HOOK_ADDRESS=0x0000000000000000000000000000000000000000
```

Validate the token and PoolManager code and metadata:

```bash
for address in "$HIVE_TOKEN_ADDRESS" "$POOL_MANAGER_ADDRESS"; do
  code=$(cast code "$address" --rpc-url "$HIVE_RPC_URL")
  test "$code" != 0x && test -n "$code"
done

cast call "$HIVE_TOKEN_ADDRESS" 'name()(string)' --rpc-url "$HIVE_RPC_URL"
cast call "$HIVE_TOKEN_ADDRESS" 'symbol()(string)' --rpc-url "$HIVE_RPC_URL"
cast call "$HIVE_TOKEN_ADDRESS" 'decimals()(uint8)' --rpc-url "$HIVE_RPC_URL"
cast call "$HIVE_TOKEN_ADDRESS" 'totalSupply()(uint256)' --rpc-url "$HIVE_RPC_URL"
```

Do not rely on the launchpad name or symbol. Verify that the exact address is the
same HIVE supply distributed or purchased by the launchpad.

The protocol also requires an implementation of `IPriceOracle`. That implementation
must describe the exact existing native/HIVE pool, expose a mature TWAP, and be
reviewed for freshness and pool matching.

For testnet-only testing, the existing mock oracle may be deployed if the pool and
launcher hook support this use case:

```bash
# Only after choosing and testing a real oracle, deploy it here.
# set_address PRICE_ORACLE_ADDRESS
```

For production or public testnet use, deploy or select a reviewed live oracle
instead of `MockPriceOracle`. It must pass `isTWAPReady()` and return the exact
native/HIVE spot and TWAP ticks expected by `Treasury`. Do not use static
`MockPriceOracle` readiness as evidence of a real market price.

Skip Sections 6 and 7 when this branch is selected.

Before continuing, set any absent variables explicitly:

```bash
if [ "$DEPLOYMENT_MODE" = "launched" ]; then
  test -n "$HIVE_TOKEN_ADDRESS"
  test -n "$POOL_MANAGER_ADDRESS"
  test -n "$POOL_FEE_PIPS"
  test -n "$POOL_TICK_SPACING"
  test -n "$POOL_HOOK_ADDRESS"
  test -n "$PRICE_ORACLE_ADDRESS"
fi
```

The launchpad reward funding strategy must use existing HIVE rather than minting:
acquire or reserve the HIVE, then transfer it into `GridMining` with
`fundRewards`. If HIVE is mintable or governed by privileged roles, record those
roles and their transfer restrictions before deployment.

## 6. Option A: Deploy the mock HIVE token

Run this section only when `DEPLOYMENT_MODE=mock`. If `DEPLOYMENT_MODE=launched`,
skip Sections 6 and 7 and continue to Section 8.

```bash
forge create src/testnet/LaunchpadHiveMock.sol:LaunchpadHiveMock \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$DEPLOYER_ADDRESS"
set_address HIVE_TOKEN_ADDRESS

cast call "$HIVE_TOKEN_ADDRESS" 'totalSupply()(uint256)' --rpc-url "$HIVE_RPC_URL"
```

Expected supply: `1000000000000000000000000000`.

## 7. Deploy and seed a fresh Uniswap v4 PoolManager

Run this section only when `DEPLOYMENT_MODE=mock`. Launched-token deployments
must skip it and continue with the oracle/protocol steps.

```bash
forge create lib/v4-core/src/PoolManager.sol:PoolManager \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$DEPLOYER_ADDRESS"
set_address POOL_MANAGER_ADDRESS

forge create src/testnet/TestnetPoolLiquidity.sol:TestnetPoolLiquidity \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$POOL_MANAGER_ADDRESS" "$HIVE_TOKEN_ADDRESS" \
    "$POOL_FEE_PIPS" "$POOL_TICK_SPACING"
set_address LIQUIDITY_PROVIDER_ADDRESS

export POOL_INITIAL_TICK="$(cast call "$LIQUIDITY_PROVIDER_ADDRESS" \
  'initialize(uint160)(int24)' "$POOL_INITIAL_SQRT_PRICE_X96" \
  --from "$DEPLOYER_ADDRESS" --rpc-url "$HIVE_RPC_URL" | awk '{print $1}')"

cast send "$LIQUIDITY_PROVIDER_ADDRESS" 'initialize(uint160)' \
  "$POOL_INITIAL_SQRT_PRICE_X96" --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$HIVE_TOKEN_ADDRESS" 'approve(address,uint256)' \
  "$LIQUIDITY_PROVIDER_ADDRESS" "$POOL_MAX_TOKEN_INPUT_WEI" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$LIQUIDITY_PROVIDER_ADDRESS" \
  'modify((int24,int24,int256,bytes32),uint256)' \
  "($POOL_TICK_LOWER,$POOL_TICK_UPPER,$POOL_LIQUIDITY,$ZERO_SALT)" \
  "$POOL_MAX_TOKEN_INPUT_WEI" --value "$POOL_NATIVE_INPUT_WEI" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$HIVE_TOKEN_ADDRESS" 'approve(address,uint256)' \
  "$LIQUIDITY_PROVIDER_ADDRESS" 0 \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
```

Do not initialize the pool twice. Confirm the `modify` receipt; initialization alone does not add liquidity.

## 8. Configure the price oracle

For `DEPLOYMENT_MODE=mock`, deploy and initialize the static mock oracle:

```bash
if [ "$DEPLOYMENT_MODE" = "mock" ]; then
  forge create src/testnet/MockPriceOracle.sol:MockPriceOracle \
    --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
    --account "$HIVE_ACCOUNT" --broadcast
  set_address PRICE_ORACLE_ADDRESS

  cast send "$PRICE_ORACLE_ADDRESS" 'setPrice(int24,int24,bool)' \
    "$POOL_INITIAL_TICK" "$POOL_INITIAL_TICK" true \
    --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
fi
```

For `DEPLOYMENT_MODE=launched`, do not deploy or configure `MockPriceOracle` as a
production oracle. Deploy or select a reviewed oracle that implements
`IPriceOracle` and binds to the exact existing native/HIVE pool:

```bash
if [ "$DEPLOYMENT_MODE" = "launched" ]; then
  test -n "$PRICE_ORACLE_ADDRESS"
fi
```

The launched oracle must report `isTWAPReady() == true` only after sufficient
observations exist, and `getPriceDeviation()` must return ticks for the exact
configured PoolManager, currency pair, fee, tick spacing and hooks. Static
mock-oracle readiness is not evidence of a live or secure market price.

## 9. Deploy the protocol contracts

Deploy each contract separately and confirm the address after every receipt.

```bash
forge create src/DrandVerifier.sol:DrandVerifier \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast
set_address DRAND_VERIFIER_ADDRESS

forge create src/Treasury.sol:Treasury \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$HIVE_TOKEN_ADDRESS" "$BUYBACK_THRESHOLD_WEI" \
    "$POOL_MANAGER_ADDRESS" "$PRICE_ORACLE_ADDRESS"
set_address TREASURY_ADDRESS

forge create src/Staking.sol:Staking \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$HIVE_TOKEN_ADDRESS" "$TREASURY_ADDRESS"
set_address STAKING_ADDRESS

forge create src/GridMining.sol:GridMining \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$DRAND_VERIFIER_ADDRESS" "$HIVE_TOKEN_ADDRESS" \
    "$TREASURY_ADDRESS" "$OPERATIONS_ADDRESS"
set_address GRID_MINING_ADDRESS

forge create src/AutoMiner.sol:AutoMiner \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$GRID_MINING_ADDRESS" "$EXECUTOR_ADDRESS" 0 0
set_address AUTO_MINER_ADDRESS

forge create src/V4BuybackAdapter.sol:V4BuybackAdapter \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$POOL_MANAGER_ADDRESS"
set_address BUYBACK_ADAPTER_ADDRESS
```

The zero executor fee and flat fee disable both fees for the development deployment.

## 10. Connect the contracts and fund mining rewards

```bash
cast send "$TREASURY_ADDRESS" 'setStaking(address)' "$STAKING_ADDRESS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$TREASURY_ADDRESS" 'setGridMining(address)' "$GRID_MINING_ADDRESS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$GRID_MINING_ADDRESS" 'setAutoMiner(address)' "$AUTO_MINER_ADDRESS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$TREASURY_ADDRESS" 'setPoolConfig(uint24,int24,address)' \
  "$POOL_FEE_PIPS" "$POOL_TICK_SPACING" "$POOL_HOOK_ADDRESS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$HIVE_TOKEN_ADDRESS" 'approve(address,uint256)' \
  "$GRID_MINING_ADDRESS" "$REWARD_FUNDING" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$GRID_MINING_ADDRESS" 'fundRewards(uint256)' "$REWARD_FUNDING" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$HIVE_TOKEN_ADDRESS" 'approve(address,uint256)' \
  "$GRID_MINING_ADDRESS" 0 \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$BUYBACK_ADAPTER_ADDRESS" 'setTreasury(address)' "$TREASURY_ADDRESS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$BUYBACK_ADAPTER_ADDRESS" 'setPoolConfig(uint24,int24,address)' \
  "$POOL_FEE_PIPS" "$POOL_TICK_SPACING" "$POOL_HOOK_ADDRESS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$TREASURY_ADDRESS" 'setBuybackAdapter(address)' "$BUYBACK_ADAPTER_ADDRESS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
```

Do not call `fundRewards` twice. It transfers another 100 million HIVE each time.

## 11. Verify deployed addresses and wiring

```bash
(
  set -euo pipefail

  test "$(cast chain-id --rpc-url "$HIVE_RPC_URL")" = "$HIVE_CHAIN_ID"

  check_address() {
    local actual
    actual=$(cast call "$1" "$2" --rpc-url "$HIVE_RPC_URL")
    test "${actual,,}" = "${3,,}"
  }

  addresses=("$HIVE_TOKEN_ADDRESS" "$POOL_MANAGER_ADDRESS" \
    "$PRICE_ORACLE_ADDRESS" "$DRAND_VERIFIER_ADDRESS" \
    "$TREASURY_ADDRESS" "$STAKING_ADDRESS" \
    "$GRID_MINING_ADDRESS" "$AUTO_MINER_ADDRESS" "$BUYBACK_ADAPTER_ADDRESS")
  if [ "$DEPLOYMENT_MODE" = "mock" ]; then
    addresses=("$HIVE_TOKEN_ADDRESS" "$POOL_MANAGER_ADDRESS" \
      "$LIQUIDITY_PROVIDER_ADDRESS" "$PRICE_ORACLE_ADDRESS" \
      "$DRAND_VERIFIER_ADDRESS" "$TREASURY_ADDRESS" \
      "$STAKING_ADDRESS" "$GRID_MINING_ADDRESS" \
      "$AUTO_MINER_ADDRESS" "$BUYBACK_ADAPTER_ADDRESS")
  fi
  for address in "${addresses[@]}"; do
    test "$(cast code "$address" --rpc-url "$HIVE_RPC_URL")" != 0x
  done

  check_address "$TREASURY_ADDRESS" 'staking()(address)' "$STAKING_ADDRESS"
  check_address "$TREASURY_ADDRESS" 'gridMining()(address)' "$GRID_MINING_ADDRESS"
  check_address "$TREASURY_ADDRESS" 'poolManager()(address)' "$POOL_MANAGER_ADDRESS"
  check_address "$TREASURY_ADDRESS" 'priceOracle()(address)' "$PRICE_ORACLE_ADDRESS"
  check_address "$TREASURY_ADDRESS" 'bean()(address)' "$HIVE_TOKEN_ADDRESS"
  check_address "$STAKING_ADDRESS" 'treasury()(address)' "$TREASURY_ADDRESS"
  check_address "$STAKING_ADDRESS" 'bean()(address)' "$HIVE_TOKEN_ADDRESS"
  check_address "$GRID_MINING_ADDRESS" 'treasury()(address)' "$TREASURY_ADDRESS"
  check_address "$GRID_MINING_ADDRESS" 'bean()(address)' "$HIVE_TOKEN_ADDRESS"
  check_address "$GRID_MINING_ADDRESS" 'drandVerifier()(address)' "$DRAND_VERIFIER_ADDRESS"
  check_address "$GRID_MINING_ADDRESS" 'feeCollector()(address)' "$OPERATIONS_ADDRESS"
  check_address "$GRID_MINING_ADDRESS" 'autoMiner()(address)' "$AUTO_MINER_ADDRESS"
  check_address "$AUTO_MINER_ADDRESS" 'gridMining()(address)' "$GRID_MINING_ADDRESS"
  check_address "$AUTO_MINER_ADDRESS" 'executor()(address)' "$EXECUTOR_ADDRESS"
  check_address "$TREASURY_ADDRESS" 'buybackAdapter()(address)' "$BUYBACK_ADAPTER_ADDRESS"
  check_address "$BUYBACK_ADAPTER_ADDRESS" 'treasury()(address)' "$TREASURY_ADDRESS"
  check_address "$BUYBACK_ADAPTER_ADDRESS" 'poolManager()(address)' "$POOL_MANAGER_ADDRESS"

  test "$(cast call "$TREASURY_ADDRESS" 'poolConfigSet()(bool)' --rpc-url "$HIVE_RPC_URL")" = true
  test "$(cast call "$GRID_MINING_ADDRESS" 'gameStarted()(bool)' --rpc-url "$HIVE_RPC_URL")" = false
  test "$(cast call "$GRID_MINING_ADDRESS" 'availableRewardFunding()(uint256)' --rpc-url "$HIVE_RPC_URL" | awk '{print $1}')" = "$REWARD_FUNDING"

  echo "Deployment verification passed"
)
```

## 12. Publish the deployment addresses

The frontend and keeper read public registry files. Publishing is manual but should
only happen after every deployment and wiring transaction is confirmed.

```bash
mkdir -p deployments/archive
manifest="deployments/$HIVE_CHAIN_ID.json"

if [ -f "$manifest" ]; then
  cp "$manifest" "deployments/archive/$HIVE_CHAIN_ID-$(date -u +%Y%m%dT%H%M%SZ).json"
fi

jq -n --argjson chain "$HIVE_CHAIN_ID" --arg owner "$DEPLOYER_ADDRESS" \
  --arg mode "$DEPLOYMENT_MODE" --arg token "$HIVE_TOKEN_ADDRESS" \
  --arg manager "$POOL_MANAGER_ADDRESS" --arg lp "${LIQUIDITY_PROVIDER_ADDRESS:-}" \
  --arg hooks "$POOL_HOOK_ADDRESS" --arg oracle "$PRICE_ORACLE_ADDRESS" \
  --arg verifier "$DRAND_VERIFIER_ADDRESS" --arg treasury "$TREASURY_ADDRESS" \
  --arg staking "$STAKING_ADDRESS" --arg mining "$GRID_MINING_ADDRESS" \
  --arg auto "$AUTO_MINER_ADDRESS" --arg buyback "$BUYBACK_ADAPTER_ADDRESS" \
  '{chainId:$chain, owner:$owner, deploymentMode:$mode, token:$token,
    poolManager:$manager, liquidityProvider:(if $lp == "" then null else $lp end),
    poolHooks:$hooks, priceOracle:$oracle, drandVerifier:$verifier,
    treasury:$treasury, staking:$staking, mining:$mining, autoMiner:$auto,
    buybackAdapter:$buyback,
    verified:true, mockAssets:(if $mode == "mock" then true else false end),
    stage:"funded_unstarted",
    verificationMethod:"manual-receipts-and-onchain-state"}' > "$manifest"

for registry in ../src/lib/deployments.json ../keeper/deployments/registry.json; do
  output=$(mktemp "${registry}.XXXXXX")
  jq --slurpfile deployment "$manifest" \
    '.[($deployment[0].chainId | tostring)] = $deployment[0]' \
    "$registry" > "$output"
  mv "$output" "$registry"
done

echo "Published deployment for chain $HIVE_CHAIN_ID"
```

Commit the public manifest and both registry files. Do not commit private environment
files or signing credentials.

## 13. Deploy the frontend/keeper configuration, then start mining

Set `HIVE_CHAIN_ID` and `HIVE_RPC_URL` to the same network in Vercel and Railway.
Redeploy both applications with the updated registry files. Keep the keeper signing
credentials in Railway and ensure its signer matches `EXECUTOR_ADDRESS`.

Only after the frontend and keeper point to the confirmed contracts, start the first
round once:

```bash
cast send "$GRID_MINING_ADDRESS" 'startFirstRound()' \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast call "$GRID_MINING_ADDRESS" 'gameStarted()(bool)' --rpc-url "$HIVE_RPC_URL"
```

The final call should return `true`.

## 14. Minimum activation test

Use one funded test round to verify the complete system:

- A player can deploy to 25 or fewer cells.
- The keeper detects the round end.
- The drand beacon is submitted after publication.
- Settlement creates ETH and HIVE claims.
- Both claim functions work.
- Staking deposits, claims and withdrawals work.
- AutoMiner can execute and stop/refund correctly.
- A vault buyback succeeds only with a valid pool and oracle state.

Keep only one keeper executor active across local and hosted environments. Stop or
coordinate it before manual claims or manual configuration transactions so it does
not race the same signing wallet.
