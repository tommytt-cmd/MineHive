// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;
import {Script, console2} from "forge-std/Script.sol";

contract DeployLaunchpadMock is Script {
    function run() external returns (address token) {
        require(block.chainid == vm.envUint("HIVE_CHAIN_ID"), "Wrong chain");
        address deployer = vm.envAddress("DEPLOYER_ADDRESS");
        address recipient = vm.envAddress("TEST_TOKEN_RECIPIENT");
        require(deployer != address(0) && recipient != address(0), "Missing address");
        bytes memory code =
            abi.encodePacked(vm.getCode("LaunchpadHiveMock.sol:LaunchpadHiveMock"), abi.encode(recipient));
        vm.startBroadcast(deployer);
        assembly ("memory-safe") { token := create(0, add(code, 32), mload(code)) }
        require(token != address(0), "Token deployment failed");
        vm.stopBroadcast();
        console2.log("TEST token (verify broadcast receipt before use):", token);
    }
}
