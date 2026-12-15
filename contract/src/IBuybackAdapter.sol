// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IBuybackAdapter {
    function executeBuyback(address token, uint256 ethAmount, uint256 minimumOutput)
        external
        payable
        returns (uint256 ethConsumed, uint256 tokenReceived);
}
