# Montra standard launch-token compatibility

Checked December 4, 2026 against Montra's live documentation and published
LaunchToken ABI, rather than assuming the local launchpad source is current.

- Launch-time supply is selectable; HIVE will use 1B. Decimals are 18.
- Fixed supply after launch: no later minting; self-burns reduce totalSupply.
- ABI confirms `burn(uint256)`, standard transfers/approvals and metadata reads.
- Documentation says no owner, transfer tax, pause, blacklist or rebasing.
- Fees are assessed by the pool/hook, not by wallet-to-wallet token transfers.
- The full supply starts in the hook's locked seed position. A creator first
  buy can occur in the launch transaction. A developer reward allocation must
  come from purchases, not an assumed allocation of the launched supply.
- Optional holder rewards expose `claimRewards()` / `claimRewards(address)`,
  `earned(address)` and related bookkeeping. Contract holders must explicitly
  claim their own rewards; this feature is not implemented in the HIVE mock.
- The published token ABI contains no `getPriceDeviation()` or `isTWAPReady()`.
- Live Montra uses Elysium 99901 and native HYPE. HIVE's test configuration stays
  on 99801 until a separate explicit mainnet deployment decision.

## HIVE implications

Although Montra supports native burns, HIVE deliberately does not depend on them.
Treasury and Staking now transfer allocations to fixed 0xdead, keeping ERC20
totalSupply unchanged. The price feed is separate from the token and must refer
to the actual pool.
Selecting a native-HYPE quote matches the current native-coin buyback direction;
other quote assets require further routing/settlement changes.

Montra uses a dynamic-fee v4 pool with a launch hook. PoolKey.fee is the dynamic
flag, not the selected percentage tier; never enter the displayed percentage as
the PoolKey fee. Read fee, spacing and hook from the launched pool. The buyback
quote/minimum must handle hook fees and any anti-snipe window; simply assuming
fee-free TWAP output can make valid trades revert. Use a real Montra-compatible
pool for integration tests before claiming live swaps work.

The current launchpad-agnostic test token models ERC20 transfers, approvals and
fixed initial supply, and deliberately has no burn function. It does not model the hook, locked seed, launch initialization,
metadata, buy/sell execution fees, anti-snipe logic or holder rewards. Allocating
its initial tokens to a test recipient is not a simulated market purchase.

This is a documentation/ABI review, not deployed-bytecode verification or an
on-chain trade test. No transaction was sent.

Sources:
- https://montramarkets.xyz/docs/launching
- https://montramarkets.xyz/docs/abis/LaunchToken.json
- https://montramarkets.xyz/docs/holders
- https://montramarkets.xyz/docs/fees
- https://montramarkets.xyz/docs/build
- https://montramarkets.xyz/docs/contracts
