// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script} from "forge-std/Script.sol";
import {GridMining} from "hive/GridMining.sol";
import {Treasury} from "hive/Treasury.sol";
import {IPriceOracle} from "hive/IPriceOracle.sol";
import {Staking} from "hive/Staking.sol";
import {AutoMiner} from "hive/AutoMiner.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {V4BuybackAdapter} from "hive/V4BuybackAdapter.sol";

/// @notice Chain-configured deployment. No funding, pool creation or game activation.
contract DeployProtocol is Script {
    struct Config {
        address deployer;
        address token;
        address manager;
        address oracle;
        address operations;
        address executor;
        uint256 buybackThreshold;
        uint256 executorFeeBps;
        uint256 executorFlatFee;
        uint256 chainId;
    }

    struct Deployment {
        address verifier;
        address mining;
        address treasury;
        address staking;
        address autoMiner;
        address buybackAdapter;
    }

    function validate(Config memory c) public view {
        require(block.chainid == c.chainId, "Wrong chain");
        require(c.deployer != address(0) && c.operations != address(0) && c.executor != address(0), "Missing operator");
        require(c.token.code.length > 0 && c.manager.code.length > 0, "Missing contract code");
        require(c.buybackThreshold > 0 && c.buybackThreshold <= uint256(uint128(type(int128).max)), "Invalid threshold");
        require(c.executorFeeBps <= 1000 && c.executorFlatFee <= 0.005 ether, "Invalid executor fees");
        require(IERC20Metadata(c.token).decimals() == 18, "Contracts require 18 decimals");
        uint256 supply = IERC20Metadata(c.token).totalSupply();
        require(supply > 0 && supply <= 1_000_000_000 ether, "Invalid HIVE supply");
        require(c.oracle.code.length > 0, "Missing oracle code");
        IPriceOracle(c.oracle).isTWAPReady();
        IPriceOracle(c.oracle).getPriceDeviation();
    }

    function run() external returns (Deployment memory d) {
        string memory path = string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), ".json");
        require(!vm.exists(path), "Archive existing deployment manifest first");
        Config memory c = Config({
            deployer: vm.envAddress("DEPLOYER_ADDRESS"),
            token: vm.envAddress("HIVE_TOKEN_ADDRESS"),
            manager: vm.envAddress("POOL_MANAGER_ADDRESS"),
            oracle: vm.envAddress("PRICE_ORACLE_ADDRESS"),
            operations: vm.envAddress("OPERATIONS_ADDRESS"),
            executor: vm.envAddress("EXECUTOR_ADDRESS"),
            buybackThreshold: vm.envUint("BUYBACK_THRESHOLD_WEI"),
            executorFeeBps: vm.envUint("EXECUTOR_FEE_BPS"),
            executorFlatFee: vm.envUint("EXECUTOR_FLAT_FEE_WEI"),
            chainId: vm.envUint("HIVE_CHAIN_ID")
        });
        d = deploy(c);
        string memory key = "hive-deployment";
        vm.serializeUint(key, "chainId", c.chainId);
        vm.serializeAddress(key, "owner", c.deployer);
        vm.serializeAddress(key, "token", c.token);
        vm.serializeAddress(key, "poolManager", c.manager);
        vm.serializeAddress(key, "priceOracle", c.oracle);
        vm.serializeAddress(key, "operations", c.operations);
        vm.serializeAddress(key, "executor", c.executor);
        vm.serializeAddress(key, "drandVerifier", d.verifier);
        vm.serializeAddress(key, "mining", d.mining);
        vm.serializeAddress(key, "treasury", d.treasury);
        vm.serializeAddress(key, "staking", d.staking);
        vm.serializeAddress(key, "autoMiner", d.autoMiner);
        vm.serializeAddress(key, "buybackAdapter", d.buybackAdapter);
        vm.serializeUint(key, "buybackThresholdWei", c.buybackThreshold);
        vm.serializeUint(key, "executorFeeBps", c.executorFeeBps);
        vm.serializeUint(key, "executorFlatFeeWei", c.executorFlatFee);
        string memory json = vm.serializeString(key, "stage", "unfunded_unstarted_pool_unconfigured");
        vm.writeJson(json, path);
    }

    /// @dev Public for local deployment tests; this script is not an on-chain service.
    function deploy(Config memory c) public returns (Deployment memory d) {
        validate(c);
        vm.startBroadcast(c.deployer);
        d.verifier = createFromArtifact("DrandVerifier.sol:DrandVerifier", "");
        d.treasury =
            createFromArtifact("Treasury.sol:Treasury", abi.encode(c.token, c.buybackThreshold, c.manager, c.oracle));
        d.staking = createFromArtifact("Staking.sol:Staking", abi.encode(c.token, d.treasury));
        d.mining =
            createFromArtifact("GridMining.sol:GridMining", abi.encode(d.verifier, c.token, d.treasury, c.operations));
        d.autoMiner = createFromArtifact(
            "AutoMiner.sol:AutoMiner", abi.encode(d.mining, c.executor, c.executorFeeBps, c.executorFlatFee)
        );
        d.buybackAdapter = createFromArtifact("V4BuybackAdapter.sol:V4BuybackAdapter", abi.encode(c.manager));
        V4BuybackAdapter(payable(d.buybackAdapter)).setTreasury(d.treasury);
        Treasury(payable(d.treasury)).setBuybackAdapter(d.buybackAdapter);
        Treasury(payable(d.treasury)).setStaking(payable(d.staking));
        Treasury(payable(d.treasury)).setGridMining(d.mining);
        GridMining(payable(d.mining)).setAutoMiner(d.autoMiner);
        vm.stopBroadcast();
        require(GridMining(payable(d.mining)).owner() == c.deployer, "Wrong owner");
        require(address(Treasury(payable(d.treasury)).staking()) == d.staking, "Wrong staking");
        require(Treasury(payable(d.treasury)).gridMining() == d.mining, "Wrong mining");
        require(GridMining(payable(d.mining)).autoMiner() == d.autoMiner, "Wrong AutoMiner");
        require(!GridMining(payable(d.mining)).gameStarted(), "Unexpected activation");
    }

    function createFromArtifact(string memory artifact, bytes memory args) internal returns (address result) {
        bytes memory code = abi.encodePacked(vm.getCode(artifact), args);
        assembly ("memory-safe") { result := create(0, add(code, 32), mload(code)) }
        require(result != address(0), "Deployment failed");
    }
}
