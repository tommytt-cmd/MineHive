// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {IDrandVerifier} from "../IDrandVerifier.sol";

/// @notice Execute via RPC eth_call contract creation; no persistent deployment.
contract NetworkProbe {
    constructor(bytes memory verifierCode) {
        address verifier;
        assembly { verifier := create(0, add(verifierCode, 32), mload(verifierCode)) }
        require(verifier != address(0), "Verifier creation unsupported");
        bytes memory signature =
            hex"1c2e955bb7d3b1bcf093f8e7724e209bf79a194671a3e2617876c28a5f7e280501101c9f16859398bca0623f478ee445b9d6bfffe6ade9e7dd996baf63cf3ee0";
        require(IDrandVerifier(verifier).verify(22951977, signature) == sha256(signature), "BN254 verification failed");
        uint256 value;
        assembly {
            tstore(0, 1)
            value := tload(0)
        }
        require(value == 1, "Transient storage unsupported");
        assembly {
            mstore(0, 1)
            return(0, 32)
        }
    }
}
