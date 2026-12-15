#!/usr/bin/env python3
"""Railway runtime bootstrap. Secrets are never read during image builds."""
import base64
import binascii
import json
import os
from pathlib import Path
import re
import sys
import tempfile


module_dir = Path(__file__).resolve().parent
if not (module_dir / 'network_config.py').exists():
    module_dir = Path(__file__).resolve().parents[2] / 'scripts'
sys.path.insert(0, str(module_dir))
from network_config import chain_id, deployment


class ConfigurationError(Exception):
    pass


def prepare(env, secret_dir, lock_dir):
    """Build keeper arguments and private runtime files; never log values."""
    try:
        identifier = chain_id(env.get('HIVE_CHAIN_ID', '99801'))
        if 'HIVE_CHAIN_ID' in env:
            # Registry mode: old chain-specific service variables cannot redirect this chain.
            record = deployment(identifier, env)
            env['HIVE_MINING_ADDRESS'] = record['mining']
            env['HIVE_AUTOMINER_ADDRESS'] = record['autoMiner']
            env['HIVE_TREASURY_ADDRESS'] = record['treasury']
    except (ValueError, OSError):
        raise ConfigurationError('Invalid chain or missing verified deployment registry') from None
    for name in ('HIVE_RPC_URL', 'HIVE_MINING_ADDRESS', 'HIVE_AUTOMINER_ADDRESS', 'HIVE_TREASURY_ADDRESS'):
        if not env.get(name):
            raise ConfigurationError(f'Missing {name}')
    for name in ('HIVE_MINING_ADDRESS', 'HIVE_AUTOMINER_ADDRESS', 'HIVE_TREASURY_ADDRESS'):
        if not re.fullmatch(r'0x[0-9a-fA-F]{40}', env[name]) or int(env[name], 16) == 0:
            raise ConfigurationError(f'Invalid {name}')
    execute = env.get('HIVE_KEEPER_EXECUTE', 'false').lower()
    if execute not in ('true', 'false'):
        raise ConfigurationError('HIVE_KEEPER_EXECUTE must be true or false')
    interval = env.get('HIVE_KEEPER_INTERVAL', '3')
    if not interval.isdecimal() or int(interval) < 1:
        raise ConfigurationError('HIVE_KEEPER_INTERVAL must be a positive integer')
    # Remove credentials even in dry-run mode; children do not inherit them.
    encoded = env.pop('HIVE_KEYSTORE_BASE64', '')
    password = env.pop('HIVE_KEYSTORE_PASSWORD', '')
    args = ['--chain-id', str(identifier), '--mining', env['HIVE_MINING_ADDRESS'],
            '--auto-miner', env['HIVE_AUTOMINER_ADDRESS'], '--treasury', env['HIVE_TREASURY_ADDRESS'],
            '--watch', '--interval', interval, '--lock-file', str(lock_dir / 'keeper.lock')]
    if execute == 'true':
        if not encoded or not password:
            raise ConfigurationError('Execution requires HIVE_KEYSTORE_BASE64 and HIVE_KEYSTORE_PASSWORD')
        try:
            raw = base64.b64decode(encoded, validate=True)
            keystore = json.loads(raw)
            if not isinstance(keystore, dict) or keystore.get('version') != 3 or not isinstance(keystore.get('crypto', keystore.get('Crypto')), dict):
                raise ValueError()
        except (ValueError, binascii.Error, UnicodeError):
            raise ConfigurationError('HIVE_KEYSTORE_BASE64 must encode an encrypted V3 JSON keystore') from None
        for name, data in (('keystore.json', raw), ('password', password.encode())):
            with (secret_dir / name).open('xb') as handle:
                os.chmod(secret_dir / name, 0o600)
                handle.write(data)
        args += ['--execute', '--keystore', str(secret_dir / 'keystore.json'),
                 '--password-file', str(secret_dir / 'password')]
    return args


def report_stage(stage):
    print(json.dumps({'event': 'railway_startup', 'stage': stage}), flush=True)


def main():
    report_stage('bootstrap started')
    os.umask(0o077)
    if os.environ.get('RAILWAY_VOLUME_MOUNT_PATH') != '/data':
        raise ConfigurationError('Attach a Railway volume mounted at /data')
    report_stage('initializing volume')
    lock_dir = Path('/data/hive-keeper')
    lock_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    if os.geteuid() == 0:
        os.chown(lock_dir, 10001, 10001)
        os.setgroups([])
        os.setgid(10001)
        os.setuid(10001)
    report_stage('loading runtime configuration')
    secret_dir = Path(tempfile.mkdtemp(prefix='hive-keeper-'))
    args = prepare(os.environ, secret_dir, lock_dir)
    # exec keeps the keeper as PID 1 so Railway shutdown signals reach it.
    report_stage('starting keeper')
    os.execv(sys.executable, [sys.executable, '/app/keeper.py', *args])


if __name__ == '__main__':
    try:
        main()
    except (ConfigurationError, OSError) as error:
        reason = str(error) if isinstance(error, ConfigurationError) else 'Cannot initialize keeper runtime files'
        details = {'event': 'railway_startup_failed', 'reason': reason}
        if isinstance(error, OSError):
            details.update(errorType=type(error).__name__, errno=error.errno)
        print(json.dumps(details), flush=True)
        raise SystemExit(1)
