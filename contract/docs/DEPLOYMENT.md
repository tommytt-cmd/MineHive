# HIVE testnet token, Uniswap v4 pool and protocol

Scripts target Elysium **99801** and the supplied PoolManager
`0x460dC65500ab1CA1d61100c47DDeA23a6FFDE8C7`. No testnet transaction has been
broadcast by this implementation. Montra's live chain 99901 is a separate target.

## Token and circulation removal

`LaunchpadHiveMock` is a plain 18-decimal ERC20 with a constructor-only 1 billion
supply, approvals and transfers. It has no owner, later minting, burn function
or oracle methods. The initial allocation goes to TEST_TOKEN_RECIPIENT; this
is test inventory, not evidence of developer market purchases or a launchpad
launch. It deliberately does not simulate optional launchpad holder rewards.

Treasury transfers 90% of buyback output to fixed
`0x000000000000000000000000000000000000dEaD` and 10% to existing stakers. With
no stakers, all output goes to that address. Staking uses the same sink for
new donated yield when nobody is staking, preserving old pending rewards.
ERC20 totalSupply stays constant; balances at the sink are removed from
circulation. This assumes a normal ERC20 with no confiscation or rebase powers.
Checked transfers reject short/fee-on-transfer delivery. Treasury's legacy
`totalBurned` ABI counts its own sink transfers; `totalSentToSink` is its clearer
alias. Staking exposes its separate counter. Do not subtract both counters and
the sink's balance from circulating supply: that would count the same removal
twice. Neither counter includes unrelated users' direct transfers to the sink.

Treasury constructor arguments are now:
`(token, buybackThresholdWei, poolManager, priceOracle)`.
The oracle is a separate immutable contract, not a token extension. Production
oracle freshness, pool binding and TWAP maturity still require implementation
and review. `MockPriceOracle` is administrator-supplied test data, not a real TWAP.

## Prepare

Run commands from `MineHive/contract`. Copy `.env.example` to `.env`, fill in the
public addresses and explicit economic/pool parameters, and load it into the
shell. No private key belongs in this file. Use an encrypted Foundry keystore.
DEPLOYER_ADDRESS must match the signing account and have native testnet funds.
The template now contains recommended testnet-only fee, price and seed settings.
The selected account is evm-testnet; use its public address for the four test roles.
The confirmed test wallet is `0xD47BbFac6b4a118800Db9734A7ca933029938c64`.
Enter its keystore password only in your local terminal when signing.
The wallet must hold enough native coin for the seed plus deployment gas.

1. **Deploy a test token** (dry run first):

```sh
forge script script/DeployLaunchpadMock.s.sol:DeployLaunchpadMock \
  --rpc-url "$HIVE_RPC_URL" --sender "$DEPLOYER_ADDRESS" -vvv --account evm-testnet --broadcast --slow
```

An explicit `--account evm-testnet --broadcast --slow` submits the transactions.
After confirming the receipt, put the actual token address in HIVE_TOKEN_ADDRESS.
The mock token has no relation to any token with the same name on a launchpad.

2. **Initialize and seed the test v4 pool**:

```sh
forge script script/DeployTestnetPool.s.sol:DeployTestnetPool \
  --rpc-url "$HIVE_RPC_URL" --sender "$DEPLOYER_ADDRESS" -vvv
```

This creates an owner-controlled LP helper, initializes a native/token pool,
approves the helper for at most POOL_MAX_TOKEN_INPUT_WEI, adds the specified
liquidity with bounded native/token settlement, clears the approval, and deploys
a separate mock price oracle. PoolKey has native currency0, test token currency1,
static POOL_FEE_PIPS, POOL_TICK_SPACING and no hooks. This is a **real v4 pool**,
not MockPoolManager and not a replica of Montra's dynamic-fee launch hook.
It checks chain, code, price range, tick alignment, seed budgets/balances and that
the selected pool is uninitialized before broadcast simulation. Initial price
must lie inside the seed range. The fee is in pips: 3000 means 0.3%, not 3%.

`sqrtPriceX96 = sqrt(raw token units / raw native units) * 2^96`. LP liquidity
is a v4 liquidity value, not a token amount. Choose the initial price, fee,
range and size together; seed budgets are maxima and excess native value is
refunded. A fixture example only (not an economic recommendation) is fee 3000,
spacing 60, sqrtPriceX96 79228162514264337593543950336, ticks -600/600 and
liquidity 10000000000000000000000. That fixture seeds about 296 coins and 296
tokens, so use suitable test budgets and sufficient native test balance.

The LP position belongs to the helper; its owner can add/remove using
`modify((int24,int24,int256,bytes32),uint256)`, with the same range and salt.
Negative liquidityDelta removes liquidity and pays the owner. This helper is
for owner-operated test positions, not public liquidity custody. Do not give
another address its ownership unless that transfer is intended.

The recommended demo template explicitly sets MOCK_ORACLE_READY=true to exercise
buybacks using administrator-supplied prices. This does not validate an oracle or
build a TWAP. Set it false to keep buybacks inactive. Record the printed LP helper
and oracle addresses after verified receipts and put the oracle address in
PRICE_ORACLE_ADDRESS. Updating ticks is a manual test action and does not track
swaps or enforce freshness.

### Recommended testnet plan

The selected values are in `.env.example` and `deployments/testnet-plan.json`.
Initial ratio: 100,000 HIVE/native; fee: 3000 pips (0.3%); spacing: 60; sqrtPriceX96:
25054144837504793118641380156960; ticks: 113940 through 116340; liquidity:
10000000000000000000. Seed budgets are capped at 0.002 native coin and 250 HIVE.
A 0.00001 native-coin buyback threshold keeps the demo trade small relative to this
pool. The wallet preflight returned 0.007899906552462019 native coin; the smaller
seed budget leaves the remainder for gas, subject to live fee estimates. The token
deployment dry run estimated 656,297 gas (0.000131259400656297 native at its
estimated maximum fee); later stages need separate estimates. Executor fees are zero for functional testing. These synthetic test prices
and fee settings are not production valuation or fee policy. The default large
fixture above remains only a separate local-test example.

3. **Deploy and wire the protocol**:

```sh
forge script script/DeployProtocol.s.sol:DeployProtocol \
  --rpc-url "$HIVE_RPC_URL" --sender "$DEPLOYER_ADDRESS" -vvv
```

Deploys DrandVerifier, Treasury, Staking, GridMining and AutoMiner from compiled
artifacts. Validates token metadata, separate oracle getters, operators, threshold
and fees. Wires Treasury→Staking, Treasury→Mining and Mining→AutoMiner; constructors
supply reverse links. Leaves ownership with the deployer. It does not approve
reward funding, fund rewards, set pool parameters or start mining.

The script writes `deployments/99801.json` during simulation. It is not proof of
successful broadcast. Archive a simulated manifest before another run. After
broadcast, verify every receipt, deployed bytecode, owner and reciprocal link
before using the manifest in the frontend. Broadcasts contain multiple separate
transactions: inspect partial successes before resuming; do not blindly repeat
pool initialization or deploy everything again after a partial failure.

4. **Configure and test** (separate explicit operator transactions):

For the confirmed deployment, follow [keeper and first-round activation](TESTNET-ACTIVATION.md).

- Set Treasury pool config to the actual test fee, spacing and address(0) hooks.
- Set mock oracle ticks/readiness only for simulated pricing tests. A real price
  feed is required for real-value use. Do not treat readiness=true as market proof.
- Approve and fund GridMining from test inventory, then startFirstRound. Production
  reward funding must come from developer purchases of existing HIVE.
- Run keeper dry-run with confirmed addresses; then use the executor signer.
- Complete rounds, beacon relay, settlement, ETH/HIVE claims, AutoMiner refunds,
  actual v4 buybacks, 90/10 sink/yield allocation, staking withdrawal and claims.
- Verify token totalSupply is unchanged and sink balance increases. Record hashes.

## Local validation and limits

`forge test --offline -vv` includes upstream PoolManager deployment, a real pool,
liquidity add/remove, Treasury swaps using a token without burn(), sink/yield
allocation and input-limit rollback. The price oracle in those tests is mocked.
Other failure/accounting tests retain fault-injection token/PoolManager mocks.
These tests do not verify the existing testnet manager's exact upstream bytecode,
a Montra hook, real oracle security or a live Elysium swap.

Production still requires oracle design/review, drand cryptographic review,
timestamp assumptions, randomness outage/refund policy and explicit governance.

Verified locally December 4, 2026: 91 Solidity tests passed (including 1,024
fuzz cases), 15 keeper tests passed, 1,454 vendored dependency files verified.
Formatting and runtime bytecode-size checks passed. No live deployment or swap
was broadcast.

The recommended small seed was tested against the real local v4 PoolManager:
0.073956217181997901 native coin and 7,336.193325617792006617 HIVE were used.
The native remainder was refunded. A subsequent 0.0001 native-coin Treasury
buyback passed output protection and sink-allocation checks with mocked prices.

Railway hosting: [Deploy the keeper on Railway](../../keeper/docs/RAILWAY-KEEPER.md).


Contract	Address
HIVE test token	0xB5C3dc9C04dBB322f3D200CEa166C979B3388bB2
GridMining	0xE4CaB43F2E09bFce16D5a2D50BAcE1354C381463
Treasury	0xc3703e80b800708C977dDF6032ef1456efD25647
Staking	0x185Ae7f9f93f62873af8503b6d734b4bB02B7c74
AutoMiner	0x867045EB453f180a9a57d47C9c2c48938ea2B14d
DrandVerifier	0xAe2eC7F8B8B930bF6164c1E7cDFB9ff556B1180c
PoolManager	0x460dC65500ab1CA1d61100c47DDeA23a6FFDE8C7
MockPriceOracle	0xfd14B4Fa6987A3108B33F5627532066E0F967b2A

forge verify-contract '0x867045EB453f180a9a57d47C9c2c48938ea2B14d' 'src/AutoMiner.sol:AutoMiner' \
  --chain 99801 \
  --verifier blockscout \
  --verifier-url 'https://testnet.elysium.kinetiq.xyz/api/verify' \
  --skip-is-verified-check \
  --watch
## Next-round timing change

See [scheduled round opening](ROUND-TIMING.md) before deploying the updated GridMining and AutoMiner. It reserves result presentation plus a five-second pre-round countdown before the full 60-second betting window. Existing deployed addresses retain their current timing until a verified replacement deployment is configured.