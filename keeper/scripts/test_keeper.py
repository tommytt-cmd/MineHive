import contextlib
import io
import json
import random
import subprocess
import unittest
from unittest.mock import patch
from keeper import Keeper, CastClient, ROUND_SIG, CONFIG_SIG, cast_data, select_blocks, fetch_beacon

class FakeClient:
    def __init__(self, mode='open'):
        self.mode, self.sent = mode, []
        self.fail = False
        self.users = ['alice','bob','carol']
    def read(self, target, signature, *args):
        if signature.startswith('getFundingStatus'): return ['1000','0',True]
        if signature.startswith('gameStarted'): return [True]
        if signature.startswith('getCurrentRoundInfo'): return ['7','0','60','2','40' if self.mode=='open' else '0',self.mode=='open']
        if signature==ROUND_SIG: return ['0','60','0' if self.mode=='expired' else '2','0','0','0','0','0','0','4' if self.mode=='pending' else '0','0',False,'0']
        if signature.startswith('roundBeacon'): return ['123']
        if signature.startswith('randomnessReady'): return [self.mode=='ready']
        if signature.startswith('getActiveUserCount'): return [len(self.users)]
        if signature.startswith('getActiveUsers'): return [self.users[args[0]:args[0]+args[1]]]
        if signature.startswith('canExecute('): return [args[0]!='bob','']
        if signature==CONFIG_SIG: return [0,2,True,100,0,1,2,0,1,0,0]
        if signature.startswith('pendingVaultFees'): return ['10']
        if signature.startswith('canExecuteBuyback'): return [True,'']
        raise AssertionError(signature)
    def send(self, action):
        self.sent.append(action)
        if self.fail and action.label=='forward vault fees': raise RuntimeError('Stale state')
        return '0xtransaction'

class KeeperTests(unittest.TestCase):
    def planner(self, mode='open'):
        client=FakeClient(mode)
        return client,Keeper(client,'mining','auto','treasury',page_size=2,max_users=10,beacon_fetcher=lambda _: None)
    def test_dry_run_never_sends(self):
        client,keeper=self.planner()
        with contextlib.redirect_stdout(io.StringIO()): keeper.cycle()
        self.assertEqual(client.sent,[])
    def test_missing_beacon_never_replaces_round(self):
        _,keeper=self.planner('pending')
        with contextlib.redirect_stdout(io.StringIO()): actions=keeper.plan()
        self.assertEqual([a.label for a in actions],['forward vault fees','buyback'])
    def test_expired_empty_round_advances(self):
        _,keeper=self.planner('expired')
        with contextlib.redirect_stdout(io.StringIO()): actions=keeper.plan()
        self.assertEqual(actions[0].signature,'reset()')
        self.assertNotIn('auto deploy',[a.label for a in actions])
    def test_ready_round_settles_without_new_beacon(self):
        _,keeper=self.planner('ready')
        with contextlib.redirect_stdout(io.StringIO()): actions=keeper.plan()
        self.assertEqual(actions[0].signature,'settleRound(uint64)')
        self.assertEqual(actions[0].args,('7',))
        self.assertNotIn('reset()',[a.signature for a in actions])
    def test_exact_beacon_is_relayed(self):
        _,keeper=self.planner('pending')
        requested=[]
        def fetch(number):
            requested.append(number)
            return '0x'+'ab'*64
        keeper.beacon_fetcher=fetch
        with contextlib.redirect_stdout(io.StringIO()): actions=keeper.plan()
        self.assertEqual(requested,[123])
        self.assertEqual(actions[0].signature,'submitBeacon(uint64,bytes)')
        self.assertEqual(actions[0].args,('7','0x'+'ab'*64))

    def test_fetch_uses_exact_round_and_same_network_fallback(self):
        bad=io.BytesIO(json.dumps({'round':124,'signature':'ab'*64}).encode())
        good=io.BytesIO(json.dumps({'round':123,'signature':'cd'*64}).encode())
        with patch('keeper.urllib.request.urlopen',side_effect=[bad,good]) as request:
            self.assertEqual(fetch_beacon(123),'0x'+'cd'*64)
        urls=[call.args[0].full_url for call in request.call_args_list]
        self.assertTrue(all(url.endswith('/public/123') for url in urls))
        self.assertTrue(all('/latest' not in url for url in urls))
    def test_fetch_malformed_or_unavailable_beacon_fails_closed(self):
        for body in [b'[]',b'{}',b'{"round":123,"signature":42}',b'not-json']:
            with patch('keeper.urllib.request.urlopen',side_effect=lambda *a,**kw: io.BytesIO(body)):
                self.assertIsNone(fetch_beacon(123))
        with patch('keeper.urllib.request.urlopen',side_effect=OSError('unavailable')):
            self.assertIsNone(fetch_beacon(123))

    def test_pagination_does_not_skip_users(self):
        _,keeper=self.planner()
        with contextlib.redirect_stdout(io.StringIO()): actions=keeper.plan()
        self.assertEqual([a.args[0] for a in actions if a.label=='auto deploy'],['alice','carol'])
    def test_bounded_cycles_rotate_instead_of_starving_later_users(self):
        client,keeper=self.planner();keeper.max_users=1
        seen=[]
        with contextlib.redirect_stdout(io.StringIO()):
            for _ in range(3):
                seen.extend(a.args[0] for a in keeper.plan() if a.label=='auto deploy')
        self.assertEqual(seen,['alice','carol'])
    def test_failed_transaction_does_not_stop_other_actions(self):
        client,keeper=self.planner('pending');client.fail=True
        with contextlib.redirect_stdout(io.StringIO()): ok=keeper.cycle(True)
        self.assertFalse(ok)
        self.assertEqual([a.label for a in client.sent],['forward vault fees','buyback'])
    def test_random_selection_unique_and_select_mask_authoritative(self):
        cfg=[0,5,True,100,0]
        ids=select_blocks(cfg,random.Random(1))
        self.assertEqual(len(set(ids)),5)
        self.assertTrue(all(0<=i<25 for i in ids))
        cfg[4]=3
        self.assertEqual(select_blocks(cfg),[])
        cfg[1],cfg[4]=25,0
        self.assertEqual(select_blocks(cfg),list(range(25)))
    def test_cast_structured_and_legacy_json(self):
        self.assertEqual(cast_data('{"schema_version":1,"success":true,"data":[true,"3"]}'),[True,'3'])
        self.assertEqual(cast_data('[false,"0"]'),[False,'0'])
        with self.assertRaises(RuntimeError):cast_data('{"schema_version":1,"success":false}')
    def test_chain_mismatch_prevents_operations(self):
        c=CastClient('rpc',99801)
        with patch.object(c,'command',return_value='1'):
            with self.assertRaises(RuntimeError): c.verify([])
    def test_receipt_failure_is_not_confirmation(self):
        c=CastClient('rpc',99801,'keeper','/password')
        with patch.object(c,'command',return_value='{"schema_version":1,"success":true,"data":{"status":"0x0"}}'):
            from keeper import Action
            with self.assertRaises(RuntimeError): c.send(Action('target','reset()'))
    def test_timeout_logs_do_not_leak_rpc_or_signer(self):
        client,keeper=self.planner('pending')
        client.send=lambda action: (_ for _ in ()).throw(subprocess.TimeoutExpired(['secret'],1))
        output=io.StringIO()
        with contextlib.redirect_stdout(output):keeper.cycle(True)
        self.assertNotIn('secret',output.getvalue())

class RailwaySignerTests(unittest.TestCase):
    def test_explicit_keystore_used_for_address_and_send(self):
        from keeper import Action
        client = CastClient('rpc', 99801, password_file='/private/password', keystore='/private/keystore.json')
        with patch.object(client, 'command', return_value='0x111') as command:
            self.assertEqual(client.signer_address(), '0x111')
            self.assertEqual(command.call_args.args[0], ['wallet', 'address', '--keystore', '/private/keystore.json', '--password-file', '/private/password'])
        with patch.object(client, 'command', return_value='{"status":"0x1","transactionHash":"0xabc"}') as command:
            self.assertEqual(client.send(Action('mining', 'reset()')), '0xabc')
            self.assertIn('--keystore', command.call_args.args[0])
            self.assertNotIn('--account', command.call_args.args[0])

    def test_stop_request_prevents_new_broadcasts(self):
        client = FakeClient()
        keeper = Keeper(client, 'mining', 'auto', 'treasury')
        with contextlib.redirect_stdout(io.StringIO()):
            keeper.cycle(True, stopping=lambda: True)
        self.assertEqual(client.sent, [])

if __name__=='__main__':unittest.main()
