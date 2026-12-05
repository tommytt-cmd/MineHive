// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice TESTNET ONLY. Launchpad-agnostic fixed-supply ERC20 stand-in without a burn method.
/// @dev No owner, later minting or oracle methods; holder-reward extensions are not modeled. Initial allocation is not a market purchase.
contract LaunchpadHiveMock is ERC20 {
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 ether;

    constructor(address recipient) ERC20("HIVE Launchpad Test", "tHIVE") {
        _mint(recipient, TOTAL_SUPPLY);
    }
}
