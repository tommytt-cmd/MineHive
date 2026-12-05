// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @dev Prices must describe the configured native/HIVE pool, in raw-token tick orientation.
interface IPriceOracle {
    function isTWAPReady() external view returns (bool);
    function getPriceDeviation() external view returns (int24 spotTick, int24 twapTick, uint24 deviation);
}
