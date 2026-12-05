// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Test} from "forge-std/Test.sol";
import {DeployProtocol} from "../script/DeployProtocol.s.sol";
import {MockPriceOracle} from "hive/testnet/MockPriceOracle.sol";
import {MockHive} from "./mocks/MockHive.sol";
import {MockPoolManager} from "./mocks/MockPoolManager.sol";
import {GridMining} from "hive/GridMining.sol";
import {Treasury} from "hive/Treasury.sol";
import {Staking} from "hive/Staking.sol";
import {AutoMiner} from "hive/AutoMiner.sol";

contract WrongDecimals {
    function decimals() external pure returns (uint8) {
        return 6;
    }
}

contract DeploymentTest is Test {
    DeployProtocol script;
    MockHive token;
    DeployProtocol.Config config;

    function setUp() public {
        vm.chainId(99801);
        script = new DeployProtocol();
        token = new MockHive();
        token.mint(address(this), 1_000_000_000 ether);
        MockPoolManager manager = new MockPoolManager();
        vm.etch(script.POOL_MANAGER(), address(manager).code);
        config = DeployProtocol.Config(
            address(0xD00D),
            address(token),
            script.POOL_MANAGER(),
            address(new MockPriceOracle()),
            address(0xFEE),
            address(0xE0),
            1 ether,
            0,
            0
        );
    }

    function testDeploymentWiresContractsWithoutStartingOrFunding() public {
        DeployProtocol.Deployment memory d = script.deploy(config);
        GridMining mining = GridMining(payable(d.mining));
        Treasury treasury = Treasury(payable(d.treasury));
        assertEq(mining.owner(), config.deployer);
        assertEq(treasury.owner(), config.deployer);
        assertEq(Staking(payable(d.staking)).owner(), config.deployer);
        assertEq(AutoMiner(payable(d.autoMiner)).owner(), config.deployer);
        assertEq(address(mining.drandVerifier()), d.verifier);
        assertEq(address(mining.treasury()), d.treasury);
        assertEq(mining.autoMiner(), d.autoMiner);
        assertEq(treasury.gridMining(), d.mining);
        assertEq(address(treasury.staking()), d.staking);
        assertEq(Staking(payable(d.staking)).treasury(), d.treasury);
        assertEq(address(AutoMiner(payable(d.autoMiner)).gridMining()), d.mining);
        assertEq(AutoMiner(payable(d.autoMiner)).executor(), config.executor);
        assertFalse(mining.gameStarted());
        assertFalse(treasury.poolConfigSet());
        assertEq(mining.reservedHIVE(), 0);
        assertEq(token.balanceOf(d.mining), 0);
    }

    function testPlainERC20AcceptedWithSeparateOracle() public {
        config.token = deployCode("LaunchpadHiveMock.sol:LaunchpadHiveMock", abi.encode(address(this)));
        script.validate(config);
    }

    function testWrongChainFailsBeforeDeployment() public {
        vm.chainId(1);
        vm.expectRevert("Wrong chain");
        script.deploy(config);
    }

    function testMissingOperatorRejected() public {
        config.executor = address(0);
        vm.expectRevert("Missing operator");
        script.validate(config);
    }

    function testWrongPoolManagerRejected() public {
        config.manager = address(token);
        vm.expectRevert("Unexpected PoolManager");
        script.validate(config);
    }

    function testMissingTokenCodeRejected() public {
        config.token = address(0x123);
        vm.expectRevert("Missing contract code");
        script.validate(config);
    }

    function testWrongDecimalsRejected() public {
        config.token = address(new WrongDecimals());
        vm.expectRevert("Contracts require 18 decimals");
        script.validate(config);
    }

    function testExcessSupplyRejected() public {
        token.mint(address(this), 1);
        vm.expectRevert("Invalid HIVE supply");
        script.validate(config);
    }

    function testInvalidExecutorFeesRejected() public {
        config.executorFeeBps = 1001;
        vm.expectRevert("Invalid executor fees");
        script.validate(config);
    }

    function testZeroThresholdRejected() public {
        config.buybackThreshold = 0;
        vm.expectRevert("Invalid threshold");
        script.validate(config);
    }
}
