// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {BLS} from "../lib/drand-verifier/src/libraries/BLS.sol";

import {IDrandVerifier} from "./IDrandVerifier.sol";

/// @notice Immutable evmnet key/scheme. Experimental upstream crypto; testnet use pending review.
contract DrandVerifier is IDrandVerifier {
    bytes32 public constant CHAIN_HASH = 0x04f1e9062b8a81f848fded9c12306733282b2727ecced50032187751166ec8c3;
    string public constant DST = "BLS_SIG_BN254G1_XMD:KECCAK-256_SVDW_RO_NUL_";
    error InvalidBeacon();

    function verify(uint64 beaconRound, bytes calldata signature) external view returns (bytes32) {
        if (beaconRound == 0 || signature.length != 64) revert InvalidBeacon();
        BLS.PointG1 memory point = BLS.g1Unmarshal(signature);
        // Reject off-curve calldata before the pairing precompile can consume forwarded gas.
        if (!BLS.isValidPointG1(point)) revert InvalidBeacon();
        BLS.PointG2 memory key = BLS.PointG2(
            [
                uint256(0x557ec32c2ad488e4d4f6008f89a346f18492092ccc0d594610de2732c8b808f),
                uint256(0x7e1d1d335df83fa98462005690372c643340060d205306a9aa8106b6bd0b382)
            ],
            [
                uint256(0x297d3a4f9749b33eb2d904c9d9ebf17224150ddd7abd7567a9bec6c74480ee0b),
                uint256(0x95685ae3a85ba243747b1b2f426049010f6b73a0cf1d389351d5aaaa1047f6)
            ]
        );
        (bool ok, bool valid) = BLS.verifySingle(
            point, key, BLS.hashToPoint(bytes(DST), abi.encodePacked(keccak256(abi.encodePacked(beaconRound))))
        );
        if (!ok || !valid) revert InvalidBeacon();
        return sha256(signature);
    }
}
