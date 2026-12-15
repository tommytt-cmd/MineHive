// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TestnetPoolLiquidity} from "hive/testnet/TestnetPoolLiquidity.sol";
import {MockPriceOracle} from "hive/testnet/MockPriceOracle.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @notice Initialize and seed a REAL v4 pool with test assets; oracle remains explicitly mocked.
contract DeployTestnetPool is Script {
    function run() external returns (address provider, address oracle) {
        require(block.chainid == vm.envUint("HIVE_CHAIN_ID"), "Wrong chain");
        address deployer = vm.envAddress("DEPLOYER_ADDRESS");
        address token = vm.envAddress("HIVE_TOKEN_ADDRESS");
        address manager = vm.envAddress("POOL_MANAGER_ADDRESS");
        uint256 poolFee = vm.envUint("POOL_FEE_PIPS");
        int256 spacing = vm.envInt("POOL_TICK_SPACING");
        uint256 sqrt = vm.envUint("POOL_INITIAL_SQRT_PRICE_X96");
        int256 lower = vm.envInt("POOL_TICK_LOWER");
        int256 upper = vm.envInt("POOL_TICK_UPPER");
        uint256 liquidity = vm.envUint("POOL_LIQUIDITY");
        uint256 nativeLimit = vm.envUint("POOL_NATIVE_INPUT_WEI");
        uint256 tokenLimit = vm.envUint("POOL_MAX_TOKEN_INPUT_WEI");
        require(deployer != address(0) && poolFee < 1_000_000 && spacing > 0 && spacing <= 32767, "Invalid config");
        require(
            sqrt <= type(uint160).max && liquidity > 0 && liquidity <= uint256(uint128(type(int128).max)),
            "Invalid amount"
        );
        require(
            lower >= -887272 && upper <= 887272 && lower < upper && lower % spacing == 0 && upper % spacing == 0,
            "Invalid ticks"
        );
        require(token.code.length > 0 && manager.code.length > 0, "Missing code");
        int24 initialTick = TickMath.getTickAtSqrtPrice(uint160(sqrt));
        require(lower <= initialTick && initialTick < upper, "Price outside seed range");
        require(nativeLimit > 0 && tokenLimit > 0, "Missing seed budgets");
        require(
            deployer.balance >= nativeLimit && IERC20(token).balanceOf(deployer) >= tokenLimit,
            "Insufficient seed balances"
        );
        PoolKey memory key = PoolKey(
            Currency.wrap(address(0)), Currency.wrap(token), uint24(poolFee), int24(spacing), IHooks(address(0))
        );
        (uint160 existingPrice,,,) = StateLibrary.getSlot0(IPoolManager(manager), PoolIdLibrary.toId(key));
        require(existingPrice == 0, "Pool already initialized");
        vm.startBroadcast(deployer);
        provider = createArtifact(
            "TestnetPoolLiquidity.sol:TestnetPoolLiquidity", abi.encode(manager, token, uint24(poolFee), int24(spacing))
        );
        int24 tick = TestnetPoolLiquidity(provider).initialize(uint160(sqrt));
        require(IERC20(token).approve(provider, tokenLimit), "Approval failed");
        TestnetPoolLiquidity(provider).modify{value: nativeLimit}(
            ModifyLiquidityParams(int24(lower), int24(upper), int256(liquidity), bytes32(0)), tokenLimit
        );
        require(IERC20(token).approve(provider, 0), "Clear approval failed");
        oracle = createArtifact("MockPriceOracle.sol:MockPriceOracle", "");
        // An opt-in simulation price, not an observed or time-weighted market feed.
        MockPriceOracle(oracle).setPrice(tick, tick, vm.envBool("MOCK_ORACLE_READY"));
        vm.stopBroadcast();
        console2.log("Liquidity provider:", provider);
        console2.log("MOCK price oracle:", oracle);
        console2.log("Pool fee pips:", poolFee);
        console2.log("Pool tick spacing:", uint256(spacing));
    }

    function createArtifact(string memory artifact, bytes memory args) internal returns (address target) {
        bytes memory code = abi.encodePacked(vm.getCode(artifact), args);
        assembly ("memory-safe") { target := create(0, add(code, 32), mload(code)) }
        require(target != address(0), "Deployment failed");
    }
}
