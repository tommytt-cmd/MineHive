// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Treasury} from "hive/Treasury.sol";
import {Staking} from "hive/Staking.sol";

/// @notice Opt-in test against deployed testnet contracts. Never broadcasts.
contract TestnetForkTest is Test {
    function testDeployedPoolStakeBuybackClaimAndWithdraw() public {
        if (!vm.envOr("HIVE_TESTNET_FORK", false)) {
            vm.skip(true);
            return;
        }
        require(block.chainid == 99801, "Pass Elysium --fork-url");
        address user = 0xD47BbFac6b4a118800Db9734A7ca933029938c64;
        IERC20 token = IERC20(0xB5C3dc9C04dBB322f3D200CEa166C979B3388bB2);
        Treasury treasury = Treasury(payable(0xc3703e80b800708C977dDF6032ef1456efD25647));
        Staking staking = Staking(payable(0x185Ae7f9f93f62873af8503b6d734b4bB02B7c74));
        uint256 supplyBefore = token.totalSupply();
        uint256 sinkBefore = token.balanceOf(treasury.BURN_ADDRESS());
        uint256 removedBefore = treasury.totalSentToSink();
        uint256 yieldBefore = treasury.totalDistributedToStakers();
        uint256 stakedBefore = staking.totalStaked();
        uint256 userBefore = token.balanceOf(user);
        require(stakedBefore == 0, "Run before live staking; fixture expects sole staker");
        vm.startPrank(user);
        token.approve(address(staking), 100 ether);
        staking.deposit(100 ether);
        vm.stopPrank();
        // Synthetic vault funding on the fork only: this does not test fee collection.
        address mining = treasury.gridMining();
        vm.deal(mining, mining.balance + 0.000012 ether);
        vm.prank(mining);
        treasury.receiveVault{value: 0.000012 ether}();
        treasury.executeBuyback();
        uint256 removed = treasury.totalSentToSink() - removedBefore;
        uint256 allocated = treasury.totalDistributedToStakers() - yieldBefore;
        uint256 claimable = staking.getPendingRewards(user);
        assertGt(removed, 0);
        assertGt(allocated, 0);
        assertEq(token.balanceOf(treasury.BURN_ADDRESS()) - sinkBefore, removed);
        assertEq(removed, (removed + allocated) * 9000 / 10000);
        assertGt(claimable, 0);
        assertLe(claimable, allocated);
        vm.startPrank(user);
        staking.claimYield();
        staking.withdraw(100 ether);
        vm.stopPrank();
        assertEq(staking.totalStaked(), stakedBefore);
        assertEq(token.balanceOf(user), userBefore + claimable);
        assertEq(token.totalSupply(), supplyBefore);
        emit log_named_uint("HIVE sent to sink (raw)", removed);
        emit log_named_uint("HIVE yield claimed (raw)", claimable);
    }
}
