"""Public per-chain deployment discovery; never guesses another chain's addresses."""
import json
import os
from pathlib import Path
import re


def chain_id(value):
    raw = str(value)
    if not raw.isdecimal() or not 0 < int(raw) <= 2**53 - 1:
        raise ValueError('HIVE_CHAIN_ID must be a positive safe integer')
    return int(raw)


def deployment(identifier, env=None):
    env = os.environ if env is None else env
    directory = Path(__file__).resolve().parent
    default = directory / 'deployments/registry.json'
    if not default.exists():
        default = directory.parent / 'deployments/registry.json'
    path = Path(env.get('HIVE_DEPLOYMENT_FILE', str(default)))
    record = json.loads(path.read_text()).get(str(chain_id(identifier)))
    if not isinstance(record, dict) or record.get('chainId') != int(identifier) or record.get('verified') is not True:
        raise ValueError('No verified deployment for configured chain; deploy and publish its manifest first')
    for field in ('mining', 'autoMiner', 'treasury'):
        value = record.get(field, '')
        if not isinstance(value, str) or not re.fullmatch(r'0x[0-9a-fA-F]{40}', value) or int(value, 16) == 0:
            raise ValueError(f'Invalid deployment address: {field}')
    return record
