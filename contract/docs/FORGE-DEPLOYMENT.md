# Deploy one contract at a time with Forge

Python is optional deployment automation: it runs Forge, checks receipts, and
publishes addresses. This guide uses **Forge for deployment, cast for contract
calls, and jq for public address files**. No Python deployment command is needed.

This creates a fresh **development stack** with a fixed-supply mock token, a
dedicated Uniswap v4 PoolManager, and an administrator-controlled mock oracle.
For an existing Launchpad-issued HIVE token, start with
[the Launchpad integration guide](LAUNCHPAD-HIVE.md), which replaces steps 3–7
and supplies the real-token verification variables for steps 8–15.
Old stakes, rewards, and liquidity remain in the previous contracts.

Run the blocks in order in the **same Bash terminal**. Each `--broadcast` or
`cast send` sends a real transaction. Wait for its successful receipt before
continuing. Save the transaction hashes and addresses. If a step fails, stop
there; do not redeploy contracts that already succeeded. An interrupted older
`forge script` broadcast is a separate sequence: finish or abandon that sequence
deliberately before starting this fresh deployment.

## 1. Choose the network and signer

Stop the old keeper, especially if it uses the deployment wallet. From MineHive,
create `.env.network` from `.env.network.example` **only if it does not already
exist**, then edit its `HIVE_CHAIN_ID` and `HIVE_RPC_URL`. Use a browser-safe RPC
because the frontend also reads these settings. Do not source an old contract
`.env` afterward and accidentally replace the selected network.

```bash
cd /root/web3_projects/MineHive/contract
export PATH=/root/.foundry/bin:$PATH
set -a
source ../.env.network
set +a

export HIVE_ACCOUNT=evm-testnet
export DEPLOYER_ADDRESS="$(cast wallet address --account "$HIVE_ACCOUNT")"
export OPERATIONS_ADDRESS="$DEPLOYER_ADDRESS"
export EXECUTOR_ADDRESS="$DEPLOYER_ADDRESS"

test "$(cast chain-id --rpc-url "$HIVE_RPC_URL")" = "$HIVE_CHAIN_ID"
cast balance "$DEPLOYER_ADDRESS" --rpc-url "$HIVE_RPC_URL"
forge build
forge test --no-match-contract 'Testnet.*ForkTest'
```

Enter the keystore password locally whenever prompted. The executor must match
the wallet that will sign keeper transactions. Fund the deployer on the chosen
chain: the pool requires **0.002 native coin upfront, plus gas for all steps**.
Unused seed value is refunded only after the liquidity transaction executes.

Check each command's exit status before continuing, including the chain-ID test.
The helper below records a confirmed `Deployed to:` address after each deployment
and confirms that code exists there. It does not deploy or predict an address.

```bash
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

For example, `set_address HIVE_TOKEN_ADDRESS` asks you to paste the successful
token deployment address and exports it for subsequent commands. Confirm its
transaction using `cast receipt TRANSACTION_HASH --rpc-url "$HIVE_RPC_URL"`;
the receipt must show success, and its contract address must match.

## 2. Check chain capabilities without deploying

The protocol needs Cancun transient storage and the precompiles used by the
drand verifier. Run the read-only probe before spending deployment funds:

```bash
PROBE_CODE=$(forge inspect src/testnet/NetworkProbe.sol:NetworkProbe bytecode)
VERIFIER_CODE=$(forge inspect src/DrandVerifier.sol:DrandVerifier bytecode)
PROBE_ARGS=$(cast abi-encode 'constructor(bytes)' "$VERIFIER_CODE")
cast call --rpc-url "$HIVE_RPC_URL" --gas-limit 12000000 \
  --create "${PROBE_CODE}${PROBE_ARGS#0x}"
```

Expected result is a 32-byte word ending in `01`. Stop if this fails. Some RPCs
disable creation-style `eth_call`; use a provider that supports it. This probe
does not establish chain finality or validate the economics.

## 3. Set the development pool and funding variables

These match the small-pool defaults in `DeployStack.s.sol`. Token values assume
18 decimals; the initial ratio is approximately 100,000 HIVE per native coin.

```bash
export MOCK_ASSETS=true
export POOL_HOOKS=0x0000000000000000000000000000000000000000
export EXPECTED_TOKEN_SUPPLY=1000000000000000000000000000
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
```

The reward amount is 100 million mock HIVE, 10% of the one-billion supply.
This mock allocation models funding; it is not an actual developer market purchase.

## 4. Deploy the mock HIVE token

```bash
forge create src/testnet/LaunchpadHiveMock.sol:LaunchpadHiveMock \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$DEPLOYER_ADDRESS"
set_address HIVE_TOKEN_ADDRESS

cast call "$HIVE_TOKEN_ADDRESS" 'totalSupply()(uint256)' --rpc-url "$HIVE_RPC_URL"
cast call "$HIVE_TOKEN_ADDRESS" 'balanceOf(address)(uint256)' \
  "$DEPLOYER_ADDRESS" --rpc-url "$HIVE_RPC_URL"
```

Both values should initially be `1000000000000000000000000000`: one billion HIVE.

## 5. Deploy a fresh PoolManager

This creates our own v4 instance; it is not the chain's canonical Uniswap address.

```bash
forge create lib/v4-core/src/PoolManager.sol:PoolManager \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$DEPLOYER_ADDRESS"
set_address POOL_MANAGER_ADDRESS
```

## 6. Deploy the liquidity helper and seed its pool

```bash
forge create src/testnet/TestnetPoolLiquidity.sol:TestnetPoolLiquidity \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$POOL_MANAGER_ADDRESS" "$HIVE_TOKEN_ADDRESS" \
    "$POOL_FEE_PIPS" "$POOL_TICK_SPACING"
set_address LIQUIDITY_PROVIDER_ADDRESS

# Read-only simulation captures the initial tick before initialization.
export POOL_INITIAL_TICK="$(cast call "$LIQUIDITY_PROVIDER_ADDRESS" \
  'initialize(uint160)(int24)' "$POOL_INITIAL_SQRT_PRICE_X96" \
  --from "$DEPLOYER_ADDRESS" --rpc-url "$HIVE_RPC_URL" | awk '{print $1}')"
test -n "$POOL_INITIAL_TICK"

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

Confirm every receipt, especially `modify`: successful initialization alone does
not mean the pool has liquidity. Do not initialize the same pool twice. Keep the
captured tick if resuming later; for these exact defaults it is 115135.

## 7. Deploy and configure the mock oracle

```bash
forge create src/testnet/MockPriceOracle.sol:MockPriceOracle \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast
set_address PRICE_ORACLE_ADDRESS

cast send "$PRICE_ORACLE_ADDRESS" 'setPrice(int24,int24,bool)' \
  "$POOL_INITIAL_TICK" "$POOL_INITIAL_TICK" true \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
```

This is static test pricing. It does not automatically track subsequent swaps
and must be replaced with a reviewed oracle for production.

## 8. Deploy DrandVerifier

```bash
forge create src/DrandVerifier.sol:DrandVerifier \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast
set_address DRAND_VERIFIER_ADDRESS
```

## 9. Deploy Treasury

```bash
forge create src/Treasury.sol:Treasury \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$HIVE_TOKEN_ADDRESS" "$BUYBACK_THRESHOLD_WEI" \
    "$POOL_MANAGER_ADDRESS" "$PRICE_ORACLE_ADDRESS"
set_address TREASURY_ADDRESS
```

## 10. Deploy Staking

```bash
forge create src/Staking.sol:Staking \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$HIVE_TOKEN_ADDRESS" "$TREASURY_ADDRESS"
set_address STAKING_ADDRESS
```

## 11. Deploy GridMining

```bash
forge create src/GridMining.sol:GridMining \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$DRAND_VERIFIER_ADDRESS" "$HIVE_TOKEN_ADDRESS" \
    "$TREASURY_ADDRESS" "$OPERATIONS_ADDRESS"
set_address GRID_MINING_ADDRESS
```

Current source uses 60-second rounds, a **30-second drand buffer**, 11 seconds
for result display and a five-second next-round countdown. A different chain
does not change these constants.

## 12. Deploy AutoMiner

```bash
forge create src/AutoMiner.sol:AutoMiner \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$GRID_MINING_ADDRESS" "$EXECUTOR_ADDRESS" 0 0
set_address AUTO_MINER_ADDRESS
```

The two zeros disable percentage and flat executor fees for this development
deployment. The executor still needs native coin to pay transaction gas.

## 13. Connect the contracts and fund mining

```bash
cast send "$TREASURY_ADDRESS" 'setStaking(address)' "$STAKING_ADDRESS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
cast send "$TREASURY_ADDRESS" 'setGridMining(address)' "$GRID_MINING_ADDRESS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
cast send "$GRID_MINING_ADDRESS" 'setAutoMiner(address)' "$AUTO_MINER_ADDRESS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
cast send "$TREASURY_ADDRESS" 'setPoolConfig(uint24,int24,address)' \
  "$POOL_FEE_PIPS" "$POOL_TICK_SPACING" "$POOL_HOOKS" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"

cast send "$HIVE_TOKEN_ADDRESS" 'approve(address,uint256)' \
  "$GRID_MINING_ADDRESS" "$REWARD_FUNDING" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
cast send "$GRID_MINING_ADDRESS" 'fundRewards(uint256)' "$REWARD_FUNDING" \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
cast send "$HIVE_TOKEN_ADDRESS" 'approve(address,uint256)' \
  "$GRID_MINING_ADDRESS" 0 \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
```

Do not repeat `fundRewards` after it has succeeded; doing so transfers another
`REWARD_FUNDING` base units again. Rounds remain unstarted until the final activation step.

## 14. Verify and publish the public addresses

First check the successful receipts from **all** deployments and configuration
transactions, including pool seeding for mock assets. For an existing Launchpad
pool, verify its launch receipt and exact PoolKey instead. The following block then verifies code,
ownership, key links, token supply, funding and unstarted status on the selected
RPC before publishing. It is an operator verification flow, not a security audit.
Install `jq` if unavailable. It writes no RPC URLs or signing credentials.

```bash
(
  set -euo pipefail
  test "$(cast chain-id --rpc-url "$HIVE_RPC_URL")" = "$HIVE_CHAIN_ID"
  check_address() {
    local actual
    actual=$(cast call "$1" "$2" --rpc-url "$HIVE_RPC_URL")
    test "${actual,,}" = "${3,,}"
  }
  test "$MOCK_ASSETS" = true || test "$MOCK_ASSETS" = false
  extra_contracts=()
  owned_pool_contracts=()
  if [ "$MOCK_ASSETS" = true ]; then
    extra_contracts=("$LIQUIDITY_PROVIDER_ADDRESS")
    owned_pool_contracts=("$POOL_MANAGER_ADDRESS" "$LIQUIDITY_PROVIDER_ADDRESS" "$PRICE_ORACLE_ADDRESS")
  else
    extra_contracts=("$POOL_HOOKS")
  fi
  for address in "$HIVE_TOKEN_ADDRESS" "$POOL_MANAGER_ADDRESS" \
    "${extra_contracts[@]}" "$PRICE_ORACLE_ADDRESS" \
    "$DRAND_VERIFIER_ADDRESS" "$TREASURY_ADDRESS" "$STAKING_ADDRESS" \
    "$GRID_MINING_ADDRESS" "$AUTO_MINER_ADDRESS"; do
    test "$(cast code "$address" --rpc-url "$HIVE_RPC_URL")" != 0x
  done
  for address in "${owned_pool_contracts[@]}" "$TREASURY_ADDRESS" "$STAKING_ADDRESS" \
    "$GRID_MINING_ADDRESS" "$AUTO_MINER_ADDRESS"; do
    check_address "$address" 'owner()(address)' "$DEPLOYER_ADDRESS"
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
  check_address "$TREASURY_ADDRESS" 'poolHooks()(address)' "$POOL_HOOKS"
  test "$(cast call "$TREASURY_ADDRESS" 'poolFee()(uint24)' --rpc-url "$HIVE_RPC_URL" | awk '{print $1}')" = "$POOL_FEE_PIPS"
  test "$(cast call "$TREASURY_ADDRESS" 'poolTickSpacing()(int24)' --rpc-url "$HIVE_RPC_URL" | awk '{print $1}')" = "$POOL_TICK_SPACING"
  test "$(cast call "$TREASURY_ADDRESS" 'poolConfigSet()(bool)' --rpc-url "$HIVE_RPC_URL")" = true
  test "$(cast call "$GRID_MINING_ADDRESS" 'gameStarted()(bool)' --rpc-url "$HIVE_RPC_URL")" = false
  test "$(cast call "$GRID_MINING_ADDRESS" 'availableRewardFunding()(uint256)' --rpc-url "$HIVE_RPC_URL" | awk '{print $1}')" = "$REWARD_FUNDING"
  test "$(cast call "$HIVE_TOKEN_ADDRESS" 'totalSupply()(uint256)' --rpc-url "$HIVE_RPC_URL" | awk '{print $1}')" = "$EXPECTED_TOKEN_SUPPLY"

  mkdir -p deployments/archive
  manifest="deployments/$HIVE_CHAIN_ID.json"
  if [ -f "$manifest" ]; then
    cp "$manifest" "deployments/archive/$HIVE_CHAIN_ID-$(date -u +%Y%m%dT%H%M%SZ).json"
  fi
  jq -n --argjson chain "$HIVE_CHAIN_ID" --arg owner "$DEPLOYER_ADDRESS" \
    --arg token "$HIVE_TOKEN_ADDRESS" --arg manager "$POOL_MANAGER_ADDRESS" \
    --arg lp "${LIQUIDITY_PROVIDER_ADDRESS:-}" --argjson mock "$MOCK_ASSETS" \
    --arg hooks "$POOL_HOOKS" --arg oracle "$PRICE_ORACLE_ADDRESS" \
    --arg verifier "$DRAND_VERIFIER_ADDRESS" --arg treasury "$TREASURY_ADDRESS" \
    --arg staking "$STAKING_ADDRESS" --arg mining "$GRID_MINING_ADDRESS" \
    --arg auto "$AUTO_MINER_ADDRESS" \
    '{chainId:$chain, owner:$owner, token:$token, poolManager:$manager,
      liquidityProvider:(if $lp == "" then null else $lp end), poolHooks:$hooks, priceOracle:$oracle, drandVerifier:$verifier,
      treasury:$treasury, staking:$staking, mining:$mining, autoMiner:$auto,
      verified:true, mockAssets:$mock, stage:"funded_unstarted",
      verificationMethod:"manual-receipts-and-onchain-state"}' > "$manifest"
  for registry in ../src/lib/deployments.json ../keeper/deployments/registry.json; do
    output=$(mktemp "${registry}.XXXXXX")
    jq --slurpfile deployment "$manifest" \
      '.[($deployment[0].chainId | tostring)] = $deployment[0]' \
      "$registry" > "$output"
    mv "$output" "$registry"
  done
  echo "Published confirmed deployment for chain $HIVE_CHAIN_ID"
)
```

Continue only if that block succeeds. It replaces this chain's registry entry
and preserves entries for other chains. Commit the public manifest and both
registries so hosted builds receive the new addresses. Do not commit private
environment files. The registries are what the frontend and keeper read;
editing a contract `.env` alone does not update their addresses.

## 15. Rebuild the frontend, restart the keeper, then activate

Set `HIVE_CHAIN_ID` and `HIVE_RPC_URL` to the same network in Vercel and Railway,
then redeploy both with the updated registries. Keep keeper signing credentials
in Railway, and confirm its signer matches `EXECUTOR_ADDRESS`. Update optional
WSS endpoints to the chosen chain, or leave them unset for HTTP polling.

For local frontend use, from MineHive run `npm run dev`; Vite reads `.env.network`.
Use the [Railway keeper guide](../../keeper/docs/RAILWAY-KEEPER.md) or
[local keeper guide](../../keeper/docs/LOCAL-RUN.md) to run the existing keeper.
The keeper is a Python application; using Forge for deployment does not change
its runtime. `awaiting_first_round` before activation is expected.

Once the frontend points to the new contracts and the keeper is ready, run:

```bash
cast send "$GRID_MINING_ADDRESS" 'startFirstRound()' \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
cast call "$GRID_MINING_ADDRESS" 'gameStarted()(bool)' --rpc-url "$HIVE_RPC_URL"
```

The final call should return `true`. Start only once. Test a funded round, result
settlement, claims, staking rewards and AutoMiner before considering the stack
ready for wider testnet participation.
