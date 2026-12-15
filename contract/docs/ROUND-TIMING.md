# Scheduled round opening

New contract deployments reserve a shared transition window before each subsequent round accepts entries:

- A funded round settles, then has 11 seconds for the reveal/winner/reset presentation.
- The frontend presents the existing 10.5-second animation aligned to that window (the contract uses whole seconds).
- After the animation, every connected client shows `NEXT IN 00:05` through `00:01`.
- At the scheduled `startTime`, betting opens with `endTime = startTime + 60 seconds`.
- Empty rounds reserve one second for their brief reset, then the same five-second countdown.
- The first round starts immediately with a full 60 seconds.

Both `deploy` and `deployFor` reject entries before `startTime` and at/after `endTime`. AutoMiner execution and its eligibility view enforce the same bounds. Before opening, `getCurrentRoundInfo` reports `isActive=false` and `timeRemaining=60`; this keeps the keeper from resetting a scheduled empty round or automining early. Opening is timestamp-based and needs no additional keeper transaction.

The frontend derives the countdown from on-chain start/end times. The reveal is aligned to the same schedule, including reconnects and delayed snapshots. A late visitor joins the current animation/countdown/betting phase; the interface never invents an extra private 60-second betting window. Existing deployments that start the next round immediately retain their original timeline.

## Deployment requirement

This is a Solidity behavior change. The existing deployed GridMining and AutoMiner addresses do not change when these source files or the frontend are pushed. They are not proxy upgrades.

Deploy the updated contract versions and verify wiring, reward funding and the scheduled round boundary before switching the frontend and keeper to the new mining/AutoMiner addresses. Plan settlement, outstanding claims, active AutoMiner configurations/refunds and pending vault fees on the old deployment before any migration. Do not redirect live contracts or move backing funds automatically. The current deployment manifest remains a record of the existing deployment until replacement transactions are verified.

See [the deployment runbook](DEPLOYMENT.md) for contract setup. The keeper and frontend must point to the same deployment. The 30-second drand buffer is unchanged; this transition window begins after settlement, not during beacon resolution.

The [isolated ten-second buffer experiment](validation/BEACON-BUFFER-10S.md)
records functional tests and live read-only observations. It does not change
the default or any deployed contract.

The [five-second candidate experiment](validation/BEACON-BUFFER-5S.md) also
passed the local suites; it has the same deployment and timing-validation limits.

## Checks

```bash
# From MineHive
forge test --root contract --match-contract RoundTimingTest
python3 -m unittest discover -s keeper/scripts -p 'test_keeper.py'
npx playwright test tests/round-workflow.spec.ts --grep 'countdown → resolving|scheduled start'
```
