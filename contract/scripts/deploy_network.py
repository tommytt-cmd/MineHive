#!/usr/bin/env python3
"""Fresh development stack on a configured EVM chain. Dry-run unless --broadcast."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT.parent
ADDRESS_KEYS = ('token', 'poolManager', 'liquidityProvider', 'priceOracle', 'drandVerifier', 'mining', 'treasury', 'staking', 'autoMiner')


def network(env):
    raw = env.get('HIVE_CHAIN_ID', '')
    if not raw.isdecimal() or not 0 < int(raw) <= 2**53 - 1:
        raise ValueError('Set HIVE_CHAIN_ID to a positive safe integer')
    rpc = env.get('HIVE_RPC_URL', '')
    if not rpc.startswith(('https://', 'http://')):
        raise ValueError('Set HIVE_RPC_URL to an HTTP(S) RPC endpoint')
    return int(raw), rpc


def load_env(path, env):
    # Parse data, never source/evaluate shell code. Only network settings are shared.
    if path.exists():
        for line in path.read_text().splitlines():
            key, separator, value = line.strip().partition('=')
            if separator and key in ('HIVE_CHAIN_ID', 'HIVE_RPC_URL'):
                env.setdefault(key, value.strip().strip('"').strip("'"))


def rpc_call(url, method, params):
    request = urllib.request.Request(url, json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params}).encode(), {'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=45) as response:
        result = json.load(response)
    if 'error' in result:
        raise ValueError('RPC rejected a preflight/verification request; no provider diagnostics logged')
    return result['result']


def command(args, **kwargs):
    return subprocess.check_output(args, cwd=ROOT, text=True, **kwargs).strip()


def preflight(url, chain_id, forge):
    if int(rpc_call(url, 'eth_chainId', []), 16) != chain_id:
        raise ValueError('RPC chain does not match HIVE_CHAIN_ID')
    subprocess.run([forge, 'build', '--skip', 'test', '--quiet'], cwd=ROOT, check=True)
    verifier = json.loads((ROOT / 'out/DrandVerifier.sol/DrandVerifier.json').read_text())['bytecode']['object'].removeprefix('0x')
    probe = json.loads((ROOT / 'out/NetworkProbe.sol/NetworkProbe.json').read_text())['bytecode']['object'].removeprefix('0x')
    # ABI encode constructor(bytes verifierCreationCode).
    size = len(verifier) // 2
    word = lambda n: f'{n:064x}'
    data = '0x' + probe + word(32) + word(size) + verifier + '00' * ((-size) % 32)
    result = rpc_call(url, 'eth_call', [{'data': data, 'gas': hex(12_000_000)}, 'latest'])
    if result != '0x' + word(1):
        raise ValueError('Network probe failed: Cancun transient storage and BN254 drand verification are required')
    print(json.dumps({'event': 'preflight_passed', 'chainId': chain_id, 'scope': 'opcode/recorded signature compatibility; not timing or fairness approval'}), flush=True)


def read_contract(cast, url, address, signature, *args):
    return command([cast, 'call', address, signature, *args, '--rpc-url', url], stderr=subprocess.DEVNULL).split()[0].lower()


def verify_manifest(manifest, chain_id, receipt_file, url, cast):
    if manifest.get('chainId') != chain_id:
        raise ValueError('Candidate manifest has a different chain ID')
    owner = manifest.get('owner', '')
    for key in (*ADDRESS_KEYS, 'owner'):
        value = manifest.get(key, '')
        if not isinstance(value, str) or not re.fullmatch(r'0x[0-9a-fA-F]{40}', value) or int(value, 16) == 0:
            raise ValueError(f'Invalid manifest address: {key}')
    broadcast = json.loads(receipt_file.read_text())
    transactions, receipts = broadcast.get('transactions', []), broadcast.get('receipts', [])
    if not transactions or len(receipts) != len(transactions) or broadcast.get('pending'):
        raise ValueError('Broadcast incomplete: resume before publishing')
    receipt_by_hash = {r['transactionHash'].lower(): r for r in receipts}
    created = set()
    for tx in transactions:
        saved = receipt_by_hash.get((tx.get('hash') or '').lower())
        if not saved or int(saved['status'], 16) != 1:
            raise ValueError('Missing or failed saved receipt')
        live = rpc_call(url, 'eth_getTransactionReceipt', [tx['hash']])
        if not live or int(live['status'], 16) != 1 or live['blockHash'] != saved['blockHash']:
            raise ValueError('Receipt not confirmed on configured chain')
        if live['from'].lower() != owner.lower():
            raise ValueError('Receipt sender does not match candidate owner')
        if live.get('contractAddress'):
            created.add(live['contractAddress'].lower())
    for key in ADDRESS_KEYS:
        address = manifest[key]
        if address.lower() not in created or rpc_call(url, 'eth_getCode', [address, 'latest']) == '0x':
            raise ValueError(f'{key} was not created in this confirmed broadcast')
    checks = [
        ('mining', 'autoMiner()(address)', 'autoMiner'), ('mining', 'treasury()(address)', 'treasury'),
        ('mining', 'drandVerifier()(address)', 'drandVerifier'), ('mining', 'bean()(address)', 'token'),
        ('treasury', 'gridMining()(address)', 'mining'), ('treasury', 'staking()(address)', 'staking'),
        ('treasury', 'poolManager()(address)', 'poolManager'), ('treasury', 'priceOracle()(address)', 'priceOracle'),
        ('staking', 'treasury()(address)', 'treasury'), ('autoMiner', 'gridMining()(address)', 'mining'),
        ('liquidityProvider', 'manager()(address)', 'poolManager'), ('liquidityProvider', 'token()(address)', 'token'),
    ]
    for source, getter, target in checks:
        if read_contract(cast, url, manifest[source], getter) != manifest[target].lower():
            raise ValueError(f'Wiring mismatch: {source}.{getter}')
    for key in ('mining', 'treasury', 'staking', 'autoMiner', 'liquidityProvider', 'priceOracle'):
        if read_contract(cast, url, manifest[key], 'owner()(address)') != owner.lower():
            raise ValueError(f'Owner mismatch: {key}')
    for key, getter, expected in [('mining', 'gameStarted()(bool)', 'false'),
                                  ('treasury', 'poolConfigSet()(bool)', 'true'),
                                  ('priceOracle', 'isTWAPReady()(bool)', 'true'),
                                  ('mining', 'availableRewardFunding()(uint256)', str(100_000_000 * 10**18))]:
        if read_contract(cast, url, manifest[key], getter) != expected:
            raise ValueError(f'Activation precondition mismatch: {key}.{getter}')


def check_budget(url, signer, broadcast_path, resume=False):
    data = json.loads(broadcast_path.read_text())
    confirmed = {r['transactionHash'].lower() for r in data.get('receipts', []) if int(r['status'], 16) == 1} if resume else set()
    remaining = [t for t in data['transactions'] if (t.get('hash') or '').lower() not in confirmed]
    if not remaining:
        return
    number = lambda value: int(value, 16) if isinstance(value, str) and value.startswith('0x') else int(value)
    latest = number(rpc_call(url, 'eth_getTransactionCount', [signer, 'latest']))
    pending = number(rpc_call(url, 'eth_getTransactionCount', [signer, 'pending']))
    if latest != pending or latest != number(remaining[0]['transaction']['nonce']):
        raise ValueError('Signer nonce changed or has pending transactions; inspect receipts before proceeding')
    value = sum(number(t['transaction'].get('value', '0x0')) for t in remaining)
    gas = sum(number(t['transaction']['gas']) for t in remaining)
    # Conservative estimate includes FULL msg.value (refunds arrive later) and gas.
    price = number(rpc_call(url, 'eth_gasPrice', [])) * 2
    required = value + gas * price
    available = number(rpc_call(url, 'eth_getBalance', [signer, 'latest']))
    if available < required:
        raise ValueError(f'Insufficient balance: have {available} wei; reserve at least {required} wei including transaction value and estimated gas')
    print(json.dumps({'event': 'budget_checked', 'requiredWei': str(required), 'availableWei': str(available),
                      'note': 'Gas prices can change; this is an estimate, not a guarantee'}), flush=True)


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, indent=2) + '\n')
    temporary.replace(path)


def publish(manifest, chain_id, replace):
    target = ROOT / 'deployments' / f'{chain_id}.json'
    if target.exists() and not replace:
        raise ValueError('Existing deployment: pass --replace to archive it explicitly; old funds/claims do not migrate')
    if target.exists():
        stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%f')
        backup = target.parent / 'archive' / f'{chain_id}-{stamp}.json'
        backup.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(target, backup)
    public_fields = {*ADDRESS_KEYS, 'owner', 'chainId', 'stage', 'mockAssets', 'name', 'testnet'}
    manifest = {**{key: value for key, value in manifest.items() if key in public_fields},
                'verified': True, 'verifiedAtUTC': datetime.now(timezone.utc).isoformat()}
    write_json(target, manifest)
    # Public addresses only. No provider endpoints, signer material or environment dump.
    for path in (PROJECT / 'src/lib/deployments.json', PROJECT / 'keeper/deployments/registry.json'):
        registry = json.loads(path.read_text()) if path.exists() else {}
        registry[str(chain_id)] = manifest
        write_json(path, registry)
    print(json.dumps({'event': 'published', 'chainId': chain_id, 'stage': manifest['stage'], 'broadcast': True}), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file', type=Path, default=PROJECT / '.env.network')
    parser.add_argument('--account', default='evm-testnet')
    parser.add_argument('--broadcast', action='store_true')
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--publish-only', action='store_true')
    parser.add_argument('--replace', action='store_true')
    args = parser.parse_args()
    if args.resume and not args.broadcast:
        parser.error('--resume requires --broadcast')
    env = os.environ.copy()
    load_env(args.env_file, env)
    chain_id, url = network(env)
    forge, cast = shutil.which('forge'), shutil.which('cast')
    if not forge or not cast:
        raise ValueError('Install Foundry forge and cast, and put them on PATH')
    pending = ROOT / 'deployments/candidates' / f'{chain_id}-pending.json'
    receipt = ROOT / f'broadcast/DeployStack.s.sol/{chain_id}/run-latest.json'
    target = ROOT / f'deployments/{chain_id}.json'
    if (args.broadcast or args.publish_only) and target.exists() and not args.replace:
        raise ValueError('A deployment already exists. Use --replace only for an intentional fresh stack')
    if args.publish_only:
        if int(rpc_call(url, 'eth_chainId', []), 16) != chain_id:
            raise ValueError('RPC chain mismatch')
        manifest = json.loads(pending.read_text())
        verify_manifest(manifest, chain_id, receipt, url, cast)
        publish(manifest, chain_id, args.replace)
        return
    if args.broadcast and pending.exists() and not args.resume:
        raise ValueError('Pending broadcast exists: use --resume; do not regenerate its transactions')
    if args.resume and not pending.exists():
        raise ValueError('No pending candidate for this chain')
    preflight(url, chain_id, forge)
    signer = command([cast, 'wallet', 'address', '--account', args.account])
    if args.resume:
        if json.loads(pending.read_text())['owner'].lower() != signer.lower():
            raise ValueError('Resume signer differs from pending owner')
    env['DEPLOYER_ADDRESS'] = signer
    output = pending if args.broadcast else pending.with_name(f'{chain_id}-simulation.json')
    output.parent.mkdir(parents=True, exist_ok=True)
    env['HIVE_DEPLOY_OUTPUT'] = str(output)
    command_args = [forge, 'script', 'script/DeployStack.s.sol:DeployStack', '--rpc-url', url, '--sender', signer]
    if args.broadcast:
        if args.resume:
            check_budget(url, signer, receipt, resume=True)
        else:
            simulation = pending.with_name(f'{chain_id}-simulation.json')
            env['HIVE_DEPLOY_OUTPUT'] = str(simulation)
            subprocess.run(command_args, cwd=ROOT, env=env, check=True)
            check_budget(url, signer, receipt.parent / 'dry-run/run-latest.json')
            env['HIVE_DEPLOY_OUTPUT'] = str(pending)
    if args.broadcast:
        command_args += ['--account', args.account, '--broadcast', '--slow']
    if args.resume:
        command_args += ['--resume']
    subprocess.run(command_args, cwd=ROOT, env=env, check=True)
    if not args.broadcast:
        print(json.dumps({'event': 'simulation_only', 'chainId': chain_id, 'published': False}), flush=True)
        return
    manifest = json.loads(pending.read_text())
    verify_manifest(manifest, chain_id, receipt, url, cast)
    publish(manifest, chain_id, args.replace)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, KeyError, subprocess.SubprocessError) as error:
        # urllib errors and subprocess command strings can contain provider credentials.
        message = str(error) if isinstance(error, ValueError) else 'Operation failed; inspect local receipts/configuration. Never restart an interrupted broadcast without --resume.'
        print(message, file=__import__('sys').stderr)
        raise SystemExit(1)
