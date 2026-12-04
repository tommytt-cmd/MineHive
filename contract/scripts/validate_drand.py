#!/usr/bin/env python3
"""Read-only evmnet/Elysium compatibility probe. Never broadcasts transactions.
Clone https://github.com/randa-mu/bls-solidity at REV and pass its path.
Uses eth_call contract creation to execute the upstream verifier without deploying.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import urllib.request

REV = '11af179a8287d978659aae07adb66aa60f64b8a6'
CHAIN = '04f1e9062b8a81f848fded9c12306733282b2727ecced50032187751166ec8c3'

def fetch(url, data=None):
    request = urllib.request.Request(url, data=None if data is None else json.dumps(data).encode(), headers={'Content-Type': 'application/json', 'User-Agent': 'HIVE-drand-validation'})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source-dir', required=True, type=Path)
    p.add_argument('--solc', default='/root/.svm/0.8.26/solc-0.8.26')
    p.add_argument('--rpc', default='https://testnet-rpc.elysium.kinetiq.xyz')
    p.add_argument('--output', required=True, type=Path)
    args = p.parse_args()
    revision = subprocess.check_output(['git', '-C', str(args.source_dir), 'rev-parse', 'HEAD'], text=True).strip()
    assert revision == REV, 'Unexpected verifier revision'
    paths = ['src/demos/EvmnetRegistry.sol', 'src/libraries/BLS.sol', 'src/libraries/ModExp.sol', 'src/libraries/Precompiles.sol']
    sources = {}
    for path in paths:
        content = (args.source_dir / path).read_text()
        assert content == subprocess.check_output(['git', '-C', str(args.source_dir), 'show', f'{REV}:{path}'], text=True), 'Modified verifier source'
        sources[path] = {'content': content}
    sources['Probe.sol'] = {'content': '''pragma solidity ^0.8.26;
import {EvmnetRegistry} from "src/demos/EvmnetRegistry.sol";
contract Probe {
 constructor(bytes memory signature, uint64 round) {
  EvmnetRegistry registry = new EvmnetRegistry();
  registry.proveRound(signature, round);
  bytes32 value = registry.roundRandomness(round);
  assembly { mstore(0, value) return(0, 32) }
 }
}'''}
    compiler_input = {'language':'Solidity','sources':sources,'settings':{'optimizer':{'enabled':True,'runs':200},'evmVersion':'cancun','outputSelection':{'*':{'*':['evm.bytecode.object']}}}}
    result = subprocess.run([args.solc,'--standard-json'],input=json.dumps(compiler_input),capture_output=True,text=True,check=True)
    compiled = json.loads(result.stdout)
    assert not any(x['severity']=='error' for x in compiled.get('errors', [])), compiled.get('errors')
    code = compiled['contracts']['Probe.sol']['Probe']['evm']['bytecode']['object']
    info = fetch(f'https://api.drand.sh/{CHAIN}/info')
    assert info['hash'] == CHAIN and info['schemeID'] == 'bls-bn254-unchained-on-g1'
    beacon = fetch(f'https://api.drand.sh/{CHAIN}/public/latest')
    signature = bytes.fromhex(beacon['signature'])
    expected = '0x' + hashlib.sha256(signature).hexdigest()
    assert expected[2:] == beacon['randomness']
    def rpc(method, params):
        return fetch(args.rpc, {'jsonrpc':'2.0','id':1,'method':method,'params':params})
    chain = rpc('eth_chainId', [])
    assert int(chain['result'],16) == 99801, chain
    block = rpc('eth_getBlockByNumber', ['latest',False])['result']
    tag = block['number']
    def call(sig, round_number):
        word = lambda x: x.to_bytes(32,'big').hex()
        arguments = word(64)+word(round_number)+word(len(sig))+sig.hex()+('00' * ((-len(sig)) % 32))
        return rpc('eth_call', [{'data':'0x'+code+arguments,'gas':hex(15_000_000)},tag])
    positive = call(signature, beacon['round'])
    wrong_round = call(signature, beacon['round']+1)
    tampered = call(bytes([signature[0]^1])+signature[1:],beacon['round'])
    truncated = call(signature[:-1],beacon['round'])
    # Empty pairing must return exactly true, rather than empty output from an absent precompile.
    pairing = rpc('eth_call',[{'to':'0x0000000000000000000000000000000000000008','data':'0x'},tag])
    checks = {'valid_beacon_matches_sha256':positive.get('result')==expected,
              'wrong_round_rejected':wrong_round.get('error', {}).get('code')==3 and 'Invalid signature' in wrong_round['error']['message'],
              'tampered_signature_rejected':tampered.get('error', {}).get('code')==3 and 'Invalid signature' in tampered['error']['message'],
              'truncated_signature_rejected':truncated.get('error', {}).get('code')==3 and 'Invalid G1 bytes length' in truncated['error']['message'],
              'pairing_precompile_present':pairing.get('result')=='0x'+'0'*63+'1'}
    report = {'scope':'Read-only eth_call constructor execution; no deployment or transactions. Compatibility check, not security audit.',
              'chainId':99801,'rpc':args.rpc,'block':{'number':int(tag,16),'hash':block['hash'],'timestamp':int(block['timestamp'],16)},
              'verifierRepository':'https://github.com/randa-mu/bls-solidity','verifierRevision':REV,
              'sourceSha256':{k:hashlib.sha256(v['content'].encode()).hexdigest() for k,v in sources.items()},
              'compiler':'0.8.26','evmVersion':'cancun','network':info,'beacon':beacon,'checks':checks,
              'responses':{'valid':positive,'wrongRound':wrong_round,'tampered':tampered,'truncated':truncated,'pairing':pairing}}
    args.output.write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(checks,indent=2))
    if not all(checks.values()):
        raise SystemExit('Compatibility validation failed; inspect report')

if __name__ == '__main__':
    main()
