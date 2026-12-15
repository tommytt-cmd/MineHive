# Ten-second drand buffer experiment

Tested on 2026-12-06. The isolated **10-second candidate passed 95 local
contract tests**, with zero failures. Live read-only checks also verified a
fresh drand signature using the deployed Elysium verifier.

This is a functional experiment, not approval of a shorter production safety
buffer. No transactions were submitted. The checked-in default and deployed
GridMining buffer both remain **30 seconds**.

## Contract checks

The runner copies the contracts and tests into a temporary directory, changes
only that copy's `BEACON_DELAY` to ten seconds, and runs the local Foundry suites.
It checks that the original GridMining source remains unchanged afterward.
The two live fork suites are excluded from this run.

Coverage includes all three alignments of the three-second beacon schedule:

- Entries fail at betting close, and a funded round cannot reset its beacon.
- The committed publication is 10, 11 or 12 seconds after close.
- Beacon submission fails before its publication time.
- Submission and settlement work at publication under simulated timestamps.
- A genuine recorded drand signature works through the production verifier,
  settlement and claims.
- The next round still receives a full 60-second betting window.

See [the test result](beacon-buffer-10s-local.json) and
[the full Foundry log](beacon-buffer-10s-local.log).

The updated `DrandRoundTest` suite was also rerun against the unchanged
30-second default: **5 passed, zero failures**.

## Live observations

On chain 99801, 24 successful latest-block observations were collected between
13:48:57 and 13:49:40 UTC, with no failed samples or backwards timestamps in
that sequence. Using response receipt time minus the block timestamp, the
observed difference ranged from -0.495 to 1.261 seconds (median 0.530 seconds).
Negative differences can reflect clock differences and whole-second block
timestamps; the local clock was not independently attested.

The deployed verifier accepted fresh evmnet beacon **23014637**, and its result
matched SHA-256 of the signature and the drand API randomness. The API schedule
was checked against the configured chain hash, genesis and three-second period.
The deployed mining contract reported `BEACON_DELAY() = 30`.

See [the read-only observation report](beacon-buffer-10s-observations.json),
including individual samples and the RPC's safe/finalized heads. Latest-head
freshness is separate from finality.

## Interpretation

Ten seconds works in these functional tests. It targets a beacon roughly
20 seconds earlier than the current buffer. **Ten seconds is not a measured
end-to-end settlement time**: beacon availability, keeper detection, submission
and settlement transactions add latency. No funded round using a deployed
ten-second candidate was timed in this experiment.

The short observation window does not bound sequencer timestamp lag, transaction
ordering, outages or reorganizations. If entries can still be ordered into
pre-close blocks after the beacon becomes public, a participant could know the
outcome before entering. Neither this run nor the existing 30-second setting
establishes a worst-case fairness guarantee. Verify Elysium's applicable timing
and ordering assumptions before adopting a shorter buffer.

The reveal animation and subsequent ten-second `NEXT IN` countdown are separate
from this pre-beacon buffer and are unaffected by this isolated experiment.

## Reproduce

From `MineHive` with Foundry installed:

```sh
python3 contract/scripts/test_beacon_buffer.py --seconds 10 \
  --output contract/docs/validation/beacon-buffer-10s-local.json
python3 contract/scripts/probe_beacon_timing.py \
  --output contract/docs/validation/beacon-buffer-10s-observations.json
forge test --root contract --match-contract DrandRoundTest
```

The probe uses `HIVE_RPC_URL` if set, otherwise the public Elysium testnet RPC.
It never signs, broadcasts, or includes the provider URL in its report.
