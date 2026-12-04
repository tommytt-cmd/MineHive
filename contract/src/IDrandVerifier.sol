// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface IDrandVerifier {
    function verify(uint64 beaconRound, bytes calldata signature) external view returns (bytes32);
}
