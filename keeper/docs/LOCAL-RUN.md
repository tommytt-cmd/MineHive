# Run the keeper locally

Run from `MineHive/keeper`. Install Python 3 and Foundry `cast` first. The sample configuration contains public testnet addresses; use a private, ignored environment file for a custom RPC.

The keeper requires an encrypted Foundry account and a local password file for
noninteractive signing. This example prompts privately, creates a mode-600
session file, and deletes it when the foreground keeper exits. Do not share the
file or its contents. Keep this terminal running while testing.

```bash
set -a
source deploy/keeper.env.example
set +a
export PATH=/root/.foundry/bin:$PATH
(
  umask 077
  HIVE_PASSWORD_FILE=$(mktemp /tmp/hive-keystore.XXXXXXXX)
  trap 'rm -f -- "$HIVE_PASSWORD_FILE"' EXIT
  read -r -s -p 'Foundry keystore password: ' HIVE_KEYSTORE_PASSWORD
  printf '\n'
  printf '%s' "$HIVE_KEYSTORE_PASSWORD" > "$HIVE_PASSWORD_FILE"
  unset HIVE_KEYSTORE_PASSWORD
  python3 -u scripts/keeper.py \
    --rpc-url "$HIVE_RPC_URL" --chain-id 99801 \
    --mining "$HIVE_MINING_ADDRESS" \
    --auto-miner "$HIVE_AUTOMINER_ADDRESS" \
    --treasury "$HIVE_TREASURY_ADDRESS" \
    --execute --account "$HIVE_KEEPER_ACCOUNT" --password-file "$HIVE_PASSWORD_FILE" \
    --watch --interval 15
)
```

Expected startup messages: `startup`, `unlocking signer`, then `ready`. Before
the first round starts, `awaiting_first_round` is normal. The keeper prints `idle`
when no action is eligible; each cycle includes RPC time plus the polling interval.
Press Ctrl+C to stop before restarting; run only one keeper per lock file.

A killed process or machine crash may leave the temporary password file behind;
remove that file locally after the keeper has stopped. The keeper never starts
the first round itself. Confirm there is no startup/signing error before proceeding.


For persistent hosting, use the [Railway guide](RAILWAY-KEEPER.md) or [Linux service guide](KEEPER-DEPLOYMENT.md). Contract activation remains in the [testnet activation runbook](../../contract/docs/TESTNET-ACTIVATION.md).
