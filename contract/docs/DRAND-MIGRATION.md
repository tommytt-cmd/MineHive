# HIVE drand migration

HIVE uses drand's evmnet beacon, with BN254 signature verification on-chain.
The source migration is local; no contracts have been deployed or upgraded.

## Deployment and ABI

Deploy `DrandVerifier` without arguments, then deploy `GridMining` with
`(verifierAddress, hiveTokenAddress, treasuryAddress, feeCollectorAddress)`.
Verify the verifier's deployed bytecode against the reviewed source; a getter
claiming the correct chain hash is not proof of verifier identity. Constructor
checks only require deployed code. The verifier address is immutable and must
never be a mutable proxy. No Chainlink coordinator, subscription, config,
callback, or LINK/native VRF subscription funding is used.

Ownership now uses OpenZeppelin Ownable (deployer as initial owner) instead
of Chainlink's inherited ownership implementation. The round getter's old
request-ID slot is now `beaconRound`. The request-to-round mapping and
`setVRFConfig`, coordinator management, and raw callback entry points are
removed. `emergencyResetRandomness()` always reverts. Existing deployments
need fresh deployment and explicit fund/user migration planning; this source
change does not migrate deposited funds.

## Round lifecycle

1. On round opening, commit to the first beacon publication at or after
   `endTime + 30 seconds`. evmnet genesis is 1727521075 and period is 3 seconds;
   round 1 publishes at genesis. Emit the commitment in `BeaconCommitted`.
2. Accept deployments only before endTime. The 60-second betting window is
   followed by at least 30 seconds awaiting the beacon, plus relay/settlement
   latency. The full cycle therefore exceeds 90 seconds. Existing funding
   runway estimates use the conservative 1440-round/day upper bound.
3. Anyone fetches `/CHAIN_HASH/public/BEACON_ROUND` and calls
   `submitBeacon(gameRound, signature)` at or after publication. The contract
   verifies the exact pinned beacon round and key; HTTP is not trusted.
4. SHA-256(signature) is bound to the HIVE domain, chain ID, contract address,
   game round and beacon round. Separate hashes derive cell and jackpot words.
5. Anyone calls `settleRound(gameRound)` after verification. The existing fee,
   token-reservation, jackpot and claim rules apply. No external payout runs
   in the signature submission.
6. Empty rounds can advance via `reset()` after betting closes. Nonempty
   `reset()` is a harmless no-op and never changes the beacon commitment.

Duplicate, early and stale submissions are rejected. The verifier checks the
signature point is on-curve before pairing to reject malformed points cheaply;
the tampered-signature test enforces a gas bound for that rejection. There is no owner/key
replacement, alternate-beacon selection, cancellation or reroll. An outage
waits for the same beacon; a refund/recovery policy is not implemented.

## Keeper

The keeper fetches the exact committed round from api.drand.sh, with
api2.drand.sh as a fallback for the same network and round. It never uses
`latest`. Unavailable or malformed responses leave the round pending while
other protocol actions can proceed. Submission and settlement are separate
cycles. The on-chain verifier rejects forged HTTP responses. Dry-run remains
the default; broadcasting still requires explicit `--execute` and signer
configuration. Anyone can relay manually if the executor is unavailable.

## Dependencies and security limits

The BN254 library is pinned to randa-mu/bls-solidity revision
`11af179a8287d978659aae07adb66aa60f64b8a6`, with original MIT license and exact
file hashes in `contract/lib/SHA256SUMS`. Foundry compiles the verifier with
Solidity 0.8.26, Cancun, optimization at 200 runs and legacy code generation,
matching the compatibility probe. Other contracts retain their IR pipeline;
`IDrandVerifier` separates their compilation from the cryptographic source. This upstream repository is archived
and explicitly experimental and unaudited. This integration is suitable for
testnet evaluation; production requires cryptographic and protocol review.
The legacy Chainlink vendor snapshot is retained unused, with its status
marked in the dependency lock file.

The fixed 30-second buffer assumes Elysium cannot accept bets with an old
block timestamp after the future beacon becomes public. Timestamp drift,
sequencer behavior, inclusion delay and reorganizations must be assessed
before real-value use; the compatibility probe did not validate those bounds.
Drand threshold compromise and beacon availability are additional trust and
liveness assumptions. EVM compatibility is not an audit or a fairness proof.

## Validation

- [Read-only Elysium verification report](validation/DRAND.md).
- `forge test --root contract --offline -vv`: real beacon acceptance, invalid
  signatures/rounds/lengths, production settlement and claims, commitment
  timing, early/duplicate/stale submissions, existing economics and AutoMiner.
- `python3 -m unittest discover -s contract/scripts -p test_keeper.py -v`.
- `python3 contract/scripts/verify-contract-deps.py`.

Local verification completed December 4, 2026: 69 Solidity tests passed,
including 1,024 fuzz cases across four fuzz tests; 15 keeper tests passed.
Dependency checks and Solidity formatting checks passed. Tests deploy compiled
production artifacts using forge-std rather than embedding creation bytecode.
No transactions were broadcast.
