// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice Transfer-based circulation removal. ERC20 totalSupply is unchanged.
library TokenSink {
    using SafeERC20 for IERC20;
    address internal constant ADDRESS = 0x000000000000000000000000000000000000dEaD;
    error InexactSinkTransfer();
    event TokensSentToSink(address indexed token, uint256 amount);

    function send(IERC20 token, uint256 amount) internal {
        if (amount == 0) return;
        uint256 beforeBalance = token.balanceOf(ADDRESS);
        token.safeTransfer(ADDRESS, amount);
        if (token.balanceOf(ADDRESS) - beforeBalance != amount) revert InexactSinkTransfer();
        emit TokensSentToSink(address(token), amount);
    }
}
