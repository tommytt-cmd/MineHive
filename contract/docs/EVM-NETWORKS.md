# Move HIVE to a supported EVM chain

For the preferred **Forge-only, one-contract-at-a-time commands**, follow
[the manual deployment guide](FORGE-DEPLOYMENT.md). It includes variables,
pool seeding, wiring, reward funding, address publication and activation.
The Python workflow below remains an optional automation alternative.

The portable development workflow uses two network settings. Signing credentials
and economic parameters are separate from network selection; they are not RPC
settings and must not be put in the browser.

From `MineHive`:

```sh
cp .env.network.example .env.network
```

Edit only these values when selecting a different supported chain:

```dotenv
HIVE_CHAIN_ID=46630
HIVE_RPC_URL=https://rpc.testnet.chain.robinhood.com
```

Use the chosen chain's actual RPC and chain ID. An exported environment variable
has precedence over the file. Vite also reads `.env.network`; hosted Vercel and
Railway services should receive the same two variables in their settings.
The frontend uses this RPC publicly: use a browser-safe endpoint/provider key.
The optional WSS variables are independent; leave them unset for the portable
HTTP workflow, or update them to the same chain. A mismatched WSS subscription is
rejected and HTTP polling remains authoritative.

## Supported-chain boundary

This is not a promise that every system advertising EVM compatibility works.
The protocol assumes 18-decimal native units and standard Ethereum JSON-RPC,
Solidity Cancun opcodes (including Uniswap v4 transient storage) and the BN254,
SHA-256 and modular-exponentiation facilities used by drand. Deployment probes a
recorded genuine drand signature and transient storage via **read-only eth_call
contract creation** on the selected RPC. A failed probe prevents broadcasting.
Some RPC providers disable creation-style eth_call; use a compatible provider.

The probe is not a chain timing/finality/fairness audit. Keep the existing
30-second beacon assumption under review for each chain. Switching chains does
not shorten the drand buffer. Result presentation and the five-second next-round
countdown remain the same.

## One-time wallet setup

Foundry `forge` and `cast` must be installed and on PATH. Continue using your
existing encrypted account (the default name is `evm-testnet`) or supply another
account with `--account`. Enter its password locally. Fund that wallet with the
new chain's native coin. Balances and contracts do not move between chains.

The deployer defaults to the selected account. Operations and executor default to
that deployer, or can be set once with OPERATIONS_ADDRESS and EXECUTOR_ADDRESS.
Stop any keeper using this signer before deployment to avoid nonce conflicts.

## Simulate a fresh development stack

From `MineHive`:

```sh
export PATH=/root/.foundry/bin:$PATH
python3 contract/scripts/deploy_network.py --account evm-testnet
```

This performs the read-only capability probe, then simulates a fresh stack. It
does not send transactions and does not publish predicted addresses.

The stack creates:

1. Fixed-supply, 18-decimal mock HIVE (one billion tokens to the deployer).
2. A dedicated Uniswap v4 PoolManager, owned by the deployer. This is our own
   instance, not a claim to use a chain's canonical Uniswap deployment.
3. A native/HIVE pool and owner-controlled liquidity helper. Defaults are 3000
   fee pips, spacing 60, a 100,000 HIVE/native initial ratio, ticks 113940–116340
   and liquidity 100000000000000000. The full native input cap is 0.002 and the
   token cap is 250 HIVE; unused native value is refunded after liquidity entry.
4. A mock price oracle, explicitly administrator-supplied test pricing.
5. DrandVerifier, Treasury, Staking, GridMining and AutoMiner, with reciprocal links.
6. Treasury's pool configuration and 100 million mock HIVE of mining funding.

Rounds remain **unstarted**. These defaults are synthetic development economics,
not token valuation or purchased production rewards. Real-token deployments need
reviewed oracle, funding and existing-pool configuration; changing two variables
cannot choose or create real market liquidity automatically.

## Broadcast and publish

Only run after reviewing the simulation and funding the signer:

```sh
python3 contract/scripts/deploy_network.py --account evm-testnet --broadcast
```

The command simulates again and budgets the sum of transaction values **plus**
remaining gas limits at twice the current gas price. It checks the signer nonce
before broadcast. This helps catch insufficient seed-plus-gas funding, but gas
prices can still change and broadcasts consist of separate transactions.

It publishes addresses only after checking every receipt against the selected
RPC, matching contract creation addresses, checking deployed code, checking
owners and reciprocal wiring, and confirming reward funding and unstarted rounds.

Public address records are updated automatically:

- `contract/deployments/<chainId>.json`: verified deployment manifest.
- `src/lib/deployments.json`: frontend per-chain registry.
- `keeper/deployments/registry.json`: keeper per-chain registry.

No provider URLs or signer material are written into those files. Commit the
verified address records for hosted builds. The existing Elysium registry remains
available; adding a chain does not overwrite another chain's record.

If a verified deployment already exists on this chain, use `--replace` only for
an intentional fresh stack. The previous manifest is archived; balances, claims,
stakes, liquidity positions and AutoMiner configurations do not migrate.

```sh
python3 contract/scripts/deploy_network.py --account evm-testnet --broadcast --replace
```

## Interrupted broadcasts

Do not rerun without `--resume`, do not change the chain/RPC to another network,
and do not send competing transactions from the signer. Receive a top-up from a
faucet or another wallet if needed. The pending manifest and Foundry's saved
broadcast are chain-specific.

```sh
python3 contract/scripts/deploy_network.py --account evm-testnet --broadcast --resume
```

Add `--replace` if replacing an existing deployment. A candidate file blocks
accidental generation of another fresh transaction sequence. Foundry resumes the
original sequence and requires its nonce to remain valid. If all broadcasts
succeeded but registry publication failed, retry verification/publication alone:

```sh
python3 contract/scripts/deploy_network.py --publish-only
```

Simulated/pending manifests live under `contract/deployments/candidates/` and
are never loaded by the frontend or keeper. Never hand-mark one as verified.
Existing interrupted `DeployTestnetPool` Elysium broadcasts are a separate flow;
this new command does not resume or alter them.

## Frontend and keeper

For local development, Vite reads `.env.network` automatically:

```sh
npm run dev
```

On Vercel set HIVE_CHAIN_ID and HIVE_RPC_URL and rebuild after committing the
registry. The application derives contract addresses from that chain's verified
record and checks the RPC chain ID before transactions. Missing deployments fail
startup/build clearly rather than falling back to a different chain's addresses.
Native currency labels use the registry/default generic native-coin symbol.

On Railway, rebuild the keeper image after committing its registry. Set the same
HIVE_CHAIN_ID and HIVE_RPC_URL. Keep the existing sealed signing credentials,
volume and execution mode. With HIVE_CHAIN_ID supplied, the bootstrap uses the
registry; stale legacy address variables are ignored. Missing/unverified chains
fail closed. No addresses need manual copying between services.

For a read-only local keeper preflight (run from MineHive):

```sh
set -a
source .env.network
set +a
python3 keeper/scripts/keeper.py
```

For a signing keeper, use the existing encrypted-account local/Railway hosting
instructions. Run one executing keeper and do not share the signer with manual
transactions at the same time.

## Activate intentionally

The deployment command never starts rounds. From `MineHive`, with your network
settings loaded and the executing keeper stopped:

```sh
MINING=$(python3 -c 'import json,os; print(json.load(open("contract/deployments/"+os.environ["HIVE_CHAIN_ID"]+".json"))["mining"])')
cast send "$MINING" 'startFirstRound()' \
  --rpc-url "$HIVE_RPC_URL" --account evm-testnet
```

Then start the keeper and test a participating round, settlement, claims, staking,
buybacks and AutoMiner refunds on the actual selected chain. The local tests and
opcode probe do not substitute for that chain's end-to-end validation.

## Legacy individual scripts

They remain available for deliberately supplying an existing token, PoolManager
and oracle. Set HIVE_CHAIN_ID and POOL_MANAGER_ADDRESS explicitly; the scripts no
longer assume Elysium's manager. `DeployProtocol` uses `deployments/<chainId>.json`.
Its simulation still writes a manifest, so archive simulated output before a
broadcast as described in the legacy guide. Use the new runner for automatic
receipt-verified registry publication and a self-contained fresh development pool.

## Validation of this refactor

- 99 local Solidity tests passed, including complete fresh stacks with chain IDs
  31337 and 46630, real local v4 liquidity, and the drand/transient-storage probe.
- 39 Python tests passed across the deployment runner, keeper, registry and
  Railway bootstrap. Coverage includes budget/nonce checks, incomplete receipts,
  mismatched chain records, secret filtering and preservation of other chains.
- The mining browser workflow and per-chain configuration regression passed;
  the production frontend build passed.

The alternate chain IDs above were tested inside the local EVM. A separate
read-only Robinhood public-RPC probe was unavailable; no live Robinhood capability
or deployment success is claimed. No live deployment, migration or funding
transaction was submitted during this refactor.
