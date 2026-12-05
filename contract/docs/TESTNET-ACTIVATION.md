# Activate the deployed HIVE testnet

Run from `MineHive/contract`. Mining holds 100 million mock HIVE and Treasury's
pool is configured. The price oracle remains administrator-supplied test data.

## Terminal one: keeper

Start the separate keeper using [the local run guide](../../keeper/docs/LOCAL-RUN.md), or deploy it using [Railway](../../keeper/docs/RAILWAY-KEEPER.md). Run only one keeper across hosts.

## Terminal two: start the first round

```bash
set -a
source .env.example
set +a
cast send 0xE4CaB43F2E09bFce16D5a2D50BAcE1354C381463 \
  'startFirstRound()' --rpc-url "$HIVE_RPC_URL" --account evm-testnet
```

Call this once. The keeper advances empty rounds, relays the committed evmnet
beacon for nonempty rounds after publication, settles rounds and handles eligible
AutoMiner/vault/buyback actions. A successful idle preflight does not demonstrate
live beacon verification or settlement; those require a funded participating round.
Keep the keeper running through the 60-second countdown, beacon delay and settlement.
Stopping the keeper does not pause the protocol; another valid caller can relay or settle.
Record subsequent participation, beacon, settlement and claim receipts for validation.

For the next participating test, follow [winning claims, staking and buybacks](TESTNET-CLAIMS.md).

## Persistent keeper hosting

See [keeper hosting guide](../../keeper/docs/KEEPER-DEPLOYMENT.md) for the Linux systemd service, encrypted account setup, automatic restart and monitoring.
