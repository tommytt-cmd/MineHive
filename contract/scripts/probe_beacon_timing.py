#!/usr/bin/env python3
"""Read-only timing observations and beacon verification. Never signs or broadcasts."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import statistics
import subprocess
import time
import urllib.request

CHAIN = '04f1e9062b8a81f848fded9c12306733282b2727ecced50032187751166ec8c3'


def fetch(url, data=None):
    request = urllib.request.Request(url, data=None if data is None else json.dumps(data).encode(),
                                     headers={'Content-Type': 'application/json', 'User-Agent': 'HIVE-buffer-probe'})
    with urllib.request.urlopen(request, timeout=12) as response:
        return json.load(response)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--samples', type=int, default=24)
    parser.add_argument('--interval', type=float, default=1)
    parser.add_argument('--rpc-env', default='HIVE_RPC_URL', help='Environment variable containing RPC URL; never included in report')
    args = parser.parse_args()
    if args.samples < 2 or args.interval <= 0:
        parser.error('At least two samples and a positive interval are required')
    url = os.environ.get(args.rpc_env) or 'https://testnet-rpc.elysium.kinetiq.xyz'
    def rpc(method, params):
        value = fetch(url, {'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params})
        if 'error' in value:
            raise ValueError('RPC rejected probe request')
        return value['result']
    if int(rpc('eth_chainId', []), 16) != 99801:
        raise ValueError('Unexpected chain')
    def tagged(tag):
        try:
            block = rpc('eth_getBlockByNumber', [tag, False])
            return {'number': int(block['number'], 16), 'timestamp': int(block['timestamp'], 16), 'hash': block['hash']}
        except Exception:
            return {'unavailable': True}
    tags_before = {tag: tagged(tag) for tag in ('safe', 'finalized')}
    observations, failures = [], 0
    for _ in range(args.samples):
        before = time.time()
        try:
            block = rpc('eth_getBlockByNumber', ['latest', False])
            after = time.time()
            stamp = int(block['timestamp'], 16)
            observations.append({'observedAtUTC': datetime.fromtimestamp(after, timezone.utc).isoformat(),
                                 'number': int(block['number'], 16), 'hash': block['hash'], 'timestamp': stamp,
                                 'requestDurationSeconds': round(after - before, 3),
                                 'localWallMinusBlockSeconds': [round(before - stamp, 3), round(after - stamp, 3)]})
        except Exception:
            failures += 1
        time.sleep(args.interval)
    if len(observations) < 2:
        raise ValueError('Too few successful observations')
    tags_after = {tag: tagged(tag) for tag in ('safe', 'finalized')}
    info = fetch(f'https://api.drand.sh/{CHAIN}/info')
    if info['hash'] != CHAIN or info['period'] != 3 or info['genesis_time'] != 1727521075:
        raise ValueError('Unexpected drand schedule')
    beacon = fetch(f'https://api.drand.sh/{CHAIN}/public/latest')
    cast = '/root/.foundry/bin/cast'
    def selector(signature):
        return subprocess.check_output([cast, 'sig', signature], text=True).strip()
    default_buffer = int(rpc('eth_call', [{'to': '0xE4CaB43F2E09bFce16D5a2D50BAcE1354C381463',
                                        'data': selector('BEACON_DELAY()')}, 'latest']), 16)
    signature = bytes.fromhex(beacon['signature'])
    word = lambda number: number.to_bytes(32, 'big').hex()
    data = selector('verify(uint64,bytes)') + word(beacon['round']) + word(64) + word(len(signature)) + signature.hex()
    verified = rpc('eth_call', [{'to': '0xAe2eC7F8B8B930bF6164c1E7cDFB9ff556B1180c', 'data': data}, 'latest'])
    expected = '0x' + hashlib.sha256(signature).hexdigest()
    lags = [sample['localWallMinusBlockSeconds'][1] for sample in observations]
    advances = [b['timestamp'] - a['timestamp'] for a, b in zip(observations, observations[1:])]
    report = {'checkedAtUTC': datetime.now(timezone.utc).isoformat(), 'chainId': 99801,
              'scope': 'Read-only RPC observations and eth_call verification; no transaction submission or candidate deployment.',
              'candidateBufferSeconds': 10, 'deployedBufferSeconds': default_buffer,
              'samples': observations, 'failedSamples': failures,
              'summary': {'successfulSamples': len(observations), 'minObservedLagSeconds': min(lags),
                          'medianObservedLagSeconds': round(statistics.median(lags), 3), 'maxObservedLagSeconds': max(lags),
                          'timestampMovedBackwards': any(delta < 0 for delta in advances),
                          'observedLagExceededCandidate': any(lag >= 10 for lag in lags)},
              'safeAndFinalizedBefore': tags_before, 'safeAndFinalizedAfter': tags_after,
              'drand': {'chainHash': CHAIN, 'periodSeconds': info['period'], 'round': beacon['round'],
                        'freshSignatureVerifiedByDeployedVerifier': verified.lower() == expected and expected[2:] == beacon['randomness']},
              'securityApproval': False,
              'limits': ['Local wall clock is assumed correct and not independently attested.',
                         'Latest RPC head age is not a bound on permissible sequencer timestamp lag.',
                         'Short observations do not establish worst-case reorg, ordering or finality guarantees.',
                         'Fast inclusion and accepted signatures do not establish fairness after the beacon becomes public.']}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'summary': report['summary'], 'deployedBufferSeconds': default_buffer,
                      'freshSignatureVerified': report['drand']['freshSignatureVerifiedByDeployedVerifier'],
                      'securityApproval': False}, indent=2))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        raise SystemExit('Read-only probe failed; inspect connectivity/configuration locally. No provider diagnostics are printed.')
