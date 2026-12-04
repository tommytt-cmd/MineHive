// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, toBalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @dev TEST ONLY: fixed-price swap, not a Uniswap implementation or slippage model.
contract MockPoolManager {
    address private locker;
    uint256 private owed;
    uint256 private output;
    uint256 public consumed;
    uint256 public rate = 1000;
    uint256 public fillBps = 10000;
    bool public swapReverts;

    function configure(uint256 newRate, uint256 fill) external {
        require(fill <= 10000);
        rate = newRate;
        fillBps = fill;
    }

    function setSwapReverts(bool value) external {
        swapReverts = value;
    }

    function unlock(bytes calldata data) external returns (bytes memory result) {
        require(locker == address(0), "Locked");
        locker = msg.sender;
        result = IUnlockCallback(msg.sender).unlockCallback(data);
        require(owed == 0 && output == 0, "Unsettled");
        locker = address(0);
    }

    function swap(PoolKey calldata, SwapParams calldata params, bytes calldata) external returns (BalanceDelta) {
        require(msg.sender == locker && params.zeroForOne && params.amountSpecified < 0, "Invalid swap");
        require(!swapReverts, "Mock swap failure");
        owed = uint256(-params.amountSpecified) * fillBps / 10000;
        output = owed * rate;
        require(output <= uint256(uint128(type(int128).max)), "Overflow");
        return toBalanceDelta(-int128(int256(owed)), int128(int256(output)));
    }

    function settle() external payable returns (uint256) {
        require(msg.sender == locker && msg.value == owed, "Wrong payment");
        consumed += msg.value;
        owed = 0;
        return msg.value;
    }

    function take(Currency currency, address to, uint256 amount) external {
        require(msg.sender == locker && amount == output, "Wrong output");
        output = 0;
        require(IERC20(Currency.unwrap(currency)).transfer(to, amount), "Transfer failed");
    }
}
