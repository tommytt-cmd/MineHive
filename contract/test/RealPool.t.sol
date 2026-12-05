// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Test} from "forge-std/Test.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TestnetPoolLiquidity} from "hive/testnet/TestnetPoolLiquidity.sol";
import {LaunchpadHiveMock} from "hive/testnet/LaunchpadHiveMock.sol";
import {MockPriceOracle} from "hive/testnet/MockPriceOracle.sol";
import {Treasury} from "hive/Treasury.sol";
import {Staking} from "hive/Staking.sol";

contract RealPoolTest is Test {
    LaunchpadHiveMock token;
    TestnetPoolLiquidity provider;
    MockPriceOracle oracle;
    Treasury treasury;
    Staking staking;
    address manager;
    uint256 constant LIQUIDITY = 10000 ether;
    receive() external payable {}

    function setUp() public {
        vm.chainId(99801);
        vm.deal(address(this), 10000 ether);
        token = LaunchpadHiveMock(deployCode("LaunchpadHiveMock.sol:LaunchpadHiveMock", abi.encode(address(this))));
        manager = deployCode("PoolManager.sol:PoolManager", abi.encode(address(this)));
        provider = TestnetPoolLiquidity(
            deployCode(
                "TestnetPoolLiquidity.sol:TestnetPoolLiquidity",
                abi.encode(manager, address(token), uint24(3000), int24(60))
            )
        );
        provider.initialize(uint160(1 << 96)); // Test fixture: 1 token / native coin, both 18 decimals.
        token.approve(address(provider), type(uint256).max);
        provider.modify{value: 1000 ether}(params(int256(LIQUIDITY)), 1000 ether);
        oracle = MockPriceOracle(deployCode("MockPriceOracle.sol:MockPriceOracle"));
        oracle.setPrice(0, 0, true);
        treasury = Treasury(
            payable(deployCode("Treasury.sol:Treasury", abi.encode(address(token), 1 ether, manager, address(oracle))))
        );
        staking = Staking(payable(deployCode("Staking.sol:Staking", abi.encode(address(token), address(treasury)))));
        treasury.setStaking(address(staking));
        treasury.setGridMining(address(this));
        treasury.setPoolConfig(3000, 60, address(0));
    }

    function params(int256 liquidity) internal pure returns (ModifyLiquidityParams memory) {
        return ModifyLiquidityParams(-600, 600, liquidity, bytes32(0));
    }

    function testRecommendedSmallTestnetSeedAndBuyback() public {
        LaunchpadHiveMock demo =
            LaunchpadHiveMock(deployCode("LaunchpadHiveMock.sol:LaunchpadHiveMock", abi.encode(address(this))));
        TestnetPoolLiquidity lp = TestnetPoolLiquidity(
            deployCode(
                "TestnetPoolLiquidity.sol:TestnetPoolLiquidity",
                abi.encode(manager, address(demo), uint24(3000), int24(60))
            )
        );
        int24 tick = lp.initialize(25054144837504793118641380156960);
        demo.approve(address(lp), 250 ether);
        uint256 nativeBefore = address(this).balance;
        uint256 tokensBefore = demo.balanceOf(address(this));
        lp.modify{value: 0.002 ether}(ModifyLiquidityParams(113940, 116340, 10 ether, bytes32(0)), 250 ether);
        uint256 nativeSpent = nativeBefore - address(this).balance;
        uint256 tokenSpent = tokensBefore - demo.balanceOf(address(this));
        assertGt(nativeSpent, 0);
        assertLe(nativeSpent, 0.002 ether);
        assertGt(tokenSpent, 0);
        assertLe(tokenSpent, 250 ether);
        emit log_named_uint("Seed native wei", nativeSpent);
        emit log_named_uint("Seed HIVE raw units", tokenSpent);
        MockPriceOracle simulated = MockPriceOracle(deployCode("MockPriceOracle.sol:MockPriceOracle"));
        simulated.setPrice(tick, tick, true);
        Treasury buyer = Treasury(
            payable(deployCode(
                    "Treasury.sol:Treasury",
                    abi.encode(address(demo), uint256(0.00001 ether), manager, address(simulated))
                ))
        );
        buyer.setGridMining(address(this));
        buyer.setPoolConfig(3000, 60, address(0));
        buyer.receiveVault{value: 0.00001 ether}();
        buyer.executeBuyback();
        assertGt(demo.balanceOf(buyer.BURN_ADDRESS()), 0.9 ether);
        assertEq(demo.totalSupply(), 1_000_000_000 ether);
        assertEq(buyer.totalBuybacks(), 1);
    }

    function testRealSwapSplitsIntoSinkAndStakingWithoutBurnMethod() public {
        token.approve(address(staking), 100 ether);
        staking.deposit(100 ether);
        treasury.receiveVault{value: 1 ether}();
        treasury.executeBuyback();
        uint256 removed = token.balanceOf(treasury.BURN_ADDRESS());
        uint256 rewards = staking.getPendingRewards(address(this));
        assertGt(removed, 0);
        assertGt(rewards, 0);
        assertEq(removed, treasury.totalSentToSink());
        uint256 allocated = treasury.totalDistributedToStakers();
        assertLe(rewards, allocated);
        assertLe(allocated - rewards, 100); // accYieldPerShare precision for 100 tokens staked.
        assertEq(removed, (removed + allocated) * 9000 / 10000);
        assertEq(token.totalSupply(), 1_000_000_000 ether);
        assertEq(address(treasury).balance, 0);
        staking.withdraw(100 ether);
        staking.claimYield();
        assertEq(token.balanceOf(address(staking)), allocated - rewards);
    }

    function testRealSwapWithoutStakersSendsEverythingToSink() public {
        treasury.receiveVault{value: 1 ether}();
        treasury.executeBuyback();
        assertGt(treasury.totalSentToSink(), 0);
        assertEq(token.balanceOf(treasury.BURN_ADDRESS()), treasury.totalSentToSink());
        assertEq(treasury.totalDistributedToStakers(), 0);
        assertEq(token.totalSupply(), 1_000_000_000 ether);
    }

    function testLiquidityCanBeRemovedByOwner() public {
        uint256 nativeBefore = address(this).balance;
        uint256 tokensBefore = token.balanceOf(address(this));
        provider.modify(params(-int256(LIQUIDITY)), 0);
        assertGt(address(this).balance, nativeBefore);
        assertGt(token.balanceOf(address(this)), tokensBefore);
    }

    function testNativeInputLimitIsAtomic() public {
        uint256 tokensBefore = token.balanceOf(address(this));
        vm.expectRevert("Native limit");
        provider.modify(params(1 ether), 1 ether);
        assertEq(token.balanceOf(address(this)), tokensBefore);
    }

    function testTokenInputLimitIsAtomic() public {
        uint256 nativeBefore = address(this).balance;
        vm.expectRevert("Token limit");
        provider.modify{value: 1 ether}(params(1 ether), 0);
        assertEq(address(this).balance, nativeBefore);
    }

    function testUnauthorizedLiquidityRemovalRejected() public {
        vm.prank(address(0xBAD));
        vm.expectRevert();
        provider.modify(params(-int256(LIQUIDITY)), 0);
    }

    function testEmptyStakingDonationUsesSinkWithoutBurnMethod() public {
        token.approve(address(staking), 10 ether);
        staking.sowBean(10 ether);
        assertEq(token.balanceOf(staking.BURN_ADDRESS()), 10 ether);
        assertEq(staking.totalSentToSink(), 10 ether);
        assertEq(token.totalSupply(), 1_000_000_000 ether);
    }
}
