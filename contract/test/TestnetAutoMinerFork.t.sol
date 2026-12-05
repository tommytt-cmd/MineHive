// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Test} from "forge-std/Test.sol";
import {AutoMiner} from "hive/AutoMiner.sol";
import {GridMining} from "hive/GridMining.sol";

/// @notice Opt-in deployed-contract fork tests. Impersonation never signs or broadcasts.
contract TestnetAutoMinerForkTest is Test {
    AutoMiner constant AUTO = AutoMiner(payable(0x867045EB453f180a9a57d47C9c2c48938ea2B14d));
    GridMining constant MINING = GridMining(payable(0xE4CaB43F2E09bFce16D5a2D50BAcE1354C381463));
    address constant USER = 0xD47BbFac6b4a118800Db9734A7ca933029938c64;

    function setUp() public {
        if (!vm.envOr("HIVE_TESTNET_FORK", false)) {
            vm.skip(true);
            return;
        }
        require(block.chainid == 99801, "Pass Elysium --fork-url");
        assertEq(AUTO.executorFeeBps(), 0);
        assertEq(AUTO.executorFlatFee(), 0);
        assertEq(AUTO.remainingDeposits(USER), 0);
        assertEq(AUTO.refundCredits(USER), 0);
        (,,, uint256 deployed, uint256 remaining,) = MINING.getCurrentRoundInfo();
        if (remaining == 0) {
            require(deployed == 0, "Fixture needs empty current round");
            MINING.reset(); // Real reset logic, fork only; opens a betting window.
        }
    }

    function testExecuteSelectedCellAndStopRefundsUnspentRound() public {
        uint256 funding = 0.00001 ether + 1;
        vm.prank(USER);
        AUTO.setConfig{value: funding}(2, 2, 1, 1); // selected cell zero
        uint64 roundId = MINING.currentRoundId();
        uint8[] memory ignored = new uint8[](0);
        uint256 feesBefore = AUTO.accumulatedFees();
        vm.prank(AUTO.executor());
        AUTO.executeFor(USER, ignored);
        assertEq(AUTO.lastRoundPlayed(USER), roundId);
        (uint256 mask, uint256 amount,) = MINING.getMinerInfo(roundId, USER);
        assertEq(mask, 1);
        assertEq(amount, 0.000005 ether);
        assertEq(AUTO.remainingDeposits(USER), 0.000005 ether + 1);
        assertEq(AUTO.accumulatedFees(), feesBefore);
        uint256 balanceBefore = USER.balance;
        vm.prank(USER);
        AUTO.stop();
        assertEq(USER.balance - balanceBefore, 0.000005 ether + 1);
        assertEq(AUTO.remainingDeposits(USER), 0);
        assertEq(AUTO.refundCredits(USER), 0);
        assertEq(AUTO.activeUserIndex(USER), 0);
        assertGe(address(AUTO).balance, AUTO.accountedETH());
    }

    function testCompletionRefundCreditAndNoDoubleWithdrawal() public {
        vm.prank(USER);
        AUTO.setConfig{value: 0.000005 ether + 1}(2, 1, 2, 3); // selected cells zero and one
        uint8[] memory ignored = new uint8[](0);
        vm.expectRevert(AutoMiner.NotExecutor.selector);
        vm.prank(address(0xBEEF));
        AUTO.executeFor(USER, ignored);
        assertEq(AUTO.remainingDeposits(USER), 0.000005 ether + 1);
        vm.prank(AUTO.executor());
        AUTO.executeFor(USER, ignored);
        (uint256 mask, uint256 amount,) = MINING.getMinerInfo(MINING.currentRoundId(), USER);
        assertEq(mask, 3);
        assertEq(amount, 0.0000025 ether);
        assertEq(AUTO.activeUserIndex(USER), 0);
        assertEq(AUTO.remainingDeposits(USER), 0);
        assertEq(AUTO.refundCredits(USER), 1);
        uint256 beforeBalance = USER.balance;
        vm.prank(USER);
        AUTO.withdrawRefund(payable(USER));
        assertEq(USER.balance - beforeBalance, 1);
        assertEq(AUTO.refundCredits(USER), 0);
        vm.expectRevert(AutoMiner.NothingToRefund.selector);
        vm.prank(USER);
        AUTO.withdrawRefund(payable(USER));
        assertGe(address(AUTO).balance, AUTO.accountedETH());
    }
}
