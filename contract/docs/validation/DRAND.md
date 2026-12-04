# drand evmnet validation on Elysium testnet

Result: **compatible in a read-only execution probe**, December 4, 2026.

At chain ID 99801, block 33889310, a constructor simulated using `eth_call`
created the upstream evmnet registry, verified a real beacon, stored its
randomness, and returned that value. Nothing was deployed and no transaction
was broadcast. The returned value matched SHA-256 of the beacon signature.

| Check | Result |
| --- | --- |
| Real evmnet round 22951977 | Accepted, expected randomness returned |
| Same signature with round incremented | Reverted: Invalid signature |
| Modified signature | Reverted: Invalid signature |
| Truncated signature | Reverted: Invalid G1 bytes length |
| BN254 pairing precompile, address 0x08 | Empty pairing returned a 32-byte true value |

Full RPC responses, block hash, beacon, network metadata, compiler settings and
source hashes are in [drand-elysium.json](./drand-elysium.json).

## Reproduction

Requires Python 3, Git, network access and Solidity 0.8.26. From the project root:

```bash
git clone https://github.com/randa-mu/bls-solidity.git /tmp/hive-drand-verifier
git -C /tmp/hive-drand-verifier checkout 11af179a8287d978659aae07adb66aa60f64b8a6
python3 contract/scripts/validate_drand.py \
  --source-dir /tmp/hive-drand-verifier \
  --solc /root/.svm/0.8.26/solc-0.8.26 \
  --output /tmp/hive-drand-validation.json
```

The script checks the source revision and clean contents of the four imported
upstream files. It compiles for Cancun with optimization, fetches an evmnet
beacon, checks chain ID and pins all EVM probes to one block. Reproduction
uses a fresh beacon and block. Negative checks require specific execution
reverts, rather than treating transport or arbitrary RPC errors as success.

## Decision and limits

Proceed with evmnet integration for HIVE testnet. This report records the compatibility probe before migration. The subsequent
local drand integration is described in [DRAND-MIGRATION.md](../DRAND-MIGRATION.md).

This is not an audit, deployed-registry identity check, gas benchmark, outage
test, or end-to-end HIVE settlement test. The upstream verifier is explicitly
experimental and unaudited, and its repository is archived. Before production,
select and review a maintained verification implementation and its security
assessment. Do not treat this probe as production approval.

The integration must pin the beacon network/key and a specific future round
before betting, enforce betting closure before beacon publication with a
chain-appropriate safety buffer, allow permissionless signature relay, and
prevent replacement beacons or rerolls. Elysium timestamp/sequencer assumptions
and a fair outage policy still need explicit treatment. Domain separation must
bind derived HIVE randomness to chain, contract, game round and purpose.

Sources:
- https://docs.drand.love/developer/
- https://github.com/randa-mu/bls-solidity/tree/11af179a8287d978659aae07adb66aa60f64b8a6
- https://docs.drand.love/blog/2025/08/26/verifying-bls12-on-ethereum/
