import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import deploy_network as deploy


class DeployNetworkTests(unittest.TestCase):
    def test_chain_and_rpc_validation(self):
        self.assertEqual(deploy.network({'HIVE_CHAIN_ID':'46630','HIVE_RPC_URL':'https://rpc.invalid'}), (46630,'https://rpc.invalid'))
        for value in ('', '0', '-1', 'abc', str(2**53)):
            with self.assertRaises(ValueError): deploy.network({'HIVE_CHAIN_ID':value,'HIVE_RPC_URL':'https://rpc.invalid'})
        with self.assertRaises(ValueError): deploy.network({'HIVE_CHAIN_ID':'46630','HIVE_RPC_URL':'file:///private'})

    def test_env_file_is_data_and_does_not_replace_process_values(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'network.env'
            path.write_text('HIVE_CHAIN_ID=46630\nHIVE_RPC_URL=https://rpc.invalid\nPRIVATE_KEY=never-copy\n')
            env={'HIVE_CHAIN_ID':'31337'}
            deploy.load_env(path,env)
            self.assertEqual(env,{'HIVE_CHAIN_ID':'31337','HIVE_RPC_URL':'https://rpc.invalid'})

    def test_publish_preserves_other_chains_and_requires_explicit_replace(self):
        with tempfile.TemporaryDirectory() as directory:
            project=Path(directory)
            root=project/'contract'
            for path in (project/'src/lib/deployments.json', project/'keeper/deployments/registry.json'):
                deploy.write_json(path,{'99801':{'chainId':99801}})
            manifest={'chainId':46630,'stage':'funded_unstarted','mining':'0x'+'1'*40, 'HIVE_RPC_URL':'https://private.invalid/key'}
            with patch.object(deploy,'ROOT',root), patch.object(deploy,'PROJECT',project):
                deploy.publish(manifest,46630,False)
                records=json.loads((project/'src/lib/deployments.json').read_text())
                self.assertIn('99801',records)
                self.assertTrue(records['46630']['verified'])
                self.assertNotIn('HIVE_RPC_URL',records['46630'])
                with self.assertRaises(ValueError): deploy.publish(manifest,46630,False)
                deploy.publish(manifest,46630,True)
                self.assertEqual(len(list((root/'deployments/archive').glob('*.json'))),1)

    def test_budget_includes_full_seed_value_and_gas(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'broadcast.json'
            path.write_text(json.dumps({'transactions': [{'hash': None, 'transaction': {
                'nonce': '0x2', 'value': '0x64', 'gas': '0xa'}}]}))
            values = {'eth_getTransactionCount': '0x2', 'eth_gasPrice': '0x1', 'eth_getBalance': '0x6e'}
            with patch.object(deploy, 'rpc_call', side_effect=lambda url, method, params: values[method]):
                with self.assertRaisesRegex(ValueError, 'including transaction value'):
                    deploy.check_budget('rpc', 'signer', path)
                values['eth_getBalance'] = '0x78'
                deploy.check_budget('rpc', 'signer', path)
                values['eth_getTransactionCount'] = '0x3'
                with self.assertRaisesRegex(ValueError, 'nonce changed'):
                    deploy.check_budget('rpc', 'signer', path)

    def test_incomplete_broadcast_never_verifies(self):
        manifest={key:'0x'+f'{i+1:040x}' for i,key in enumerate((*deploy.ADDRESS_KEYS,'owner'))}
        manifest['chainId']=46630
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'receipts.json'
            path.write_text(json.dumps({'transactions':[{'hash':'0x123'}],'receipts':[],'pending':[]}))
            with self.assertRaisesRegex(ValueError,'incomplete'):
                deploy.verify_manifest(manifest,46630,path,'https://rpc.invalid','cast')
            with self.assertRaisesRegex(ValueError,'different chain'):
                deploy.verify_manifest(manifest,31337,path,'https://rpc.invalid','cast')

    def test_saved_receipt_must_match_live_chain(self):
        manifest={key:'0x'+f'{i+1:040x}' for i,key in enumerate((*deploy.ADDRESS_KEYS,'owner'))}
        manifest['chainId']=46630
        receipt={'transactionHash':'0x123','status':'0x1','blockHash':'0xabc'}
        data={'transactions':[{'hash':'0x123'}],'receipts':[receipt],'pending':[]}
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'receipts.json'; path.write_text(json.dumps(data))
            with patch.object(deploy,'rpc_call',return_value={**receipt,'blockHash':'0xother'}):
                with self.assertRaisesRegex(ValueError,'not confirmed'):
                    deploy.verify_manifest(manifest,46630,path,'https://rpc.invalid','cast')

if __name__ == '__main__': unittest.main()
