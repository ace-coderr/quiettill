// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {Plaintexts} from "@fhevm/forge/LibPlaintexts.sol";
import {TillBase} from "./TillBase.t.sol";
import {TillCredit} from "./../src/TillCredit.sol";

contract TillCreditTest is TillBase {
    // ------------------------------------------------------------------- lender

    function test_lenderDepositIsAcceptedAndReadableByTheLender() public {
        _lenderDeposit(500 * UNIT);
        euint64 total = credit.depositedTotal();
        assertEq(dec(total, address(credit), lenderKey), 500 * UNIT);
        assertTrue(allowed(total, lender));
        assertFalse(allowed(total, merchant));
        assertFalse(allowed(total, outsider));
    }

    function test_depositsAccumulate() public {
        _lenderDeposit(100 * UNIT);
        _lenderDeposit(50 * UNIT);
        assertEq(dec(credit.depositedTotal(), address(credit), lenderKey), 150 * UNIT);
    }

    function test_nobodyButTheLenderCanDeposit() public {
        token.mint(outsider, 10 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(10 * UNIT, address(token), outsider);
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyLender.selector, outsider));
        token.confidentialTransferAndCall(address(credit), ext, proof, "");
        assertEq(balanceOf(outsider, outsiderKey), 10 * UNIT, "nothing moved");
    }

    function test_depositHookOnlyAcceptsTheToken() public {
        vm.prank(lender);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyToken.selector, lender));
        credit.onConfidentialTransferReceived(lender, lender, euint64.wrap(bytes32(0)), "");
    }

    function test_termsAreOnlyPostedByTheLenderAndStayPublic() public {
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyLender.selector, outsider));
        credit.postTerms(_terms());

        _postTerms(_terms());
        TillCredit.Terms memory t = credit.termsOf();
        assertTrue(t.posted);
        assertEq(t.rateBps, 5000);
        assertEq(t.factorBps, 11_000);
        assertEq(t.holdbackBps, 2000);
        assertEq(t.cap, 200e6);
        assertEq(t.windowPeriods, 7);
        assertEq(t.minDistinctPayers, 3);
        assertEq(t.checkpointLength, 1 days);
        assertEq(t.minRepayment, 5e6);
        assertEq(t.termCheckpoints, 4);
    }

    function test_badTermsAreRejected() public {
        TillCredit.Terms memory t;

        t = _terms();
        t.rateBps = 0;
        _expectBadTerms(t);
        t = _terms();
        t.rateBps = 10_001;
        _expectBadTerms(t);
        t = _terms();
        t.factorBps = 9_999;
        _expectBadTerms(t);
        t = _terms();
        t.factorBps = 20_001;
        _expectBadTerms(t);
        t = _terms();
        t.holdbackBps = 0;
        _expectBadTerms(t);
        t = _terms();
        t.holdbackBps = 10_001;
        _expectBadTerms(t);
        t = _terms();
        t.cap = 0;
        _expectBadTerms(t);
        t = _terms();
        t.windowPeriods = 0;
        _expectBadTerms(t);
        t = _terms();
        t.windowPeriods = 9;
        _expectBadTerms(t);
        t = _terms();
        t.minDistinctPayers = 0;
        _expectBadTerms(t);
        t = _terms();
        t.checkpointLength = 0;
        _expectBadTerms(t);
        t = _terms();
        t.termCheckpoints = 0;
        _expectBadTerms(t);
        t = _terms();
        t.minRepayment = 0;
        _expectBadTerms(t);
        t = _terms();
        t.cap = type(uint64).max;
        t.factorBps = 20_000;
        _expectBadTerms(t); // cap * factor would overflow 64 bits
    }

    function test_capExactlyAtTheOverflowBoundIsAccepted() public {
        TillCredit.Terms memory t = _terms();
        t.cap = type(uint64).max / t.factorBps; // cap * factorBps is the largest product that still fits
        _postTerms(t);
        assertEq(credit.termsOf().cap, t.cap);
    }

    function test_capOneAboveTheOverflowBoundIsRejected() public {
        TillCredit.Terms memory t = _terms();
        t.cap = type(uint64).max / t.factorBps + 1;
        _expectBadTerms(t);
    }

    function testFuzz_capBound(uint16 factorBps) public {
        factorBps = uint16(bound(factorBps, 10_000, 20_000));
        TillCredit.Terms memory t = _terms();
        t.factorBps = factorBps;
        t.cap = type(uint64).max / factorBps;
        _postTerms(t);
        t.cap += 1;
        _expectBadTerms(t);
    }

    /// @dev Credit holds less of the token than its own bookkeeping says, so the transfer of an approved draw moves
    ///      nothing. No debt may be recorded for money that never left.
    function test_debtStaysZeroWhenTheTransferMovesNothing() public {
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _seedRevenue();

        (externalEuint64 ext, bytes memory proof) = encryptUint64(1000 * UNIT, address(token), address(credit));
        vm.prank(address(credit));
        token.confidentialTransfer(outsider, ext, proof);
        assertEq(balanceOf(outsider, outsiderKey), 1000 * UNIT, "drained for the test");

        _draw(50 * UNIT); // inside the limit and inside the recorded free liquidity, so it is approved
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), 0, "nothing moved");
        assertEq(balanceOf(payout, payoutKey), 120 * UNIT, "payout has its sales and no advance");
        assertEq(debt(), 0, "no debt");
    }

    function _expectBadTerms(TillCredit.Terms memory t) internal {
        vm.prank(lender);
        vm.expectRevert(TillCredit.BadTerms.selector);
        credit.postTerms(t);
    }

    // ------------------------------------------------------------------- gating

    function test_drawNeedsPostedTerms() public {
        (externalEuint64 ext, bytes memory proof) = encryptUint64(1, address(credit), merchant);
        vm.prank(merchant);
        vm.expectRevert(TillCredit.TermsNotPosted.selector);
        credit.requestDraw(mid, ext, proof);
    }

    function test_onlyTheMerchantOwnerCanDraw() public {
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        (externalEuint64 ext, bytes memory proof) = encryptUint64(10 * UNIT, address(credit), outsider);
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyMerchantOwner.selector, mid, outsider));
        credit.requestDraw(mid, ext, proof);

        (ext, proof) = encryptUint64(10 * UNIT, address(credit), payout);
        vm.prank(payout);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyMerchantOwner.selector, mid, payout));
        credit.requestDraw(mid, ext, proof);
    }

    function test_distinctPayerGate() public {
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _invoiceAndPay(p1, 40 * UNIT);
        _invoiceAndPay(p1, 40 * UNIT);
        _invoiceAndPay(p2, 40 * UNIT);

        (externalEuint64 ext, bytes memory proof) = encryptUint64(10 * UNIT, address(credit), merchant);
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.NotEnoughDistinctPayers.selector, 2, 3));
        credit.requestDraw(mid, ext, proof);

        _invoiceAndPay(p3, 40 * UNIT);
        _draw(10 * UNIT); // the third payer opens the gate
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.OnSchedule));
    }

    function test_distinctPayersMustBeInsideTheWindow() public {
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        vm.warp(block.timestamp + 8 * PERIOD); // window is 7 periods
        (externalEuint64 ext, bytes memory proof) = encryptUint64(10 * UNIT, address(credit), merchant);
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.NotEnoughDistinctPayers.selector, 0, 3));
        credit.requestDraw(mid, ext, proof);
    }

    function test_oneActiveAdvanceAtATime() public {
        _openAdvance(30 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(5 * UNIT, address(credit), merchant);
        vm.prank(merchant);
        vm.expectRevert(
            abi.encodeWithSelector(TillCredit.AdvanceNotAllowed.selector, mid, TillCredit.Status.OnSchedule)
        );
        credit.requestDraw(mid, ext, proof);
    }

    function test_suspendedMerchantCannotDraw() public {
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        vm.prank(admin);
        registry.setMerchantActive(mid, false);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(5 * UNIT, address(credit), merchant);
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.MerchantInactive.selector, mid));
        credit.requestDraw(mid, ext, proof);
    }

    function test_pausedCreditRefusesDrawsAndCheckpoints() public {
        _openAdvance(30 * UNIT);
        vm.prank(admin);
        credit.pause();

        vm.warp(block.timestamp + 1 days);
        vm.expectRevert();
        credit.checkpoint(mid);

        vm.prank(admin);
        credit.unpause();
        credit.checkpoint(mid);
    }

    // ---------------------------------------------------------------- limit math

    function test_limitIsRateTimesTrailingCreditRevenue() public {
        _openAdvance(50 * UNIT);
        // credit revenue 120, rate 50% => limit 60
        assertEq(dec(credit.limitOf(mid), address(credit), merchantKey), 60 * UNIT);
    }

    function test_drawInsideTheLimitIsPaidAndCreatesDebt() public {
        uint64 before_ = balanceOf(payout, payoutKey);
        _openAdvance(50 * UNIT);
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), 50 * UNIT);
        assertEq(debt(), 55 * UNIT, "110% of 50");
        assertEq(balanceOf(payout, payoutKey), before_ + 120 * UNIT + 50 * UNIT, "revenue plus the advance");
    }

    function test_drawEqualToTheLimitIsApproved() public {
        _openAdvance(60 * UNIT);
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), 60 * UNIT);
        assertEq(debt(), 66 * UNIT);
    }

    function test_drawAboveTheLimitGivesZero() public {
        _openAdvance(60 * UNIT + 1);
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), 0, "approved");
        assertEq(debt(), 0, "no debt for nothing");
        assertEq(balanceOf(payout, payoutKey), 120 * UNIT, "only the revenue");
        assertEq(dec(credit.limitOf(mid), address(credit), merchantKey), 60 * UNIT, "limit is still shown");
    }

    function test_limitIsCappedByTheTermsCap() public {
        TillCredit.Terms memory t = _terms();
        t.cap = 30 * UNIT;
        _lenderDeposit(1000 * UNIT);
        _postTerms(t);
        _seedRevenue();
        _draw(40 * UNIT);
        assertEq(dec(credit.limitOf(mid), address(credit), merchantKey), 30 * UNIT);
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), 0);
    }

    function test_limitUsesCreditRevenueNotGross() public {
        // Three payers pay 300 each, but each only counts 100 toward credit: credit 300, gross 900.
        _lenderDeposit(1000 * UNIT);
        TillCredit.Terms memory t = _terms();
        t.cap = 1000 * UNIT;
        _postTerms(t);
        _invoiceAndPay(p1, 300 * UNIT);
        _invoiceAndPay(p2, 300 * UNIT);
        _invoiceAndPay(p3, 300 * UNIT);
        _draw(10 * UNIT);
        assertEq(dec(credit.limitOf(mid), address(credit), merchantKey), 150 * UNIT, "50% of 300, not of 900");
    }

    function test_limitSumsTheWholeWindow() public {
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _invoiceAndPay(p1, 40 * UNIT);
        vm.warp(block.timestamp + PERIOD);
        _invoiceAndPay(p2, 40 * UNIT);
        vm.warp(block.timestamp + PERIOD);
        _invoiceAndPay(p3, 40 * UNIT);
        _draw(10 * UNIT);
        assertEq(dec(credit.limitOf(mid), address(credit), merchantKey), 60 * UNIT);
    }

    function test_revenueOutsideTheWindowIsIgnored() public {
        _lenderDeposit(1000 * UNIT);
        TillCredit.Terms memory t = _terms();
        t.windowPeriods = 2;
        t.minDistinctPayers = 1;
        _postTerms(t);
        _invoiceAndPay(p1, 80 * UNIT); // too old by the time of the draw
        vm.warp(block.timestamp + 2 * PERIOD);
        _invoiceAndPay(p2, 40 * UNIT);
        _draw(10 * UNIT);
        assertEq(dec(credit.limitOf(mid), address(credit), merchantKey), 20 * UNIT, "50% of the 40 in the window");
    }

    function test_lenderShortOfLiquidityLeavesNoDebt() public {
        _lenderDeposit(10 * UNIT); // not enough for a 50 draw
        _postTerms(_terms());
        _seedRevenue();
        uint64 before_ = balanceOf(payout, payoutKey);
        _draw(50 * UNIT);
        assertEq(balanceOf(payout, payoutKey), before_, "nothing was sent");
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), 0, "records what really moved");
        assertEq(debt(), 0, "no debt for money not received");
    }

    // ----------------------------------------------------------- holdback / repay

    function test_paymentWithAnActiveAdvanceSplitsIntoNetAndHoldback() public {
        _openAdvance(50 * UNIT); // debt 55
        uint64 payoutBefore = balanceOf(payout, payoutKey);
        _invoiceAndPay(p4, 40 * UNIT);

        // holdback = 20% of 40 = 8
        assertEq(balanceOf(payout, payoutKey), payoutBefore + 32 * UNIT, "net 32");
        assertEq(debt(), 47 * UNIT, "55 - 8");
        assertEq(dec(credit.repaidOf(mid), address(credit), merchantKey), 8 * UNIT);
        assertEq(dec(escrow.escrowOf(mid, escrow.epoch()), address(escrow), merchantKey), 8 * UNIT);
    }

    function test_holdbackIsCappedAtTheRemainingDebt() public {
        _openAdvance(10 * UNIT); // debt 11
        uint64 payoutBefore = balanceOf(payout, payoutKey);

        _invoiceAndPay(p4, 40 * UNIT); // holdback 8, debt 3
        assertEq(debt(), 3 * UNIT);

        _invoiceAndPay(p4, 40 * UNIT); // holdback min(8, 3) = 3, debt 0
        assertEq(debt(), 0, "exactly zero");
        assertEq(dec(escrow.escrowOf(mid, escrow.epoch()), address(escrow), merchantKey), 11 * UNIT, "8 + 3 held back");
        assertEq(balanceOf(payout, payoutKey), payoutBefore + 32 * UNIT + 37 * UNIT, "net 32, then 40 - 3");

        _invoiceAndPay(p4, 40 * UNIT); // nothing owed, no holdback
        assertEq(debt(), 0);
        assertEq(balanceOf(payout, payoutKey), payoutBefore + 32 * UNIT + 37 * UNIT + 40 * UNIT);
        assertEq(dec(escrow.escrowOf(mid, escrow.epoch()), address(escrow), merchantKey), 11 * UNIT);
    }

    function test_underpaymentTakesNoHoldbackAndLeavesDebtAlone() public {
        _openAdvance(50 * UNIT);
        _fund(p4, 40 * UNIT);
        uint256 id = _invoice(p4, 40 * UNIT);
        _pay(p4, id, 20 * UNIT);
        assertEq(debt(), 55 * UNIT);
        assertEq(balanceOf(p4, k4), 40 * UNIT, "fully refunded");
        assertEq(dec(credit.repaidOf(mid), address(credit), merchantKey), 0);
    }

    function test_noHoldbackWithoutAnAdvance() public {
        _seedRevenue();
        assertEq(balanceOf(payout, payoutKey), 120 * UNIT, "everything goes to the merchant");
        assertEq(euint64.unwrap(escrow.escrowOf(mid, escrow.epoch())), bytes32(0), "escrow untouched");
    }

    function test_applyRepaymentOnlyFromTheRouter() public {
        _openAdvance(30 * UNIT);
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyRouter.selector, outsider));
        credit.applyRepayment(mid, euint64.wrap(bytes32(0)), ebool.wrap(bytes32(0)));
    }

    function test_holdbackOfOneHundredPercentRepaysFast() public {
        TillCredit.Terms memory t = _terms();
        t.holdbackBps = 10_000;
        _lenderDeposit(1000 * UNIT);
        _postTerms(t);
        _seedRevenue();
        _draw(10 * UNIT); // debt 11
        uint64 payoutBefore = balanceOf(payout, payoutKey);
        _invoiceAndPay(p4, 40 * UNIT); // holdback min(40, 11) = 11
        assertEq(debt(), 0);
        assertEq(balanceOf(payout, payoutKey), payoutBefore + 29 * UNIT);
    }

    // --------------------------------------------------------------- checkpoints

    function _finalize() internal returns (bool behind, bool repaid) {
        TillCredit.Advance memory a = credit.advanceOf(mid);
        (Plaintexts memory pt, bytes memory proof) = decryptPublicWithSignatures(a.pendingBehind, a.pendingRepaid);
        behind = pt.boolAt(0);
        repaid = pt.boolAt(1);
        credit.finalizeCheckpoint(mid, behind, repaid, proof);
    }

    function _status() internal view returns (TillCredit.Status) {
        return credit.advanceOf(mid).status;
    }

    function test_checkpointCannotRunBeforeItIsDue() public {
        _openAdvance(30 * UNIT);
        uint64 due = credit.advanceOf(mid).nextCheckpointAt;
        vm.expectRevert(abi.encodeWithSelector(TillCredit.CheckpointNotDue.selector, mid, due));
        credit.checkpoint(mid);
        vm.warp(due - 1);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.CheckpointNotDue.selector, mid, due));
        credit.checkpoint(mid);
    }

    function test_checkpointNeedsAnAdvance() public {
        vm.expectRevert(abi.encodeWithSelector(TillCredit.NoActiveAdvance.selector, mid));
        credit.checkpoint(mid);
    }

    function test_anyoneCanOpenAndFinalizeACheckpoint() public {
        _openAdvance(30 * UNIT);
        _invoiceAndPay(p4, 40 * UNIT); // repays 8, above the minimum of 5
        vm.warp(block.timestamp + 1 days);

        vm.prank(outsider);
        credit.checkpoint(mid);
        vm.prank(outsider);
        (bool behind, bool repaid) = _finalizeAs(outsider);
        assertFalse(behind);
        assertFalse(repaid);
        assertEq(uint8(_status()), uint8(TillCredit.Status.OnSchedule));
    }

    function _finalizeAs(address caller) internal returns (bool behind, bool repaid) {
        TillCredit.Advance memory a = credit.advanceOf(mid);
        (Plaintexts memory pt, bytes memory proof) = decryptPublicWithSignatures(a.pendingBehind, a.pendingRepaid);
        behind = pt.boolAt(0);
        repaid = pt.boolAt(1);
        vm.prank(caller);
        credit.finalizeCheckpoint(mid, behind, repaid, proof);
    }

    function test_onlyTheTwoFlagsBecomePubliclyDecryptable() public {
        _openAdvance(30 * UNIT);
        _invoiceAndPay(p4, 40 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);

        TillCredit.Advance memory a = credit.advanceOf(mid);
        assertTrue(acl.isAllowedForDecryption(a.pendingBehind), "behind flag is public");
        assertTrue(acl.isAllowedForDecryption(a.pendingRepaid), "repaid flag is public");
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(credit.debtOf(mid))), "debt stays private");
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(credit.repaidOf(mid))), "repaid amount stays private");
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(credit.approvedOf(mid))), "approved stays private");
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(credit.limitOf(mid))), "limit stays private");
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(books.grossRevenue(mid, period() - 1))), "revenue stays private");
    }

    function test_behindWhenRepaidLessThanTheMinimum() public {
        _openAdvance(30 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        (bool behind, bool repaid) = _finalize();
        assertTrue(behind);
        assertFalse(repaid);
        assertEq(uint8(_status()), uint8(TillCredit.Status.Behind));
    }

    function test_twoBehindInARowIsDefault() public {
        _openAdvance(30 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        _finalize();
        assertEq(uint8(_status()), uint8(TillCredit.Status.Behind));

        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        _finalize();
        assertEq(uint8(_status()), uint8(TillCredit.Status.Default));
    }

    function test_catchingUpResetsTheBehindStreak() public {
        _openAdvance(30 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        _finalize();
        assertEq(uint8(_status()), uint8(TillCredit.Status.Behind));

        _invoiceAndPay(p4, 40 * UNIT); // holdback 8 >= 5
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        _finalize();
        assertEq(uint8(_status()), uint8(TillCredit.Status.OnSchedule));
        assertEq(credit.advanceOf(mid).behindStreak, 0);

        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        _finalize();
        assertEq(uint8(_status()), uint8(TillCredit.Status.Behind), "streak restarted from one, not two");
    }

    function test_repaidFlagWhenDebtReachesZero() public {
        _openAdvance(10 * UNIT); // debt 11
        _invoiceAndPay(p4, 40 * UNIT);
        _invoiceAndPay(p4, 40 * UNIT);
        assertEq(debt(), 0);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        (, bool repaid) = _finalize();
        assertTrue(repaid);
        assertEq(uint8(_status()), uint8(TillCredit.Status.Repaid));
    }

    function test_defaultWhenDebtRemainsAtTheEndOfTheTerm() public {
        TillCredit.Terms memory t = _terms();
        t.termCheckpoints = 2;
        _lenderDeposit(1000 * UNIT);
        _postTerms(t);
        _seedRevenue();
        _draw(30 * UNIT);

        _invoiceAndPay(p4, 40 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        _finalize();
        assertEq(uint8(_status()), uint8(TillCredit.Status.OnSchedule));

        _invoiceAndPay(p4, 40 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        _finalize();
        assertEq(uint8(_status()), uint8(TillCredit.Status.Default), "on schedule but still owing at term end");
    }

    function test_checkpointReopensRepaymentProgress() public {
        _openAdvance(30 * UNIT);
        _invoiceAndPay(p4, 40 * UNIT);
        assertEq(dec(credit.repaidOf(mid), address(credit), merchantKey), 8 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        assertEq(dec(credit.repaidOf(mid), address(credit), merchantKey), 0, "progress restarts");
    }

    function test_checkpointsAreSpacedByTheCheckpointLength() public {
        _openAdvance(30 * UNIT);
        uint64 first = credit.advanceOf(mid).nextCheckpointAt;
        vm.warp(first);
        credit.checkpoint(mid);
        _finalize();
        assertEq(credit.advanceOf(mid).nextCheckpointAt, first + 1 days);
        vm.expectRevert();
        credit.checkpoint(mid);
    }

    function test_aLateCheckpointRestartsTheCadence() public {
        _openAdvance(30 * UNIT);
        vm.warp(block.timestamp + 10 days); // checkpoint is long overdue
        credit.checkpoint(mid);
        _finalize();
        uint64 next = credit.advanceOf(mid).nextCheckpointAt;
        assertEq(next, uint64(block.timestamp) + 1 days, "next one is a full length away");
        vm.expectRevert(abi.encodeWithSelector(TillCredit.CheckpointNotDue.selector, mid, next));
        credit.checkpoint(mid);
    }

    function test_cannotOpenASecondCheckpointWhileOneIsPending() public {
        _openAdvance(30 * UNIT);
        vm.warp(block.timestamp + 3 days);
        credit.checkpoint(mid);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.CheckpointPending.selector, mid));
        credit.checkpoint(mid);
    }

    function test_finalizeNeedsAPendingCheckpoint() public {
        _openAdvance(30 * UNIT);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.NoCheckpointPending.selector, mid));
        credit.finalizeCheckpoint(mid, true, false, "");
    }

    function test_finalizeCannotBeReplayed() public {
        _openAdvance(30 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        TillCredit.Advance memory a = credit.advanceOf(mid);
        (Plaintexts memory pt, bytes memory proof) = decryptPublicWithSignatures(a.pendingBehind, a.pendingRepaid);
        credit.finalizeCheckpoint(mid, pt.boolAt(0), pt.boolAt(1), proof);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.NoCheckpointPending.selector, mid));
        credit.finalizeCheckpoint(mid, pt.boolAt(0), pt.boolAt(1), proof);
    }

    function test_finalizeRejectsFlippedValues() public {
        _openAdvance(30 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        TillCredit.Advance memory a = credit.advanceOf(mid);
        (Plaintexts memory pt, bytes memory proof) = decryptPublicWithSignatures(a.pendingBehind, a.pendingRepaid);
        // The truth is behind=true, repaid=false. Claiming "repaid" must fail.
        assertTrue(pt.boolAt(0));
        vm.expectRevert();
        credit.finalizeCheckpoint(mid, false, true, proof);
        vm.expectRevert();
        credit.finalizeCheckpoint(mid, false, false, proof);
        // The pending checkpoint is still open for the honest values.
        credit.finalizeCheckpoint(mid, true, false, proof);
    }

    function test_finalizeRejectsAProofForOtherHandles() public {
        _openAdvance(30 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        // A proof for a different, publicly decryptable pair cannot be used for this checkpoint.
        TillCredit.Advance memory a = credit.advanceOf(mid);
        (Plaintexts memory pt, bytes memory good) = decryptPublicWithSignatures(a.pendingBehind, a.pendingRepaid);
        bytes memory bad = good;
        bad[bad.length - 1] = bytes1(uint8(bad[bad.length - 1]) ^ 0x01);
        vm.expectRevert();
        credit.finalizeCheckpoint(mid, pt.boolAt(0), pt.boolAt(1), bad);
    }

    function test_newDrawAfterRepaymentIsAllowedAndStartsClean() public {
        _openAdvance(10 * UNIT);
        _invoiceAndPay(p4, 40 * UNIT);
        _invoiceAndPay(p4, 40 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        _finalize();
        assertEq(uint8(_status()), uint8(TillCredit.Status.Repaid));

        _draw(20 * UNIT);
        assertEq(uint8(_status()), uint8(TillCredit.Status.OnSchedule));
        assertEq(debt(), 22 * UNIT);
        assertEq(credit.advanceOf(mid).checkpointIndex, 0);
        assertEq(credit.advanceOf(mid).behindStreak, 0);
    }

    function test_noNewDrawAfterDefault() public {
        _openAdvance(30 * UNIT);
        for (uint256 i = 0; i < 2; i++) {
            vm.warp(block.timestamp + 1 days);
            credit.checkpoint(mid);
            _finalize();
        }
        assertEq(uint8(_status()), uint8(TillCredit.Status.Default));
        (externalEuint64 ext, bytes memory proof) = encryptUint64(5 * UNIT, address(credit), merchant);
        vm.prank(merchant);
        vm.expectRevert(
            abi.encodeWithSelector(TillCredit.AdvanceNotAllowed.selector, mid, TillCredit.Status.Default)
        );
        credit.requestDraw(mid, ext, proof);
    }

    function test_defaultedAdvanceStopsTakingHoldbacks() public {
        _openAdvance(30 * UNIT);
        for (uint256 i = 0; i < 2; i++) {
            vm.warp(block.timestamp + 1 days);
            credit.checkpoint(mid);
            _finalize();
        }
        uint64 payoutBefore = balanceOf(payout, payoutKey);
        _invoiceAndPay(p4, 40 * UNIT);
        assertEq(balanceOf(payout, payoutKey), payoutBefore + 40 * UNIT, "no holdback after default");
    }

    function test_termsSnapshotProtectsAnOpenAdvance() public {
        _openAdvance(30 * UNIT);
        TillCredit.Terms memory t = _terms();
        t.holdbackBps = 10_000;
        t.minRepayment = 1000 * UNIT;
        _postTerms(t);
        _invoiceAndPay(p4, 40 * UNIT);
        assertEq(debt(), 33 * UNIT - 8 * UNIT, "still the original 20% holdback");
    }

    // ----------------------------------------------------------------------- ACL

    function test_creditAcl() public {
        _openAdvance(30 * UNIT);
        euint64 limit = credit.limitOf(mid);
        euint64 approved = credit.approvedOf(mid);
        euint64 d = credit.debtOf(mid);
        euint64 repaidAmt = credit.repaidOf(mid);

        // limit: merchant only
        assertTrue(allowed(limit, merchant));
        assertFalse(allowed(limit, lender), "lender never sees the limit");
        assertFalse(allowed(limit, p1));
        assertFalse(allowed(limit, outsider));

        // approved: merchant and lender
        assertTrue(allowed(approved, merchant));
        assertTrue(allowed(approved, lender));
        assertTrue(allowed(approved, payout), "the token grants the receiving address its own transfer amount");
        assertFalse(allowed(approved, p1));
        assertFalse(allowed(approved, outsider));

        // debt and repaid-this-checkpoint: merchant only
        assertTrue(allowed(d, merchant));
        assertFalse(allowed(d, lender), "lender never sees the debt");
        assertFalse(allowed(d, outsider));
        assertTrue(allowed(repaidAmt, merchant));
        assertFalse(allowed(repaidAmt, lender));
        assertFalse(allowed(repaidAmt, outsider));

        for (uint256 i = 0; i < 4; i++) {
            euint64 h = i == 0 ? limit : i == 1 ? approved : i == 2 ? d : repaidAmt;
            assertTrue(allowed(h, address(credit)), "credit keeps access");
            assertFalse(allowed(h, address(router)), "router has no standing access");
            // The token holds the handles of its own transfers (it computed them); nothing else does.
            if (i != 1) assertFalse(allowed(h, address(token)), "token has no standing access");
        }
    }

    function test_aclStaysTightAfterRepayments() public {
        _openAdvance(30 * UNIT);
        _invoiceAndPay(p4, 40 * UNIT);
        euint64 d = credit.debtOf(mid);
        assertTrue(allowed(d, merchant));
        assertFalse(allowed(d, lender));
        assertFalse(allowed(d, p4));
        assertFalse(allowed(d, payout));
    }

    function test_depositBalanceIsNotReadableByTheMerchant() public {
        _lenderDeposit(500 * UNIT);
        assertFalse(allowed(credit.depositedTotal(), merchant));
    }

    function test_wiringHappensOnceAndOnlyByTheAdmin() public {
        vm.prank(outsider);
        vm.expectRevert();
        credit.wire(outsider);
        vm.prank(admin);
        vm.expectRevert(TillCredit.AlreadyWired.selector);
        credit.wire(outsider);
    }

    function test_onlyAdminPausesCredit() public {
        vm.prank(lender);
        vm.expectRevert();
        credit.pause();
        vm.prank(merchant);
        vm.expectRevert();
        credit.pause();
    }
}
