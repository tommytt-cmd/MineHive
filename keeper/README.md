For chain-portable development deployment, use [the EVM network guide](../contract/docs/EVM-NETWORKS.md). Network selection uses `HIVE_CHAIN_ID` and `HIVE_RPC_URL`; verified contract addresses are published automatically for the frontend and keeper.

# HIVE keeper

The off-chain keeper is independent of the Solidity contracts and frontend. It reads existing deployed contracts through RPC; it does not need Foundry contract sources, compiled artifacts, Node.js or frontend dependencies.

- [Run locally](docs/LOCAL-RUN.md)
- [Deploy on Railway](docs/RAILWAY-KEEPER.md)
- [Deploy as a Linux service](docs/KEEPER-DEPLOYMENT.md)

```text
keeper/
  scripts/keeper.py            Polling, beacon relay and transaction execution
  scripts/test_keeper.py       Keeper tests
  deploy/railway/              Railway bootstrap, tests and variable template
  deploy/hive-keeper.service   Linux systemd service
  deploy/keeper.env.example    Local/Linux configuration template
  docs/                       Operating and deployment instructions
  Dockerfile.keeper           Python + Foundry container
  .dockerignore               Build context allowlist
```

Railway Root Directory is **`/keeper`** for this repository. Use `keeper/` as the Docker build context. Contract activation and deployment remain under [`../contract/docs`](../contract/docs/DEPLOYMENT.md).

## Behavior and manual usage

--password-file expects a separate file containing the password that unlocks that keystore. Foundry does not automatically save this password file.
To create one without displaying the password:
```sh
mkdir -p /root/.config/minehive
chmod 700 /root/.config/minehive

(
  umask 077
  read -r -s -p "Keystore password: " keeper_password
  printf '\n'
  printf '%s' "$keeper_password" > /root/.config/minehive/keystore-password
)
```


The keeper uses Foundry `cast` for HTTP reads and signing. Optional WSS notifications use the pinned `websocket-client` package in `requirements.txt`. It verifies the chain, contract code, reciprocal wiring, and (for broadcasting) the configured executor account. It advances expired empty rounds, fetches the exact committed drand beacon without replacement, relays its signature for on-chain verification, immediately rechecks and settles the confirmed beacon in the same cycle, settles other verified rounds, executes funded AutoMiner configurations, forwards vault fees, and executes eligible buybacks. User pagination rotates across bounded cycles. Low-funding warnings and transaction results are JSON log lines; alerts are not sent to external services.

Read-only, one-cycle example, from the repository root after the contracts are deployed:

```sh
set -a
source keeper/deploy/keeper.env.example
set +a
python3 keeper/scripts/keeper.py \
  --mining "$HIVE_MINING_ADDRESS" \
  --auto-miner "$HIVE_AUTOMINER_ADDRESS" \
  --treasury "$HIVE_TREASURY_ADDRESS" \
  --watch --interval 3 \
  --execute \
  --account "$HIVE_KEEPER_ACCOUNT" \
  --password-file /root/.config/minehive/keystore-password
```

Add `--watch --interval 3` for continuous planning. Transactions require explicit `--execute --account ACCOUNT_NAME --password-file /existing/protected/password-file`. Use an existing encrypted Foundry keystore for the configured executor, not a raw private key argument. The script never writes credentials. It takes a local file lock to prevent duplicate processes on the same host; multiple hosts require separate coordination. It does not run as a service until an operator starts it.

Planned actions are separate transactions and can become stale; failures are logged and state is re-read next cycle. Funds forwarded or rounds settled in one cycle can make new actions eligible in a later cycle. A confirmed beacon relay is followed by settlement immediately after rechecking that the same round is still current and randomness is ready. Operations-fee withdrawal and executor-fee collection remain explicit operator actions. Random AutoMiner cells are sampled by the executor; drand determines round outcomes only. There is no VRF subscription. Beacon availability and the unresolved outage/refund policy remain operational considerations.

Local keeper tests:

```sh
python3 -m unittest discover -s keeper/scripts -p 'test_keeper.py' -v
```

Keeper policy is tested with a fake read/send client, and the Solidity suite tests a two-round deployment → settlement → fee forwarding → buyback → staking distribution lifecycle. This is not a live Elysium keeper run. No keeper transactions were broadcast during implementation.


## Validate from the repository root

```bash
python3 -m unittest discover -s keeper/scripts -p 'test_keeper.py'
python3 -m unittest discover -s keeper/deploy/railway -p 'test_*.py'
docker build -f keeper/Dockerfile.keeper -t hive-keeper:test keeper
```
