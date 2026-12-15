// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

import {IBuybackAdapter} from "./IBuybackAdapter.sol";

/// @notice Replaceable Uniswap v4 execution implementation for Treasury buybacks.
contract V4BuybackAdapter is IBuybackAdapter, IUnlockCallback, Ownable, ReentrancyGuard {
    IPoolManager public immutable poolManager;

    address public treasury;
    uint24 public poolFee;
    int24 public poolTickSpacing;
    IHooks public poolHooks;
    bool public poolConfigSet;

    bool private swapActive;
    bool private callbackUsed;
    uint256 private expectedInput;
    uint256 private ethConsumedInCallback;

    error OnlyTreasury();
    error OnlyPoolManager();
    error InvalidPoolConfig();
    error InvalidSwap();
    error TransferFailed();
    error ZeroAddress();

    modifier onlyTreasury() {
        if (msg.sender != treasury) revert OnlyTreasury();
        _;
    }

    constructor(address _poolManager) Ownable(msg.sender) {
        if (_poolManager == address(0)) revert ZeroAddress();
        if (_poolManager.code.length == 0) revert InvalidSwap();
        poolManager = IPoolManager(_poolManager);
    }

    function setTreasury(address _treasury) external onlyOwner {
        if (_treasury == address(0)) revert ZeroAddress();
        treasury = _treasury;
    }

    function setPoolConfig(uint24 _fee, int24 _tickSpacing, address _hooks) external onlyOwner {
        if (_tickSpacing <= 0 || _tickSpacing > TickMath.MAX_TICK_SPACING) revert InvalidPoolConfig();
        poolFee = _fee;
        poolTickSpacing = _tickSpacing;
        poolHooks = IHooks(_hooks);
        poolConfigSet = true;
    }

    function executeBuyback(address token, uint256 ethAmount, uint256 minimumOutput)
        external
        payable
        onlyTreasury
        nonReentrant
        returns (uint256 ethConsumed, uint256 tokenReceived)
    {
        if (msg.value != ethAmount) revert InvalidSwap();
        if (token == address(0) || !poolConfigSet) revert InvalidPoolConfig();

        uint256 tokenBalanceBefore = IERC20(token).balanceOf(address(this));
        swapActive = true;
        expectedInput = ethAmount;
        callbackUsed = false;
        ethConsumedInCallback = 0;
        poolManager.unlock(abi.encode(token, ethAmount, minimumOutput));

        swapActive = false;
        expectedInput = 0;
        if (!callbackUsed) revert InvalidSwap();

        tokenReceived = IERC20(token).balanceOf(address(this)) - tokenBalanceBefore;
        if (tokenReceived < minimumOutput) revert InvalidSwap();

        uint256 ethRemaining = address(this).balance;
        ethConsumed = ethConsumedInCallback;

        if (tokenReceived == 0 || ethConsumed == 0 || ethConsumed > ethAmount) revert InvalidSwap();

        if (!IERC20(token).transfer(treasury, tokenReceived)) revert TransferFailed();
        if (ethRemaining > 0) {
            (bool refunded,) = treasury.call{value: ethRemaining}("");
            if (!refunded) revert TransferFailed();
        }

        return (ethConsumed, tokenReceived);
    }

    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert OnlyPoolManager();
        if (!swapActive || callbackUsed) revert InvalidSwap();

        (address token, uint256 ethToSpend,) = abi.decode(data, (address, uint256, uint256));
        if (ethToSpend != expectedInput) revert InvalidSwap();
        callbackUsed = true;

        PoolKey memory key = PoolKey({
            currency0: CurrencyLibrary.ADDRESS_ZERO,
            currency1: Currency.wrap(token),
            fee: poolFee,
            tickSpacing: poolTickSpacing,
            hooks: poolHooks
        });

        BalanceDelta delta = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: true,
                amountSpecified: -int256(ethToSpend),
                sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
            }),
            ""
        );

        int128 delta0 = delta.amount0();
        int128 delta1 = delta.amount1();
        if (delta0 >= 0 || delta1 <= 0 || uint256(-int256(delta0)) > ethToSpend) revert InvalidSwap();

        poolManager.settle{value: uint256(-int256(delta0))}();
        poolManager.take(key.currency1, address(this), uint256(int256(delta1)));

        ethConsumedInCallback = uint256(-int256(delta0));

        return abi.encode(delta);
    }

    receive() external payable {}
}
