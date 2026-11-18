// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {PayHub} from "../src/PayHub.sol";

/// @notice Deploy PayHub to QDay Aevum testnet (chain ID 44005).
///  The tUSD8 address is fixed: the token is already deployed, never deploy
///  your own. Override with TUSD8_ADDRESS only for local/anvil testing.
///
///  Dry-run (no broadcast, no key needed):
///    forge script script/Deploy.s.sol --rpc-url https://rpc-test.qday.info
///
///  Deploy (deployer key required — supplied at deploy time, never committed):
///    forge script script/Deploy.s.sol --rpc-url https://rpc-test.qday.info \
///      --broadcast --private-key $PRIVATE_KEY
contract Deploy is Script {
    address internal constant DEFAULT_TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;

    function run() external returns (PayHub) {
        address token = vm.envOr("TUSD8_ADDRESS", DEFAULT_TUSD8);
        uint256 key = vm.envOr("PRIVATE_KEY", uint256(0));
        if (key != 0) {
            vm.startBroadcast(key);
        } else {
            vm.startBroadcast();
        }
        PayHub hub = new PayHub(token);
        vm.stopBroadcast();
        console.log("PayHub deployed at:", address(hub));
        console.log("tUSD8 token:", token);
        console.log("Chain ID: 44005 (QDay Aevum testnet)");
        return hub;
    }
}
