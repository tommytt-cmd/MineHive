# HIVE frontend

A React and TypeScript simulation of HIVE grid mining, staking, protocol exploration, and user profiles. Wallets, rewards, balances, and transactions are simulated.

## Run

Use Node 20.19+ (Node 24 recommended).

```sh
npm ci
npm run dev -- --port 5173
npm run build
```

## Source structure

- `src/components/`: shared header, bottom navigation, activity feed, leaderboard, bee, honeycomb frames, and other reusable UI.
- `src/hooks/`: simulation clock, shared demo wallet context, and React Query data hooks.
- `src/lib/`: pure simulation rules, navigation definitions, mock async data adapters, and the shared QueryClient.
- `src/routes/`: Mine (`index.tsx`), Stake, Explore, Profile, and About pages.
- `src/routes/_root.tsx`: root route and persistent layout; composes QueryClientProvider, WalletProvider, Header, Outlet, and BottomNav.
- `src/router.tsx`: code-based TanStack Router route registration and scroll restoration.
- `src/entry.tsx`: React entry point.

## Data and state

TanStack React Query caches mock protocol metrics, activity records, miners, and profile rounds. Query keys are centralized in `hooks/useHiveQueries.ts`; profile keys include the demo address. Data stays fresh for one minute and inactive queries remain cached for five minutes. Failed reads expose a retry action. Replace the adapters in `lib/mock-api.ts` when API or contract reads become available.

Local form controls, simulation timing, and preview actions remain React state. There are no server writes, so no artificial network mutations are used. Wallet connection persists across client-side page navigation; staking demo balances also persist between page visits through the root provider. Reloading resets the simulation and cache.

## Simulation and verification

The round lifecycle is loading → betting → resolving → reveal → winner → reset. Use the simulation controls to pause, change speed, preview a reveal, or restart. Outcomes are deterministic; no blockchain randomness or real transactions are used.

`npm run build` checks TypeScript and creates the production bundle. With Bun available, `bun test tests/simulation.test.ts` checks pure phase boundaries and round plans in `src/lib/simulation.ts`. Browser verification screenshots and reference captures live in `screenshots/`.

The bee asset is a generated derivative of the supplied illustration. See `public/assets/bee-cutout-notes.txt` for provenance. UI and animations respect reduced-motion preferences.

## Solidity testing

Foundry configuration lives in `contract/foundry.toml` and compiles all four contracts using Solidity 0.8.26, Cancun EVM, optimizer, and via-IR. Dependencies are vendored under `contract/lib/`; `contract/lib/dependencies.lock.json` records provenance and `contract/lib/SHA256SUMS` pins every vendored file. No other workspace checkout is required to build.

```sh
python3 contract/scripts/verify-contract-deps.py
forge build --root contract --offline
forge test --root contract --offline -vv
```

Install Solidity 0.8.26 through Foundry first if it is not already cached; the `--offline` commands intentionally do not download a compiler. These commands require no private keys, RPC, or transactions.

`contract/test/Protocol.t.sol` wires GridMining, Treasury, Staking, and AutoMiner together. It covers ETH fees/payout conservation, funded rewards without minting or roasting, inclusive jackpot payouts, buyback burns and staking distributions, principal withdrawal and separate claims, executor permissions, AutoMiner stopping/refunds, and fuzzed staking principal protection.

Mocks in `contract/test/mocks/` are strictly local test fixtures: the token permits unrestricted minting, drand proof verification is mocked in economic fixtures, and PoolManager swaps use a fixed price. Separate drand tests verify a real evmnet signature through settlement. Pool mocks do not validate live Uniswap behavior or Elysium swap compatibility.

Phase 3 changes GridMining to funded existing-token rewards: 100 HIVE proportionally shared by winning-cell miners and 10 HIVE added to the jackpot before its 1-in-777 trigger. Amounts assume 18 token decimals. `fundRewards` requires owner approval and transfers existing tokens; it does not buy tokens or mint them.

The full 110-token budget is reserved at round start. `roundRewardsFunded(roundId)` discloses eligibility before entry; top-ups affect subsequent rounds. Unfunded rounds continue their ETH game but cannot award or consume the existing jackpot. Empty and no-winner rounds release their reservation without contributing to the jackpot. This retains the existing no-winner ETH policy pending final specification.

`availableRewardFunding()` excludes active-round reserves, the jackpot, settled claims, and conservative rounding dust. `getFundingStatus()` exposes a 90-day warning based on 1,440 rounds/day; an external monitor must deliver alerts. No rewards can be withdrawn by the owner. If token or ETH backing is insufficient, claims revert without deleting entitlements.

Each round commits to a future drand evmnet beacon before betting opens. Keepers call `reset()` only to advance empty rounds; nonempty rounds use `submitBeacon(roundId, signature)` after the committed publication time, then `settleRound(roundId)`. Verified signatures only store randomness. Settlement credits operations and vault fees; operations calls `withdrawAdminFees()`, and anyone can forward credited vault funds with `flushVaultFees(treasuryAddress)`. Fee-transfer failures do not block settlement. Legacy BEAN claim/view names remain ABI aliases with zero roasting and zero claim fees; `claimHIVE()` is preferred.

Randomness rerolls are disabled. Drand outage recovery/refund policy still requires agreement. Treasury price protection and completed AutoMiner refund accounting are implemented locally. Mocks and passing local tests do not verify Elysium swaps or production security. No deployment is performed by these tests.

## Treasury and staking hardening — Phase 4

Treasury quotes native-token input into HIVE raw units using Uniswap tick math. Its spot-versus-TWAP check compares prices in basis points, rather than comparing tick counts with basis points. Every buyback enforces a TWAP-derived minimum output for the ETH actually consumed. A partial fill keeps unspent ETH in the vault; a failed swap, inadequate output, or failed/taxed staking transfer reverts the entire transaction. Callback authentication also requires an active Treasury-initiated swap.

The oracle still lives behind the existing token interface (`isTWAPReady` and `getPriceDeviation`). It must report a mature TWAP for the exact configured native-token/HIVE pool, with native token as currency0. Production oracle implementation, freshness, pool matching, liquidity depth, and Elysium execution remain integration requirements. These changes do not make a manipulable or stale oracle safe, nor do local tests prove MEV resistance. The permissionless, argument-free buyback uses an execution-time TWAP rather than a queued caller quote.

Staking tracks `rewardReserve` independently of `totalStaked`. New distributions must have additional token backing; existing rewards and principal cannot be reused to announce new yield. Transfers into staking must deliver their exact declared amount. Claims and compounds decrease the reserve only by amounts actually paid or moved into principal; unpaid rewards remain owed. A zero-value claim or compound reverts, including any executor fee deduction. Principal withdrawals revert when principal backing is insufficient. Conservative rounding dust remains reserved.

Existing manual and paid third-party compounding functions are retained; including paid compounding in the final HIVE product is still undecided. The fee reserve is only charged when positive funded yield is compounded. `contract/test/Hardening.t.sol` covers these accounting and buyback failure cases with configurable mocks; it is not a deployment or security audit.

## AutoMiner and keeper — Phase 5

AutoMiner now accounts separately for active deposits (`remainingDeposits` / `totalUserDeposits`), user refunds (`refundCredits` / `totalRefundCredits`), and earned executor fees. Successful deployments spend the snapshotted per-round cost. Completion credits every remaining wei without an external refund call; a new configuration never overwrites those credits. `withdrawRefund(recipient)` collects completed-run remainders. `stop()` preserves immediate refunds; `stopTo(recipient)` supports wallets that reject ETH. Failed transfers preserve the refundable entitlement. `getUserState` reports actual remaining deposits plus accumulated refund credits, including rounding remainders.

Executor fee changes do not alter existing configs. Bounds prevent deposit/round truncation, batch failures roll back only the failing user's attempt, and fees can only be collected from the earned-fee balance. `accountedETH()` sums all active deposits, refund credits, and earned fees. Donations are not spendable user budgets. Switching the game while users have active configurations is rejected.

The keeper uses Python's standard library and Foundry `cast`. It verifies the chain, contract code, reciprocal wiring, and (for broadcasting) the configured executor account. It advances expired empty rounds, fetches the exact committed drand beacon without replacement, relays its signature for on-chain verification, settles verified rounds, executes funded AutoMiner configurations, forwards vault fees, and executes eligible buybacks. User pagination rotates across bounded cycles. Low-funding warnings and transaction results are JSON log lines; alerts are not sent to external services.

Read-only, one-cycle example, from the repository root after the contracts are deployed:

```sh
export HIVE_RPC_URL=https://testnet-rpc.elysium.kinetiq.xyz
python3 contract/scripts/keeper.py \
  --mining "$MINING_ADDRESS" \
  --auto-miner "$AUTOMINER_ADDRESS" \
  --treasury "$TREASURY_ADDRESS"
```

Add `--watch --interval 15` for continuous planning. Transactions require explicit `--execute --account ACCOUNT_NAME --password-file /existing/protected/password-file`. Use an existing encrypted Foundry keystore for the configured executor, not a raw private key argument. The script never writes credentials. It takes a local file lock to prevent duplicate processes on the same host; multiple hosts require separate coordination. It does not run as a service until an operator starts it.

Planned actions are separate transactions and can become stale; failures are logged and state is re-read next cycle. Funds forwarded or rounds settled in one cycle can make new actions eligible in a later cycle. Operations-fee withdrawal and executor-fee collection remain explicit operator actions. Random AutoMiner cells are sampled by the executor; drand determines round outcomes only. There is no VRF subscription. Beacon availability and the unresolved outage/refund policy remain operational considerations.

Local keeper tests:

```sh
python3 -m unittest discover -s contract/scripts -p 'test_keeper.py' -v
```

Keeper policy is tested with a fake read/send client, and the Solidity suite tests a two-round deployment → settlement → fee forwarding → buyback → staking distribution lifecycle. This is not a live Elysium keeper run. No keeper transactions were broadcast during implementation.

## Drand migration

See [the integration notes](contract/docs/DRAND-MIGRATION.md) for constructor changes, beacon timing, keeper behavior and security limits. This changes deployment/ABI configuration; existing deployments are not upgraded.
