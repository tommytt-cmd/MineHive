// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Test} from "forge-std/Test.sol";
import {GridMining} from "hive/GridMining.sol";
import {IDrandVerifier} from "hive/IDrandVerifier.sol";
import {ProtocolFixture} from "./Protocol.t.sol";

contract DrandVerifierTest is Test {
    IDrandVerifier verifier;
    bytes signature =
        hex"1c2e955bb7d3b1bcf093f8e7724e209bf79a194671a3e2617876c28a5f7e280501101c9f16859398bca0623f478ee445b9d6bfffe6ade9e7dd996baf63cf3ee0";
    uint64 constant BEACON = 22951977;

    function setUp() public {
        verifier = IDrandVerifier(deployCode("DrandVerifier.sol:DrandVerifier"));
    }

    function testRealEvmnetVector() public view {
        assertEq(verifier.verify(BEACON, signature), 0x3dc51a2eabd060c15b5ebd93e270c06c3c0185b2938db1fdbe68ebbf00bedde8);
    }

    function testWrongRoundRejected() public {
        vm.expectRevert(bytes4(keccak256("InvalidBeacon()")));
        verifier.verify(BEACON + 1, signature);
    }

    function testTamperedSignatureRejected() public {
        signature[0] = bytes1(uint8(signature[0]) ^ 1);
        uint256 beforeGas = gasleft();
        vm.expectRevert(bytes4(keccak256("InvalidBeacon()")));
        verifier.verify(BEACON, signature);
        assertLt(beforeGas - gasleft(), 30000);
    }

    function testInvalidLengthRejected() public {
        vm.expectRevert(bytes4(keccak256("InvalidBeacon()")));
        verifier.verify(BEACON, hex"00");
    }

    function testZeroSignatureRejected() public {
        vm.expectRevert();
        verifier.verify(BEACON, new bytes(64));
    }
}

contract DrandRoundTest is ProtocolFixture {
    function testCommitmentIsFixedBeforeBetsAndDelayedPastClose() public {
        uint64 beacon = mining.roundBeacon(1);
        (, uint256 end,,,,,,,) = mining.getRound(1);
        uint256 publication = mining.beaconTime(1);
        assertGe(publication, end + mining.BEACON_DELAY());
        assertLt(publication, end + mining.BEACON_DELAY() + mining.DRAND_PERIOD());
        deployBoth();
        vm.warp(end);
        mining.reset();
        mining.reset();
        assertEq(mining.roundBeacon(1), beacon);
        assertEq(mining.currentRoundId(), 1);
        vm.prank(alice);
        vm.expectRevert(GridMining.RoundNotActive.selector);
        mining.deploy{value: 1 ether}(cells(2));
    }

    function testEarlySubmissionAndSettlementRejected() public {
        deployBoth();
        vm.warp(mining.beaconTime(1) - 1);
        vm.expectRevert(GridMining.BeaconNotDue.selector);
        mining.submitBeacon(1, abi.encode(bytes32(0)));
        vm.expectRevert(GridMining.RandomnessNotReady.selector);
        mining.settleRound(1);
    }

    function testEveryBeaconAlignmentPreservesClosedBettingAndSettlement() public {
        for (uint256 phase; phase < mining.DRAND_PERIOD(); ++phase) {
            vm.warp(1796370000 + phase);
            GridMining game = GridMining(payable(deployCode(
                "GridMining.sol:GridMining", abi.encode(address(drand), address(token), address(treasury), operations)
            )));
            game.startFirstRound();
            (, uint256 end,,,,,,,) = game.getRound(1);
            uint256 publication = game.beaconTime(1);
            uint64 committed = game.roundBeacon(1);
            assertGe(publication, end + game.BEACON_DELAY());
            assertLt(publication, end + game.BEACON_DELAY() + game.DRAND_PERIOD());
            vm.prank(alice);
            game.deploy{value: 0.01 ether}(cells(0));
            vm.warp(end);
            vm.prank(bob);
            vm.expectRevert(GridMining.RoundNotActive.selector);
            game.deploy{value: 0.01 ether}(cells(1));
            game.reset();
            assertEq(game.currentRoundId(), 1);
            assertEq(game.roundBeacon(1), committed);
            vm.warp(publication - 1);
            vm.expectRevert(GridMining.BeaconNotDue.selector);
            game.submitBeacon(1, abi.encode(bytes32(phase + 1)));
            vm.warp(publication);
            game.submitBeacon(1, abi.encode(bytes32(phase + 1)));
            assertTrue(game.randomnessReady(1));
            game.settleRound(1);
            assertEq(game.currentRoundId(), 2);
            (uint256 nextStart, uint256 nextEnd,,,,,,,) = game.getRound(2);
            assertEq(nextEnd - nextStart, 60);
        }
    }

    function testDuplicateAndStaleSubmissionRejected() public {
        deployBoth();
        relay(mining, 1);
        vm.expectRevert(GridMining.BeaconAlreadySubmitted.selector);
        mining.submitBeacon(1, abi.encode(bytes32(uint256(1))));
        mining.settleRound(1);
        vm.expectRevert(GridMining.RoundNotActive.selector);
        mining.submitBeacon(1, abi.encode(bytes32(uint256(1))));
        assertFalse(mining.randomnessReady(2));
    }

    function testRealBeaconThroughProductionSettlement() public {
        IDrandVerifier real = IDrandVerifier(deployCode("DrandVerifier.sol:DrandVerifier"));
        uint64 number = 22951977;
        uint256 publication = 1727521075 + (uint256(number) - 1) * 3;
        vm.warp(publication - mining.ROUND_DURATION() - mining.BEACON_DELAY());
        GridMining game = GridMining(
            payable(deployCode(
                    "GridMining.sol:GridMining",
                    abi.encode(address(real), address(token), address(treasury), operations)
                ))
        );
        token.mint(address(this), 110 ether);
        token.approve(address(game), 110 ether);
        game.fundRewards(110 ether);
        game.startFirstRound();
        assertEq(game.roundBeacon(1), number);
        uint8[] memory ids = new uint8[](25);
        for (uint8 i; i < 25; ++i) {
            ids[i] = i;
        }
        vm.prank(alice);
        game.deploy{value: 1 ether}(ids);
        bytes memory sig =
            hex"1c2e955bb7d3b1bcf093f8e7724e209bf79a194671a3e2617876c28a5f7e280501101c9f16859398bca0623f478ee445b9d6bfffe6ade9e7dd996baf63cf3ee0";
        vm.warp(publication);
        vm.prank(bob);
        game.submitBeacon(1, sig);
        assertTrue(game.randomnessReady(1));
        vm.prank(bob);
        game.settleRound(1);
        assertEq(game.currentRoundId(), 2);
        bytes32 root = keccak256(
            abi.encode(game.RANDOMNESS_DOMAIN(), block.chainid, address(game), uint64(1), number, sha256(sig))
        );
        (,,,, uint8 winner,, uint256 reward,, bool settled) = game.getRound(1);
        assertEq(winner, uint8(uint256(keccak256(abi.encode(root, uint256(0)))) % 25));
        assertEq(reward, 100 ether);
        assertTrue(settled);
        vm.prank(alice);
        game.claimETH();
        vm.prank(alice);
        game.claimHIVE();
        assertGe(token.balanceOf(alice), 1100 ether);
    }
}
