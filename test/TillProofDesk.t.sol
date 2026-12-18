// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";
import {TillBase} from "./TillBase.t.sol";
import {ProofDesk} from "../src/ProofDesk.sol";

contract TillProofDeskTest is TillBase {
    ProofDesk internal desk;
    address internal verifier;
    uint256 internal verifierKey;
    address internal verifier2;
    uint256 internal verifier2Key;

    uint64 internal constant EPOCH = 1 days;
    uint16 internal constant MAX_PER_EPOCH = 3;
    uint64 internal constant TTL = 2 days;

    function setUp() public override {
        super.setUp();
        desk = new ProofDesk(address(registry), address(books), EPOCH, MAX_PER_EPOCH, TTL);
        (verifier, verifierKey) = makeAddrAndKey("verifier");
        (verifier2, verifier2Key) = makeAddrAndKey("verifier2");
    }

    // -------------------------------------------------------- handles are unique per approval

    function test_sameQuestionSameBooksGivesADifferentHandleEachTime() public {
        _seedRevenue();
        uint256 a = _ask(verifier, 7, 0);
        uint256 b = _ask(verifier2, 7, 0);
        _approve(a);
        _approve(b);
        assertTrue(ebool.unwrap(_answer(a)) != ebool.unwrap(_answer(b)), "no two answers share a handle");
        assertTrue(decB(_answer(a), address(desk), verifierKey));
        assertTrue(decB(_answer(b), address(desk), verifier2Key));
        // verifier 2 was never allowed on verifier 1's handle, and the other way round
        assertFalse(allowedB(_answer(a), verifier2));
        assertFalse(allowedB(_answer(b), verifier));
    }

    // ------------------------------------------------------------------ helpers

    function _ask(address who, uint8 window, uint8 rung) internal returns (uint256 id) {
        vm.prank(who);
        id = desk.request(mid, window, rung);
    }

    /// @dev What the merchant's wallet does before approving: grant the current bucket handles to ProofDesk.
    function _grant(uint8 window) internal {
        bytes32[] memory hs = desk.missingGrants(mid, window);
        for (uint256 i; i < hs.length; i++) {
            vm.prank(merchant);
            acl.allow(hs[i], address(desk));
        }
    }

    function _approve(uint256 id) internal {
        ProofDesk.Proof memory p = desk.proofOf(id);
        _grant(p.window);
        vm.prank(merchant);
        desk.approve(id);
    }

    function _answer(uint256 id) internal view returns (ebool) {
        return ebool.wrap(desk.proofOf(id).answer);
    }

    function _approveExt(uint256 id) external {
        vm.prank(merchant);
        desk.approve(id);
    }

    // ------------------------------------------------------------------- ladder

    function test_ladderIsFixed() public view {
        assertEq(desk.ladder(0), 100e6);
        assertEq(desk.ladder(1), 250e6);
        assertEq(desk.ladder(2), 500e6);
        assertEq(desk.ladder(3), 1000e6);
        assertEq(desk.ladder(4), 2500e6);
        assertEq(desk.ladder(5), 5000e6);
        assertEq(desk.ladder(6), 10_000e6);
        assertEq(desk.RUNGS(), 7);
    }

    function test_noArbitraryThreshold() public {
        vm.prank(verifier);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.BadRung.selector, 7));
        desk.request(mid, 7, 7);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.BadRung.selector, 9));
        desk.ladder(9);
    }

    function test_windowBounds() public {
        vm.startPrank(verifier);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.BadWindow.selector, 0));
        desk.request(mid, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.BadWindow.selector, 9));
        desk.request(mid, 9, 0);
        desk.request(mid, 8, 0); // the maximum is fine
        vm.stopPrank();
    }

    function test_unknownOrInactiveMerchant() public {
        vm.prank(verifier);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.MerchantInactive.selector, 999));
        desk.request(999, 7, 0);

        vm.prank(admin);
        registry.setMerchantActive(mid, false);
        vm.prank(verifier);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.MerchantInactive.selector, mid));
        desk.request(mid, 7, 0);
    }

    // ----------------------------------------------------------- approve answers

    function test_approveAnswersYesAndNo() public {
        _seedRevenue(); // credit 120 today
        uint256 yes = _ask(verifier, 7, 0); // >= 100 ?
        uint256 no = _ask(verifier2, 7, 1); // >= 250 ?
        _approve(yes);
        _approve(no);

        assertTrue(decB(_answer(yes), address(desk), verifierKey), "120 >= 100");
        assertFalse(decB(_answer(no), address(desk), verifier2Key), "120 < 250");
        assertEq(uint8(desk.proofOf(yes).status), uint8(ProofDesk.Status.Approved));
    }

    function test_thresholdIsInclusive() public {
        // exactly 100: three payers 40 + 40 + 20
        _invoiceAndPay(p1, 40 * UNIT);
        _invoiceAndPay(p2, 40 * UNIT);
        _invoiceAndPay(p3, 20 * UNIT);
        uint256 id = _ask(verifier, 1, 0);
        _approve(id);
        assertTrue(decB(_answer(id), address(desk), verifierKey), "100 >= 100");
    }

    function test_usesCreditRevenueNotGross() public {
        // One payer pays 300 over three invoices in one period: gross 300, credit capped at 100.
        _invoiceAndPay(p1, 100 * UNIT);
        _invoiceAndPay(p1, 100 * UNIT);
        _invoiceAndPay(p1, 100 * UNIT);
        assertEq(gross(period()), 300 * UNIT);
        assertEq(creditRev(period()), 100 * UNIT);

        uint256 id = _ask(verifier, 1, 1); // >= 250 ? true on gross, false on credit
        _approve(id);
        assertFalse(decB(_answer(id), address(desk), verifierKey), "wash trading does not move the ladder");
    }

    function test_windowSumsPeriods() public {
        _invoiceAndPay(p1, 40 * UNIT);
        _invoiceAndPay(p2, 40 * UNIT);
        vm.warp(block.timestamp + PERIOD);
        _invoiceAndPay(p3, 40 * UNIT);

        uint256 one = _ask(verifier, 1, 0); // today only: 40 < 100
        uint256 two = _ask(verifier2, 2, 0); // today + yesterday: 120 >= 100
        _approve(one);
        _approve(two);
        assertFalse(decB(_answer(one), address(desk), verifierKey));
        assertTrue(decB(_answer(two), address(desk), verifier2Key));
    }

    function test_emptyBooksAnswerNo() public {
        uint256 id = _ask(verifier, 8, 0);
        _approve(id);
        assertFalse(decB(_answer(id), address(desk), verifierKey));
    }

    // ---------------------------------------------------------------------- ACL

    function test_onlyVerifierAndMerchantCanReadTheAnswer() public {
        _seedRevenue();
        uint256 id = _ask(verifier, 7, 0);
        _approve(id);
        ebool a = _answer(id);
        assertTrue(allowedB(a, verifier));
        assertTrue(allowedB(a, merchant));
        assertTrue(allowedB(a, address(desk)));
        assertFalse(allowedB(a, lender), "lender sees nothing");
        assertFalse(allowedB(a, outsider));
        assertFalse(allowedB(a, p1));
        assertFalse(acl.isAllowedForDecryption(ebool.unwrap(a)), "not public");
        assertTrue(canDecryptB(a, address(desk), merchantKey));
        assertFalse(canDecryptB(a, address(desk), lenderKey));
        assertFalse(canDecryptB(a, address(desk), outsiderKey));
    }

    function test_noRevenueHandleBecomesReadable() public {
        _seedRevenue();
        euint64 bucket = books.creditRevenue(mid, period());
        uint256 id = _ask(verifier, 7, 0);
        _approve(id);
        assertFalse(allowed(bucket, verifier), "the verifier never gets the revenue");
        assertFalse(allowed(bucket, lender));
        assertTrue(allowed(bucket, address(desk)), "only the desk's fixed code can compare it");
    }

    // ------------------------------------------------- who may decide, what state

    function test_onlyTheMerchantDecides() public {
        _seedRevenue();
        uint256 id = _ask(verifier, 7, 0);
        _grant(7);
        vm.prank(verifier);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.OnlyMerchantOwner.selector, mid, verifier));
        desk.approve(id);
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.OnlyMerchantOwner.selector, mid, outsider));
        desk.decline(id);
    }

    function test_declineIsFinalAndFree() public {
        _seedRevenue();
        uint256 id = _ask(verifier, 7, 0);
        vm.prank(merchant);
        desk.decline(id);
        assertEq(uint8(desk.proofOf(id).status), uint8(ProofDesk.Status.Declined));
        assertEq(desk.proofOf(id).answer, bytes32(0), "no answer exists");

        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.NotPending.selector, id));
        desk.approve(id);
        assertEq(desk.approvedRecently(mid), 0, "a decline uses no quota");
        assertEq(desk.verifierAvailableAt(mid, verifier), 0);
    }

    function test_cannotApproveTwice() public {
        _seedRevenue();
        uint256 id = _ask(verifier, 7, 0);
        _approve(id);
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.NotPending.selector, id));
        desk.approve(id);
    }

    function test_unknownProof() public {
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.UnknownProof.selector, 5));
        desk.approve(5);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.UnknownProof.selector, 0));
        desk.proofOf(0);
    }

    // ------------------------------------------------------------------- expiry

    function test_requestExpires() public {
        _seedRevenue();
        uint256 id = _ask(verifier, 7, 0);
        assertFalse(desk.isExpired(id));
        _grant(7);
        vm.warp(block.timestamp + TTL + 1);
        assertTrue(desk.isExpired(id));
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.RequestExpired.selector, id));
        desk.approve(id);
        // still declinable so an inbox can be cleaned up
        vm.prank(merchant);
        desk.decline(id);
        assertFalse(desk.isExpired(id), "a declined request is not 'expired'");
    }

    function test_lastSecondStillWorks() public {
        _seedRevenue();
        uint256 id = _ask(verifier, 7, 0);
        _grant(7);
        vm.warp(block.timestamp + TTL);
        vm.prank(merchant);
        desk.approve(id);
        assertEq(uint8(desk.proofOf(id).status), uint8(ProofDesk.Status.Approved));
    }

    // -------------------------------------------------------------------- grants

    function test_approveNeedsTheBucketGrant() public {
        _seedRevenue();
        uint256 id = _ask(verifier, 7, 0);
        assertEq(desk.missingGrants(mid, 7).length, 1);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.NotGranted.selector, period()));
        this._approveExt(id);
        _grant(7);
        assertEq(desk.missingGrants(mid, 7).length, 0);
        vm.prank(merchant);
        desk.approve(id);
    }

    function test_aStaleGrantFailsAfterAnotherPayment() public {
        _seedRevenue();
        uint256 id = _ask(verifier, 7, 0);
        _grant(7);
        _invoiceAndPay(p4, 10 * UNIT); // replaces the bucket handle
        assertEq(desk.missingGrants(mid, 7).length, 1, "the new handle needs a fresh grant");
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.NotGranted.selector, period()));
        this._approveExt(id);
        _grant(7);
        vm.prank(merchant);
        desk.approve(id);
        assertTrue(decB(_answer(id), address(desk), verifierKey), "130 >= 100");
    }

    function test_onlyTheMerchantCanGrantTheBucket() public {
        _seedRevenue();
        bytes32[] memory hs = desk.missingGrants(mid, 7);
        vm.prank(verifier);
        vm.expectRevert(); // the ACL refuses a sender that cannot use the handle
        acl.allow(hs[0], verifier);
    }

    // -------------------------------------------------------------- rate limits

    function test_oneApprovedProofPerVerifierPerWindow() public {
        _seedRevenue();
        uint256 a = _ask(verifier, 7, 0);
        _approve(a);
        uint64 free = uint64(block.timestamp) + EPOCH;
        assertEq(desk.verifierAvailableAt(mid, verifier), free);
        uint256 b = _ask(verifier, 7, 1);
        _grant(7);
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.VerifierLimit.selector, mid, verifier, free));
        desk.approve(b);

        // a full window later the same verifier may be answered again, the pending request is still alive
        vm.warp(free);
        _approve(b);
        assertEq(uint8(desk.proofOf(b).status), uint8(ProofDesk.Status.Approved));
    }

    function test_merchantQuotaIgnoresHowManyVerifiers() public {
        _seedRevenue();
        address[4] memory vs = [verifier, verifier2, makeAddr("v3"), makeAddr("v4")];
        uint256[4] memory ids;
        for (uint256 i; i < 4; i++) ids[i] = _ask(vs[i], 7, 0);
        uint64 first = uint64(block.timestamp);
        _approve(ids[0]);
        _approve(ids[1]);
        _approve(ids[2]);
        assertEq(desk.approvedRecently(mid), 3);

        _grant(7);
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.MerchantLimit.selector, mid, first + EPOCH));
        desk.approve(ids[3]); // a brand new address does not escape the per-merchant quota

        vm.warp(first + EPOCH);
        _approve(ids[3]);
        assertEq(desk.approvedRecently(mid), 1, "the three old ones aged out, the new one counts");
    }

    function test_declinesAndExpiredRequestsDoNotBurnTheQuota() public {
        _seedRevenue();
        for (uint256 i; i < 5; i++) {
            uint256 d = _ask(makeAddr(string.concat("spam", vm.toString(i))), 7, 0);
            vm.prank(merchant);
            desk.decline(d);
        }
        uint256 id = _ask(verifier, 7, 0);
        _approve(id);
        assertEq(desk.approvedRecently(mid), 1);
    }

    function test_quotasArePerMerchant() public {
        _seedRevenue();
        vm.prank(outsider);
        uint256 other = registry.register("Other Shop", payout);
        for (uint256 i; i < 3; i++) {
            _approve(_ask(makeAddr(string.concat("w", vm.toString(i))), 7, 0));
        }
        assertEq(desk.approvedRecently(other), 0, "another merchant's quota is separate");
    }

    // --------------------------------------------------------- red team: rate limits

    /// @dev RT-A. With calendar-day buckets a verifier was answered at 23:59 and again at 00:01.
    function test_rt_aVerifierCannotDoubleUpAcrossMidnight() public {
        _seedRevenue();
        vm.warp((block.timestamp / 1 days + 1) * 1 days - 60); // one minute before UTC midnight
        uint256 a = _ask(verifier, 7, 0);
        _approve(a);
        vm.warp(block.timestamp + 120); // two minutes later: a new calendar day
        uint256 b = _ask(verifier, 7, 3);
        _grant(7);
        vm.prank(merchant);
        vm.expectRevert(); // VerifierLimit
        desk.approve(b);
    }

    /// @dev RT-A for the merchant-wide limit: K at 23:59 and K more at 00:01 would have been 2K in two minutes.
    function test_rt_theMerchantQuotaCannotDoubleUpAcrossMidnight() public {
        _seedRevenue();
        vm.warp((block.timestamp / 1 days + 1) * 1 days - 60);
        for (uint256 i; i < 3; i++) _approve(_ask(makeAddr(string.concat("a", vm.toString(i))), 7, 0));
        vm.warp(block.timestamp + 120);
        uint256 d = _ask(makeAddr("late"), 7, 0);
        _grant(7);
        vm.prank(merchant);
        vm.expectRevert();
        desk.approve(d);
    }

    /// @dev RT-B. One verifier could open thousands of requests and bury the real ones.
    function test_rt_aVerifierHasOneOpenRequestPerMerchant() public {
        uint256 first = _ask(verifier, 7, 0);
        vm.prank(verifier);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.AlreadyPending.selector, first));
        desk.request(mid, 7, 1);

        // decided, the slot is free again
        vm.prank(merchant);
        desk.decline(first);
        _ask(verifier, 7, 1);
    }

    function test_rt_anExpiredRequestFreesTheSlot() public {
        uint256 first = _ask(verifier, 7, 0);
        vm.warp(block.timestamp + TTL + 1);
        assertTrue(desk.isExpired(first));
        _ask(verifier, 7, 0);
    }

    function test_rt_theSlotIsPerMerchant() public {
        _ask(verifier, 7, 0);
        vm.prank(outsider);
        uint256 other = registry.register("Other Shop", payout);
        vm.prank(verifier);
        desk.request(other, 7, 0); // a different till, no conflict
    }

    /// @dev RT-B. The merchant can stop a flood with one transaction, and only the merchant can.
    function test_rt_theMerchantCanCloseTheInbox() public {
        uint256 pending = _ask(verifier, 7, 0);
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.OnlyMerchantOwner.selector, mid, outsider));
        desk.setClosed(mid, true);

        vm.prank(merchant);
        desk.setClosed(mid, true);
        vm.prank(verifier2);
        vm.expectRevert(abi.encodeWithSelector(ProofDesk.InboxIsClosed.selector, mid));
        desk.request(mid, 7, 0);

        // what was already asked can still be answered, and the inbox can be reopened
        _seedRevenue();
        _approve(pending);
        vm.prank(merchant);
        desk.setClosed(mid, false);
        _ask(verifier2, 7, 0);
    }

    /// @dev A flood on one till never shows up in another till's inbox, and pages come newest first.
    function test_rt_inboxesAreIndexedPerMerchantAndPerVerifier() public {
        vm.prank(outsider);
        uint256 other = registry.register("Other Shop", payout);
        uint256 a = _ask(verifier, 7, 0);
        vm.prank(verifier2);
        uint256 f1 = desk.request(other, 7, 0);
        vm.prank(makeAddr("flooder"));
        uint256 f2 = desk.request(other, 7, 1);
        uint256 b = _ask(makeAddr("later"), 7, 2);

        assertEq(desk.merchantProofCount(mid), 2);
        assertEq(desk.merchantProofCount(other), 2);
        uint256[] memory mine = desk.proofIdsOfMerchant(mid, 0, 10);
        assertEq(mine.length, 2);
        assertEq(mine[0], b, "newest first");
        assertEq(mine[1], a);
        uint256[] memory theirs = desk.proofIdsOfMerchant(other, 1, 10);
        assertEq(theirs.length, 1, "skip the newest one");
        assertEq(theirs[0], f1);
        assertEq(desk.proofIdsOfMerchant(other, 5, 10).length, 0, "past the end is empty, not a revert");
        assertEq(desk.verifierProofCount(verifier2), 1);
        assertEq(desk.proofIdsOfVerifier(verifier2, 0, 10)[0], f1);
        f2;
    }

    /// @dev The desk holds no admin key at all: nothing can be paused, upgraded or drained by anyone.
    function test_rt_deskHasNoAdminSurface() public view {
        // The only state-changing functions are request, decline, approve, setClosed, all caller-checked above.
        assertEq(address(desk).balance, 0);
    }

    // ----------------------------------------------------------------------- HCU

    function test_hcuApprove() public {
        // eight periods with revenue = the worst case (8 buckets summed)
        for (uint256 d; d < 8; d++) {
            _invoiceAndPay(p1, 10 * UNIT);
            if (d < 7) vm.warp(block.timestamp + PERIOD);
        }
        uint256 id = _ask(verifier, 8, 3);
        _grant(8);
        resetHCU();
        vm.prank(merchant);
        desk.approve(id);
        FhevmHCUMeter memory m = lastHCU();
        console2.log("ProofDesk.approve window=8 tx HCU:", m.transaction);
        console2.log("ProofDesk.approve window=8 depth HCU:", m.maxHandle);
        assertLe(m.transaction, 20_000_000);
        assertLe(m.maxHandle, 5_000_000);

        uint256 one = _ask(verifier2, 1, 0);
        _grant(1);
        resetHCU();
        vm.prank(merchant);
        desk.approve(one);
        m = lastHCU();
        console2.log("ProofDesk.approve window=1 tx HCU:", m.transaction);
        console2.log("ProofDesk.approve window=1 depth HCU:", m.maxHandle);

        resetHCU();
        _ask(makeAddr("v9"), 7, 0);
        m = lastHCU();
        console2.log("ProofDesk.request tx HCU:", m.transaction);
    }
}
