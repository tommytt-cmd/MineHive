import json
from pathlib import Path
import tempfile
import unittest
from network_config import chain_id, deployment

class NetworkTests(unittest.TestCase):
    def test_positive_chain_identifiers(self):
        self.assertEqual(chain_id('46630'), 46630)
        for value in ('0', '-1', 'abc', '1.5', str(2**53)):
            with self.assertRaises(ValueError): chain_id(value)

    def test_registry_never_falls_back_to_other_chain(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'registry.json'
            record = {'chainId': 46630, 'verified': True, 'mining': '0x'+'1'*40,
                      'autoMiner': '0x'+'2'*40, 'treasury': '0x'+'3'*40}
            path.write_text(json.dumps({'46630': record}))
            env = {'HIVE_DEPLOYMENT_FILE': str(path)}
            self.assertEqual(deployment(46630, env), record)
            with self.assertRaises(ValueError): deployment(99801, env)
            record['verified'] = False
            path.write_text(json.dumps({'46630': record}))
            with self.assertRaises(ValueError): deployment(46630, env)

if __name__ == '__main__': unittest.main()
