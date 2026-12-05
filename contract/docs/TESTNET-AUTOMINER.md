# AutoMiner live execution and refunds

Run from `MineHive/contract`. These examples assume the deployed executor's
percentage and flat fees remain zero. The strategy registry defines 0=Random,
1=All and 2=Select. Select uses the stored mask; the keeper passes an empty array.
Do not manually mine while testing automation with the same wallet in that round.

## Prepare and verify fees

Stop the keeper with Ctrl+C and let any submitted transaction confirm. The manual
commands and keeper share one wallet; keep their broadcasts separate to avoid
nonce conflicts. Stopping the keeper does not pause mining.

```bash
set -a
source .env.example
set +a
AUTO=0x867045EB453f180a9a57d47C9c2c48938ea2B14d
MINING=0xE4CaB43F2E09bFce16D5a2D50BAcE1354C381463
TEST_WALLET=0xD47BbFac6b4a118800Db9734A7ca933029938c64
cast call "$AUTO" 'executorFeeBps()(uint256)' --rpc-url "$HIVE_RPC_URL"
cast call "$AUTO" 'executorFlatFee()(uint256)' --rpc-url "$HIVE_RPC_URL"
cast call "$AUTO" 'remainingDeposits(address)(uint256)' "$TEST_WALLET" --rpc-url "$HIVE_RPC_URL"
cast call "$AUTO" 'refundCredits(address)(uint256)' "$TEST_WALLET" --rpc-url "$HIVE_RPC_URL"
```

Expected initial results are zero. If a config is already active, inspect it and
stop it before creating another; never overwrite or repeat an accepted deposit.

## A: cancellation and refund before execution

With the keeper still stopped, configure two rounds on cell 0. Deposit is exactly
10,000,000,000,001 wei (0.000010000000000001 native coin), plus transaction gas.
The configuration computes 0.000005 per cell per round and a 1-wei remainder.
Stop immediately; since no execution occurred, the entire deposit should return.
Gas is separate and is not refunded.

```bash
cast send "$AUTO" 'setConfig(uint8,uint256,uint8,uint32)' 2 2 1 1 \
  --value 10000000000001wei --rpc-url "$HIVE_RPC_URL" --account evm-testnet
cast send "$AUTO" 'stop()' --rpc-url "$HIVE_RPC_URL" --account evm-testnet
cast call "$AUTO" 'remainingDeposits(address)(uint256)' "$TEST_WALLET" --rpc-url "$HIVE_RPC_URL"
cast call "$AUTO" 'refundCredits(address)(uint256)' "$TEST_WALLET" --rpc-url "$HIVE_RPC_URL"
```

Both balances should return to zero. Save the configuration and refund receipts.
An active config can be executed by its executor even if this local keeper is off;
check receipts before interpreting the refund amount if another executor process exists.

## B: one automated execution and completed-run remainder

Still with the keeper stopped, configure one round on cells 0 and 1 (mask 3):

```bash
cast send "$AUTO" 'setConfig(uint8,uint256,uint8,uint32)' 2 1 2 3 \
  --value 5000000000001wei --rpc-url "$HIVE_RPC_URL" --account evm-testnet
```

This budget is 0.000005000000000001 native coin plus gas. Each selected cell gets
0.0000025; one wei remains after successful execution. This deliberately tiny
remainder tests accounting; reclaiming it costs more gas than its value.

Restart the signing keeper using [the activation guide](TESTNET-ACTIVATION.md).
Wait for `auto deploy` and its `confirmed` receipt. It may first need to advance an
expired empty round. Do not call `startFirstRound()` again. If this wallet already
entered the current round, the keeper waits for a later eligible round.
Keep it running through beacon relay and settlement. Choosing only two cells
means this test can lose; its purpose is automation and refunds, not a guaranteed reward.

After those confirmations, stop the keeper and wait for pending transactions.
In the manual terminal, inspect progress:

```bash
cast call "$AUTO" \
  'configs(address)(uint8,uint8,bool,uint16,uint32,uint128,uint64,uint64,uint128,uint32,uint96)' \
  "$TEST_WALLET" --rpc-url "$HIVE_RPC_URL"
cast call "$AUTO" 'remainingDeposits(address)(uint256)' "$TEST_WALLET" --rpc-url "$HIVE_RPC_URL"
cast call "$AUTO" 'refundCredits(address)(uint256)' "$TEST_WALLET" --rpc-url "$HIVE_RPC_URL"
```

Expected config: inactive, roundsExecuted=1. Expected balances: remaining=0,
refundCredit=1. Completed configs use `withdrawRefund`, not `stop`.

```bash
cast send "$AUTO" 'withdrawRefund(address)' "$TEST_WALLET" \
  --rpc-url "$HIVE_RPC_URL" --account evm-testnet
cast call "$AUTO" 'refundCredits(address)(uint256)' "$TEST_WALLET" --rpc-url "$HIVE_RPC_URL"
cast call "$AUTO" 'accountedETH()(uint256)' --rpc-url "$HIVE_RPC_URL"
cast balance "$AUTO" --rpc-url "$HIVE_RPC_URL"
```

The wallet credit should become zero; contract native balance must cover accountedETH.
Do not repeat the refund transaction after it succeeds. Use `getTotalPendingRewards`
and the claim guide if the selected cells won. Save entry, settlement and refund hashes.

## Fork validation

The opt-in tests exercise deployed contracts with test-only impersonation and no
broadcast. They verify a real GridMining entry, selected masks, no executor fees,
partial-run cancellation, completed-run 1-wei credit, single withdrawal and
unauthorized executor rejection. An expired empty round is reset inside the fork;
these tests do not fake drand settlement or claim live AutoMiner validation.

```bash
HIVE_TESTNET_FORK=true forge test --match-contract TestnetAutoMinerForkTest \
  --fork-url "$HIVE_RPC_URL" --fork-block-number 33954801 -vv
```

Both fork tests passed at block 33954801. This result is simulation only; the live
configuration, execution and refund receipt checks are still pending.

Live progress: cancellation returned all 10,000,000,000,001 wei. The subsequent
Select configuration executed once on cells 0 and 1; RPC checks show inactive,
roundsExecuted=1, remainingDeposits=0 and refundCredits=1. Completed-run remainder
withdrawal still needs its successful receipt. Hashes are in the deployment manifest.

Final RPC checks returned refundCredits=0, accountedETH=0 and AutoMiner native
balance=0. No remainder is outstanding. The withdrawal transaction hash was not
supplied; completion is verified from the post-state rather than a captured receipt.
