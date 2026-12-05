// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IPriceOracle} from "../IPriceOracle.sol";

/// @notice TESTNET ONLY: owner-supplied prices, not observed prices or a real TWAP.
contract MockPriceOracle is Ownable, IPriceOracle {
    int24 public spotTick;
    int24 public twapTick;
    bool public twapReady;
    event MockPriceSet(int24 spot, int24 twap, bool ready);
    constructor() Ownable(msg.sender) {}

    function setPrice(int24 spot, int24 twap, bool ready) external onlyOwner {
        require(spot >= -887272 && spot <= 887272 && twap >= -887272 && twap <= 887272, "Invalid tick");
        spotTick = spot;
        twapTick = twap;
        twapReady = ready;
        emit MockPriceSet(spot, twap, ready);
    }

    function isTWAPReady() external view returns (bool) {
        return twapReady;
    }

    function getPriceDeviation() external view returns (int24, int24, uint24) {
        return (spotTick, twapTick, 0);
    }
}
