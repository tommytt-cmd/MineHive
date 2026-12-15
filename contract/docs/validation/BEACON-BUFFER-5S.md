# Five-second drand buffer experiment

On 2026-12-06, the isolated five-second candidate passed **95 local contract
tests, with zero failures**. The two live fork suites were excluded. No
transactions were submitted and no candidate was deployed.

The runner changed `BEACON_DELAY` only in a temporary copy and confirmed that
the original GridMining source stayed unchanged. The checked-in default remains
30 seconds; this experiment does not change the deployed contract.

## What passed

- All three beacon alignments: publication 5, 6 or 7 seconds after betting close.
- Entries rejected at close, and funded rounds unable to change their beacon by resetting.
- Early beacon submission and settlement rejected.
- Valid submission, settlement, and a full 60-second subsequent betting window.
- A genuine recorded drand signature verified through production verification,
  settlement and claims.
- The remaining local protocol, staking, treasury, AutoMiner and timing suites.

Evidence: [machine-readable result](beacon-buffer-5s-local.json) and
[full Foundry log](beacon-buffer-5s-local.log).

## Timing and limits

Compared with the ten-second candidate, this selects a beacon either three or
six seconds earlier depending on schedule alignment. It does not establish
five-second end-to-end resolution: beacon delivery, keeper detection and two
transactions add latency. Reveal animation and the subsequent `NEXT IN`
countdown are separate and unchanged.

These tests simulate block timestamps. They do not demonstrate Elysium's
worst-case timestamp lag, transaction ordering or reorganization bounds. If
entries can be ordered into pre-close blocks after a beacon becomes public,
participants could enter with knowledge of the outcome. The smaller buffer
leaves less margin for that risk.

This run contains no new live timing measurement. The earlier
[ten-second experiment](BEACON-BUFFER-10S.md) includes a short read-only Elysium
sample; it is not a worst-case bound or a deployed five-second trial.
Functional success alone does not establish that five seconds is safe to adopt.

## Reproduce

From `MineHive`, with Foundry installed:

```sh
python3 contract/scripts/test_beacon_buffer.py --seconds 5 \
  --output contract/docs/validation/beacon-buffer-5s-local.json
```
