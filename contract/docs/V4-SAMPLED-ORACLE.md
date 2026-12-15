# Oracle for an existing Uniswap v4 pool

`src/V4SampledOracle.sol` implements `IPriceOracle` without changing the token or
pool. Deploy one instance per exact PoolKey and canonical-compatible PoolManager.
It supports native/token and ERC-20/ERC-20 pool identities, static or dynamic
fees, and arbitrary token decimals. Outputs are raw currency1/currency0 ticks:
conversion to human-readable prices requires both currency decimals.

This is an **experimental sampled oracle**, not Uniswap's Truncated Oracle Hook
and not a complete every-swap TWAP. It intentionally does not clamp prices: price
clamping can conceal real market moves and needs its own risk analysis.

## How history works

Anyone can call `update()`. No caller supplies a price. The oracle reads current
tick and active liquidity through v4 StateLibrary/PoolManager `extsload`.
Each sample ends the previous sample's duration; the previous tick is held
constant between observations. The averaging window produces an arithmetic mean
of those time-weighted ticks (a geometric mean price). Negative means round down.
The calculation interpolates the start of the window, includes elapsed time
since the last observation, and never backdates a newly observed price.

A 256-slot ring bounds storage and reads. Minimum spacing prevents spam from
shortening retained history. Constructor limits ensure the configured window
fits even if everyone updates at the fastest permitted rate.

`isTWAPReady()` is false until sufficient history exists, when the latest sample
is too old, when current active liquidity is below the configured threshold, or
when pool reads fail. `getPriceDeviation()` reverts if unusable and otherwise
returns spot tick, sampled average tick, and absolute PRICE deviation in bps,
saturated at `uint24.max`. It does not report a tick difference as a percentage.

An update after a gap greater than `maxGap` starts fresh history. An update that
observes inadequate liquidity clears history without reverting. If liquidity
returns, a full new window is needed. A missed liquidity dip between samples
cannot be detected retrospectively. There is no admin setter to fabricate prices,
rewrite history, change the pool, or relax the configuration.

## Pool and hook boundaries

PoolManager must implement the canonical v4 storage layout and `extsload`;
arbitrary forks are not automatically compatible. Currency addresses must be
sorted, and the exact fee, spacing and hook must match the initialized pool.

Nonzero hooks are rejected unless the deployer explicitly passes
`reviewedHook=true`. This is an operator acknowledgement, NOT a certification.
Custom accounting may make stored ticks unsuitable for economic pricing. Review
hook upgradeability, hookData, fees and swap restrictions separately. Use an
adapter for a hook's own history if that is the appropriate price source.

The oracle does not interact with token contracts, so decimals do not affect its
math. This does NOT establish swap compatibility for rebasing, fee-on-transfer,
blacklisting or otherwise unusual tokens. HIVE Treasury still requires native
currency0/HIVE currency1; a generic oracle does not make Treasury a token/token
swap engine.

## Forge deployment

From `MineHive/contract`, after loading the chosen network and signer variables:

```bash
# Existing HIVE pool on chain 46630; verify these against the chosen RPC.
export POOL_MANAGER_ADDRESS=0x62D81f7e973486e37cdC66ad5Af7114C6e542692
export HIVE_TOKEN_ADDRESS=0x69dc2209138b1eC5284cD0291331f00DaA0091FD
export POOL_HOOK_ADDRESS=0x0000000000000000000000000000000000000000
export ORACLE_WINDOW=900
export ORACLE_MIN_INTERVAL=10
export ORACLE_MAX_GAP=30
# REQUIRED: choose a positive pool-specific active liquidity threshold.
# v4 liquidity units are NOT token balances or USD. Do not use a placeholder
# threshold as evidence of sufficient economic depth.
read -r -p 'Reviewed minimum active liquidity (raw v4 liquidity units): ' ORACLE_MIN_LIQUIDITY
export ORACLE_MIN_LIQUIDITY

forge create src/V4SampledOracle.sol:V4SampledOracle \
  --rpc-url "$HIVE_RPC_URL" --chain "$HIVE_CHAIN_ID" \
  --account "$HIVE_ACCOUNT" --broadcast \
  --constructor-args "$POOL_MANAGER_ADDRESS" \
  "(0x0000000000000000000000000000000000000000,$HIVE_TOKEN_ADDRESS,30000,200,$POOL_HOOK_ADDRESS)" \
  "$ORACLE_WINDOW" "$ORACLE_MIN_INTERVAL" "$ORACLE_MAX_GAP" \
  "$ORACLE_MIN_LIQUIDITY" false

# After confirming the successful creation receipt:
read -r -p 'Confirmed V4SampledOracle address: ' PRICE_ORACLE_ADDRESS
export PRICE_ORACLE_ADDRESS
cast call "$PRICE_ORACLE_ADDRESS" 'poolId()(bytes32)' --rpc-url "$HIVE_RPC_URL"
cast send "$PRICE_ORACLE_ADDRESS" 'update()' \
  --rpc-url "$HIVE_RPC_URL" --account "$HIVE_ACCOUNT"
```

For this exact HIVE configuration the poolId must be
`0x2e78c41c0e277767aa7ee9d6b1b76443760607a2dd5854ec9311dbea8210fb4d`.
For other tokens, replace the entire PoolKey and manager; never reuse a poolId
from a different pool. The example 15-minute/10-second/30-second parameters are
for testing, not production security recommendations.

Use PRICE_ORACLE_ADDRESS when constructing Treasury. Its oracle is immutable;
an already deployed Treasury cannot simply be pointed at this new instance.
Warmup need not start before Treasury exists, but buybacks must wait for readiness.

## Keeper integration

The keeper has opt-in sampling support:

```bash
export HIVE_SAMPLED_ORACLE_ADDRESS="$PRICE_ORACLE_ADDRESS"
# Add to the existing keeper command if you prefer a CLI flag:
# --sampled-oracle "$PRICE_ORACLE_ADDRESS"
```

Set this variable in Railway alongside existing keeper configuration and redeploy
with the updated code. No Docker change is required: the variable is inherited
by the keeper process. On startup it verifies that this address matches Treasury's
`priceOracle()`. Leave it unset for other oracle implementations.

The keeper plans `update()` only when `needsUpdate()` is true. Dry-run mode only
prints planned actions. Execution mode sends a gas-paying transaction per due
sample. The signer needs ongoing native funds. Sampling is independent of rounds
and continues before the first round. Maintenance read errors do not block round
planning. Existing keeper polling/RPC/transaction time must remain comfortably
below maxGap; missed deadlines require another warmup. A just-matured oracle may
allow a buyback on the following keeper cycle.

```bash
cast call "$PRICE_ORACLE_ADDRESS" 'isTWAPReady()(bool)' --rpc-url "$HIVE_RPC_URL"
cast call "$PRICE_ORACLE_ADDRESS" 'getPriceDeviation()(int24,int24,uint24)' \
  --rpc-url "$HIVE_RPC_URL"
```

## Security and rollout

A single thin pool can be manipulated, including around sampling times. Frequent
permissionless updates, time averaging and liquidity thresholds do not eliminate
this. A long price excursion between updates may never appear in this history.
A measured sampled average is not an independent fair value feed. Test multi-block
attacks and real swap execution before enabling valuable buybacks.

Treasury currently may spend the whole vaulted balance. This implementation does
NOT add buyback size caps, economic depth estimation, sequencer monitoring or
hook-specific execution support. Those controls and production review remain
required work; do not treat a ready flag as production approval. No live contract
is deployed by adding this source or documentation.
