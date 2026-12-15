import base64
import contextlib
import io
from unittest.mock import patch
import importlib.util
import json
from pathlib import Path
import stat
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('start_keeper', Path(__file__).with_name('start_keeper.py'))
bootstrap = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bootstrap)


class BootstrapTests(unittest.TestCase):
    def env(self, execute='false'):
        return {'HIVE_RPC_URL': 'https://rpc.invalid/private-key',
                'HIVE_MINING_ADDRESS': '0x' + '1' * 40,
                'HIVE_AUTOMINER_ADDRESS': '0x' + '2' * 40,
                'HIVE_TREASURY_ADDRESS': '0x' + '3' * 40,
                'HIVE_KEEPER_EXECUTE': execute}

    def test_bootstrap_logs_before_volume_validation(self):
        output = io.StringIO()
        with patch.dict(bootstrap.os.environ, {}, clear=True), contextlib.redirect_stdout(output):
            with self.assertRaisesRegex(bootstrap.ConfigurationError, 'volume mounted at /data'):
                bootstrap.main()
        self.assertEqual(json.loads(output.getvalue()), {
            'event': 'railway_startup', 'stage': 'bootstrap started'})

    def test_default_is_read_only_and_strips_secrets(self):
        env = self.env()
        del env['HIVE_KEEPER_EXECUTE']
        env.update(HIVE_KEYSTORE_BASE64='unused', HIVE_KEYSTORE_PASSWORD='private-password')
        with tempfile.TemporaryDirectory() as directory:
            args = bootstrap.prepare(env, Path(directory), Path('/data/hive-keeper'))
            self.assertNotIn('--execute', args)
            self.assertEqual(args[args.index('--interval') + 1], '3')
            self.assertEqual(list(Path(directory).iterdir()), [])
        self.assertNotIn('HIVE_KEYSTORE_PASSWORD', env)
        self.assertNotIn('HIVE_KEYSTORE_BASE64', env)
        self.assertNotIn('https://rpc.invalid/private-key', args)

    def test_configured_chain_uses_registry_instead_of_stale_addresses(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            registry = root / 'registry.json'
            record = {'chainId': 46630, 'verified': True, 'mining': '0x'+'4'*40,
                      'autoMiner': '0x'+'5'*40, 'treasury': '0x'+'6'*40}
            registry.write_text(json.dumps({'46630': record}))
            env = self.env()
            env.update(HIVE_CHAIN_ID='46630', HIVE_DEPLOYMENT_FILE=str(registry))
            args = bootstrap.prepare(env, root, Path('/data/hive-keeper'))
            self.assertEqual(args[args.index('--chain-id')+1], '46630')
            self.assertEqual(args[args.index('--mining')+1], record['mining'])
            env['HIVE_CHAIN_ID'] = '123456'
            with self.assertRaises(bootstrap.ConfigurationError):
                bootstrap.prepare(env, root, Path('/data/hive-keeper'))

    def test_execute_writes_private_files_and_passes_only_paths(self):
        raw = json.dumps({'version': 3, 'crypto': {'cipher': 'aes-128-ctr'}}).encode()
        env = self.env('true')
        env.update(HIVE_KEYSTORE_BASE64=base64.b64encode(raw).decode(), HIVE_KEYSTORE_PASSWORD='private-password')
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            args = bootstrap.prepare(env, root, Path('/data/hive-keeper'))
            self.assertIn('--execute', args)
            self.assertIn('--keystore', args)
            self.assertEqual((root / 'keystore.json').read_bytes(), raw)
            self.assertEqual((root / 'password').read_text(), 'private-password')
            for path in root.iterdir():
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            self.assertNotIn('private-password', args)
        self.assertNotIn('HIVE_KEYSTORE_PASSWORD', env)

    def test_execution_fails_closed_without_credentials(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(bootstrap.ConfigurationError):
                bootstrap.prepare(self.env('true'), Path(directory), Path('/data/hive-keeper'))

    def test_malformed_secrets_are_not_exposed(self):
        for encoded in ['secret-not-base64', base64.b64encode(b'{"privateKey":"secret"}').decode()]:
            env = self.env('true')
            env.update(HIVE_KEYSTORE_BASE64=encoded, HIVE_KEYSTORE_PASSWORD='private-password')
            with tempfile.TemporaryDirectory() as directory:
                with self.assertRaises(bootstrap.ConfigurationError) as error:
                    bootstrap.prepare(env, Path(directory), Path('/data/hive-keeper'))
            self.assertNotIn(encoded, str(error.exception))
            self.assertNotIn('private-password', str(error.exception))

    def test_invalid_mode_address_and_interval_fail_closed(self):
        for field, value in [('HIVE_KEEPER_EXECUTE', 'yes'), ('HIVE_MINING_ADDRESS', 'bad'), ('HIVE_KEEPER_INTERVAL', '0')]:
            env = self.env()
            env[field] = value
            with tempfile.TemporaryDirectory() as directory:
                with self.assertRaises(bootstrap.ConfigurationError):
                    bootstrap.prepare(env, Path(directory), Path('/data/hive-keeper'))


if __name__ == '__main__':
    unittest.main()
