// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @dev Ticks describe the configured pool in raw currency1/currency0 orientation.
/// Treasury specifically requires native currency0 and HIVE currency1. Readiness
/// guarantees depend on the implementation; a sampled oracle is not an every-swap TWAP.
interface IPriceOracle {
    function isTWAPReady() external view returns (bool);
    /// @dev Deviation is absolute price deviation in basis points, saturated at uint24.max.
    function getPriceDeviation() external view returns (int24 spotTick, int24 twapTick, uint24 deviation);
}
