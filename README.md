For chain-portable development deployment, use [the EVM network guide](contract/docs/EVM-NETWORKS.md). Network selection uses `HIVE_CHAIN_ID` and `HIVE_RPC_URL`; verified contract addresses are published automatically for the frontend and keeper.

# HIVE frontend

React and TypeScript frontend for the deployed HIVE protocol on Elysium testnet (99801). Browser wallets sign mining, staking, claims and AutoMiner transactions; protocol data comes from contract reads. The HIVE token and price oracle remain test mocks.

## Run

Use Node 20.19+ (Node 24 recommended).

```sh
npm ci
npm run dev -- --port 5173
npm run build
```

## Source structure

- `src/components/`: shared header, bottom navigation, activity feed, leaderboard, bee, honeycomb frames, and other reusable UI.
- `src/hooks/`: live round presentation, injected-wallet context, shared transaction state and React Query hooks.
- `src/lib/`: testnet client/address configuration, contract ABIs, on-chain data adapters, navigation and the shared QueryClient. Old simulation helpers remain isolated fixtures.
- `src/routes/`: Mine (`index.tsx`), Stake, Explore, Profile, and About pages.
- `src/routes/_root.tsx`: root route and persistent layout; composes QueryClientProvider, WalletProvider, Header, Outlet, and BottomNav.
- `src/router.tsx`: code-based TanStack Router route registration and scroll restoration.
- `src/entry.tsx`: React entry point.

## Data and verification

TanStack React Query caches live protocol, account, activity and bounded history
reads. Account query keys include the connected address. Reads are batched, errors
have retry controls, and stale round data disables manual entries. Local state
holds form selections and confirmed-result presentation only. The wallet handles
all signing; the application does not read encrypted Foundry accounts.

The round animation follows confirmed on-chain settlement. Countdown deadlines
come from the current round and chain timestamp. Unsettled rounds remain in the
resolving state; there is no deterministic client-selected winner.

`npm run build` checks TypeScript and creates the production bundle. `npm run
test:e2e` runs Playwright checks with simulated RPC/wallet responses, covering
missing-wallet feedback, network switching, exact staking approval/deposit,
manual cell-index mapping, selected-cell AutoMiner budgets, round snapshots,
resolving, verified reveal, winner, reset, empty rounds, mobile return-to-live,
small-amount formatting and the user-provided hive.mp4 layout. Install a local
Playwright Chromium with `npx playwright install chromium`, or set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to an existing executable.

The production build and original four wallet/browser checks pass. Round workflow
checks are described in [ANIMATIONS.md](ANIMATIONS.md). `npm ci --dry-run --offline
--ignore-scripts --no-audit` also passed. Live read-only desktop captures of Mine,
Stake, Explore and Profile, plus mobile Mine/Stake captures, are in
`screenshots/frontend-*.png`. The mobile checks found no horizontal overflow and
no browser page exceptions. Live captures used a read-only network relay because
direct browser egress was rate limited in this environment; some activity requests
also hit the public provider's rate limit. Configure a higher-capacity Elysium RPC
for reliable usage. No frontend verification transaction was sent to testnet.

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

Treasury now takes a separate immutable `IPriceOracle` address; no token oracle or burn methods are needed. It must report a mature TWAP for the exact configured native-token/HIVE pool, with native token as currency0. Production oracle implementation, freshness, pool matching, liquidity depth, and Elysium execution remain integration requirements. These changes do not make a manipulable or stale oracle safe, nor do local tests prove MEV resistance. The permissionless, argument-free buyback uses an execution-time TWAP rather than a queued caller quote.

Staking tracks `rewardReserve` independently of `totalStaked`. New distributions must have additional token backing; existing rewards and principal cannot be reused to announce new yield. Transfers into staking must deliver their exact declared amount. Claims and compounds decrease the reserve only by amounts actually paid or moved into principal; unpaid rewards remain owed. A zero-value claim or compound reverts, including any executor fee deduction. Principal withdrawals revert when principal backing is insufficient. Conservative rounding dust remains reserved.

Existing manual and paid third-party compounding functions are retained; including paid compounding in the final HIVE product is still undecided. The fee reserve is only charged when positive funded yield is compounded. `contract/test/Hardening.t.sol` covers these accounting and buyback failure cases with configurable mocks; it is not a deployment or security audit.

## AutoMiner and keeper — Phase 5

AutoMiner now accounts separately for active deposits (`remainingDeposits` / `totalUserDeposits`), user refunds (`refundCredits` / `totalRefundCredits`), and earned executor fees. Successful deployments spend the snapshotted per-round cost. Completion credits every remaining wei without an external refund call; a new configuration never overwrites those credits. `withdrawRefund(recipient)` collects completed-run remainders. `stop()` preserves immediate refunds; `stopTo(recipient)` supports wallets that reject ETH. Failed transfers preserve the refundable entitlement. `getUserState` reports actual remaining deposits plus accumulated refund credits, including rounding remainders.

Executor fee changes do not alter existing configs. Bounds prevent deposit/round truncation, batch failures roll back only the failing user's attempt, and fees can only be collected from the earned-fee balance. `accountedETH()` sums all active deposits, refund credits, and earned fees. Donations are not spendable user budgets. Switching the game while users have active configurations is rejected.

The off-chain keeper now lives in [`keeper/`](keeper/README.md), with its scripts, tests, configuration and hosting guides. See its README for local execution and deployment.

## Drand migration

See [the integration notes](contract/docs/DRAND-MIGRATION.md) for constructor changes, beacon timing, keeper behavior and security limits. This changes deployment/ABI configuration; existing deployments are not upgraded.

## Elysium deployment preparation

See [the deployment runbook](contract/docs/DEPLOYMENT.md) and
[public environment template](contract/.env.example). The plain test ERC20 has neither burn nor oracle methods. Treasury uses a separate
oracle and sends scarcity allocations to the fixed burn address without reducing totalSupply. Scripts do not fund or start rounds.

## Live Elysium testnet frontend

The app reads the verified deployment on chain **99801**. Public contract addresses
are in `src/lib/chain.ts`; ABIs in `src/lib/contracts` are generated from Foundry
artifacts. `VITE_HIVE_RPC_URL` may override the public testnet RPC (see the root
`.env.example`). Set that public variable in Vercel if using a browser-accessible
RPC of your own. Vite variables are public; never put a private key, signer password
or server RPC secret in them. The configured native label is ETH/test native coin,
as used by the deployment runbooks.

Connect an injected Ethereum-compatible browser wallet. The app requests Elysium
network switching and account access, simulates calls, asks the wallet to sign,
waits for a successful receipt and refreshes React Query data. Stake approvals
use the entered amount. A shared transaction lock prevents simultaneous app writes.
No keystore is loaded in the browser. Stop a keeper sharing the same signer before
manual writes, or operate the keeper with a separate executor account.

Mining uses actual round deadlines, cell deposits and drand settlement results.
The animation presents confirmed results; it does not select a winner. Manual
entries convert visible cells 1–25 into contract cells 0–24. Auto config uses the
Select mask and currently requires zero executor fees, matching the verified test
deployment. Staking, mining claims, auto cancellation and completed-run refunds
use their deployed contract methods. The token and separate price oracle remain
test mocks. There is no price feed, retail swap page or guaranteed APR.

Activity shows the latest 20 rounds. Wallet history and rankings scan up to 20,000
recent blocks, two blocks behind the tip, in 2,000-block requests. Rankings show
earned allocations, not claims or profit. This bounded browser scan is not a full
indexer or an all-time leaderboard; large deployments need an indexed API. RPC
errors are visible and never replaced with synthetic financial data.

Persistent keeper hosting: [Linux service deployment guide](keeper/docs/KEEPER-DEPLOYMENT.md).

Railway hosting: [Deploy the keeper on Railway](keeper/docs/RAILWAY-KEEPER.md).

Optional live notifications: set `HIVE_WS_RPC_URL` for the keeper and public `VITE_HIVE_WS_RPC_URL` for the frontend. Game HTTP polling remains active at three seconds; see [keeper timing and deployment](keeper/docs/RAILWAY-KEEPER.md#faster-resolution-and-optional-wss).

## Vercel network configuration

Local `.env.network` is ignored by Git and is not uploaded to Vercel. In the
frontend project's Production environment variables, set both:

```dotenv
HIVE_CHAIN_ID=46630
HIVE_RPC_URL=https://rpc.testnet.chain.robinhood.com
```

A browser-compatible Robinhood provider URL can replace the public RPC. The URL
is bundled into browser assets. Remove conflicting `VITE_HIVE_CHAIN_ID` and
`VITE_HIVE_RPC_URL` values, or keep them identical to the settings above. If an
old Elysium `VITE_HIVE_WS_RPC_URL` is present, clear it or replace it with a
Robinhood endpoint. Redeploy after changing variables; existing bundles do not
change. The app should display **Robinhood Testnet**, not Elysium Testnet.
