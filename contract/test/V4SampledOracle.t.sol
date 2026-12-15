// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {Test} from "forge-std/Test.sol";
import {V4SampledOracle} from "../src/V4SampledOracle.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

// Implements canonical v4 extsload layout; lets tests model arbitrary observed pool changes.
contract OracleStateManager {
    mapping(bytes32 => bytes32) public data;

    function extsload(bytes32 slot) external view returns (bytes32) {
        return data[slot];
    }

    function set(PoolKey memory key, int24 tick, uint128 liquidity) external {
        bytes32 slot = keccak256(abi.encode(PoolIdLibrary.toId(key), uint256(6)));
        data[slot] = bytes32(uint256(TickMath.getSqrtPriceAtTick(tick)) | (uint256(uint24(tick)) << 160));
        data[bytes32(uint256(slot) + 3)] = bytes32(uint256(liquidity));
    }
}

contract V4SampledOracleTest is Test {
    OracleStateManager manager;
    V4SampledOracle oracle;
    PoolKey key;

    function setUp() public {
        vm.warp(10000);
        manager = new OracleStateManager();
        key = PoolKey(Currency.wrap(address(0)), Currency.wrap(address(0x100)), 30000, 200, IHooks(address(0)));
        manager.set(key, 0, 1000);
        oracle = makeOracle(key, false);
    }

    function makeOracle(PoolKey memory pool, bool hook) internal returns (V4SampledOracle) {
        return new V4SampledOracle(address(manager), pool, 60, 10, 20, 100, hook);
    }

    function advance(uint256 secondsElapsed, int24 tick, uint128 liquidity) internal {
        vm.warp(vm.getBlockTimestamp() + secondsElapsed);
        manager.set(key, tick, liquidity);
        oracle.update();
    }

    function mature() internal {
        oracle.update();
        for (uint256 i; i < 6; ++i) {
            advance(10, 0, 1000);
        }
    }

    function testWarmupAndNoEarlySpam() public {
        assertFalse(oracle.isTWAPReady());
        vm.expectRevert(V4SampledOracle.NotReady.selector);
        oracle.getPriceDeviation();
        oracle.update();
        assertFalse(oracle.update());
        assertEq(oracle.count(), 1);
        assertFalse(oracle.needsUpdate());
        for (uint256 i; i < 5; ++i) {
            advance(10, 0, 1000);
        }
        assertFalse(oracle.isTWAPReady());
        advance(10, 0, 1000);
        assertTrue(oracle.isTWAPReady());
        (int24 spot, int24 average, uint24 bps) = oracle.getPriceDeviation();
        assertEq(spot, 0);
        assertEq(average, 0);
        assertEq(bps, 0);
    }

    function testWeightsPreviousSamplesRatherThanBackdatingNewPrice() public {
        oracle.update();
        for (uint256 i; i < 3; ++i) {
            advance(10, 0, 1000);
        }
        advance(10, 600, 1000);
        advance(10, 600, 1000);
        advance(10, 600, 1000);
        (int24 spot, int24 average, uint24 bps) = oracle.getPriceDeviation();
        assertEq(spot, 600);
        assertEq(average, 200);
        assertApproxEqAbs(bps, 408, 1);
    }

    function testNegativeAverageFloorsAndInterpolatesWindowStart() public {
        manager.set(key, -1, 1000);
        oracle.update();
        for (uint256 i; i < 5; ++i) {
            advance(10, -1, 1000);
        }
        advance(10, 0, 1000);
        vm.warp(vm.getBlockTimestamp() + 5);
        (, int24 average,) = oracle.getPriceDeviation();
        assertEq(average, -1); // -55/60 floors to -1, not zero.
    }

    function testStaleHistoryFailsAndGapRestartsWarmup() public {
        mature();
        vm.warp(vm.getBlockTimestamp() + 21);
        assertFalse(oracle.isTWAPReady());
        vm.expectRevert(V4SampledOracle.NotReady.selector);
        oracle.getPriceDeviation();
        assertTrue(oracle.needsUpdate());
        oracle.update();
        assertEq(oracle.count(), 1);
        assertFalse(oracle.isTWAPReady());
    }

    function testLowLiquidityInvalidatesHistoryWithoutReverting() public {
        mature();
        manager.set(key, 0, 99);
        assertFalse(oracle.isTWAPReady());
        assertTrue(oracle.needsUpdate());
        assertFalse(oracle.update());
        assertEq(oracle.count(), 0);
        manager.set(key, 0, 1000);
        oracle.update();
        assertFalse(oracle.isTWAPReady());
        assertEq(oracle.count(), 1);
    }

    function testRingWrapPreservesWindow() public {
        oracle.update();
        for (uint256 i; i < 300; ++i) {
            advance(10, 100, 1000);
        }
        assertEq(oracle.count(), 256);
        assertTrue(oracle.isTWAPReady());
        (, int24 average,) = oracle.getPriceDeviation();
        assertEq(average, 100);
    }

    function testPermissionlessUpdaterCannotSupplyPrice() public {
        vm.prank(address(0xB0B));
        oracle.update();
        (, int24 tick,) = oracle.observations(0);
        assertEq(tick, 0);
    }

    function testHookRequiresExplicitReview() public {
        key.hooks = IHooks(address(0x4000));
        manager.set(key, 0, 1000);
        vm.expectRevert(V4SampledOracle.HookRequiresReview.selector);
        makeOracle(key, false);
        V4SampledOracle hooked = makeOracle(key, true);
        assertEq(address(hooked.poolKey().hooks), address(0x4000));
    }

    function testDifferentTokenPairUsesExactPoolIdentity() public {
        PoolKey memory other = key;
        other.currency0 = Currency.wrap(address(0x20));
        other.currency1 = Currency.wrap(address(0x30));
        manager.set(other, -1000, 1000);
        V4SampledOracle tokenPair = makeOracle(other, false);
        tokenPair.update();
        (, int24 tick,) = tokenPair.observations(0);
        assertEq(tick, -1000);
        assertTrue(PoolId.unwrap(tokenPair.poolId()) != PoolId.unwrap(oracle.poolId()));
    }

    function testWrongPoolKeyRejected() public {
        key.fee = 500;
        vm.expectRevert(V4SampledOracle.PoolUnavailable.selector);
        makeOracle(key, false);
    }

    function testBadConfigurationRejected() public {
        vm.expectRevert(V4SampledOracle.InvalidConfiguration.selector);
        new V4SampledOracle(address(manager), key, 3000, 10, 20, 100, false);
        vm.expectRevert(V4SampledOracle.InvalidConfiguration.selector);
        new V4SampledOracle(address(manager), key, 60, 10, 5, 100, false);
        vm.expectRevert(V4SampledOracle.InvalidConfiguration.selector);
        new V4SampledOracle(address(manager), key, 60, 10, 20, 0, false);
    }

    function testExtremeDeviationSaturates() public {
        manager.set(key, -887272, 1000);
        oracle.update();
        for (uint256 i; i < 5; ++i) {
            advance(10, -887272, 1000);
        }
        advance(10, 887272, 1000);
        (,, uint24 bps) = oracle.getPriceDeviation();
        assertEq(bps, type(uint24).max);
    }

    function testLargeDownwardDeviationDoesNotOverflow() public {
        manager.set(key, 887272, 1000);
        oracle.update();
        for (uint256 i; i < 5; ++i) {
            advance(10, 887272, 1000);
        }
        advance(10, -887272, 1000);
        (,, uint24 bps) = oracle.getPriceDeviation();
        assertEq(bps, 10000);
    }

    function testReadingFailuresFailClosed() public {
        mature();
        vm.etch(address(manager), hex"60006000fd");
        assertFalse(oracle.isTWAPReady());
        vm.expectRevert();
        oracle.getPriceDeviation();
    }

    function testCanonicalPoolManagerIntegration() public {
        IPoolManager real = IPoolManager(address(new PoolManager(address(this))));
        real.initialize(key, TickMath.getSqrtPriceAtTick(195600));
        V4SampledOracle actual = new V4SampledOracle(address(real), key, 60, 10, 20, 1, false);
        assertEq(PoolId.unwrap(actual.poolId()), PoolId.unwrap(key.toId()));
        assertFalse(actual.update()); // Initialized but no active liquidity.
    }

    function testFuzzAverageMatchesSampledReference(int24 first, int24 second) public {
        first = int24(bound(int256(first), -887272, 887272));
        second = int24(bound(int256(second), -887272, 887272));
        manager.set(key, first, 1000);
        oracle.update();
        advance(10, first, 1000);
        advance(10, first, 1000);
        advance(10, second, 1000);
        advance(10, second, 1000);
        advance(10, second, 1000);
        advance(10, second, 1000);
        int256 sum = int256(first) + int256(second);
        int256 expected = sum / 2;
        if (sum < 0 && sum % 2 != 0) --expected;
        (, int24 average,) = oracle.getPriceDeviation();
        assertEq(int256(average), expected);
    }

    // Explicitly demonstrates the security boundary: intra-interval moves are not observed.
    function testPriceSpikeBetweenUpdatesIsInvisible() public {
        mature();
        vm.warp(vm.getBlockTimestamp() + 5);
        manager.set(key, 100000, 1000);
        vm.warp(vm.getBlockTimestamp() + 5);
        manager.set(key, 0, 1000);
        oracle.update();
        (, int24 average,) = oracle.getPriceDeviation();
        assertEq(average, 0);
    }
    using PoolIdLibrary for PoolKey;
}
