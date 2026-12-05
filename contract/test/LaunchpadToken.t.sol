// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Test} from "forge-std/Test.sol";
import {LaunchpadHiveMock} from "hive/testnet/LaunchpadHiveMock.sol";

contract LaunchpadTokenTest is Test {
    LaunchpadHiveMock token;

    function setUp() public {
        token = LaunchpadHiveMock(deployCode("LaunchpadHiveMock.sol:LaunchpadHiveMock", abi.encode(address(this))));
    }

    function testConstructorOnlyBillionSupply() public view {
        assertEq(token.totalSupply(), 1_000_000_000 ether);
        assertEq(token.balanceOf(address(this)), token.totalSupply());
        assertEq(token.decimals(), 18);
    }

    function testTransferAndAllowanceMatchPlainERC20() public {
        token.approve(address(0xA11CE), 100_000_000 ether);
        vm.prank(address(0xA11CE));
        token.transferFrom(address(this), address(0xA11CE), 100_000_000 ether);
        assertEq(token.balanceOf(address(0xA11CE)), 100_000_000 ether);
        assertEq(token.totalSupply(), 1_000_000_000 ether);
    }

    function testSinkTransferKeepsSupplyConstant() public {
        token.transfer(0x000000000000000000000000000000000000dEaD, 100 ether);
        assertEq(token.balanceOf(0x000000000000000000000000000000000000dEaD), 100 ether);
        assertEq(token.totalSupply(), 1_000_000_000 ether);
    }

    function testNoMintOwnerOrOracleMethods() public {
        (bool mint,) = address(token).call(abi.encodeWithSignature("mint(address,uint256)", address(this), 1));
        (bool owner,) = address(token).staticcall(abi.encodeWithSignature("owner()"));
        (bool oracle,) = address(token).staticcall(abi.encodeWithSignature("isTWAPReady()"));
        (bool burn,) = address(token).call(abi.encodeWithSignature("burn(uint256)", 1));
        assertFalse(burn);
        assertFalse(mint);
        assertFalse(owner);
        assertFalse(oracle);
        assertEq(token.totalSupply(), 1_000_000_000 ether);
    }
}
