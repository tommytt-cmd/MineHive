// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {ProtocolFixture} from "./Protocol.t.sol";
import {AutoMiner} from "hive/AutoMiner.sol";

contract RejectingAutoWallet {
    AutoMiner immutable miner;

    constructor(AutoMiner m) {
        miner = m;
    }

    function configure() external payable {
        miner.setConfig{value: msg.value}(0, 1, 1, 0);
    }

    function refund(address payable to) external {
        miner.withdrawRefund(to);
    }

    function stopTo(address payable to) external {
        miner.stopTo(to);
    }

    receive() external payable {
        revert("No ETH");
    }
}

contract AutoMinerTest is ProtocolFixture {
    function configure(address user, uint256 value, uint256 rounds) internal {
        vm.deal(user, value);
        vm.prank(user);
        autoMiner.setConfig{value: value}(0, rounds, 1, 0);
    }

    function testCompletedRemainderCanBeWithdrawnOnlyOnce() public {
        configure(alice, 1.01 ether + 1, 1);
        autoMiner.executeFor(alice, cells(0));
        assertEq(autoMiner.getActiveUserCount(), 0);
        assertEq(autoMiner.remainingDeposits(alice), 0);
        assertEq(autoMiner.refundCredits(alice), 1);
        assertEq(address(autoMiner).balance, autoMiner.accountedETH());
        vm.prank(alice);
        autoMiner.withdrawRefund(payable(bob));
        assertEq(bob.balance, 10 ether + 1);
        vm.prank(alice);
        vm.expectRevert(AutoMiner.NothingToRefund.selector);
        autoMiner.withdrawRefund(payable(bob));
    }

    function testNewConfigCannotOverwriteCompletedCredit() public {
        configure(alice, 1.01 ether + 1, 1);
        autoMiner.executeFor(alice, cells(0));
        configure(alice, 1.01 ether + 3, 2);
        assertEq(autoMiner.refundCredits(alice), 1);
        assertEq(autoMiner.totalRefundCredits(), 1);
        assertEq(autoMiner.totalUserDeposits(), 1.01 ether + 3);
        vm.prank(alice);
        autoMiner.withdrawRefund(payable(bob));
        assertEq(autoMiner.remainingDeposits(alice), 1.01 ether + 3);
    }

    function testRefundViewIncludesActualRemainder() public {
        configure(alice, 1.01 ether + 1, 1);
        autoMiner.executeFor(alice, cells(0));
        (,,,, uint256 refundable) = autoMiner.getUserState(alice);
        assertEq(refundable, 1);
    }

    function testExecutorCannotCollectUserMoney() public {
        configure(alice, 1.01 ether + 1, 1);
        configure(bob, 2.02 ether + 1, 2);
        autoMiner.executeFor(alice, cells(0));
        uint256 fee = autoMiner.accumulatedFees();
        uint256 beforeBalance = address(this).balance;
        autoMiner.collectFees();
        assertEq(address(this).balance, beforeBalance + fee);
        assertEq(address(autoMiner).balance, autoMiner.totalUserDeposits() + autoMiner.totalRefundCredits());
        assertEq(autoMiner.refundCredits(alice), 1);
    }

    function testFeeChangesDoNotAlterExistingUserBudget() public {
        configure(alice, 1.01 ether, 1);
        autoMiner.setExecutorFeeBps(1000);
        autoMiner.setExecutorFlatFee(0.005 ether);
        autoMiner.executeFor(alice, cells(0));
        assertEq(autoMiner.accumulatedFees(), 0.01 ether);
    }

    function testStopRefundsActualUnspentDeposit() public {
        configure(alice, 1.01 ether + 3, 2);
        autoMiner.executeFor(alice, cells(0));
        uint256 remaining = autoMiner.remainingDeposits(alice);
        uint256 beforeBalance = bob.balance;
        vm.prank(alice);
        autoMiner.stopTo(payable(bob));
        assertEq(bob.balance, beforeBalance + remaining);
        assertEq(autoMiner.totalUserDeposits(), 0);
        assertEq(autoMiner.refundCredits(alice), 0);
    }

    function testRejectingWalletCannotBlockFinalExecution() public {
        RejectingAutoWallet wallet = new RejectingAutoWallet(autoMiner);
        vm.deal(address(this), 2 ether);
        wallet.configure{value: 1.01 ether + 1}();
        autoMiner.executeFor(address(wallet), cells(0));
        assertEq(autoMiner.getActiveUserCount(), 0);
        assertEq(autoMiner.refundCredits(address(wallet)), 1);
        wallet.refund(payable(bob));
        assertEq(autoMiner.refundCredits(address(wallet)), 0);
    }

    function testRejectingRefundKeepsCredit() public {
        configure(alice, 1.01 ether + 1, 1);
        autoMiner.executeFor(alice, cells(0));
        RejectingAutoWallet receiver = new RejectingAutoWallet(autoMiner);
        vm.prank(alice);
        vm.expectRevert();
        autoMiner.withdrawRefund(payable(address(receiver)));
        assertEq(autoMiner.refundCredits(alice), 1);
    }

    function testInvalidRoundsCannotTruncate() public {
        vm.prank(alice);
        vm.expectRevert(AutoMiner.InvalidNumRounds.selector);
        autoMiner.setConfig{value: 1 ether}(0, uint256(type(uint64).max) + 1, 1, 0);
    }

    function testOversizedDepositCannotTruncate() public {
        vm.deal(alice, uint256(type(uint128).max) + 1);
        vm.prank(alice);
        vm.expectRevert(AutoMiner.InvalidConfigBounds.selector);
        autoMiner.setConfig{value: uint256(type(uint128).max) + 1}(0, 1, 1, 0);
    }

    function testBadExecutionDoesNotSpendDepositOrEarnFee() public {
        configure(alice, 1.01 ether, 1);
        uint8[] memory bad = new uint8[](0);
        vm.expectRevert();
        autoMiner.executeFor(alice, bad);
        assertEq(autoMiner.remainingDeposits(alice), 1.01 ether);
        assertEq(autoMiner.accumulatedFees(), 0);
    }

    function testBatchIsolatesBadUser() public {
        configure(alice, 1.01 ether, 1);
        configure(bob, 1.01 ether, 1);
        address[] memory users = new address[](2);
        users[0] = alice;
        users[1] = bob;
        uint8[][] memory blocks = new uint8[][](2);
        blocks[0] = new uint8[](0);
        blocks[1] = cells(0);
        (uint256 ok, uint256 failed) = autoMiner.executeBatch(users, blocks);
        assertEq(ok, 1);
        assertEq(failed, 1);
        assertEq(autoMiner.remainingDeposits(alice), 1.01 ether);
        assertEq(autoMiner.remainingDeposits(bob), 0);
    }

    function testTwoRoundAutomationLifecycleFeedsStakingBuyback() public {
        stake(bob, 100 ether);
        treasury.setBuybackThreshold(0.1 ether);
        configure(alice, 1.01 ether, 2);
        for (uint256 i; i < 2; i++) {
            (bool executable,) = autoMiner.canExecute(alice);
            assertTrue(executable);
            autoMiner.executeFor(alice, cells(0));
            vm.prank(bob);
            mining.deploy{value: 1 ether}(cells(1));
            settle(1);
        }
        assertEq(autoMiner.getActiveUserCount(), 0);
        assertEq(autoMiner.totalUserDeposits(), 0);
        assertEq(autoMiner.accumulatedFees(), 0.01 ether);
        (bool can,) = treasury.canExecuteBuyback();
        assertTrue(can);
        treasury.executeBuyback();
        assertEq(staking.getPendingRewards(bob), 19.8 ether);
        assertEq(treasury.totalBurned(), 178.2 ether);
        vm.prank(alice);
        mining.claimHIVE();
        assertEq(token.balanceOf(alice), 1200 ether);
        assertEq(address(autoMiner).balance, autoMiner.accountedETH());
    }

    function testFuzzETHLiabilitiesReconcile(uint96 raw, uint8 count) public {
        uint256 value = bound(uint256(raw), 0.01 ether, 5 ether);
        uint256 rounds = bound(uint256(count), 1, 5);
        configure(alice, value, rounds);
        autoMiner.executeFor(alice, cells(0));
        assertEq(address(autoMiner).balance, autoMiner.accountedETH());
        if (rounds > 1) {
            vm.prank(alice);
            autoMiner.stop();
        } else if (autoMiner.refundCredits(alice) > 0) {
            vm.prank(alice);
            autoMiner.withdrawRefund(payable(alice));
        }
        assertEq(autoMiner.totalUserDeposits(), 0);
        assertEq(autoMiner.totalRefundCredits(), 0);
        assertEq(address(autoMiner).balance, autoMiner.accumulatedFees());
    }
    receive() external payable {}
}
