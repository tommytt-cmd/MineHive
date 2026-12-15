# Deploy the HIVE keeper on Railway

Deploy this as a separate Railway service, alongside the frontend hosted on Vercel. The container includes Python 3.12 and Foundry `cast` v1.8.6. It polls every 3 seconds and does not expose an HTTP port or need a public domain.

This guide runs the verified deployment selected by HIVE_CHAIN_ID. Publish its address registry using the EVM network guide first. It does not deploy contracts, fund the signer, call `startFirstRound()` or change the on-chain executor. The configured executor must remain funded with test native coin for gas.

## 1. Push the deployment files

Commit and push these files to the private MineHive GitHub repository:

- `keeper/Dockerfile.keeper`
- `keeper/requirements.txt`
- `keeper/.dockerignore`
- `keeper/scripts/keeper.py`
- `keeper/scripts/network_config.py`
- `keeper/deployments/registry.json` (including the verified `46630` deployment)
- `keeper/deploy/railway/` (templates, bootstrap and tests only)

Never commit a populated environment file, keystore, keystore password or raw private key. The Docker build context uses an explicit allowlist and copies the keeper, network loader, public deployment registry, dependencies and bootstrap into the image. Secrets are supplied at runtime; there are no credential build arguments.

## 2. Create the Railway service and volume

Use a paid Railway plan supporting the **Always** restart policy. In Railway:

1. Create a project and add an **Empty Service**, then connect the MineHive GitHub repository from its source settings. This lets you configure the service before the first deployment.
2. Name the service `hive-keeper`.
3. Set **Root Directory** to `/keeper`. These instructions assume the GitHub repository root contains MineHive's `package.json` and `keeper/` directory. If your repository instead contains the entire workspace, use `/MineHive/keeper`.
4. Add `RAILWAY_DOCKERFILE_PATH=Dockerfile.keeper` in the service's Variables tab.
5. Attach a small persistent volume to this service, mounted at **`/data`**. The bootstrap requires Railway's automatically supplied `RAILWAY_VOLUME_MOUNT_PATH=/data`; do not create this variable manually to bypass the check.
6. Set **one replica in one region**, **Restart Policy: Always**, and **Serverless: disabled**. Do not configure a cron schedule, public networking, HTTP healthcheck, build command, pre-deploy command or custom start command. The Docker image entrypoint starts the keeper.
7. For watch paths, use `/keeper/scripts/**`, `/keeper/deployments/registry.json`, `/keeper/Dockerfile.keeper`, `/keeper/.dockerignore`, `/keeper/requirements.txt` and `/keeper/deploy/railway/**`. Prefix these with `/MineHive` only for a workspace repository. This keeps frontend-only changes from restarting the keeper.

The volume stores only the lock at `/data/hive-keeper/keeper.lock`; blockchain state remains authoritative. Railway volume-backed services prevent simultaneous deployments on the same volume. The lock adds a process-level guard. Neither mechanism prevents a keeper on your laptop or a different service from using the same signer: run only one keeper across all hosts.

Startup initializes the root-owned volume directory, then drops to UID/GID 10001 before handling credentials or running the keeper. Keystore/password files live in a private temporary directory, outside the volume. They are recreated after every restart.

## 3. Add the public service variables

Copy the contents of [`deploy/railway/keeper.env.example`](../deploy/railway/keeper.env.example) into this service's Variables tab using its Raw Editor:

```dotenv
RAILWAY_DOCKERFILE_PATH=Dockerfile.keeper
RAILWAY_DEPLOYMENT_OVERLAP_SECONDS=0
RAILWAY_DEPLOYMENT_DRAINING_SECONDS=120
HIVE_CHAIN_ID=46630
HIVE_RPC_URL=https://rpc.testnet.chain.robinhood.com
HIVE_SAMPLED_ORACLE_ADDRESS=0xf73a7124596967677EBF7b3dcaf97eF413BE91eB
HIVE_KEEPER_EXECUTE=false
HIVE_KEEPER_INTERVAL=3
```

Set HIVE_CHAIN_ID and HIVE_RPC_URL. The packaged deployments/registry.json supplies the contract addresses for that chain; stale legacy address variables are ignored in registry mode. Rebuild the keeper after publishing a new deployment. Seal provider keys. Leave optional WSS unset or update it to the same chain.

For the current Robinhood testnet deployment, the registry should contain:

| Contract | Address |
| --- | --- |
| GridMining | `0xc25f77365F881Dec3A4e7a48a9a8F232047B1a1c` |
| AutoMiner | `0x9Ab7a9915Cb942caA46B885fdc47b32604B7001f` |
| Treasury | `0xCfA81B0c22843c6fA6486a813E23D72C9E94DAe8` |

Do not set `HIVE_KEEPER_ACCOUNT` or a local password-file path in Railway. The
bootstrap uses the encrypted keystore and password variables from step 5.
`HIVE_SAMPLED_ORACLE_ADDRESS` enables oracle maintenance and must match
Treasury's `priceOracle()`. Its value is public; signing credentials remain sealed.

The first deployment is **read-only**. With `HIVE_KEEPER_EXECUTE=false`, it validates the chain, deployed code, contract wiring and drand network, then reports eligible actions without broadcasting. It does not need signing credentials in this mode, but also does not verify a signer or its password.

There is deliberately no legacy `railway.json` or `railway.toml`: Railway currently documents Config as Code as deprecated. These instructions use its supported Dockerfile and dashboard settings instead.

## 4. Deploy and verify read-only mode

Deploy the staged changes. Check the build logs for the Dockerfile build and `cast --version`. Runtime logs should contain startup checks and then:

```json
{"event":"ready","mode":"dry-run","watch":true,"intervalSeconds":3}
```

An `action` with `mode: dry-run` is a proposed action, not a sent transaction. `idle` is normal when nothing is eligible. Fix `railway_startup_failed`, `startup_failed` or repeated `cycle_failed` events before enabling execution. A running Railway container alone does not prove the keeper can settle rounds.

## 5. Supply the encrypted signer

The currently configured executor is:

```text
0xD47BbFac6b4a118800Db9734A7ca933029938c64
```

Use its existing **encrypted** Foundry account `evm-testnet`. Verify the address locally first:

```bash
/root/.foundry/bin/cast wallet address --account evm-testnet
```

Enter the password locally. Do not send it in chat. To create a single-line base64 copy of the encrypted keystore, run locally in Bash:

```bash
umask 077
HIVE_ENCODED_KEYSTORE=$(mktemp /tmp/hive-keystore-base64.XXXXXXXX)
base64 -w 0 /root/.foundry/keystores/evm-testnet > "$HIVE_ENCODED_KEYSTORE"
printf 'Copy the contents of this private file into Railway: %s\n' "$HIVE_ENCODED_KEYSTORE"
```

Open the generated file locally and copy its contents into a new Railway variable named **`HIVE_KEYSTORE_BASE64`**. This is the encrypted JSON encoded as base64; base64 itself adds no encryption. Add **`HIVE_KEYSTORE_PASSWORD`** separately using the keystore's actual password. Seal both variables using their three-dot menus. Do not put them in a shared project variable, frontend service, build argument, GitHub file or `VITE_` variable.

Remove the temporary local copy after pasting it:

```bash
rm -f -- "$HIVE_ENCODED_KEYSTORE"
unset HIVE_ENCODED_KEYSTORE
```

Railway service variables are available to builds as well as runtime. The supplied Dockerfile never declares, reads or prints these secrets during builds. Restrict who can modify the service, Dockerfile or deployed scripts: code running with these secrets can access the signer. Sealing hides values in the dashboard/API; it does not hide them from the running application.

At startup, the bootstrap decodes the encrypted keystore, creates mode-0600 keystore/password files in a mode-0700 temporary directory, removes the two secret variables from the keeper's child environment, and uses Foundry's `--keystore` and `--password-file` options. No raw private-key argument is used. Foundry performs the actual decryption; execute-mode startup checks that its address matches the on-chain AutoMiner executor before any broadcasts.

## 6. Enable execution and stop the local keeper

1. Stop your existing foreground/VPS keeper. Wait for any in-flight transaction to confirm before switching hosts. Keep its wallet funded for gas.
2. Set **`HIVE_KEEPER_EXECUTE=true`** in Railway and deploy the staged changes.
3. Check for `startup` / `unlocking signer`, followed by `ready` with `mode: execute`.
4. Watch for `action` and `confirmed` events, and independently confirm that the round advances or the expected eligible action occurs on-chain. An empty round may simply advance without selecting a winner.

Do not start another local keeper or broadcast manually from the same signer while Railway is processing transactions. Do not create preview environments or duplicate this executing service with the same signer.

## Updates, monitoring and stopping

The keeper handles SIGTERM/SIGINT by stopping new actions and finishing its current operation when possible. It exits promptly from its polling sleep. Railway's configured 120-second draining window gives it time to finish an in-flight Foundry call; a blocked or unusually long operation can still be forcibly terminated. After a restart it reads current on-chain state and plans again.

Keep one replica and the `/data` volume attached through updates. A brief restart gap is expected. Monitor confirmed actions, executor gas balance, RPC errors and funded rounds that stop advancing. Repeated failures inside the polling loop do not necessarily crash the process, so restart policy alone is insufficient monitoring.

To pause broadcasts while keeping diagnostics running, set `HIVE_KEEPER_EXECUTE=false` and redeploy. To stop entirely, stop the deployment from Railway. Do not delete the GitHub repository, encrypted wallet backup or secrets merely to stop the process.

## Sampled oracle and funding logs

Keep `HIVE_SAMPLED_ORACLE_ADDRESS` set when moving from the local keeper to
Railway. In execute mode, the keeper checks `needsUpdate()` and sends eligible
`update()` transactions alongside its mining work. Dry-run only reports them.
Watch for confirmed `sample pool price` actions.

The current oracle uses a 900-second window, 10-second minimum interval and
30-second maximum gap. Updates must continue throughout warmup. A gap beyond
30 seconds or insufficient active liquidity resets its history; switching hosts
or slow RPC/transactions can therefore delay readiness. The three-second polling
interval is not a guarantee of successful sampling within that deadline. Mining
can run while the oracle warms up; buybacks require oracle readiness.

`low_reward_funding` is a warning against the contract's 90-day funding target.
An `estimatedDays` value of `0` can mean less than one estimated full day remains,
not zero tokens. Check `availableBaseUnits` and keep enough HIVE funded for rounds.

## Local validation

From the `MineHive` directory:

```bash
python3 -m unittest discover -s keeper/scripts -p 'test_keeper.py'
python3 -m unittest discover -s keeper/deploy/railway -p 'test_*.py'
docker build -f keeper/Dockerfile.keeper -t hive-keeper:test keeper
```

To run the actual container locally in read-only mode, prepare a private environment file by copying the example (leave `HIVE_KEEPER_EXECUTE=false`), then:

```bash
docker volume create hive-keeper-test
docker run --rm --name hive-keeper-test \
  --env-file /path/to/private/keeper.env \
  -e RAILWAY_VOLUME_MOUNT_PATH=/data \
  -v hive-keeper-test:/data hive-keeper:test
```

The explicit mount-path variable in this Docker-only example simulates Railway's injected value. Stop with `docker stop --time 120 hive-keeper-test` in another terminal. Do not run a local execute-mode container alongside the Railway keeper.

## Official references

- [Railway Dockerfile configuration](https://docs.railway.com/builds/dockerfiles)
- [Variables and sealed variables](https://docs.railway.com/variables)
- [Volumes and deployment isolation](https://docs.railway.com/volumes)
- [Restart policy](https://docs.railway.com/deployments/restart-policy)
- [Deployment teardown and draining](https://docs.railway.com/deployments/deployment-teardown)
- [Config as Code deprecation](https://docs.railway.com/config-as-code/reference)
- [Pinned Foundry release v1.8.6](https://github.com/foundry-rs/foundry/releases/tag/v1.8.6)

## Faster resolution and optional WSS

Redeploy the updated keeper code, including `requirements.txt` and the Dockerfile. Change an existing Railway `HIVE_KEEPER_INTERVAL=15` to **`3`**; existing service variables override the new default. Add **`HIVE_WS_RPC_URL`** with your selected chain's `wss://` endpoint supporting `eth_chainId` and `eth_subscribe` / `newHeads`. Seal it if it includes a private provider key. The image installs the pinned WebSocket dependency automatically.

Logs show `ws_connected` after chain validation and subscription. `ws_disconnected` means HTTP fallback remains active while it retries; URLs and provider diagnostics are never printed. The keeper serializes all transactions, coalesces block notifications and starts at most one planning cycle per second. It also polls after three seconds without notifications, so drand publication or a missed block event cannot stall it. This is a polling wait, not a guarantee that every cycle completes in three seconds: RPC calls and confirmations add time.

Once `submitBeacon` confirms, the keeper rechecks the current round and readiness, then prioritizes `settleRound` before other planned work, without sleeping between the two transactions. A failed beacon transaction, already-advanced round or shutdown request prevents this follow-up. The deployed contract still enforces its 30-second beacon buffer and exact committed beacon.

For frontend notifications, set **`VITE_HIVE_WS_RPC_URL`** in Vercel and rebuild/redeploy the frontend. It subscribes to events from the deployed mining, AutoMiner, staking and treasury contracts, then invalidates HTTP queries. Socket failures trigger resubscription attempts and three-second game polling remains active. All `VITE_` URLs are public in browser assets; use a browser-authorized provider credential, not a backend secret. Neither frontend nor keeper requires a Railway public URL.
