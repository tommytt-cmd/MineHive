#!/usr/bin/env python3
"""Run a candidate beacon buffer in an isolated Foundry checkout; never deploy."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--seconds', type=int, default=10)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--forge', default=shutil.which('forge') or '/root/.foundry/bin/forge')
    args = parser.parse_args()
    if not 1 <= args.seconds <= 30:
        parser.error('Candidate must be 1–30 seconds')
    root = Path(__file__).resolve().parents[1]
    original = (root / 'src/GridMining.sol').read_bytes()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='hive-buffer-candidate-') as directory:
        isolated = Path(directory)
        for name in ('src', 'test', 'script'):
            shutil.copytree(root / name, isolated / name)
        shutil.copy2(root / 'foundry.toml', isolated / 'foundry.toml')
        (isolated / 'lib').symlink_to((root / 'lib').resolve(), target_is_directory=True)
        (isolated / 'deployments').mkdir()
        source = isolated / 'src/GridMining.sol'
        candidate, count = re.subn(r'(BEACON_DELAY\s*=\s*)30(\s+seconds;)',
                                  lambda match: match[1] + str(args.seconds) + match[2], source.read_text())
        if count != 1:
            raise SystemExit('Expected one unchanged 30-second default; review source before testing')
        source.write_text(candidate)
        print(json.dumps({'event': 'candidate_test_started', 'candidateBufferSeconds': args.seconds,
                          'scope': 'isolated local tests, no broadcast, excludes live fork suites'}), flush=True)
        log_path = args.output.with_suffix('.log')
        with log_path.open('w') as log:
            result = subprocess.run([args.forge, 'test', '--root', str(isolated), '--summary', '--color', 'never',
                                     '--no-match-contract', 'Testnet.*ForkTest'], stdout=log, stderr=subprocess.STDOUT)
        log = log_path.read_text()
        report = {'checkedAtUTC': datetime.now(timezone.utc).isoformat(),
                  'candidateBufferSeconds': args.seconds, 'defaultBufferSeconds': 30,
                  'productionSourceUnchanged': (root / 'src/GridMining.sol').read_bytes() == original,
                  'broadcast': False, 'forkSuitesExcluded': True, 'exitCode': result.returncode,
                  'passed': len(re.findall(r'^\[PASS\]', log, re.M)),
                  'failed': len(re.findall(r'^\[FAIL', log, re.M)),
                  'skipped': len(re.findall(r'^\[SKIP', log, re.M)),
                  'securityApproval': False,
                  'limits': 'Contract correctness under simulated timestamps; not a bound on sequencer timestamp lag, reorgs or finality.'}
        args.output.write_text(json.dumps(report, indent=2) + '\n')
        print(json.dumps(report, indent=2), flush=True)
        if result.returncode or not report['productionSourceUnchanged']:
            raise SystemExit(1)


if __name__ == '__main__':
    main()
