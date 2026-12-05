// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @notice TESTNET ONLY. Owner-held v4 position, native/token, no hooks, bounded settlement.
/// @dev Liquidity can be removed by the owner using a negative liquidityDelta with matching ticks/salt.
contract TestnetPoolLiquidity is Ownable, ReentrancyGuard, IUnlockCallback {
    using SafeERC20 for IERC20;
    IPoolManager public immutable manager;
    IERC20 public immutable token;
    uint24 public immutable fee;
    int24 public immutable tickSpacing;
    bool private active;
    bool private callbackUsed;
    uint256 private maxNative;
    uint256 private maxTokens;

    constructor(address poolManager, address hive, uint24 poolFee, int24 spacing) Ownable(msg.sender) {
        require(block.chainid == 99801, "Testnet only");
        require(poolManager.code.length > 0 && hive.code.length > 0, "Missing code");
        require(poolFee < 1_000_000 && spacing > 0 && spacing <= 32767, "Invalid pool config");
        manager = IPoolManager(poolManager);
        token = IERC20(hive);
        fee = poolFee;
        tickSpacing = spacing;
    }

    function poolKey() public view returns (PoolKey memory) {
        return PoolKey(Currency.wrap(address(0)), Currency.wrap(address(token)), fee, tickSpacing, IHooks(address(0)));
    }

    function initialize(uint160 sqrtPriceX96) external onlyOwner returns (int24) {
        return manager.initialize(poolKey(), sqrtPriceX96);
    }

    function modify(ModifyLiquidityParams calldata params, uint256 tokenInputLimit)
        external
        payable
        onlyOwner
        nonReentrant
        returns (BalanceDelta result)
    {
        require(params.liquidityDelta != 0, "Zero liquidity");
        active = true;
        callbackUsed = false;
        maxNative = msg.value;
        maxTokens = tokenInputLimit;
        result = abi.decode(manager.unlock(abi.encode(params)), (BalanceDelta));
        require(callbackUsed, "Missing callback");
        active = false;
        maxNative = 0;
        maxTokens = 0;
        uint256 refund = address(this).balance;
        if (refund > 0) {
            (bool ok,) = payable(owner()).call{value: refund}("");
            require(ok, "Refund failed");
        }
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(manager) && active && !callbackUsed, "Unauthorized callback");
        callbackUsed = true;
        ModifyLiquidityParams memory params = abi.decode(data, (ModifyLiquidityParams));
        (BalanceDelta delta,) = manager.modifyLiquidity(poolKey(), params, "");
        int128 nativeDelta = delta.amount0();
        int128 tokenDelta = delta.amount1();
        if (nativeDelta < 0) {
            uint256 amount = uint256(-int256(nativeDelta));
            require(amount <= maxNative, "Native limit");
            manager.settle{value: amount}();
        } else if (nativeDelta > 0) {
            manager.take(Currency.wrap(address(0)), owner(), uint256(int256(nativeDelta)));
        }
        if (tokenDelta < 0) {
            uint256 amount = uint256(-int256(tokenDelta));
            require(amount <= maxTokens, "Token limit");
            manager.sync(Currency.wrap(address(token)));
            token.safeTransferFrom(owner(), address(manager), amount);
            manager.settle();
        } else if (tokenDelta > 0) {
            manager.take(Currency.wrap(address(token)), owner(), uint256(int256(tokenDelta)));
        }
        return abi.encode(delta);
    }
}
