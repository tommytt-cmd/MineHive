// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Test} from "forge-std/Test.sol";
import {DeployStack} from "../script/DeployStack.s.sol";
import {NetworkProbe} from "hive/testnet/NetworkProbe.sol";
import {GridMining} from "hive/GridMining.sol";
import {Treasury} from "hive/Treasury.sol";
import {AutoMiner} from "hive/AutoMiner.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract NetworkDeploymentTest is Test {
    function deployOn(uint256 chainId) internal {
        vm.chainId(chainId);
        address owner = address(0xD00D);
        vm.deal(owner, 1 ether);
        vm.setEnv("HIVE_CHAIN_ID", vm.toString(chainId));
        vm.setEnv("DEPLOYER_ADDRESS", vm.toString(owner));
        vm.setEnv("OPERATIONS_ADDRESS", vm.toString(owner));
        vm.setEnv("EXECUTOR_ADDRESS", vm.toString(owner));
        string memory path =
            string.concat(vm.projectRoot(), "/deployments/candidates/", vm.toString(chainId), "-test.json");
        vm.createDir(string.concat(vm.projectRoot(), "/deployments/candidates"), true);
        vm.setEnv("HIVE_DEPLOY_OUTPUT", path);
        new DeployStack().run();
        string memory json = vm.readFile(path);
        assertEq(vm.parseJsonUint(json, ".chainId"), chainId);
        assertFalse(vm.parseJsonBool(json, ".verified")); // simulation is never published as verified
        address miningAddress = vm.parseJsonAddress(json, ".mining");
        address treasuryAddress = vm.parseJsonAddress(json, ".treasury");
        address autoAddress = vm.parseJsonAddress(json, ".autoMiner");
        address token = vm.parseJsonAddress(json, ".token");
        GridMining mining = GridMining(payable(miningAddress));
        Treasury treasury = Treasury(payable(treasuryAddress));
        assertEq(mining.owner(), owner);
        assertEq(address(mining.treasury()), treasuryAddress);
        assertEq(mining.autoMiner(), autoAddress);
        assertEq(address(AutoMiner(payable(autoAddress)).gridMining()), miningAddress);
        assertEq(treasury.gridMining(), miningAddress);
        assertTrue(treasury.poolConfigSet());
        assertGt(address(treasury.poolManager()).code.length, 0);
        assertEq(IERC20(token).balanceOf(miningAddress), 100_000_000 ether);
        assertEq(mining.availableRewardFunding(), 100_000_000 ether);
        assertFalse(mining.gameStarted());
        assertEq(mining.NEXT_ROUND_COUNTDOWN(), 5);
        vm.prank(owner);
        mining.startFirstRound();
        (uint256 start, uint256 end,,,,,,,) = mining.getRound(1);
        assertEq(end - start, 60);
        vm.removeFile(path);
    }

    function testFreshStackOnLocalChain() public {
        deployOn(31337);
    }

    function testFreshStackOnAlternateChain() public {
        deployOn(46630);
    }

    function testDrandAndTransientStorageProbeReturnsSuccess() public {
        address probe = address(new NetworkProbe(vm.getCode("DrandVerifier.sol:DrandVerifier")));
        assertEq(probe.code, abi.encode(uint256(1)));
    }

    function testWrongRpcChainRejectedBeforeDeployment() public {
        vm.chainId(31337);
        vm.setEnv("HIVE_CHAIN_ID", "46630");
        DeployStack script = new DeployStack();
        vm.expectRevert("Wrong chain");
        script.run();
    }
}
