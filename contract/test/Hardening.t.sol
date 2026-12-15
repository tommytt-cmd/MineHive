// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {ProtocolFixture} from "./Protocol.t.sol";
import {Treasury} from "hive/Treasury.sol";
import {Staking} from "hive/Staking.sol";
import {V4BuybackAdapter} from "hive/V4BuybackAdapter.sol";

contract HardeningTest is ProtocolFixture {
    function vault() internal {
        vm.deal(address(mining), 1 ether);
        vm.prank(address(mining));
        treasury.receiveVault{value: 1 ether}();
    }

    function donate(uint256 amount) internal {
        token.mint(address(this), amount);
        token.approve(address(staking), amount);
        staking.sowBean(amount);
    }

    function testInexactSinkTransferRollsBackBuyback() public {
        vault();
        token.setTax(treasury.BURN_ADDRESS(), 100);
        uint256 supply = token.totalSupply();
        vm.expectRevert();
        treasury.executeBuyback();
        assertEq(token.totalSupply(), supply);
        assertEq(token.balanceOf(treasury.BURN_ADDRESS()), 0);
        assertEq(treasury.vaultedETH(), 1 ether);
        assertEq(treasury.totalSentToSink(), 0);
        assertEq(manager.consumed(), 0);
    }

    function testMinimumOutputRejectsBadExecutionAtomically() public {
        vault();
        uint256 supply = token.totalSupply();
        manager.configure(900, 10000);
        vm.expectRevert(Treasury.OutputBelowMinimum.selector);
        treasury.executeBuyback();
        assertEq(treasury.vaultedETH(), 1 ether);
        assertEq(address(treasury).balance, 1 ether);
        assertEq(token.totalSupply(), supply);
        assertEq(treasury.totalBuybacks(), 0);
        assertEq(manager.consumed(), 0);
    }

    function testPartialFillUsesActualSpendAndRetainsETH() public {
        stake(alice, 100 ether);
        vault();
        manager.configure(1000, 5000);
        treasury.executeBuyback();
        assertEq(manager.consumed(), 0.5 ether);
        assertEq(treasury.vaultedETH(), 0.5 ether);
        assertEq(address(treasury).balance, 0.5 ether);
        assertEq(treasury.totalBurned(), 450 ether);
        assertEq(staking.getPendingRewards(alice), 50 ether);
    }

    function testPoorPartialFillStillFails() public {
        vault();
        manager.configure(900, 5000);
        vm.expectRevert(Treasury.OutputBelowMinimum.selector);
        treasury.executeBuyback();
        assertEq(treasury.vaultedETH(), 1 ether);
    }

    function testSwapRevertPreservesVaultFunds() public {
        vault();
        manager.setSwapReverts(true);
        vm.expectRevert();
        treasury.executeBuyback();
        assertEq(treasury.vaultedETH(), 1 ether);
        assertEq(address(treasury).balance, 1 ether);
    }

    function testTickDeviationIsComparedAsPriceNotTicks() public {
        vault();
        oracle.setPrice(68481, 69081, true);
        (bool can,) = treasury.canExecuteBuyback();
        assertFalse(can);
        vm.expectRevert(Treasury.PriceDeviationTooHigh.selector);
        treasury.executeBuyback();
        oracle.setPrice(68581, 69081, true);
        (can,) = treasury.canExecuteBuyback();
        assertTrue(can);
        treasury.executeBuyback();
    }

    function testOracleNotReadyStopsBuyback() public {
        vault();
        oracle.setPrice(69081, 69081, false);
        vm.expectRevert(Treasury.TWAPNotReady.selector);
        treasury.executeBuyback();
    }

    function testFavorableSpotDoesNotWeakenOutputFloor() public {
        vault();
        oracle.setPrice(70000, 69081, true);
        manager.configure(900, 10000);
        vm.expectRevert(Treasury.OutputBelowMinimum.selector);
        treasury.executeBuyback();
    }

    function testRejectedTransferCannotCreateStakingYield() public {
        stake(alice, 100 ether);
        vault();
        token.setBlockedRecipient(address(staking));
        vm.expectRevert();
        treasury.executeBuyback();
        assertEq(staking.rewardReserve(), 0);
        assertEq(staking.getPendingRewards(alice), 0);
        assertEq(treasury.vaultedETH(), 1 ether);
        assertEq(treasury.totalBuybacks(), 0);
    }

    function testTaxedStakingTransferRevertsBuyback() public {
        stake(alice, 100 ether);
        vault();
        token.setTax(address(staking), 100);
        vm.expectRevert(Treasury.BuybackFailed.selector);
        treasury.executeBuyback();
        assertEq(staking.totalStaked(), 100 ether);
        assertEq(staking.rewardReserve(), 0);
    }

    function testYieldCannotReusePrincipalOrExistingRewards() public {
        stake(alice, 100 ether);
        vm.prank(address(treasury));
        vm.expectRevert(Staking.UnfundedYield.selector);
        staking.distributeYield(1 ether);
        donate(10 ether);
        vm.prank(address(treasury));
        vm.expectRevert(Staking.UnfundedYield.selector);
        staking.distributeYield(10 ether);
        assertEq(staking.rewardReserve(), 10 ether);
        assertEq(staking.getPendingRewards(alice), 10 ether);
    }

    function testDistributionAfterNewFundingWorks() public {
        stake(alice, 100 ether);
        donate(10 ether);
        token.mint(address(staking), 20 ether);
        vm.prank(address(treasury));
        staking.distributeYield(20 ether);
        assertEq(staking.rewardReserve(), 30 ether);
        assertEq(staking.getPendingRewards(alice), 30 ether);
        vm.prank(alice);
        staking.claimYieldPartial(5 ether);
        assertEq(staking.rewardReserve(), 25 ether);
        assertEq(token.balanceOf(address(staking)), 125 ether);
    }

    function testZeroValueCompoundCannotChargeExecutor() public {
        stake(alice, 100 ether);
        vm.prank(alice);
        staking.depositCompoundFee{value: 0.001 ether}();
        donate(10 ether);
        vm.prank(address(staking));
        token.burn(10 ether);
        vm.warp(block.timestamp + 2 days);
        vm.expectRevert(Staking.InsufficientPendingRewards.selector);
        staking.compoundFor(alice);
        (,, uint256 reserve,,,,) = staking.getStakeInfo(alice);
        assertEq(reserve, 0.001 ether);
        assertEq(staking.totalStaked(), 100 ether);
        assertEq(staking.rewardReserve(), 10 ether);
        assertEq(staking.getPendingRewards(alice), 10 ether);
    }

    function testCompoundMovesBackedYieldIntoPrincipal() public {
        stake(alice, 100 ether);
        donate(10 ether);
        vm.prank(alice);
        staking.compound();
        assertEq(staking.totalStaked(), 110 ether);
        assertEq(staking.rewardReserve(), 0);
        assertEq(token.balanceOf(address(staking)), 110 ether);
        vm.prank(alice);
        staking.withdraw(110 ether);
        assertEq(token.balanceOf(alice), 1010 ether);
    }

    function testUnderfundedYieldRetainsUnpaidRemainder() public {
        stake(alice, 100 ether);
        donate(10 ether);
        vm.prank(address(staking));
        token.burn(6 ether);
        vm.prank(alice);
        staking.claimYield();
        assertEq(staking.getPendingRewards(alice), 6 ether);
        assertEq(staking.rewardReserve(), 6 ether);
        assertEq(token.balanceOf(address(staking)), 100 ether);
        vm.prank(alice);
        vm.expectRevert(Staking.InsufficientPendingRewards.selector);
        staking.claimYield();
        assertEq(staking.getPendingRewards(alice), 6 ether);
    }

    function testTaxedDepositDoesNotCreateUnbackedPrincipal() public {
        token.setTax(address(staking), 100);
        vm.startPrank(alice);
        token.approve(address(staking), 100 ether);
        vm.expectRevert(Staking.UnfundedYield.selector);
        staking.deposit(100 ether);
        vm.stopPrank();
        assertEq(staking.totalStaked(), 0);
        assertEq(token.balanceOf(alice), 1000 ether);
    }

    function testUnauthorizedYieldDistribution() public {
        vm.prank(alice);
        vm.expectRevert(Staking.OnlyTreasury.selector);
        staking.distributeYield(1 ether);
    }

    function testUnsolicitedPoolCallbackIsRejected() public {
        vm.prank(address(manager));
        vm.expectRevert(Treasury.InvalidSwap.selector);
        treasury.unlockCallback(abi.encode(1 ether));
    }

    function testZeroFillCannotConsumeVault() public {
        vault();
        manager.configure(1000, 0);
        vm.expectRevert(Treasury.InvalidSwap.selector);
        treasury.executeBuyback();
        assertEq(treasury.vaultedETH(), 1 ether);
    }

    function testEmptyPoolBurnCannotConsumeOldClaim() public {
        stake(alice, 100 ether);
        donate(10 ether);
        vm.prank(alice);
        staking.withdraw(100 ether);
        uint256 supply = token.totalSupply();
        donate(20 ether);
        assertEq(token.totalSupply(), supply + 20 ether);
        assertEq(token.balanceOf(staking.BURN_ADDRESS()), 20 ether);
        assertEq(staking.rewardReserve(), 10 ether);
        assertEq(token.balanceOf(address(staking)), 10 ether);
        vm.prank(alice);
        staking.claimYield();
        assertEq(token.balanceOf(alice), 1010 ether);
    }

    function testUnderfundedPrincipalWithdrawReverts() public {
        stake(alice, 100 ether);
        vm.prank(address(staking));
        token.burn(1 ether);
        vm.prank(alice);
        vm.expectRevert(Staking.UnfundedYield.selector);
        staking.withdraw(10 ether);
        assertEq(staking.totalStaked(), 100 ether);
    }

    function testNoStakersBuybackStatsReportFullBurn() public {
        vault();
        treasury.executeBuyback();
        assertEq(treasury.totalBurned(), 1000 ether);
        assertEq(treasury.totalDistributedToStakers(), 0);
        assertEq(token.balanceOf(address(staking)), 0);
    }

    function testQuoteAtTickZeroAndMonotonicity() public view {
        assertEq(treasury.quoteAtTick(0, 1 ether), 1 ether);
        assertGt(treasury.quoteAtTick(69081, 1 ether), treasury.quoteAtTick(68581, 1 ether));
    }

    function testFuzzPartialFillAndDistributionStayBacked(uint16 fill) public {
        uint256 bps = bound(uint256(fill), 1, 10000);
        stake(alice, 100 ether);
        vault();
        manager.configure(1000, bps);
        treasury.executeBuyback();
        uint256 spent = 1 ether * bps / 10000;
        assertEq(treasury.vaultedETH(), 1 ether - spent);
        assertEq(address(treasury).balance, 1 ether - spent);
        assertEq(token.balanceOf(address(staking)), staking.totalStaked() + staking.rewardReserve());
        assertEq(staking.rewardReserve() + treasury.totalBurned(), spent * 1000);
    }

    function testReplaceableV4BuybackAdapter() public {
        V4BuybackAdapter adapter = new V4BuybackAdapter(address(manager));
        adapter.setTreasury(address(treasury));
        adapter.setPoolConfig(3000, 60, address(0));

        treasury.setBuybackAdapter(address(adapter));
        assertEq(address(treasury.buybackAdapter()), address(adapter));

        stake(alice, 100 ether);
        vault();
        treasury.executeBuyback();

        assertEq(treasury.totalBuybacks(), 1);
        assertEq(treasury.totalBurned(), 900 ether);
        assertEq(staking.getPendingRewards(alice), 100 ether);
    }

    function testReplaceableV4AdapterPartialFillRetainsETH() public {
        V4BuybackAdapter adapter = new V4BuybackAdapter(address(manager));
        adapter.setTreasury(address(treasury));
        adapter.setPoolConfig(3000, 60, address(0));
        treasury.setBuybackAdapter(address(adapter));

        stake(alice, 100 ether);
        manager.configure(1000, 5000);
        vault();
        treasury.executeBuyback();

        assertEq(treasury.vaultedETH(), 0.5 ether);
        assertEq(address(treasury).balance, 0.5 ether);
        assertEq(treasury.totalBurned(), 450 ether);
        assertEq(staking.getPendingRewards(alice), 50 ether);
    }
}
