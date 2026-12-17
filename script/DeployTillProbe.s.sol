// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {TillProbe} from "../src/TillProbe.sol";

/// @notice Deploys TillProbe to BNB Smart Chain testnet (chain id 97).
/// @dev Reads PRIVATE_KEY from the environment (never from the command line). The deployer is the owner.
///      The token is cUSDCMock from the Zama testnet addresses page (https://docs.zama.org/protocol/addresses/testnet/apps).
contract DeployTillProbe is Script {
    address internal constant CUSDC_MOCK = 0xbD875FBC6048461f703691793049Da082CeF9e78;

    function run() external returns (TillProbe probe) {
        require(block.chainid == 97, "DeployTillProbe: not BSC testnet");
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);
        probe = new TillProbe(deployer, CUSDC_MOCK);
        vm.stopBroadcast();

        console2.log("TillProbe deployed at", address(probe));
        console2.log("owner", deployer);
        console2.log("token", CUSDC_MOCK);
    }
}
