#!/usr/bin/env python3
"""HIVE keeper. Read-only by default; --execute uses a Foundry encrypted account."""
import argparse
from collections import deque
from contextlib import closing
from dataclasses import dataclass
import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import signal
import threading
import subprocess
import sys
import time
import urllib.request

from network_config import chain_id, deployment

ROUND_SIG = 'rounds(uint64)(uint256,uint256,uint256,uint256,uint256,uint8,address,uint256,uint256,uint256,uint256,bool,uint256)'
CONFIG_SIG = 'configs(address)(uint8,uint8,bool,uint16,uint32,uint128,uint64,uint64,uint128,uint32,uint96)'

@dataclass(frozen=True)
class Action:
    target: str
    signature: str
    args: tuple = ()
    label: str = ''

def as_int(value):
    if isinstance(value, int):
        return int(value)
    return int(str(value).split()[0], 0) if str(value).startswith('0x') else int(str(value).split()[0])

def cast_data(output):
    value = json.loads(output)
    if isinstance(value, dict) and 'schema_version' in value:
        if not value.get('success'):
            raise RuntimeError('Foundry reported an unsuccessful response')
        return value['data']
    return value

def select_blocks(config, sampler=None):
    """Select masks are authoritative on-chain; random strategy is executor-sampled."""
    count = as_int(config[1])
    if not 1 <= count <= 25:
        raise ValueError('Invalid configured cell count')
    if as_int(config[4]):
        return []
    return list(range(25)) if count == 25 else (sampler or secrets.SystemRandom()).sample(range(25), count)

DRAND_CHAIN = '04f1e9062b8a81f848fded9c12306733282b2727ecced50032187751166ec8c3'

def fetch_beacon(round_number):
    """Fetch only the committed round. On-chain BLS verification is authoritative."""
    for host in ('https://api.drand.sh', 'https://api2.drand.sh'):
        try:
            request = urllib.request.Request(f'{host}/{DRAND_CHAIN}/public/{round_number}', headers={'User-Agent':'HIVE-keeper'})
            with urllib.request.urlopen(request, timeout=10) as response:
                beacon = json.loads(response.read(8192))
            if not isinstance(beacon, dict):
                continue
            signature = beacon.get('signature', '')
            if beacon.get('round') != round_number or not isinstance(signature, str) or not re.fullmatch(r'[0-9a-fA-F]{128}', signature):
                continue
            return '0x' + signature
        except (OSError, ValueError, TypeError):
            continue
    return None

class BlockNotifications:
    """Optional wakeups only. HTTP state remains authoritative for all actions."""
    def __init__(self, url, chain_id, wakeup, stopping):
        self.url, self.chain_id = url, chain_id
        self.wakeup, self.stopping = wakeup, stopping

    def session(self, websocket):
        with closing(websocket.create_connection(self.url, timeout=5, suppress_origin=True)) as connection:
            connection.send(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'eth_chainId', 'params': []}))
            chain = json.loads(connection.recv())
            if chain.get('id') != 1 or as_int(chain.get('result', 0)) != self.chain_id:
                raise ValueError('Unexpected WebSocket chain')
            connection.send(json.dumps({'jsonrpc': '2.0', 'id': 2, 'method': 'eth_subscribe', 'params': ['newHeads']}))
            reply = json.loads(connection.recv())
            subscription = reply.get('result')
            if reply.get('id') != 2 or not isinstance(subscription, str) or not subscription:
                raise ValueError('Block subscription rejected')
            print(json.dumps({'event': 'ws_connected'}), flush=True)
            self.wakeup.set()  # Catch up after connection/reconnection.
            connection.settimeout(1)
            last_message = last_ping = time.monotonic()
            while not self.stopping.is_set():
                try:
                    raw = connection.recv()
                    if not raw:
                        raise OSError('Socket closed')
                    data = json.loads(raw)
                    params = data.get('params', {})
                    if data.get('method') == 'eth_subscription' and params.get('subscription') == subscription:
                        result = params.get('result', {})
                        if isinstance(result, dict) and isinstance(result.get('number'), str):
                            as_int(result['number'])
                            self.wakeup.set()
                            last_message = time.monotonic()
                except websocket.WebSocketTimeoutException:
                    pass
                now = time.monotonic()
                if now - last_message > 45:
                    raise OSError('Block stream stalled')
                if now - last_ping > 20:
                    connection.ping()
                    last_ping = now

    def run(self):
        try:
            import websocket
        except ImportError:
            print(json.dumps({'event': 'ws_unavailable', 'reason': 'install keeper/requirements.txt; HTTP polling remains active'}), flush=True)
            return
        while not self.stopping.is_set():
            try:
                self.session(websocket)
            except Exception:
                # Provider diagnostics can contain authentication URLs; never log them.
                print(json.dumps({'event': 'ws_disconnected', 'fallback': 'http-polling'}), flush=True)
            self.stopping.wait(5)


class FoundryCommandError(RuntimeError):
    def __init__(self, operation, diagnostic):
        super().__init__('Foundry command failed; inspect RPC/account configuration locally')
        self.operation = operation if operation in ('chain-id', 'code', 'call', 'wallet', 'send') else 'unknown'
        # Inspect diagnostics, but retain only a fixed category: never log raw stderr.
        text = diagnostic.lower()
        self.category = 'foundry_command_failed'
        for category, markers in (
            ('signer_unlock_failed', ('decrypt', 'password', 'keystore')),
            ('rpc_authentication_failed', ('401', '403', 'unauthorized', 'forbidden')),
            ('rpc_rate_limited', ('429', 'rate limit')),
            ('rpc_connection_failed', ('dns error', 'resolving dns', 'connection refused', 'connect error', 'error sending request')),
            ('rpc_timeout', ('timed out', 'timeout')),
            ('contract_call_reverted', ('execution reverted',)),
        ):
            if any(marker in text for marker in markers):
                self.category = category
                break


def startup_failure_details(error):
    details = {'event': 'startup_failed'}
    if isinstance(error, FoundryCommandError):
        details.update(reason=error.category, operation=error.operation)
    elif isinstance(error, subprocess.TimeoutExpired):
        details['reason'] = 'Foundry command timed out'
    elif isinstance(error, BlockingIOError):
        details['reason'] = 'Keeper lock is held by another process'
    elif isinstance(error, OSError):
        details.update(reason='Cannot access keeper runtime files or execute cast', errno=error.errno)
    else:
        safe_reasons = {
            'RPC chain ID does not match the configured chain',
            'Configured contract has no deployed code', 'Invalid contract address',
            'AutoMiner points to a different mining contract',
            'Mining points to a different AutoMiner', 'Mining points to a different Treasury',
            'Treasury points to a different mining contract', 'Unexpected drand network',
            'Signing account is not the configured AutoMiner executor',
            'Sampled oracle does not match Treasury priceOracle',
            'Foundry reported an unsuccessful response',
        }
        details['reason'] = str(error) if str(error) in safe_reasons else 'check local configuration and connectivity'
    return details


class CastClient:
    def __init__(self, rpc, chain_id, account=None, password_file=None, keystore=None):
        self.rpc, self.chain_id, self.account, self.password_file = rpc, chain_id, account, password_file
        self.keystore = keystore

    def command(self, args):
        # Do not log commands: RPC URLs and signer diagnostics can contain private data.
        result = subprocess.run(['cast', *map(str, args)], capture_output=True, text=True, timeout=90)
        if result.returncode:
            raise FoundryCommandError(str(args[0]) if args else 'unknown', result.stderr)
        return result.stdout.strip()

    def verify(self, addresses):
        if as_int(self.command(['chain-id', '--rpc-url', self.rpc])) != self.chain_id:
            raise RuntimeError('RPC chain ID does not match the configured chain')
        for address in addresses:
            if not re.fullmatch(r'0x[0-9a-fA-F]{40}', address) or int(address, 16) == 0:
                raise ValueError('Invalid contract address')
            if self.command(['code', address, '--rpc-url', self.rpc]) in ('0x', '0x0'):
                raise RuntimeError('Configured contract has no deployed code')

    def read(self, target, signature, *args):
        value = cast_data(self.command(['call', target, signature, *args, '--rpc-url', self.rpc, '--json']))
        return value if isinstance(value, list) else [value]

    def signer_args(self):
        return ["--keystore", self.keystore] if self.keystore else ["--account", self.account]

    def signer_address(self):
        args = ['wallet', 'address', *self.signer_args()]
        if self.password_file:
            args += ['--password-file', self.password_file]
        return self.command(args).strip().lower()

    def send(self, action):
        args = ['send', action.target, action.signature, *action.args, '--rpc-url', self.rpc,
                '--chain', self.chain_id, *self.signer_args(), '--json']
        if self.password_file:
            args += ['--password-file', self.password_file]
        receipt = cast_data(self.command(args))
        if isinstance(receipt, dict) and 'receipt' in receipt:
            receipt = receipt['receipt']
        if as_int(receipt.get('status', '0x0')) != 1:
            raise RuntimeError('Transaction reverted')
        return receipt.get('transactionHash', '')

class Keeper:
    def __init__(self, client, mining, auto, treasury, page_size=50, max_users=500, beacon_fetcher=fetch_beacon, sampled_oracle=None):
        self.client, self.mining, self.auto, self.treasury = client, mining, auto, treasury
        self.page_size, self.max_users = page_size, max_users
        self.cursor = 0
        self.beacon_fetcher = beacon_fetcher
        self.sampled_oracle = sampled_oracle

    def plan(self):
        c, actions = self.client, []
        funding = c.read(self.mining, 'getFundingStatus()(uint256,uint256,bool)')
        if funding[2]:
            print(json.dumps({'event': 'low_reward_funding', 'availableBaseUnits': str(funding[0]), 'estimatedDays': str(funding[1])}))
        if c.read(self.mining, 'gameStarted()(bool)')[0]:
            info = c.read(self.mining, 'getCurrentRoundInfo()(uint64,uint256,uint256,uint256,uint256,bool)')
            rid, remaining, active = as_int(info[0]), as_int(info[4]), info[5]
            if remaining == 0:
                details = c.read(self.mining, ROUND_SIG, rid)
                if not details[11]:
                    if c.read(self.mining, 'randomnessReady(uint64)(bool)', rid)[0]:
                        actions.append(Action(self.mining, 'settleRound(uint64)', (str(rid),), 'settle round'))
                    elif as_int(details[2]) == 0:
                        actions.append(Action(self.mining, 'reset()', (), 'advance empty round'))
                    else:
                        beacon_round = as_int(c.read(self.mining, 'roundBeacon(uint64)(uint64)', rid)[0])
                        signature = self.beacon_fetcher(beacon_round)
                        if signature:
                            actions.append(Action(self.mining, 'submitBeacon(uint64,bytes)', (str(rid), signature), 'relay drand beacon'))
                        else:
                            print(json.dumps({'event': 'awaiting_drand', 'round': rid, 'beaconRound': str(beacon_round)}))
            elif active:
                # Snapshot users before executing: completed runs mutate the on-chain active list.
                users = []
                total = as_int(c.read(self.auto, 'getActiveUserCount()(uint256)')[0])
                if total:
                    start = self.cursor % total
                    budget = min(self.max_users, total)
                    while len(users) < budget:
                        offset = (start + len(users)) % total
                        limit = min(self.page_size, budget - len(users), total - offset)
                        batch = c.read(self.auto, 'getActiveUsers(uint256,uint256)(address[])', offset, limit)[0]
                        users.extend(batch)
                        if len(batch) < limit:
                            break
                    self.cursor = (start + len(users)) % total
                for user in users:
                    if not c.read(self.auto, 'canExecute(address)(bool,string)', user)[0]:
                        continue
                    config = c.read(self.auto, CONFIG_SIG, user)
                    ids = select_blocks(config)
                    encoded = '[' + ','.join(map(str, ids)) + ']'
                    actions.append(Action(self.auto, 'executeFor(address,uint8[])', (user, encoded), 'auto deploy'))
        if as_int(c.read(self.mining, 'pendingVaultFees(address)(uint256)', self.treasury)[0]) > 0:
            actions.append(Action(self.mining, 'flushVaultFees(address)', (self.treasury,), 'forward vault fees'))
        if self.sampled_oracle:
            try:
                if c.read(self.sampled_oracle, 'needsUpdate()(bool)')[0]:
                    actions.append(Action(self.sampled_oracle, 'update()', (), 'sample pool price'))
            except Exception as error:
                # Oracle maintenance must not stop round settlement or miner execution.
                print(json.dumps({'event': 'oracle_update_unavailable', 'errorType': type(error).__name__}), flush=True)
        if c.read(self.treasury, 'canExecuteBuyback()(bool,string)')[0]:
            actions.append(Action(self.treasury, 'executeBuyback()', (), 'buyback'))
        return actions

    def cycle(self, execute=False, stopping=lambda: False):
        succeeded = True
        actions = deque(self.plan())
        if not actions:
            print(json.dumps({'event': 'idle', 'reason': 'no eligible actions'}), flush=True)
        while actions and not stopping():
            action = actions.popleft()
            print(json.dumps({'event': 'action', 'mode': 'execute' if execute else 'dry-run', 'action': action.label,
                              'target': action.target, 'signature': action.signature, 'args': action.args}))
            if execute:
                try:
                    tx = self.client.send(action)
                    print(json.dumps({'event': 'confirmed', 'action': action.label, 'transaction': tx}))
                    if action.signature == 'submitBeacon(uint64,bytes)' and not stopping():
                        # Recheck current state after confirmation; another relayer may have settled it.
                        try:
                            rid = as_int(action.args[0])
                            current = as_int(self.client.read(self.mining, 'getCurrentRoundInfo()(uint64,uint256,uint256,uint256,uint256,bool)')[0])
                            if current == rid and self.client.read(self.mining, 'randomnessReady(uint64)(bool)', rid)[0]:
                                actions.appendleft(Action(self.mining, 'settleRound(uint64)', (str(rid),), 'settle round'))
                        except (RuntimeError, ValueError, subprocess.TimeoutExpired):
                            succeeded = False
                            print(json.dumps({'event': 'settlement_followup_failed'}))
                except (RuntimeError, subprocess.TimeoutExpired):
                    # Each transaction is independent. Re-read and re-plan next cycle; never replace the committed beacon.
                    succeeded = False
                    print(json.dumps({'event': 'action_failed', 'action': action.label}))
        return succeeded

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--rpc-url', default=os.getenv('HIVE_RPC_URL'))
    p.add_argument('--ws-rpc-url', default=os.getenv('HIVE_WS_RPC_URL'), help='Optional WSS newHeads notifications; HTTP polling remains active')
    p.add_argument('--chain-id', type=chain_id, default=os.getenv('HIVE_CHAIN_ID', '99801'))
    p.add_argument('--sampled-oracle', default=os.getenv('HIVE_SAMPLED_ORACLE_ADDRESS'),
                   help='Opt-in V4SampledOracle maintenance; must match Treasury priceOracle')
    for name in ('mining', 'auto-miner', 'treasury'):
        p.add_argument('--' + name)
    p.add_argument('--execute', action='store_true', help='Broadcast transactions; omitted means read-only')
    signer = p.add_mutually_exclusive_group()
    signer.add_argument('--account', help='Foundry encrypted keystore account; no raw private key argument')
    signer.add_argument('--keystore', help='Explicit encrypted keystore file path')
    p.add_argument('--password-file', help='Existing signer password file, never written or logged by this script')
    p.add_argument('--watch', action='store_true')
    p.add_argument('--interval', type=int, default=3)
    p.add_argument('--page-size', type=int, default=50)
    p.add_argument('--max-users', type=int, default=500)
    p.add_argument('--lock-file', default='/tmp/hive-keeper.lock')
    a = p.parse_args()
    if not all((a.mining, a.auto_miner, a.treasury)):
        try:
            record = deployment(a.chain_id)
            a.mining = a.mining or record['mining']
            a.auto_miner = a.auto_miner or record['autoMiner']
            a.treasury = a.treasury or record['treasury']
        except (ValueError, OSError):
            p.error('No verified deployment for configured chain; deploy/publish first or supply all three contract arguments')
    if not a.rpc_url or min(a.interval, a.page_size, a.max_users) <= 0:
        p.error('RPC URL and positive interval/page/user limits are required')
    if a.execute and (not (a.account or a.keystore) or not a.password_file):
        p.error('--execute requires --account or --keystore, plus --password-file for noninteractive signing')
    if a.ws_rpc_url and not a.ws_rpc_url.startswith(('wss://', 'ws://')):
        p.error('WebSocket RPC must use wss:// or ws://')
    stopping = threading.Event()
    wakeup = threading.Event()
    def stop(*_):
        stopping.set()
        wakeup.set()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, stop)
    sys.stdout.reconfigure(line_buffering=True)
    print(json.dumps({'event': 'startup', 'stage': 'checking RPC and contract wiring'}), flush=True)
    client = CastClient(a.rpc_url, a.chain_id, a.account, a.password_file, a.keystore)
    client.verify([a.mining, a.auto_miner, a.treasury])
    # Verify wiring before any broadcast.
    if client.read(a.auto_miner, 'gridMining()(address)')[0].lower() != a.mining.lower():
        raise RuntimeError('AutoMiner points to a different mining contract')
    if client.read(a.mining, 'autoMiner()(address)')[0].lower() != a.auto_miner.lower():
        raise RuntimeError('Mining points to a different AutoMiner')
    if client.read(a.mining, 'treasury()(address)')[0].lower() != a.treasury.lower():
        raise RuntimeError('Mining points to a different Treasury')
    if client.read(a.treasury, 'gridMining()(address)')[0].lower() != a.mining.lower():
        raise RuntimeError('Treasury points to a different mining contract')
    verifier = client.read(a.mining, 'drandVerifier()(address)')[0]
    client.verify([verifier])
    if client.read(verifier, 'CHAIN_HASH()(bytes32)')[0].lower() != '0x' + DRAND_CHAIN:
        raise RuntimeError('Unexpected drand network')
    if a.execute:
        print(json.dumps({'event': 'startup', 'stage': 'unlocking signer'}), flush=True)
    if a.execute and client.signer_address() != client.read(a.auto_miner, 'executor()(address)')[0].lower():
        raise RuntimeError('Signing account is not the configured AutoMiner executor')
    if a.sampled_oracle:
        client.verify([a.sampled_oracle])
        if client.read(a.treasury, 'priceOracle()(address)')[0].lower() != a.sampled_oracle.lower():
            raise ValueError('Sampled oracle does not match Treasury priceOracle')
    keeper = Keeper(client, a.mining, a.auto_miner, a.treasury, a.page_size, a.max_users,
                    sampled_oracle=a.sampled_oracle)
    with Path(a.lock_file).open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        print(json.dumps({'event': 'ready', 'mode': 'execute' if a.execute else 'dry-run',
                          'watch': a.watch, 'intervalSeconds': a.interval}), flush=True)
        if not client.read(a.mining, 'gameStarted()(bool)')[0]:
            print(json.dumps({'event': 'awaiting_first_round', 'reason': 'startFirstRound has not been called'}), flush=True)
        if a.watch and a.ws_rpc_url:
            threading.Thread(target=BlockNotifications(a.ws_rpc_url, a.chain_id, wakeup, stopping).run, daemon=True).start()
        while not stopping.is_set():
            wakeup.clear()
            cycle_started = time.monotonic()
            try:
                ok = keeper.cycle(a.execute, stopping.is_set)
                if not ok and not a.watch:
                    raise SystemExit(1)
            except (RuntimeError, subprocess.TimeoutExpired, ValueError):
                print(json.dumps({'event': 'cycle_failed'}))
                if not a.watch:
                    raise SystemExit(1)
            if not a.watch:
                break
            # Coalesce block bursts and bound RPC load to at most one cycle per second.
            stopping.wait(max(0, 1 - (time.monotonic() - cycle_started)))
            if not stopping.is_set():
                wakeup.wait(a.interval)
        print(json.dumps({"event": "stopped"}), flush=True)

if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired) as error:
        # Do not expose command lines, RPC credentials or signer diagnostics in tracebacks.
        print(json.dumps(startup_failure_details(error)), flush=True)
        raise SystemExit(1)
