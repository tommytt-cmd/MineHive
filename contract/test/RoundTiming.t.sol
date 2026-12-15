// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {ProtocolFixture} from "./Protocol.t.sol";
import {GridMining} from "hive/GridMining.sol";
import {AutoMiner} from "hive/AutoMiner.sol";

contract RoundTimingTest is ProtocolFixture {
    function testResultThenFiveSecondCountdownThenFullBettingWindow() public {
        deployBoth();
        relay(mining, 1);
        uint256 settledAt = vm.getBlockTimestamp();
        mining.settleRound(1);
        (uint256 start, uint256 end,,,,,,,) = mining.getRound(2);
        assertEq(start, settledAt + 16);
        assertEq(end - start, 60);
        (,,,, uint256 remaining, bool active) = mining.getCurrentRoundInfo();
        assertEq(remaining, 60);
        assertFalse(active);
        vm.prank(alice);
        vm.expectRevert(GridMining.RoundNotActive.selector);
        mining.deploy{value: 1 ether}(cells(0));
        vm.deal(address(autoMiner), 1 ether);
        vm.prank(address(autoMiner));
        vm.expectRevert(GridMining.RoundNotActive.selector);
        mining.deployFor{value: 1 ether}(alice, cells(0));
        vm.warp(start - 1);
        (,,,,, active) = mining.getCurrentRoundInfo();
        assertFalse(active);
        vm.warp(start);
        (,,,, remaining, active) = mining.getCurrentRoundInfo();
        assertTrue(active);
        assertEq(remaining, 60);
        vm.prank(alice);
        mining.deploy{value: 1 ether}(cells(0));
        vm.warp(end);
        vm.prank(bob);
        vm.expectRevert(GridMining.RoundNotActive.selector);
        mining.deploy{value: 1 ether}(cells(1));
    }

    function testEmptyRoundResetThenCountdownAndAutominerCannotEnterEarly() public {
        vm.warp(vm.getBlockTimestamp() + 60);
        uint256 closedAt = vm.getBlockTimestamp();
        mining.reset();
        (uint256 start, uint256 end,,,,,,,) = mining.getRound(2);
        assertEq(start, closedAt + 6);
        assertEq(end - start, 60);
        vm.prank(alice);
        autoMiner.setConfig{value: 1 ether}(0, 1, 1, 0);
        (bool executable,) = autoMiner.canExecute(alice);
        assertFalse(executable);
        vm.expectRevert(AutoMiner.RoundNotActive.selector);
        autoMiner.executeFor(alice, cells(0));
        vm.warp(start);
        (executable,) = autoMiner.canExecute(alice);
        assertTrue(executable);
        autoMiner.executeFor(alice, cells(0));
    }
}
