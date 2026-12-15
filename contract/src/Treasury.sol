// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {FullMath as Math} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

import {TokenSink} from "./TokenSink.sol";
import {IPriceOracle} from "./IPriceOracle.sol";
import {IBuybackAdapter} from "./IBuybackAdapter.sol";

interface IStaking {
    function totalStaked() external view returns (uint256);
    function distributeYield(uint256 amount) external;
}

contract Treasury is Ownable, ReentrancyGuard, IUnlockCallback {
    using SafeERC20 for IERC20;
    bool private swapActive;
    uint256 private expectedInput;
    bool private callbackUsed;
    // ============ Constants ============

    uint256 public constant BURY_BPS = 9000; // 90% burned
    uint256 public constant STAKER_BPS = 1000; // 10% to stakers
    uint256 public constant BPS_DENOMINATOR = 10000;

    uint256 public constant DEFAULT_SLIPPAGE_BPS = 500; // 5% default slippage
    uint256 public constant MAX_SLIPPAGE_BPS = 2000; // 20% max slippage

    // ============ State ============

    IERC20 public bean;
    IPriceOracle public immutable priceOracle;
    address public constant BURN_ADDRESS = TokenSink.ADDRESS;
    IStaking public staking;
    IPoolManager public immutable poolManager;
    address public gridMining;
    IBuybackAdapter public buybackAdapter;

    // V4 Pool config (set via setPoolConfig after pool creation)
    uint24 public poolFee;
    int24 public poolTickSpacing;
    IHooks public poolHooks;
    bool public poolConfigSet;

    uint256 public vaultedETH;
    uint256 public buybackThreshold;
    uint256 public slippageBps;

    // Stats
    // Legacy ABI name: tokens sent to BURN_ADDRESS, not a reduction of ERC20 totalSupply.
    uint256 public totalBurned;
    uint256 public totalDistributedToStakers;
    uint256 public totalBuybacks;

    // ============ Events ============

    event VaultReceived(uint256 amount, uint256 totalVaulted);
    event BuybackExecuted(uint256 ethSpent, uint256 beanReceived, uint256 beanBurned, uint256 beanToStakers);
    event ThresholdUpdated(uint256 oldThreshold, uint256 newThreshold);
    event SlippageUpdated(uint256 oldSlippage, uint256 newSlippage);
    event BuybackAdapterUpdated(address indexed oldAdapter, address indexed newAdapter);

    // ============ Errors ============

    error OnlyGridMining();
    error BelowThreshold();
    error TWAPNotReady();
    error SlippageTooHigh();
    error ZeroAddress();
    error BuybackFailed();
    error PriceDeviationTooHigh();
    error OnlyPoolManager();
    error PoolConfigNotSet();
    error InvalidPoolManager();
    error InvalidSwap();
    error OutputBelowMinimum();
    error InvalidOraclePrice();
    error InvalidPoolConfig();

    // ============ Modifiers ============

    modifier onlyGridMining() {
        if (msg.sender != gridMining) revert OnlyGridMining();
        _;
    }

    // ============ Constructor ============

    constructor(address _bean, uint256 _buybackThreshold, address _poolManager, address _priceOracle)
        Ownable(msg.sender)
    {
        if (_bean == address(0) || _poolManager == address(0)) revert ZeroAddress();
        if (_poolManager.code.length == 0) revert InvalidPoolManager();
        if (_priceOracle.code.length == 0) revert InvalidOraclePrice();
        priceOracle = IPriceOracle(_priceOracle);
        bean = IERC20(_bean);
        poolManager = IPoolManager(_poolManager);
        buybackThreshold = _buybackThreshold;
        slippageBps = DEFAULT_SLIPPAGE_BPS;
    }

    // ============ Admin Functions ============

    function setGridMining(address _gridMining) external onlyOwner {
        if (_gridMining == address(0)) revert ZeroAddress();
        gridMining = _gridMining;
    }

    function setStaking(address _staking) external onlyOwner {
        if (_staking == address(0)) revert ZeroAddress();
        staking = IStaking(_staking);
    }

    function setBuybackThreshold(uint256 _threshold) external onlyOwner {
        uint256 oldThreshold = buybackThreshold;
        buybackThreshold = _threshold;

        emit ThresholdUpdated(oldThreshold, _threshold);
    }

    function setSlippage(uint256 _slippageBps) external onlyOwner {
        if (_slippageBps > MAX_SLIPPAGE_BPS) revert SlippageTooHigh();

        uint256 oldSlippage = slippageBps;
        slippageBps = _slippageBps;

        emit SlippageUpdated(oldSlippage, _slippageBps);
    }

    function setPoolConfig(uint24 _fee, int24 _tickSpacing, address _hooks) external onlyOwner {
        if (_tickSpacing <= 0 || _tickSpacing > TickMath.MAX_TICK_SPACING) revert InvalidPoolConfig();
        poolFee = _fee;
        poolTickSpacing = _tickSpacing;
        poolHooks = IHooks(_hooks);
        poolConfigSet = true;
    }

    function setBuybackAdapter(address _adapter) external onlyOwner {
        if (_adapter == address(0)) revert ZeroAddress();
        if (_adapter.code.length == 0) revert InvalidSwap();
        address oldAdapter = address(buybackAdapter);
        buybackAdapter = IBuybackAdapter(_adapter);
        emit BuybackAdapterUpdated(oldAdapter, _adapter);
    }

    // ============ Vault Functions ============

    /**
     * @notice Receive vaulted ETH from GridMining
     * @dev Only callable by GridMining contract
     */
    function receiveVault() external payable onlyGridMining {
        vaultedETH += msg.value;

        emit VaultReceived(msg.value, vaultedETH);
    }

    // ============ Buyback Functions ============

    /**
     * @notice Check if buyback can be executed
     * @return canExecute True if conditions are met
     * @return reason Reason if cannot execute
     */
    function canExecuteBuyback() external view returns (bool canExecute, string memory reason) {
        if (vaultedETH == 0 || vaultedETH < buybackThreshold) {
            return (false, "Below threshold");
        }

        if (!priceOracle.isTWAPReady()) {
            return (false, "TWAP not ready");
        }

        if (!poolConfigSet) {
            return (false, "Pool not configured");
        }

        (int24 spotTick, int24 twapTick,) = priceOracle.getPriceDeviation();
        uint256 spot = quoteAtTick(spotTick, 1 ether);
        uint256 twap = quoteAtTick(twapTick, 1 ether);
        if (twap == 0 || spot == 0) return (false, "Invalid oracle price");
        if (spot < Math.mulDiv(twap, BPS_DENOMINATOR - slippageBps, BPS_DENOMINATOR)) {
            return (false, "Price deviation too high");
        }

        return (true, "");
    }

    /**
     * @notice Execute buyback using vaulted ETH via V4 PoolManager
     * @dev Anyone can call this - uses TWAP deviation check for MEV protection
     */
    function executeBuyback() external nonReentrant {
        if (vaultedETH < buybackThreshold) revert BelowThreshold();

        if (address(buybackAdapter) != address(0)) {
            _executeAdapterBuyback();
            return;
        }
        if (!priceOracle.isTWAPReady()) revert TWAPNotReady();
        if (!poolConfigSet) revert PoolConfigNotSet();

        uint256 ethToSpend = vaultedETH;
        if (ethToSpend == 0 || ethToSpend > uint256(uint128(type(int128).max))) revert InvalidSwap();
        vaultedETH = 0;

        (int24 spotTick, int24 twapTick,) = priceOracle.getPriceDeviation();
        uint256 twap = quoteAtTick(twapTick, 1 ether);
        uint256 spot = quoteAtTick(spotTick, 1 ether);
        if (twap == 0 || spot == 0) revert InvalidOraclePrice();
        if (spot < Math.mulDiv(twap, BPS_DENOMINATOR - slippageBps, BPS_DENOMINATOR)) revert PriceDeviationTooHigh();

        // The output floor is derived from the execution-time TWAP, not a caller quote.
        // Perform V4 swap via unlock/callback pattern
        uint256 balanceBefore = bean.balanceOf(address(this));
        uint256 ethBalanceBefore = address(this).balance;
        swapActive = true;
        expectedInput = ethToSpend;
        callbackUsed = false;
        poolManager.unlock(abi.encode(ethToSpend));
        if (!callbackUsed) revert InvalidSwap();
        swapActive = false;
        expectedInput = 0;
        uint256 beanReceived = bean.balanceOf(address(this)) - balanceBefore;

        uint256 ethConsumed = ethBalanceBefore - address(this).balance;
        if (ethConsumed == 0 || ethConsumed > ethToSpend) revert InvalidSwap();
        uint256 minimumOutput =
            Math.mulDiv(quoteAtTick(twapTick, ethConsumed), BPS_DENOMINATOR - slippageBps, BPS_DENOMINATOR);
        if (minimumOutput == 0) revert InvalidOraclePrice();
        if (beanReceived < minimumOutput) revert OutputBelowMinimum();

        // Credit back unconsumed ETH from partial fill

        if (ethConsumed < ethToSpend) {
            vaultedETH = ethToSpend - ethConsumed;
        }

        if (beanReceived == 0) revert BuybackFailed();

        // Calculate distribution
        uint256 toBurn = (beanReceived * BURY_BPS) / BPS_DENOMINATOR;
        uint256 toStakers = beanReceived - toBurn;

        // Burn 90%
        TokenSink.send(bean, toBurn);
        totalBurned += toBurn;

        // Send 10% to staking contract
        if (address(staking) != address(0) && toStakers > 0 && staking.totalStaked() > 0) {
            uint256 stakingBalance = bean.balanceOf(address(staking));
            IERC20(address(bean)).safeTransfer(address(staking), toStakers);
            if (bean.balanceOf(address(staking)) - stakingBalance != toStakers) revert BuybackFailed();
            staking.distributeYield(toStakers);
            totalDistributedToStakers += toStakers;
        } else {
            // If there are no stakers (or no staking contract), burn the full allocation
            TokenSink.send(bean, toStakers);
            totalBurned += toStakers;
            toBurn += toStakers;
            toStakers = 0;
        }

        totalBuybacks += 1;

        emit BuybackExecuted(ethConsumed, beanReceived, toBurn, toStakers);
    }

    function _executeAdapterBuyback() internal {
        if (!priceOracle.isTWAPReady()) revert TWAPNotReady();
        if (!poolConfigSet) revert PoolConfigNotSet();

        uint256 ethToSpend = vaultedETH;
        if (ethToSpend == 0 || ethToSpend > uint256(uint128(type(int128).max))) revert InvalidSwap();

        (int24 spotTick, int24 twapTick,) = priceOracle.getPriceDeviation();
        uint256 twap = quoteAtTick(twapTick, 1 ether);
        uint256 spot = quoteAtTick(spotTick, 1 ether);
        if (twap == 0 || spot == 0) revert InvalidOraclePrice();
        if (spot < Math.mulDiv(twap, BPS_DENOMINATOR - slippageBps, BPS_DENOMINATOR)) {
            revert PriceDeviationTooHigh();
        }

        uint256 tokenBalanceBefore = bean.balanceOf(address(this));
        uint256 ethBalanceBefore = address(this).balance;

        vaultedETH = 0;
        (uint256 ethConsumed, uint256 tokenReceived) = buybackAdapter.executeBuyback{value: ethToSpend}(
            address(bean), ethToSpend, 0
        );

        if (ethConsumed == 0 || ethConsumed > ethToSpend) revert InvalidSwap();
        if (address(this).balance != ethBalanceBefore - ethConsumed) revert InvalidSwap();
        tokenReceived = bean.balanceOf(address(this)) - tokenBalanceBefore;
        if (tokenReceived == 0) revert BuybackFailed();

        uint256 minimumOutput =
            Math.mulDiv(quoteAtTick(twapTick, ethConsumed), BPS_DENOMINATOR - slippageBps, BPS_DENOMINATOR);
        if (minimumOutput == 0) revert InvalidOraclePrice();
        if (tokenReceived < minimumOutput) revert OutputBelowMinimum();

        if (ethConsumed < ethToSpend) vaultedETH = ethToSpend - ethConsumed;

        uint256 toBurn = (tokenReceived * BURY_BPS) / BPS_DENOMINATOR;
        uint256 toStakers = tokenReceived - toBurn;

        TokenSink.send(bean, toBurn);
        totalBurned += toBurn;

        if (address(staking) != address(0) && toStakers > 0 && staking.totalStaked() > 0) {
            uint256 stakingBalance = bean.balanceOf(address(staking));
            IERC20(address(bean)).safeTransfer(address(staking), toStakers);
            if (bean.balanceOf(address(staking)) - stakingBalance != toStakers) revert BuybackFailed();
            staking.distributeYield(toStakers);
            totalDistributedToStakers += toStakers;
        } else {
            TokenSink.send(bean, toStakers);
            totalBurned += toStakers;
            toBurn += toStakers;
            toStakers = 0;
        }

        totalBuybacks += 1;
        emit BuybackExecuted(ethConsumed, tokenReceived, toBurn, toStakers);
    }

    // ============ V4 Unlock Callback ============

    /**
     * @notice Called by PoolManager during unlock — executes the swap
     * @param data ABI-encoded ETH amount to swap
     */
    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert OnlyPoolManager();

        if (!swapActive || callbackUsed) revert InvalidSwap();
        uint256 ethToSpend = abi.decode(data, (uint256));
        if (ethToSpend != expectedInput) revert InvalidSwap();
        callbackUsed = true;
        PoolKey memory key = _getPoolKey();

        // ETH = currency0, BEAN = currency1 → zeroForOne = true (sell ETH, buy BEAN)
        BalanceDelta delta = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: true,
                amountSpecified: -int256(ethToSpend), // negative = exact input
                sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1 // no effective price limit
            }),
            ""
        );

        int128 delta0 = delta.amount0();
        int128 delta1 = delta.amount1();
        if (delta0 >= 0 || delta1 <= 0 || uint256(-int256(delta0)) > ethToSpend) revert InvalidSwap();

        // Settle: pay ETH to PoolManager
        poolManager.settle{value: uint256(-int256(delta0))}();

        // Take: receive BEAN from PoolManager
        poolManager.take(key.currency1, address(this), uint256(int256(delta1)));

        return abi.encode(delta);
    }

    // ============ Internal ============

    /// @notice Native ETH is currency0 and HIVE is currency1. Quotes are raw token units.
    /// @dev The oracle must report ticks for this exact pool and a sufficiently mature TWAP.
    function quoteAtTick(int24 tick, uint256 input) public pure returns (uint256) {
        uint160 sqrt = TickMath.getSqrtPriceAtTick(tick);
        if (sqrt <= type(uint128).max) {
            return Math.mulDiv(uint256(sqrt) * sqrt, input, uint256(1) << 192);
        }
        uint256 ratio = Math.mulDiv(sqrt, sqrt, uint256(1) << 64);
        return Math.mulDiv(ratio, input, uint256(1) << 128);
    }

    function _getPoolKey() internal view returns (PoolKey memory) {
        return PoolKey({
            currency0: CurrencyLibrary.ADDRESS_ZERO, // Native ETH
            currency1: Currency.wrap(address(bean)), // BEAN
            fee: poolFee,
            tickSpacing: poolTickSpacing,
            hooks: poolHooks
        });
    }

    // ============ View Functions ============

    function totalSentToSink() external view returns (uint256) {
        return totalBurned;
    }

    function getStats()
        external
        view
        returns (uint256 _vaultedETH, uint256 _totalBurned, uint256 _totalDistributedToStakers, uint256 _totalBuybacks)
    {
        return (vaultedETH, totalBurned, totalDistributedToStakers, totalBuybacks);
    }

    // ============ Receive ============

    receive() external payable {
        if (msg.sender != address(buybackAdapter)) {
            revert("Use receiveVault()");
        }
    }
}
