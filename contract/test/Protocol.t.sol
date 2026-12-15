// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Test} from "forge-std/Test.sol";
import {GridMining} from "hive/GridMining.sol";
import {Treasury} from "hive/Treasury.sol";
import {Staking} from "hive/Staking.sol";
import {AutoMiner} from "hive/AutoMiner.sol";
import {MockPriceOracle} from "hive/testnet/MockPriceOracle.sol";
import {MockHive} from "./mocks/MockHive.sol";
import {MockDrand} from "./mocks/MockDrand.sol";
import {MockPoolManager} from "./mocks/MockPoolManager.sol";

contract RejectingVault {
    function receiveVault() external payable {
        revert("Unavailable");
    }
}

abstract contract ProtocolFixture is Test {
    MockHive token;
    MockPriceOracle oracle;
    MockDrand drand;
    MockPoolManager manager;
    GridMining mining;
    Treasury treasury;
    Staking staking;
    AutoMiner autoMiner;
    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    address operations = address(0xFEE);

    function setUp() public {
        vm.warp(1796370000); // After evmnet genesis; realistic publication schedule.
        token = new MockHive();
        oracle = new MockPriceOracle();
        oracle.setPrice(69081, 69081, true);
        drand = new MockDrand();
        manager = new MockPoolManager();
        treasury = Treasury(
            payable(deployCode(
                    "Treasury.sol:Treasury", abi.encode(address(token), 1 ether, address(manager), address(oracle))
                ))
        );
        staking = Staking(payable(deployCode("Staking.sol:Staking", abi.encode(address(token), address(treasury)))));
        treasury.setStaking(address(staking));
        mining = GridMining(
            payable(deployCode(
                    "GridMining.sol:GridMining",
                    abi.encode(address(drand), address(token), address(treasury), operations)
                ))
        );
        treasury.setGridMining(address(mining));
        treasury.setPoolConfig(3000, 60, address(0));
        autoMiner = AutoMiner(
            payable(deployCode("AutoMiner.sol:AutoMiner", abi.encode(address(mining), address(this), 100, 0)))
        );
        mining.setAutoMiner(address(autoMiner));
        token.mint(address(this), 10000 ether);
        token.approve(address(mining), 10000 ether);
        mining.fundRewards(10000 ether);
        mining.startFirstRound();
        vm.deal(alice, 10 ether);
        vm.deal(bob, 10 ether);
        token.mint(alice, 1000 ether);
        token.mint(bob, 1000 ether);
        token.mint(address(manager), 10000 ether);
    }

    function cells(uint8 cell) internal pure returns (uint8[] memory ids) {
        ids = new uint8[](1);
        ids[0] = cell;
    }

    function deployBoth() internal {
        (uint256 opensAt,,,,,,,,) = mining.getRound(mining.currentRoundId());
        if (vm.getBlockTimestamp() < opensAt) vm.warp(opensAt);
        vm.prank(alice);
        mining.deploy{value: 1 ether}(cells(0));
        vm.prank(bob);
        mining.deploy{value: 1 ether}(cells(1));
    }

    function settle(uint256 seed) internal {
        vm.warp(vm.getBlockTimestamp() + 61);
        mining.reset();
        relay(mining, seed);
        mining.settleRound(mining.currentRoundId());
        if (mining.pendingAdminFees(operations) > 0) {
            vm.prank(operations);
            mining.withdrawAdminFees();
        }
        if (mining.pendingVaultFees(address(treasury)) > 0) mining.flushVaultFees(address(treasury));
        (uint256 opensAt,,,,,,,,) = mining.getRound(mining.currentRoundId());
        vm.warp(opensAt);
    }

    // Search mock entropy to preserve economic fixtures (cell 0 and requested jackpot outcome).
    // Production derivation is exercised here; MockDrand only bypasses BLS verification.
    function relay(GridMining game, uint256 jackpotSeed) internal {
        uint64 id = game.currentRoundId();
        vm.warp(game.beaconTime(id));
        bytes32 entropy;
        bytes32 domain = game.RANDOMNESS_DOMAIN();
        uint64 beacon = game.roundBeacon(id);
        for (uint256 n;; ++n) {
            entropy = bytes32(n);
            bytes32 root = keccak256(abi.encode(domain, block.chainid, address(game), id, beacon, entropy));
            if (
                uint256(keccak256(abi.encode(root, uint256(0)))) % 25 == 0
                    && (uint256(keccak256(abi.encode(root, uint256(2)))) % 777 == 0) == (jackpotSeed % 777 == 0)
            ) break;
        }
        game.submitBeacon(id, abi.encode(entropy));
    }

    function stake(address user, uint256 amount) internal {
        vm.startPrank(user);
        token.approve(address(staking), amount);
        staking.deposit(amount);
        vm.stopPrank();
    }
}

contract ProtocolTest is ProtocolFixture {
    function testMiningFeesAndETHConservation() public {
        deployBoth();
        settle(1);
        assertEq(operations.balance, 0.02 ether);
        assertEq(treasury.vaultedETH(), 0.099 ether);
        vm.prank(alice);
        mining.claimETH();
        assertEq(alice.balance, 10.881 ether);
        assertEq(address(mining).balance, 0);
        vm.prank(bob);
        vm.expectRevert();
        mining.claimETH();
    }

    function testFundedRewardsWithoutMintingOrRoasting() public {
        deployBoth();
        uint256 minted = token.totalMinted();
        settle(1);
        assertEq(token.totalMinted() - minted, 0);
        assertEq(mining.beanpotPool(), 10 ether);
        vm.prank(alice);
        mining.claimBEAN();
        assertEq(token.balanceOf(alice), 1100 ether);
    }

    function testJackpotIncludesTriggeringRoundContribution() public {
        deployBoth();
        settle(1);
        deployBoth();
        settle(0);
        (,,,,,,, uint256 jackpot,) = mining.getRound(2);
        assertEq(jackpot, 20 ether);
        assertEq(mining.beanpotPool(), 0);
    }

    function testBuybackBurnAndProportionalStakingYield() public {
        stake(alice, 100 ether);
        stake(bob, 300 ether);
        vm.deal(address(mining), 1 ether);
        vm.prank(address(mining));
        treasury.receiveVault{value: 1 ether}();
        uint256 supply = token.totalSupply();
        treasury.executeBuyback();
        assertEq(token.totalSupply(), supply);
        assertEq(token.balanceOf(treasury.BURN_ADDRESS()), 900 ether);
        assertEq(treasury.totalDistributedToStakers(), 100 ether);
        assertEq(staking.getPendingRewards(alice), 25 ether);
        assertEq(staking.getPendingRewards(bob), 75 ether);
        assertEq(token.balanceOf(address(staking)), 500 ether);
        assertEq(treasury.vaultedETH(), 0);
        assertEq(manager.consumed(), 1 ether);
    }

    function testEmptyStakingPoolBurnsAllBuybackTokens() public {
        vm.deal(address(mining), 1 ether);
        vm.prank(address(mining));
        treasury.receiveVault{value: 1 ether}();
        uint256 supply = token.totalSupply();
        treasury.executeBuyback();
        assertEq(token.totalSupply(), supply);
        assertEq(token.balanceOf(treasury.BURN_ADDRESS()), 1000 ether);
        assertEq(staking.totalStaked(), 0);
    }

    function testWithdrawPrincipalThenClaimYield() public {
        stake(alice, 100 ether);
        token.mint(address(this), 10 ether);
        token.approve(address(staking), 10 ether);
        staking.sowBean(10 ether);
        vm.startPrank(alice);
        staking.withdraw(100 ether);
        assertEq(token.balanceOf(alice), 1000 ether);
        staking.claimYield();
        assertEq(token.balanceOf(alice), 1010 ether);
        vm.expectRevert();
        staking.claimYield();
        vm.stopPrank();
    }

    function testAutoMinerExecutionStopAndFeeAccounting() public {
        vm.prank(alice);
        autoMiner.setConfig{value: 1.01 ether}(0, 2, 1, 0);
        autoMiner.executeFor(alice, cells(0));
        assertEq(autoMiner.accumulatedFees(), 0.005 ether);
        assertEq(address(mining).balance, 0.5 ether);
        vm.prank(alice);
        autoMiner.stop();
        assertEq(alice.balance, 9.495 ether);
        assertEq(address(autoMiner).balance, 0.005 ether);
    }

    function testOnlyExecutorCanRunAutoMiner() public {
        vm.prank(alice);
        vm.expectRevert();
        autoMiner.executeFor(alice, cells(0));
    }

    function testBuybackBelowThresholdReverts() public {
        vm.expectRevert(Treasury.BelowThreshold.selector);
        treasury.executeBuyback();
    }

    function testRejectsCodeFreePoolManager() public {
        vm.expectRevert(Treasury.InvalidPoolManager.selector);
        Treasury(
            payable(deployCode(
                    "Treasury.sol:Treasury", abi.encode(address(token), 1 ether, address(42), address(oracle))
                ))
        );
    }

    function testFuzzStakingRewardsNeverConsumePrincipal(uint96 a, uint96 b, uint96 reward) public {
        uint256 amountA = bound(uint256(a), 0.1 ether, 1000 ether);
        uint256 amountB = bound(uint256(b), 0.1 ether, 1000 ether);
        uint256 yield = bound(uint256(reward), 1, 1000 ether);
        stake(alice, amountA);
        stake(bob, amountB);
        token.mint(address(this), yield);
        token.approve(address(staking), yield);
        staking.sowBean(yield);
        uint256 pendingA = staking.getPendingRewards(alice);
        uint256 pendingB = staking.getPendingRewards(bob);
        assertLe(pendingA + pendingB, yield);
        if (pendingA > 0) {
            vm.prank(alice);
            staking.claimYield();
        }
        if (pendingB > 0) {
            vm.prank(bob);
            staking.claimYield();
        }
        assertGe(token.balanceOf(address(staking)), staking.totalStaked());
        vm.prank(alice);
        staking.withdraw(amountA);
        vm.prank(bob);
        staking.withdraw(amountB);
        assertEq(staking.totalStaked(), 0);
    }

    function testBeaconStoresOnlyAndSettlementIsPermissionless() public {
        deployBoth();
        vm.warp(vm.getBlockTimestamp() + 61);
        mining.reset();
        uint64 id = mining.currentRoundId();
        relay(mining, 1);
        assertEq(mining.currentRoundId(), id);
        assertTrue(mining.randomnessReady(id));
        assertEq(operations.balance, 0);
        assertEq(treasury.vaultedETH(), 0);
        vm.prank(bob);
        mining.settleRound(id);
        assertEq(mining.currentRoundId(), id + 1);
        assertEq(mining.pendingAdminFees(operations), 0.02 ether);
        assertEq(mining.pendingVaultFees(address(treasury)), 0.099 ether);
        vm.expectRevert();
        mining.settleRound(id);
    }

    function testNoRandomnessRerolls() public {
        vm.expectRevert(GridMining.RandomnessRecoveryDisabled.selector);
        mining.emergencyResetRandomness();
    }

    function testUnderfundedTokenClaimPreservesEntitlement() public {
        deployBoth();
        settle(1);
        vm.prank(alice);
        mining.checkpoint(1);
        uint256 owed = mining.userUnclaimedBEAN(alice);
        uint256 balance = token.balanceOf(address(mining));
        vm.prank(address(mining));
        token.burn(balance);
        vm.prank(alice);
        vm.expectRevert(GridMining.FundingShortfall.selector);
        mining.claimHIVE();
        assertEq(mining.userUnclaimedBEAN(alice), owed);
        token.mint(address(mining), balance);
        vm.prank(alice);
        mining.claimHIVE();
        assertEq(token.balanceOf(alice), 1100 ether);
    }

    function testUnderfundedETHClaimPreservesEntitlement() public {
        deployBoth();
        settle(1);
        vm.prank(alice);
        mining.checkpoint(1);
        uint256 owed = mining.userUnclaimedETH(alice);
        uint256 balance = address(mining).balance;
        vm.deal(address(mining), 0);
        vm.prank(alice);
        vm.expectRevert(GridMining.FundingShortfall.selector);
        mining.claimETH();
        assertEq(mining.userUnclaimedETH(alice), owed);
        vm.deal(address(mining), balance);
        vm.prank(alice);
        mining.claimETH();
        assertEq(mining.userUnclaimedETH(alice), 0);
    }

    function testRewardsAlwaysProportional() public {
        vm.prank(alice);
        mining.deploy{value: 1 ether}(cells(0));
        vm.prank(bob);
        mining.deploy{value: 3 ether}(cells(0));
        settle(1);
        vm.prank(alice);
        mining.claimHIVE();
        vm.prank(bob);
        mining.claimHIVE();
        assertEq(token.balanceOf(alice), 1025 ether);
        assertEq(token.balanceOf(bob), 1075 ether);
    }

    function testFundingPauseAndTopupOnlyAffectsNextRound() public {
        MockHive t = new MockHive();
        MockDrand v = new MockDrand();
        GridMining m = GridMining(
            payable(deployCode(
                    "GridMining.sol:GridMining", abi.encode(address(v), address(t), address(treasury), operations)
                ))
        );
        m.startFirstRound();
        assertFalse(m.roundRewardsFunded(1));
        t.mint(address(this), 220 ether);
        t.approve(address(m), 220 ether);
        m.fundRewards(220 ether);
        assertFalse(m.roundRewardsFunded(1));
        vm.prank(alice);
        m.deploy{value: 1 ether}(cells(0));
        vm.warp(vm.getBlockTimestamp() + 61);
        m.reset();
        relay(m, 0);
        m.settleRound(1);
        (,,,,,, uint256 reward, uint256 jackpot,) = m.getRound(1);
        assertEq(reward, 0);
        assertEq(jackpot, 0);
        assertTrue(m.roundRewardsFunded(2));
        assertEq(m.reservedHIVE(), 110 ether);
        assertEq(m.availableRewardFunding(), 110 ether);
    }

    function testNoWinnerReleasesFundingWithoutJackpotContribution() public {
        vm.prank(alice);
        mining.deploy{value: 1 ether}(cells(1));
        settle(0);
        assertEq(mining.beanpotPool(), 0);
        assertEq(mining.reservedHIVE(), 110 ether);
    }

    function testEmptyRoundReleasesReservation() public {
        uint256 beforeFunding = mining.availableRewardFunding();
        vm.warp(vm.getBlockTimestamp() + 61);
        mining.reset();
        assertEq(mining.availableRewardFunding(), beforeFunding);
        assertEq(mining.reservedHIVE(), 110 ether);
    }

    function testFirstRoundJackpotAndNoDoubleClaim() public {
        deployBoth();
        settle(0);
        (,,,,,,, uint256 jackpot,) = mining.getRound(1);
        assertEq(jackpot, 10 ether);
        vm.prank(alice);
        mining.claimHIVE();
        assertEq(token.balanceOf(alice), 1110 ether);
        vm.prank(alice);
        vm.expectRevert();
        mining.claimHIVE();
    }

    function testRejectingVaultDoesNotBlockSettlementOrClaims() public {
        RejectingVault bad = new RejectingVault();
        mining.setTreasury(address(bad));
        deployBoth();
        vm.warp(vm.getBlockTimestamp() + 61);
        mining.reset();
        relay(mining, 1);
        mining.settleRound(1);
        assertEq(mining.currentRoundId(), 2);
        assertEq(mining.pendingVaultFees(address(bad)), 0.099 ether);
        vm.expectRevert();
        mining.flushVaultFees(address(bad));
        assertEq(mining.pendingVaultFees(address(bad)), 0.099 ether);
        vm.prank(alice);
        mining.claimETH();
        vm.prank(alice);
        mining.claimHIVE();
        assertEq(token.balanceOf(alice), 1100 ether);
    }

    function testLowFundingThreshold() public view {
        (uint256 available, uint256 daysLeft, bool low) = mining.getFundingStatus();
        assertEq(available, 9890 ether);
        assertEq(daysLeft, 0);
        assertTrue(low);
    }

    function testFuzzMiningClaimsStayBacked(uint8 count) public {
        uint256 n = bound(uint256(count), 1, 5);
        for (uint256 i; i < n; i++) {
            vm.prank(alice);
            mining.deploy{value: 1 ether}(cells(0));
            settle(1);
            assertGe(token.balanceOf(address(mining)), mining.reservedHIVE());
            assertGe(address(mining).balance, mining.totalETHLiability());
            vm.prank(alice);
            mining.claimHIVE();
            vm.prank(alice);
            mining.claimETH();
            assertGe(token.balanceOf(address(mining)), mining.reservedHIVE());
        }
        assertEq(token.balanceOf(alice), 1000 ether + n * 100 ether);
        assertEq(mining.beanpotPool(), n * 10 ether);
    }
    receive() external payable {}
}
