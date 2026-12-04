// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {IDrandVerifier} from "hive/IDrandVerifier.sol";

/// @dev TEST ONLY: accepts a bytes32 supplied as signature; no cryptographic verification.
contract MockDrand is IDrandVerifier {
    function verify(uint64, bytes calldata signature) external pure returns (bytes32) {
        return abi.decode(signature, (bytes32));
    }
}
