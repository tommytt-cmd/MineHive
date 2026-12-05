# Test winning claims, staking and buybacks

Run these commands from `MineHive/contract` with the signing keeper running in
another terminal. This is a testnet exercise using mock HIVE and a mock oracle.
Do not repeat a successful deposit or entry blindly; record each receipt.

## Stake before the participating round

```bash
set -a
source .env.example
set +a
MINING=0xE4CaB43F2E09bFce16D5a2D50BAcE1354C381463
STAKING=0x185Ae7f9f93f62873af8503b6d734b4bB02B7c74
TREASURY=0xc3703e80b800708C977dDF6032ef1456efD25647
TEST_WALLET=0xD47BbFac6b4a118800Db9734A7ca933029938c64

cast send "$HIVE_TOKEN_ADDRESS" 'approve(address,uint256)' \
  "$STAKING" 100000000000000000000 \
  --rpc-url "$HIVE_RPC_URL" --account evm-testnet
cast send "$STAKING" 'deposit(uint256)' 100000000000000000000 \
  --rpc-url "$HIVE_RPC_URL" --account evm-testnet
```

This stakes 100 mock HIVE. It does not promise a return or APR.

## Enter all 25 cells for claim coverage

Wait for the keeper's confirmed empty-round reset, then run this and promptly
enter the password. The value is **0.000125 native coin plus gas**, or
0.000005 per cell. Covering all cells ensures an entry on whichever cell wins,
provided this entry is accepted and the round settles; it does not ensure profit.
With only this entry, losing-cell vault fees are 0.00001188 native coin, above the
configured 0.00001 buyback threshold. The expected ETH claim before gas is
0.00011187; additional participants change rewards. No threshold change is needed.

```bash
cast send "$MINING" 'deploy(uint8[])' \
  '[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24]' \
  --value 0.000125ether --rpc-url "$HIVE_RPC_URL" --account evm-testnet
```

Record the round ID from the entry receipt. A `RoundNotActive` estimate means no
entry was broadcast; retry after the next confirmed reset. Do not call
`startFirstRound` again. Wait through the countdown, beacon relay and settlement.
The keeper should then forward vault fees and attempt a buyback. Do not withdraw
stake before the buyback if you want to test staker yield allocation.

## Avoid signer nonce conflicts

The test keeper and manual commands use the same wallet. After settlement and
buyback confirmations, stop the keeper with Ctrl+C and wait for any pending
transaction to confirm before manual claims or withdrawal. Restart it afterward
using the activation guide. Stopping the keeper does not pause the contract.
Use a separate funded executor wallet for continuous operation in a later phase.
Do not fix `nonce too low` by guessing a nonce; check the receipt and retry only
if the intended operation has not already succeeded.

## Inspect and claim after settlement

```bash
cast call "$MINING" \
  'getTotalPendingRewards(address)(uint256,uint256,uint256,uint64)' \
  "$TEST_WALLET" --rpc-url "$HIVE_RPC_URL"
```

The outputs are pending native coin, pending HIVE, legacy zero field and an
uncheckpointed round ID. Only call each claim if its pending amount is positive.
Both claims automatically checkpoint the most recent settled entry.

```bash
cast send "$MINING" 'claimHIVE()' --rpc-url "$HIVE_RPC_URL" --account evm-testnet
cast send "$MINING" 'claimETH()' --rpc-url "$HIVE_RPC_URL" --account evm-testnet
```

## Verify buyback and claim staking yield

```bash
cast call "$TREASURY" 'totalBuybacks()(uint256)' --rpc-url "$HIVE_RPC_URL"
cast call "$TREASURY" 'totalSentToSink()(uint256)' --rpc-url "$HIVE_RPC_URL"
cast call "$TREASURY" 'totalDistributedToStakers()(uint256)' --rpc-url "$HIVE_RPC_URL"
cast call "$STAKING" 'getPendingRewards(address)(uint256)' \
  "$TEST_WALLET" --rpc-url "$HIVE_RPC_URL"
cast call "$HIVE_TOKEN_ADDRESS" 'totalSupply()(uint256)' --rpc-url "$HIVE_RPC_URL"
```

Compare counter increases with the pre-round values. A buyback with stakers
allocates 90% to the sink and 10% to staking. totalSupply remains 1e27 raw units
(1 billion tokens), and reward rounding may leave small staking dust.
When pending staking rewards are positive, claim them, then withdraw the 100-token
test principal. `claimYield` reverts when there is no pending yield.

```bash
cast send "$STAKING" 'claimYield()' --rpc-url "$HIVE_RPC_URL" --account evm-testnet
cast send "$STAKING" 'withdraw(uint256)' 100000000000000000000 \
  --rpc-url "$HIVE_RPC_URL" --account evm-testnet
```

Save entry, relay, settlement, fee forwarding, buyback, reward claims and withdrawal
hashes. Until those are confirmed, fork simulation is not proof of live execution.

## Completed fork validation

A non-broadcast fork of block 33953037 passed the deployed-contract test on
December 4, 2026. It staked 100 HIVE, injected 0.000012 native coin into the vault
using test-only impersonation, executed the actual deployed v4 swap, verified the
90/10 allocation, claimed 0.144249919173266600 HIVE and withdrew the full principal.
The sink increased by 1.298249272559399833 HIVE; totalSupply stayed unchanged.
These balances changed only inside the fork. Mining fee collection and winning
claims are separate live tests; this simulation does not prove those transactions.

Reproduce before live staking (the fixture expects no existing stakers):

```bash
HIVE_TESTNET_FORK=true forge test --match-contract TestnetForkTest \
  --fork-url "$HIVE_RPC_URL" --fork-block-number 33953037 -vv
```

## Live exercise results

The round-11 all-cell entry settled, and successful receipts show claims of
100 HIVE and 0.00011187 native coin. One real testnet v4 buyback allocated
1.287491453097008919 HIVE to the sink and 0.143054605899667658 HIVE to staking.
The wallet claimed 0.143054605899667600 HIVE, then withdrew its full 100-HIVE
principal. The 58 raw-unit difference is staking precision dust.
Post-withdrawal RPC checks returned totalStaked=0, wallet pending yield=0 and
unchanged totalSupply=1e27 raw units. Receipt hashes are in `deployments/99801.json`.
This completes the tested manual mining/claims/buyback/staking path. AutoMiner
execution/refunds, frontend wallet integration and production oracle/security
requirements remain separate work; the live oracle is still mocked.

Continue with [AutoMiner execution and refunds](TESTNET-AUTOMINER.md).
