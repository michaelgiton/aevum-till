// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PayHub} from "../src/PayHub.sol";
import {MockUSD8} from "./mocks/MockUSD8.sol";
import {HostileToken} from "./mocks/HostileToken.sol";

contract PayHubTest is Test {
    MockUSD8 internal token;
    PayHub internal hub;

    address internal merchant = makeAddr("merchant");
    address internal payer = makeAddr("payer");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    uint256 internal constant ONE = 1e6; // tUSD8 has 6 decimals

    event LinkCreated(
        uint256 indexed linkId, address indexed merchant, uint256 amount, string memo, uint64 expiry, uint256 maxUses
    );
    event LinkCancelled(uint256 indexed linkId, address indexed merchant);
    event LinkPaid(
        uint256 indexed linkId, address indexed payer, address indexed merchant, uint256 amount, string memo
    );
    event PaymentSent(address indexed from, address indexed to, uint256 amount, string memo);
    event SplitCreated(
        uint256 indexed splitId, address indexed organizer, address indexed payee, uint256 total, uint64 deadline, string memo
    );
    event SharePaid(uint256 indexed splitId, address indexed participant, uint256 amount);
    event SplitSettled(uint256 indexed splitId, address indexed payee, uint256 total);
    event SplitCancelled(uint256 indexed splitId, address indexed organizer);
    event ShareRefunded(uint256 indexed splitId, address indexed participant, uint256 amount);

    function setUp() public {
        token = new MockUSD8();
        hub = new PayHub(address(token));
        address[5] memory users = [merchant, payer, alice, bob, carol];
        for (uint256 i; i < users.length; ++i) {
            token.mint(users[i], 10_000 * ONE);
            vm.prank(users[i]);
            token.approve(address(hub), type(uint256).max);
        }
    }

    // ---------------------------------------------------------------- links

    function testCreateLink() public {
        vm.expectEmit(true, true, false, true);
        emit LinkCreated(0, merchant, 25 * ONE, "Coffee", 0, 1);
        vm.prank(merchant);
        uint256 id = hub.createLink(25 * ONE, "Coffee", 0, 1);
        assertEq(id, 0);
        assertEq(hub.linkCount(), 1);
        PayHub.Link memory link = hub.getLink(0);
        assertEq(link.merchant, merchant);
        assertEq(link.amount, 25 * ONE);
        assertEq(link.memo, "Coffee");
        assertEq(link.uses, 0);
        assertFalse(link.cancelled);
        uint256[] memory ids = hub.merchantLinks(merchant, 0, 10);
        assertEq(ids.length, 1);
        assertEq(ids[0], 0);
    }

    function testCreateLinkPastExpiryReverts() public {
        vm.prank(merchant);
        vm.expectRevert(PayHub.InvalidExpiry.selector);
        hub.createLink(ONE, "x", uint64(block.timestamp), 1);
    }

    function testCreateLinkMemoTooLongReverts() public {
        string memory longMemo = new string(281);
        vm.prank(merchant);
        vm.expectRevert(PayHub.MemoTooLong.selector);
        hub.createLink(ONE, longMemo, 0, 1);
    }

    function testPayLinkFixed() public {
        vm.prank(merchant);
        uint256 id = hub.createLink(25 * ONE, "Coffee", 0, 1);
        uint256 payerBefore = token.balanceOf(payer);
        uint256 merchantBefore = token.balanceOf(merchant);

        vm.expectEmit(true, true, true, true);
        emit LinkPaid(id, payer, merchant, 25 * ONE, "Coffee");
        vm.prank(payer);
        hub.payLink(id, 25 * ONE);

        assertEq(token.balanceOf(payer), payerBefore - 25 * ONE);
        assertEq(token.balanceOf(merchant), merchantBefore + 25 * ONE);
        assertEq(hub.getLink(id).uses, 1);
    }

    function testPayLinkWrongAmountReverts() public {
        vm.prank(merchant);
        uint256 id = hub.createLink(25 * ONE, "Coffee", 0, 1);
        vm.prank(payer);
        vm.expectRevert(PayHub.AmountMismatch.selector);
        hub.payLink(id, 24 * ONE);
    }

    function testPayLinkFlexible() public {
        vm.prank(merchant);
        uint256 id = hub.createLink(0, "Tip jar", 0, 0);
        vm.prank(payer);
        hub.payLink(id, 7 * ONE);
        vm.prank(alice);
        hub.payLink(id, 3 * ONE);
        assertEq(hub.getLink(id).uses, 2);
        assertEq(token.balanceOf(merchant), 10_000 * ONE + 10 * ONE);
    }

    function testPayLinkFlexibleZeroReverts() public {
        vm.prank(merchant);
        uint256 id = hub.createLink(0, "Tip jar", 0, 0);
        vm.prank(payer);
        vm.expectRevert(PayHub.ZeroAmount.selector);
        hub.payLink(id, 0);
    }

    function testPayLinkExpiredReverts() public {
        vm.prank(merchant);
        uint256 id = hub.createLink(ONE, "x", uint64(block.timestamp + 100), 1);
        vm.warp(block.timestamp + 101);
        vm.prank(payer);
        vm.expectRevert(PayHub.LinkExpired.selector);
        hub.payLink(id, ONE);
    }

    function testPayLinkCancelledReverts() public {
        vm.prank(merchant);
        uint256 id = hub.createLink(ONE, "x", 0, 1);
        vm.prank(merchant);
        hub.cancelLink(id);
        vm.prank(payer);
        vm.expectRevert(PayHub.LinkCancelledError.selector);
        hub.payLink(id, ONE);
    }

    function testPayLinkMaxUses() public {
        vm.prank(merchant);
        uint256 id = hub.createLink(ONE, "x", 0, 2);
        vm.prank(payer);
        hub.payLink(id, ONE);
        vm.prank(alice);
        hub.payLink(id, ONE);
        vm.prank(bob);
        vm.expectRevert(PayHub.LinkFullyUsed.selector);
        hub.payLink(id, ONE);
    }

    function testCancelLinkNotMerchantReverts() public {
        vm.prank(merchant);
        uint256 id = hub.createLink(ONE, "x", 0, 1);
        vm.prank(payer);
        vm.expectRevert(PayHub.NotMerchant.selector);
        hub.cancelLink(id);
    }

    function testCancelLinkFullyUsedReverts() public {
        vm.prank(merchant);
        uint256 id = hub.createLink(ONE, "x", 0, 1);
        vm.prank(payer);
        hub.payLink(id, ONE);
        vm.prank(merchant);
        vm.expectRevert(PayHub.LinkFullyUsed.selector);
        hub.cancelLink(id);
    }

    function testPayLinkNotFoundReverts() public {
        vm.prank(payer);
        vm.expectRevert(PayHub.LinkNotFound.selector);
        hub.payLink(99, ONE);
    }

    // --------------------------------------------------------- memo payments

    function testPay() public {
        vm.expectEmit(true, true, false, true);
        emit PaymentSent(payer, alice, 5 * ONE, "lunch");
        vm.prank(payer);
        hub.pay(alice, 5 * ONE, "lunch");
        assertEq(token.balanceOf(alice), 10_000 * ONE + 5 * ONE);
    }

    function testPayZeroAddressReverts() public {
        vm.prank(payer);
        vm.expectRevert(PayHub.ZeroAddress.selector);
        hub.pay(address(0), ONE, "x");
    }

    function testPayZeroAmountReverts() public {
        vm.prank(payer);
        vm.expectRevert(PayHub.ZeroAmount.selector);
        hub.pay(alice, 0, "x");
    }

    // ---------------------------------------------------------------- splits

    function _makeSplit() internal returns (uint256 id) {
        address[] memory parts = new address[](3);
        parts[0] = alice;
        parts[1] = bob;
        parts[2] = carol;
        uint256[] memory amounts = new uint256[](3);
        amounts[0] = 10 * ONE;
        amounts[1] = 20 * ONE;
        amounts[2] = 30 * ONE;
        vm.prank(merchant);
        id = hub.createSplit(payer, parts, amounts, "Dinner", uint64(block.timestamp + 1 days));
    }

    function testSplitFullFlow() public {
        uint256 id = _makeSplit();
        PayHub.Split memory split = hub.getSplit(id);
        assertEq(split.total, 60 * ONE);
        assertEq(split.funded, 0);
        assertEq(split.payee, payer);

        vm.prank(alice);
        hub.payShare(id);
        vm.prank(bob);
        hub.payShare(id);
        assertEq(hub.getSplit(id).funded, 30 * ONE);

        vm.expectEmit(true, true, false, true);
        emit SharePaid(id, carol, 30 * ONE);
        vm.prank(carol);
        hub.payShare(id);

        uint256 payeeBefore = token.balanceOf(payer);
        vm.expectEmit(true, true, false, true);
        emit SplitSettled(id, payer, 60 * ONE);
        vm.prank(alice); // anyone may settle
        hub.settleSplit(id);
        assertTrue(hub.getSplit(id).settled);
        assertEq(token.balanceOf(payer), payeeBefore + 60 * ONE);
        assertEq(token.balanceOf(address(hub)), 0);
    }

    function testSplitInvalidParams() public {
        address[] memory parts = new address[](3);
        parts[0] = alice;
        parts[1] = bob;
        parts[2] = carol;
        uint256[] memory amounts = new uint256[](3);
        amounts[0] = 10 * ONE;
        amounts[1] = 20 * ONE;
        amounts[2] = 30 * ONE;

        // mismatched lengths
        uint256[] memory short = new uint256[](2);
        vm.prank(merchant);
        vm.expectRevert(PayHub.InvalidSplit.selector);
        hub.createSplit(payer, parts, short, "x", uint64(block.timestamp + 1 days));

        // duplicate participant
        parts[2] = alice;
        vm.prank(merchant);
        vm.expectRevert(PayHub.InvalidSplit.selector);
        hub.createSplit(payer, parts, amounts, "x", uint64(block.timestamp + 1 days));
        parts[2] = carol;

        // zero amount
        amounts[1] = 0;
        vm.prank(merchant);
        vm.expectRevert(PayHub.InvalidSplit.selector);
        hub.createSplit(payer, parts, amounts, "x", uint64(block.timestamp + 1 days));
        amounts[1] = 20 * ONE;

        // zero payee
        vm.prank(merchant);
        vm.expectRevert(PayHub.ZeroAddress.selector);
        hub.createSplit(address(0), parts, amounts, "x", uint64(block.timestamp + 1 days));

        // past deadline
        vm.prank(merchant);
        vm.expectRevert(PayHub.InvalidExpiry.selector);
        hub.createSplit(payer, parts, amounts, "x", uint64(block.timestamp));

        // too few participants
        address[] memory one = new address[](1);
        one[0] = alice;
        uint256[] memory oneAmt = new uint256[](1);
        oneAmt[0] = ONE;
        vm.prank(merchant);
        vm.expectRevert(PayHub.InvalidSplit.selector);
        hub.createSplit(payer, one, oneAmt, "x", uint64(block.timestamp + 1 days));
    }

    function testSplitDoublePayReverts() public {
        uint256 id = _makeSplit();
        vm.prank(alice);
        hub.payShare(id);
        vm.prank(alice);
        vm.expectRevert(PayHub.ShareAlreadyPaid.selector);
        hub.payShare(id);
    }

    function testSplitNonParticipantReverts() public {
        uint256 id = _makeSplit();
        vm.prank(merchant);
        vm.expectRevert(PayHub.NotParticipant.selector);
        hub.payShare(id);
    }

    function testSplitPayAfterDeadlineReverts() public {
        uint256 id = _makeSplit();
        vm.warp(block.timestamp + 1 days + 1);
        vm.prank(alice);
        vm.expectRevert(PayHub.SplitDeadlinePassed.selector);
        hub.payShare(id);
    }

    function testSplitSettleNotFundedReverts() public {
        uint256 id = _makeSplit();
        vm.prank(alice);
        hub.payShare(id);
        vm.expectRevert(PayHub.SplitNotFunded.selector);
        hub.settleSplit(id);
    }

    function testSplitRefundAfterDeadline() public {
        uint256 id = _makeSplit();
        vm.prank(alice);
        hub.payShare(id);
        vm.prank(bob);
        hub.payShare(id);
        vm.warp(block.timestamp + 1 days + 1);
        uint256 aliceBefore = token.balanceOf(alice);
        vm.expectEmit(true, true, false, true);
        emit ShareRefunded(id, alice, 10 * ONE);
        vm.prank(alice);
        hub.refundShare(id);
        assertEq(token.balanceOf(alice), aliceBefore + 10 * ONE);
        assertEq(hub.getSplit(id).funded, 20 * ONE);
    }

    function testSplitRefundBeforeDeadlineReverts() public {
        uint256 id = _makeSplit();
        vm.prank(alice);
        hub.payShare(id);
        vm.prank(alice);
        vm.expectRevert(PayHub.SplitDeadlinePassed.selector);
        hub.refundShare(id);
    }

    function testSplitCancelAndRefund() public {
        uint256 id = _makeSplit();
        vm.prank(alice);
        hub.payShare(id);
        vm.expectEmit(true, true, false, true);
        emit SplitCancelled(id, merchant);
        vm.prank(merchant);
        hub.cancelSplit(id);
        vm.prank(alice);
        hub.refundShare(id);
        assertEq(token.balanceOf(address(hub)), 0);
        vm.expectRevert(PayHub.SplitCancelledError.selector);
        hub.settleSplit(id);
    }

    function testSplitCancelNotOrganizerReverts() public {
        uint256 id = _makeSplit();
        vm.prank(alice);
        vm.expectRevert(PayHub.NotOrganizer.selector);
        hub.cancelSplit(id);
    }

    function testSplitRefundWithoutPaymentReverts() public {
        uint256 id = _makeSplit();
        vm.prank(merchant);
        hub.cancelSplit(id);
        vm.prank(alice);
        vm.expectRevert(PayHub.NothingToRefund.selector);
        hub.refundShare(id);
    }

    function testSplitDoubleRefundReverts() public {
        uint256 id = _makeSplit();
        vm.prank(alice);
        hub.payShare(id);
        vm.prank(merchant);
        hub.cancelSplit(id);
        vm.prank(alice);
        hub.refundShare(id);
        vm.prank(alice);
        vm.expectRevert(PayHub.NothingToRefund.selector);
        hub.refundShare(id);
    }

    function testSplitSettleAfterDeadlineWhenFunded() public {
        uint256 id = _makeSplit();
        vm.prank(alice);
        hub.payShare(id);
        vm.prank(bob);
        hub.payShare(id);
        vm.prank(carol);
        hub.payShare(id);
        vm.warp(block.timestamp + 1 days + 1);
        hub.settleSplit(id);
        assertTrue(hub.getSplit(id).settled);
    }

    function testSplitEnumeration() public {
        _makeSplit();
        _makeSplit();
        uint256[] memory ids = hub.participantSplits(alice, 0, 10);
        assertEq(ids.length, 2);
        uint256[] memory page = hub.participantSplits(alice, 1, 1);
        assertEq(page.length, 1);
        assertEq(page[0], 1);
        assertEq(hub.participantSplits(alice, 5, 10).length, 0);
        address[] memory parts = hub.getSplitParticipants(0);
        assertEq(parts.length, 3);
        (uint256 share, bool paid, bool refunded) = hub.getShare(0, bob);
        assertEq(share, 20 * ONE);
        assertFalse(paid);
        assertFalse(refunded);
    }

    // ------------------------------------------------------------ reentrancy

    function testReentrancyBlocked() public {
        HostileToken evil = new HostileToken();
        PayHub evilHub = new PayHub(address(evil));
        evil.mint(payer, 100 * ONE);
        vm.prank(payer);
        evil.approve(address(evilHub), type(uint256).max);
        vm.prank(merchant);
        uint256 linkId = evilHub.createLink(10 * ONE, "attack", 0, 0);
        evil.arm(address(evilHub), linkId, 10 * ONE);

        uint256 payerBefore = evil.balanceOf(payer);
        uint256 merchantBefore = evil.balanceOf(merchant);
        vm.prank(payer);
        evilHub.payLink(linkId, 10 * ONE);

        // Exactly one payment happened despite the re-entry attempt.
        assertEq(evil.balanceOf(payer), payerBefore - 10 * ONE);
        assertEq(evil.balanceOf(merchant), merchantBefore + 10 * ONE);
        assertEq(evilHub.getLink(linkId).uses, 1);
    }

    // ------------------------------------------------------------------ fuzz

    function testFuzz_SplitFlow(uint256 a, uint256 b, uint256 c) public {
        a = bound(a, 1, 1_000 * ONE);
        b = bound(b, 1, 1_000 * ONE);
        c = bound(c, 1, 1_000 * ONE);
        address[] memory parts = new address[](3);
        parts[0] = alice;
        parts[1] = bob;
        parts[2] = carol;
        uint256[] memory amounts = new uint256[](3);
        amounts[0] = a;
        amounts[1] = b;
        amounts[2] = c;
        vm.prank(merchant);
        uint256 id = hub.createSplit(payer, parts, amounts, "fuzz", uint64(block.timestamp + 1 days));
        vm.prank(alice);
        hub.payShare(id);
        vm.prank(bob);
        hub.payShare(id);
        vm.prank(carol);
        hub.payShare(id);
        uint256 payeeBefore = token.balanceOf(payer);
        hub.settleSplit(id);
        assertEq(token.balanceOf(payer), payeeBefore + a + b + c);
        assertEq(token.balanceOf(address(hub)), 0);
    }
}
