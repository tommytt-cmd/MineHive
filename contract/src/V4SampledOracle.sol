// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPriceOracle} from "./IPriceOracle.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath as Math} from "@uniswap/v4-core/src/libraries/FullMath.sol";

/// @notice Experimental permissionless sampled geometric-price oracle for standard v4 pools.
/// @dev NOT an every-swap TWAP. The last sampled tick is held constant until the next sample.
/// Can miss manipulation/liquidity changes between updates. No token decimal assumptions.
contract V4SampledOracle is IPriceOracle {
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;

    uint16 public constant CAPACITY = 256;
    IPoolManager public immutable poolManager;
    PoolId public immutable poolId;
    uint32 public immutable window;
    uint32 public immutable minInterval;
    uint32 public immutable maxGap;
    uint128 public immutable minLiquidity;
    PoolKey private key;

    struct Observation {
        uint64 timestamp;
        int24 tick;
        int256 cumulative;
    }
    Observation[256] public observations;
    uint16 public index;
    uint16 public count;

    error InvalidConfiguration();
    error HookRequiresReview();
    error PoolUnavailable();
    error NotReady();
    event Sampled(uint64 timestamp, int24 tick, uint128 liquidity);
    event HistoryReset(uint64 timestamp, bool lowLiquidity);

    constructor(
        address manager,
        PoolKey memory pool,
        uint32 averagingWindow,
        uint32 minimumInterval,
        uint32 maximumGap,
        uint128 minimumLiquidity,
        bool reviewedHook
    ) {
        if (
            manager.code.length == 0 || Currency.unwrap(pool.currency0) >= Currency.unwrap(pool.currency1)
                || pool.tickSpacing <= 0 || pool.tickSpacing > 32767 || (pool.fee > 1_000_000 && pool.fee != 0x800000)
                || minimumInterval == 0 || maximumGap < minimumInterval || averagingWindow < maximumGap
                || uint256(averagingWindow) > uint256(minimumInterval) * (CAPACITY - 2) || minimumLiquidity == 0
        ) revert InvalidConfiguration();
        // Explicit acknowledgement is NOT hook safety certification.
        if (address(pool.hooks) != address(0) && !reviewedHook) revert HookRequiresReview();
        poolManager = IPoolManager(manager);
        key = pool;
        poolId = pool.toId();
        window = averagingWindow;
        minInterval = minimumInterval;
        maxGap = maximumGap;
        minLiquidity = minimumLiquidity;
        _readPool();
    }

    function poolKey() external view returns (PoolKey memory) {
        return key;
    }

    function _readPool() internal view returns (int24 tick, uint128 liquidity) {
        (uint160 sqrtPrice, int24 currentTick,,) = poolManager.getSlot0(poolId);
        if (sqrtPrice == 0 || currentTick < TickMath.MIN_TICK || currentTick > TickMath.MAX_TICK) {
            revert PoolUnavailable();
        }
        return (currentTick, poolManager.getLiquidity(poolId));
    }

    function needsUpdate() external view returns (bool) {
        (, uint128 liquidity) = _readPool();
        if (liquidity < minLiquidity) return count != 0;
        return count == 0 || block.timestamp >= uint256(observations[index].timestamp) + minInterval;
    }

    /// @notice Read prices from PoolManager. Early updates are harmless no-ops.
    function update() external returns (bool recorded) {
        (int24 tick, uint128 liquidity) = _readPool();
        uint64 nowTime = uint64(block.timestamp);
        if (liquidity < minLiquidity) {
            count = 0;
            emit HistoryReset(nowTime, true);
            return false;
        }
        if (count == 0 || block.timestamp > uint256(observations[index].timestamp) + maxGap) {
            index = 0;
            count = 1;
            observations[0] = Observation(nowTime, tick, 0);
            emit HistoryReset(nowTime, false);
        } else {
            Observation memory last = observations[index];
            uint256 elapsed = block.timestamp - last.timestamp;
            if (elapsed < minInterval) return false;
            index = uint16((uint256(index) + 1) % CAPACITY);
            observations[index] = Observation(nowTime, tick, last.cumulative + int256(last.tick) * int256(elapsed));
            if (count < CAPACITY) ++count;
        }
        emit Sampled(nowTime, tick, liquidity);
        return true;
    }

    function isTWAPReady() external view returns (bool) {
        try this.readyState() returns (bool ready) {
            return ready;
        } catch {
            return false;
        }
    }

    function readyState() external view returns (bool) {
        (, uint128 liquidity) = _readPool();
        return _ready(liquidity);
    }

    function _ready(uint128 liquidity) internal view returns (bool) {
        if (count < 2 || liquidity < minLiquidity || block.timestamp < window) return false;
        Observation memory last = observations[index];
        uint16 oldest = uint16((uint256(index) + CAPACITY + 1 - count) % CAPACITY);
        return block.timestamp <= uint256(last.timestamp) + maxGap
            && observations[oldest].timestamp <= block.timestamp - window;
    }

    /// @dev Raw currency1/currency0 orientation. Deviation is absolute price bps, saturated at uint24.max.
    function getPriceDeviation() external view returns (int24 spotTick, int24 twapTick, uint24 deviation) {
        uint128 liquidity;
        (spotTick, liquidity) = _readPool();
        if (!_ready(liquidity)) revert NotReady();
        uint256 target = block.timestamp - window;
        Observation memory last = observations[index];
        int256 end = last.cumulative + int256(last.tick) * int256(block.timestamp - last.timestamp);
        for (uint256 i; i < count; ++i) {
            uint16 slot = uint16((uint256(index) + CAPACITY - i) % CAPACITY);
            Observation memory start = observations[slot];
            if (start.timestamp > target) continue;
            int256 beginning = start.cumulative + int256(start.tick) * int256(target - start.timestamp);
            int256 sum = end - beginning;
            int256 mean = sum / int256(uint256(window));
            if (sum < 0 && sum % int256(uint256(window)) != 0) --mean;
            twapTick = int24(mean);
            return (spotTick, twapTick, _deviation(spotTick, twapTick));
        }
        revert NotReady();
    }

    function _deviation(int24 spot, int24 average) internal pure returns (uint24) {
        int256 delta = int256(spot) - average;
        if (delta > TickMath.MAX_TICK) return type(uint24).max;
        if (delta < TickMath.MIN_TICK) return 10_000;
        uint160 sqrt = TickMath.getSqrtPriceAtTick(int24(delta));
        uint256 ratio = sqrt <= type(uint128).max
            ? Math.mulDiv(uint256(sqrt) * sqrt, 1e18, uint256(1) << 192)
            : Math.mulDiv(Math.mulDiv(sqrt, sqrt, uint256(1) << 64), 1e18, uint256(1) << 128);
        uint256 difference = ratio > 1e18 ? ratio - 1e18 : 1e18 - ratio;
        uint256 bps = Math.mulDiv(difference, 10_000, 1e18);
        return bps > type(uint24).max ? type(uint24).max : uint24(bps);
    }
}
