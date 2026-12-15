# Deploy the HIVE keeper

Run the keeper on an always-on Linux VPS, separately from the frontend on Vercel. This example uses systemd with `LoadCredential` (systemd 247 or newer), Python 3 and Foundry `cast`. Install the pinned Python dependency from `requirements.txt` for optional WSS notifications. HTTP-only operation also works without it. Allow outbound HTTPS to the Elysium RPC and drand beacon endpoints.

The service polls every 3 seconds. It advances empty rounds, submits beacon proofs, settles funded rounds, runs eligible AutoMiner configurations and processes eligible treasury actions. It does not call `startFirstRound()`. Keep the executor funded with test native coin for gas. A 3-second interval is the polling interval, not a guaranteed round settlement time.

The currently configured executor is `0xD47BbFac6b4a118800Db9734A7ca933029938c64`, using the encrypted Foundry account `evm-testnet`. A different signer requires changing the on-chain executor first. These instructions install the existing keeper; they do not redeploy contracts or start a new first round.

## 1. Copy the project files to your server

Copy the `keeper/scripts/keeper.py` file and the `keeper/deploy/` directory to the VPS over SSH. Also transfer the **encrypted** `evm-testnet` keystore from your local Foundry keystores directory using SSH. Do not transfer a raw private key or put the keystore/password in the repository.

Install Python 3 and a trusted Foundry release for the server architecture. Install the actual `cast` executable as `/usr/local/bin/cast`; a symlink into `/root` will not work with this service's filesystem restrictions.

Run the following from the uploaded `keeper` directory on the server:

```bash
sudo useradd --system --create-home --home-dir /var/lib/hive-keeper --shell /usr/sbin/nologin hive-keeper
sudo install -d -m 755 /opt/hive-keeper
sudo install -d -m 700 /etc/hive-keeper
sudo install -o hive-keeper -g hive-keeper -d -m 700 /var/lib/hive-keeper/.foundry/keystores
sudo install -m 644 scripts/keeper.py /opt/hive-keeper/keeper.py
sudo install -m 644 scripts/network_config.py /opt/hive-keeper/network_config.py
sudo install -d -m 755 /opt/hive-keeper/deployments
sudo install -m 644 deployments/registry.json /opt/hive-keeper/deployments/registry.json
sudo install -m 644 requirements.txt /opt/hive-keeper/requirements.txt
sudo python3 -m venv /opt/hive-keeper/.venv
sudo /opt/hive-keeper/.venv/bin/pip install -r /opt/hive-keeper/requirements.txt
sudo install -m 600 deploy/keeper.env.example /etc/hive-keeper/keeper.env
sudo install -m 644 deploy/hive-keeper.service /etc/systemd/system/hive-keeper.service
```

If the service user already exists, skip `useradd`. Install the uploaded encrypted keystore (replace the example input path):

```bash
sudo install -o hive-keeper -g hive-keeper -m 600 /path/to/uploaded/evm-testnet /var/lib/hive-keeper/.foundry/keystores/evm-testnet
sudo -u hive-keeper /usr/local/bin/cast --version
sudo -u hive-keeper /usr/local/bin/cast wallet address --account evm-testnet
```

The last command prompts for the password locally. Confirm that its returned address matches the executor above. Remove the temporary uploaded keystore after installation.

## 2. Configure the RPC and signing credential

Edit `/etc/hive-keeper/keeper.env` using `sudoedit`. Set HIVE_CHAIN_ID and HIVE_RPC_URL; the service selects addresses from the installed deployments/registry.json. Replace the public RPC with your reliable provider URL if available. Keep this configuration file private.

Create the password file with private permissions **before** writing its contents. Run these commands in Bash on the server; the password is entered locally and is not printed or stored in shell history:

```bash
sudo install -m 600 /dev/null /etc/hive-keeper/keystore-password
read -r -s -p 'Foundry keystore password: ' HIVE_SERVICE_PASSWORD
printf '\n'
printf '%s' "$HIVE_SERVICE_PASSWORD" | sudo tee /etc/hive-keeper/keystore-password >/dev/null
unset HIVE_SERVICE_PASSWORD
```

systemd passes a private credential file to the service. The password is not an environment variable or a command-line argument. Root can still access the source credential; restrict server administration accordingly.

## 3. Check the configuration without sending transactions

From the server, source the configuration in a root shell and run a single read-only cycle:

```bash
sudo bash -c '
set -a
source /etc/hive-keeper/keeper.env
set +a
/usr/bin/python3 /opt/hive-keeper/keeper.py \
  --chain-id "$HIVE_CHAIN_ID" \
  --mining "$HIVE_MINING_ADDRESS" \
  --auto-miner "$HIVE_AUTOMINER_ADDRESS" \
  --treasury "$HIVE_TREASURY_ADDRESS"
'
sudo systemd-analyze verify /etc/systemd/system/hive-keeper.service
```

No `--execute` means no broadcasts. Resolve RPC, contract wiring or beacon validation errors before continuing. This read-only check does not unlock or verify the service's signing credential; the address check above and service startup perform those checks.

## 4. Start the service

Stop any foreground keeper or existing keeper deployment first. Run only one keeper for these contracts and signer. The service lock prevents duplicates using the same lock path; it cannot detect a keeper on another host or using a different path. Avoid manual broadcasts from the same account while the keeper is sending transactions.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now hive-keeper
sudo systemctl status hive-keeper --no-pager
sudo journalctl -u hive-keeper -f
```

Look for startup checks and `ready`, followed by `idle`, `action` or `confirmed` events. `idle` is normal while no action is eligible. Repeated `cycle_failed` events require investigation even if systemd reports the process as running. `Ctrl+C` exits the journal viewer and leaves the keeper running. `enable` starts it after future reboots; `Restart=on-failure` retries a crashed process after 30 seconds, including startup failures during an RPC outage.

Check that the executor has sufficient gas and monitor for RPC rate limits, failed beacon proofs and stuck funded rounds. The service needs reliable access to both RPC and drand; a live process alone does not prove rounds are settling.

## Update or stop

```bash
sudo systemctl stop hive-keeper
sudo install -m 644 scripts/keeper.py /opt/hive-keeper/keeper.py
sudo systemctl start hive-keeper
sudo journalctl -u hive-keeper -n 50 --no-pager
```

After editing the service file run `sudo systemctl daemon-reload`, then restart. After editing only the environment or password file, restart the service. To stop it and disable automatic startup:

```bash
sudo systemctl disable --now hive-keeper
```

The keeper is not deployed by the Vercel frontend build. Keep the keystore and its password off Vercel and out of all `VITE_` variables.

Railway hosting: [Deploy the keeper on Railway](RAILWAY-KEEPER.md).

For optional WSS notifications set `HIVE_WS_RPC_URL` in `/etc/hive-keeper/keeper.env`. The service inherits it and subscribes to new blocks. Socket failure leaves HTTP polling active and triggers reconnection attempts every five seconds. For an existing installation, install `requirements.txt` into the service virtualenv before switching to the updated unit. Install your distribution’s `python3-venv` package if venv creation is unavailable.
