import json
import subprocess
import unittest
from keeper import FoundryCommandError, startup_failure_details


class StartupDiagnosticsTests(unittest.TestCase):
    def test_provider_credentials_are_never_logged(self):
        secret = 'https://rpc.invalid/secret-provider-key'
        cases = [('401 unauthorized ' + secret, 'rpc_authentication_failed'),
                 ('dns error ' + secret, 'rpc_connection_failed'),
                 ('failed to decrypt secret-wallet-password', 'signer_unlock_failed')]
        for diagnostic, category in cases:
            result = startup_failure_details(FoundryCommandError('call', diagnostic))
            self.assertEqual(result['reason'], category)
            self.assertEqual(result['operation'], 'call')
            self.assertNotIn('secret', json.dumps(result))

    def test_known_configuration_error_is_reported(self):
        message = 'RPC chain ID does not match the configured chain'
        self.assertEqual(startup_failure_details(RuntimeError(message))['reason'], message)

    def test_unexpected_error_and_timeout_details_are_hidden(self):
        for error in [ValueError('secret-password'),
                      subprocess.TimeoutExpired(['cast', '--rpc-url', 'secret-url'], 90)]:
            self.assertNotIn('secret', json.dumps(startup_failure_details(error)))
