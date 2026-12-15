# Deploy MineHive with your launched HIVE token

Run these steps in one Bash terminal. You need Foundry, `jq`, a funded signer,
and an HIVE token already launched in a **native/HIVE pool** on the same chain.
Stop the keeper before deploying. This creates new MineHive contracts; existing
positions remain in the old contracts.

## 1. Set your variables

Replace every `REPLACE_...` value below. Use base units: 1,000 HIVE with 18 decimals
is `1000000000000000000000`. Oracle settings are your choices, not pool data.

```bash
cd /root/web3_projects/MineHive/contract
export PATH=/root/.foundry/bin:$PATH

# Network: load the chain ID and RPC you selected in MineHive/.env.network.
set -a
source ../.env.network
set +a

# Signer and existing launch.
export HIVE_ACCOUNT="evm-testnet"
export DEPLOYER_ADDRESS="$(cast wallet address --account "$HIVE_ACCOUNT")"
export OPERATIONS_ADDRESS="$DEPLOYER_ADDRESS"
export EXECUTOR_ADDRESS="$DEPLOYER_ADDRESS"
export HIVE_TOKEN_ADDRESS="0x53a9cda195809122edb86a37628161c4927d19cb"
export LAUNCHPAD_FACTORY="0x9c91D959E6EF8aC61502221e4Ab34c9202dDd864"
export HIVE_LAUNCH_TX="0x2a5af97eb8ffdb1f350cb8f1cfbb97236c5a25b31f9f9fc4e5e546eb9c617af6"

# Initial testnet allocation: 158,400 HIVE (1,440 round budgets).
export REWARD_FUNDING=158400000000000000000000
# Trigger buybacks once the vault reaches 0.001 native coin.
export BUYBACK_THRESHOLD_WEI=1000000000000000

# Testnet sampled oracle: 15-minute window; submit updates every 10 seconds.
export ORACLE_WINDOW=900
export ORACLE_MIN_INTERVAL=10
export ORACLE_MAX_GAP=30
# Provisional testnet floor in raw v4 liquidity units, not token units.
export ORACLE_MIN_LIQUIDITY=1000000000000000
# Keep false until compatibility with the actual deployed hook is reviewed.
export REVIEWED_HOOK=true

export ZERO_ADDRESS=0x0000000000000000000000000000000000000000
export MOCK_ASSETS=false
unset LIQUIDITY_PROVIDER_ADDRESS
```

These are initial **testnet settings**:

| Setting | Value and purpose |
| --- | --- |
| Reward funding | 158,400 HIVE: 1,440 round budgets of 110 HIVE, approximately one day at continuous one-minute rounds. Actual wall-clock coverage depends on round transitions. Acquire this inventory before funding. |
| Buyback threshold | 0.001 native coin accumulated in Treasury. This is a trigger, not a maximum buyback size. |
| Oracle window | 900 seconds (15 minutes of sample history before readiness). |
| Sample interval / maximum gap | Update every 10 seconds; a gap greater than 30 seconds resets history. |
| Liquidity floor | `10^15` raw v4 liquidity units: a provisional testnet value. Check it against this pool's active liquidity before deploying; it does not establish economic depth or manipulation resistance. |
| Hook review | `false` until the actual hook integration is reviewed. A nonzero hook makes oracle deployment revert while this remains false. Change to `true` only after that review; setting it is not a certification. |

The executor must be the keeper signer. The timing values satisfy the oracle's
constructor constraints. The sampled oracle is experimental, not an every-swap
TWAP. These settings do not establish production readiness.

## 2. Read the existing pool automatically

```bash
# Only writes public pool variables after successful discovery.
bash scripts/discover-launchpad-pool.sh > /tmp/minehive-pool.env && source /tmp/minehive-pool.env
```

**Stop if discovery fails.** The helper reads the factory and the PoolManager's
`Initialize` event in your launch receipt. It checks the token, native quote,
hook and pool ID, then sets the manager, fee, tick spacing, hook, PoolKey and
expected token supply. You do not enter these manually. It sends no transactions.

## 3. Check the network and build

```bash
test "$(cast chain-id --rpc-url "$HIVE_RPC_URL")" = "$HIVE_CHAIN_ID"
cast balance "$DEPLOYER_ADDRESS" --rpc-url "$HIVE_RPC_URL"
forge build
forge test --no-match-contract 'Testnet.*ForkTest'

PROBE_CODE=$(forge inspect src/testnet/NetworkProbe.sol:NetworkProbe bytecode)
VERIFIER_CODE=$(forge inspect src/DrandVerifier.sol:DrandVerifier bytecode)
PROBE_ARGS=$(cast abi-encode 'constructor(bytes)' "$VERIFIER_CODE")
cast call --rpc-url "$HIVE_RPC_URL" --gas-limit 12000000 \
  --create "${PROBE_CODE}${PROBE_ARGS#0x}"
```

Continue only when checks pass and the probe returns a 32-byte word ending in
`01`. Every command below using `--broadcast` or `cast send` sends a transaction.
Wait for its successful receipt before the next command.

## 4. Deploy DrandVerifier

After each deployment, replace `PASTE_DEPLOYED_ADDRESS` with its **Deployed to**
address before running the export. Save each address and transaction hash.

```bash
forge create src/DrandVerifier.sol:DrandVerifier \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast
export DRAND_VERIFIER_ADDRESS="0x1DAD03dfAaFA2C48724a724F2Aad35Dd6f54aAef"
```

## 5. Deploy the oracle

```bash
forge create src/V4SampledOracle.sol:V4SampledOracle \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$POOL_MANAGER_ADDRESS" "$POOL_KEY" \
    "$ORACLE_WINDOW" "$ORACLE_MIN_INTERVAL" "$ORACLE_MAX_GAP" \
    "$ORACLE_MIN_LIQUIDITY" "$REVIEWED_HOOK"
export PRICE_ORACLE_ADDRESS="0xf73a7124596967677EBF7b3dcaf97eF413BE91eB"

```

## 6. Deploy Treasury, Staking, GridMining and AutoMiner

Run each deployment and its address export in order. AutoMiner's two zero
arguments disable executor fees; its signer still needs gas.

```bash
forge create src/Treasury.sol:Treasury \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$HIVE_TOKEN_ADDRESS" "$BUYBACK_THRESHOLD_WEI" \
    "$POOL_MANAGER_ADDRESS" "$PRICE_ORACLE_ADDRESS"
export TREASURY_ADDRESS="0xCfA81B0c22843c6fA6486a813E23D72C9E94DAe8"

forge create src/Staking.sol:Staking \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$HIVE_TOKEN_ADDRESS" "$TREASURY_ADDRESS"
export STAKING_ADDRESS="0x04232A2d545E6C5e03736bF6E02826460eC9d9C9"

forge create src/GridMining.sol:GridMining \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$DRAND_VERIFIER_ADDRESS" "$HIVE_TOKEN_ADDRESS" \
    "$TREASURY_ADDRESS" "$OPERATIONS_ADDRESS"
export GRID_MINING_ADDRESS="0xc25f77365F881Dec3A4e7a48a9a8F232047B1a1c"

forge create src/AutoMiner.sol:AutoMiner \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$GRID_MINING_ADDRESS" "$EXECUTOR_ADDRESS" 0 0
export AUTO_MINER_ADDRESS="0x9Ab7a9915Cb942caA46B885fdc47b32604B7001f"
```

## 7. Connect the contracts and deposit rewards

Acquire enough HIVE for `REWARD_FUNDING` first. Launching does not automatically
give you a reward allocation; MineHive distributes funded tokens and cannot mint
more. Check your balance:

```bash
cast call "$HIVE_TOKEN_ADDRESS" 'balanceOf(address)(uint256)' \
  "$DEPLOYER_ADDRESS" --rpc-url "$HIVE_RPC_URL"
```

Then run:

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
cast call "$GRID_MINING_ADDRESS" 'availableRewardFunding()(uint256)' \
  --rpc-url "$HIVE_RPC_URL"
```

Available funding should equal `REWARD_FUNDING` for this new deployment.
Do not repeat a successful `fundRewards` call: it deposits more tokens each time.

## 8. Warm up the oracle and check buybacks

```bash
cast call "$PRICE_ORACLE_ADDRESS" 'poolId()(bytes32)' --rpc-url "$HIVE_RPC_URL"
cast send "$PRICE_ORACLE_ADDRESS" 'update()' \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
cast call "$PRICE_ORACLE_ADDRESS" 'isTWAPReady()(bool)' --rpc-url "$HIVE_RPC_URL"
```

The oracle pool ID must match `$LAUNCH_POOL_ID`. Keep calling `update()` no sooner
than `ORACLE_MIN_INTERVAL` and no later than `ORACLE_MAX_GAP`, for at least
`ORACLE_WINDOW` seconds. Arrange an updater; the mining keeper is not assumed to
provide one. Readiness must return `true`. Insufficient liquidity or a long gap
resets history.

Validate Treasury buybacks against this hooked pool on a fork or controlled
testnet before activation. Its default 5% tolerance must cover hook tax, price
impact and price movement; its quote does not explicitly deduct hook tax.
Launchpad's launch-buy adapter is not a MineHive Treasury buyback adapter.

## 9. Publish the addresses and start mining

Run **only the verification/publication block in
[Forge guide step 14](FORGE-DEPLOYMENT.md#14-verify-and-publish-the-public-addresses)**
in this same terminal. Keep `MOCK_ASSETS=false`. This verifies the wiring and
funding, then updates:

- `contract/deployments/<chain-id>.json`
- `src/lib/deployments.json`
- `keeper/deployments/registry.json`

Set the same `HIVE_CHAIN_ID` and `HIVE_RPC_URL` for the frontend and keeper.
Redeploy both with the updated registries, ensure the keeper signer matches
`EXECUTOR_ADDRESS`, then activate once:

```bash
cast send "$GRID_MINING_ADDRESS" 'startFirstRound()' \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
cast call "$GRID_MINING_ADDRESS" 'gameStarted()(bool)' --rpc-url "$HIVE_RPC_URL"
```

The final call should return `true`. Check settlement, claims, staking and
AutoMiner on the new deployment before inviting users.
