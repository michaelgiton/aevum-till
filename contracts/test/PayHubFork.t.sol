// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {PayHub} from "../src/PayHub.sol";

/// @notice Fork tests against live Aevum testnet state with the REAL tUSD8.
///  Gated: run with AEVUM_FORK_TEST=true. No testnet transactions are sent;
///  everything executes on a local fork of the public RPC.
///
///    AEVUM_FORK_TEST=true forge test --match-contract PayHubForkTest
contract PayHubForkTest is Test {
    address internal constant TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;

    PayHub internal hub;
    address internal merchant = makeAddr("merchant");
    address internal payer = makeAddr("payer");
    address internal alice = makeAddr("alice");

    uint256 internal constant ONE = 1e6;

    function setUp() public {
        if (!vm.envOr("AEVUM_FORK_TEST", false)) vm.skip(true);
        string memory rpc = vm.envOr("AEVUM_RPC_URL", string("https://rpc-test.qday.info"));
        vm.createSelectFork(rpc);
        hub = new PayHub(TUSD8);
        deal(TUSD8, payer, 1_000 * ONE);
        deal(TUSD8, merchant, 1_000 * ONE);
        deal(TUSD8, alice, 1_000 * ONE);
        vm.prank(payer);
        IERC20(TUSD8).approve(address(hub), type(uint256).max);
        vm.prank(alice);
        IERC20(TUSD8).approve(address(hub), type(uint256).max);
    }

    function testFork_TokenMeta() public view {
        assertEq(IERC20Metadata(TUSD8).name(), "tUSD8");
        assertEq(IERC20Metadata(TUSD8).symbol(), "tUSD8");
        assertEq(IERC20Metadata(TUSD8).decimals(), 6);
        assertGt(IERC20(TUSD8).totalSupply(), 0);
        assertEq(block.chainid, 44005);
    }

    function testFork_LinkPaymentEndToEnd() public {
        vm.prank(merchant);
        uint256 id = hub.createLink(50 * ONE, "Fork test sale", 0, 1);
        uint256 merchantBefore = IERC20(TUSD8).balanceOf(merchant);
        vm.prank(payer);
        hub.payLink(id, 50 * ONE);
        assertEq(IERC20(TUSD8).balanceOf(merchant), merchantBefore + 50 * ONE);
        assertEq(hub.getLink(id).uses, 1);
    }

    function testFork_MemoPaymentEndToEnd() public {
        uint256 before = IERC20(TUSD8).balanceOf(alice);
        vm.prank(payer);
        hub.pay(alice, 5 * ONE, "fork hello");
        assertEq(IERC20(TUSD8).balanceOf(alice), before + 5 * ONE);
    }
}
