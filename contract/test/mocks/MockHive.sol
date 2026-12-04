// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev TEST ONLY: unrestricted minting emulates the legacy BEAN interface.
/// Production HIVE must not expose this mint function.
contract MockHive is ERC20 {
    uint256 public totalMinted;
    bool public twapReady = true;
    int24 public spotTick = 69081;
    int24 public twapTick = 69081;
    address public blockedRecipient;
    address public taxRecipient;
    uint256 public taxBps;

    function setBlockedRecipient(address to) external {
        blockedRecipient = to;
    }

    function setTax(address to, uint256 bps) external {
        require(bps <= 10000);
        taxRecipient = to;
        taxBps = bps;
    }

    function transfer(address to, uint256 amount) public override returns (bool) {
        if (to == blockedRecipient && to != address(0)) return false;
        return super.transfer(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0) && to == taxRecipient && taxBps > 0) {
            uint256 fee = value * taxBps / 10000;
            super._update(from, address(0), fee);
            super._update(from, to, value - fee);
        } else {
            super._update(from, to, value);
        }
    }
    constructor() ERC20("Mock HIVE", "mHIVE") {}

    function mint(address to, uint256 amount) external {
        totalMinted += amount;
        _mint(to, amount);
    }

    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }

    function isTWAPReady() external view returns (bool) {
        return twapReady;
    }

    function getPriceDeviation() external view returns (int24, int24, uint24) {
        return (spotTick, twapTick, 0);
    }

    function setPrice(int24 spot, int24 twap, bool ready) external {
        spotTick = spot;
        twapTick = twap;
        twapReady = ready;
    }
}
