// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Script} from "forge-std/Script.sol";
import {DeployProtocol} from "./DeployProtocol.s.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {TestnetPoolLiquidity} from "hive/testnet/TestnetPoolLiquidity.sol";
import {MockPriceOracle} from "hive/testnet/MockPriceOracle.sol";
import {GridMining} from "hive/GridMining.sol";
import {Treasury} from "hive/Treasury.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @notice Fresh development stack. Test inventory and test oracle; never auto-starts rounds.
contract DeployStack is Script {
    function artifact(string memory name, bytes memory args) internal returns (address target) {
        bytes memory code = abi.encodePacked(vm.getCode(name), args);
        assembly { target := create(0, add(code, 32), mload(code)) }
        require(target != address(0), "Creation failed");
    }

    function run() external {
        uint256 chainId = vm.envUint("HIVE_CHAIN_ID");
        require(chainId == block.chainid, "Wrong chain");
        address owner = vm.envAddress("DEPLOYER_ADDRESS");
        require(owner != address(0), "Missing signer");
        string memory path = vm.envString("HIVE_DEPLOY_OUTPUT");
        uint256 seed = 0.002 ether;
        require(owner.balance >= seed, "Need seed value plus deployment gas");
        vm.startBroadcast(owner);
        address token = artifact("LaunchpadHiveMock.sol:LaunchpadHiveMock", abi.encode(owner));
        address manager = artifact("PoolManager.sol:PoolManager", abi.encode(owner));
        address provider = artifact(
            "TestnetPoolLiquidity.sol:TestnetPoolLiquidity", abi.encode(manager, token, uint24(3000), int24(60))
        );
        int24 tick = TestnetPoolLiquidity(provider).initialize(25054144837504793118641380156960);
        require(IERC20(token).approve(provider, 250 ether));
        TestnetPoolLiquidity(provider).modify{value: seed}(
            ModifyLiquidityParams(113940, 116340, 100000000000000000, bytes32(0)), 250 ether
        );
        require(IERC20(token).approve(provider, 0));
        address oracle = artifact("MockPriceOracle.sol:MockPriceOracle", "");
        MockPriceOracle(oracle).setPrice(tick, tick, true);
        vm.stopBroadcast();
        DeployProtocol.Config memory c = DeployProtocol.Config(
            owner,
            token,
            manager,
            oracle,
            vm.envOr("OPERATIONS_ADDRESS", owner),
            vm.envOr("EXECUTOR_ADDRESS", owner),
            0.00001 ether,
            0,
            0,
            chainId
        );
        DeployProtocol.Deployment memory d = new DeployProtocol().deploy(c);
        vm.startBroadcast(owner);
        Treasury(payable(d.treasury)).setPoolConfig(3000, 60, address(0));
        require(IERC20(token).approve(d.mining, 100_000_000 ether));
        GridMining(payable(d.mining)).fundRewards(100_000_000 ether);
        vm.stopBroadcast();
        string memory key = "network";
        vm.serializeUint(key, "chainId", chainId);
        vm.serializeAddress(key, "owner", owner);
        vm.serializeAddress(key, "token", token);
        vm.serializeAddress(key, "poolManager", manager);
        vm.serializeAddress(key, "liquidityProvider", provider);
        vm.serializeAddress(key, "priceOracle", oracle);
        vm.serializeAddress(key, "drandVerifier", d.verifier);
        vm.serializeAddress(key, "mining", d.mining);
        vm.serializeAddress(key, "treasury", d.treasury);
        vm.serializeAddress(key, "staking", d.staking);
        vm.serializeAddress(key, "autoMiner", d.autoMiner);
        vm.serializeBool(key, "mockAssets", true);
        vm.serializeBool(key, "verified", false);
        vm.writeJson(vm.serializeString(key, "stage", "funded_unstarted"), path);
    }
}
