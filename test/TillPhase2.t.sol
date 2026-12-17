// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {Vm} from "forge-std/Vm.sol";
import {Plaintexts} from "@fhevm/forge/LibPlaintexts.sol";
import {TillBase} from "./TillBase.t.sol";
import {TillCredit} from "../src/TillCredit.sol";
import {TillRouter} from "../src/TillRouter.sol";

contract TillPhase2Test is TillBase {
    // ---------------------------------------------------------------- previewLimit

    function _ready() internal {
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
    }

    function test_previewLimitShowsTheLimitToTheMerchantOnly() public {
        _ready();
        vm.prank(merchant);
        credit.previewLimit(mid);

        euint64 limit = credit.limitOf(mid);
        assertEq(dec(limit, address(credit), merchantKey), 60 * UNIT, "50% of 120");
        assertTrue(allowed(limit, merchant));
        assertFalse(allowed(limit, lender), "lender cannot see it");
        assertFalse(allowed(limit, outsider));
        assertFalse(allowed(limit, p1));
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(limit)));
    }

    function test_previewMatchesTheLaterDraw() public {
        _ready();
        vm.prank(merchant);
        credit.previewLimit(mid);
        uint64 previewed = dec(credit.limitOf(mid), address(credit), merchantKey);
        _draw(previewed);
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), previewed, "a draw of the preview is approved");
    }

    function test_previewDoesNotOpenAnAdvance() public {
        _ready();
        vm.prank(merchant);
        credit.previewLimit(mid);
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.None));
        assertEq(euint64.unwrap(credit.debtOf(mid)), bytes32(0), "no debt handle exists");
    }

    function test_previewHasTheSameGatesAsADraw() public {
        // terms not posted
        vm.prank(merchant);
        vm.expectRevert(TillCredit.TermsNotPosted.selector);
        credit.previewLimit(mid);

        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());

        // not the merchant owner
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyMerchantOwner.selector, mid, outsider));
        credit.previewLimit(mid);

        // not enough distinct payers
        _invoiceAndPay(p1, 40 * UNIT);
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.NotEnoughDistinctPayers.selector, 1, 3));
        credit.previewLimit(mid);

        // inactive merchant
        _invoiceAndPay(p2, 40 * UNIT);
        _invoiceAndPay(p3, 40 * UNIT);
        vm.prank(admin);
        registry.setMerchantActive(mid, false);
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.MerchantInactive.selector, mid));
        credit.previewLimit(mid);
        vm.prank(admin);
        registry.setMerchantActive(mid, true);

        // paused
        vm.prank(admin);
        credit.pause();
        vm.prank(merchant);
        vm.expectRevert();
        credit.previewLimit(mid);
        vm.prank(admin);
        credit.unpause();

        // works now, and not while an advance is open
        vm.prank(merchant);
        credit.previewLimit(mid);
        _draw(10 * UNIT);
        vm.prank(merchant);
        vm.expectRevert(
            abi.encodeWithSelector(TillCredit.AdvanceNotAllowed.selector, mid, TillCredit.Status.OnSchedule)
        );
        credit.previewLimit(mid);
    }

    function test_previewEmitsTheHandleWithoutAnAmount() public {
        _ready();
        vm.recordLogs();
        vm.prank(merchant);
        credit.previewLimit(mid);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool found;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(credit) && logs[i].topics[0] == TillCredit.LimitPreviewed.selector) {
                found = true;
                assertEq(abi.decode(logs[i].data, (bytes32)), euint64.unwrap(credit.limitOf(mid)));
            }
        }
        assertTrue(found);
    }

    // ------------------------------------------------------------- closing zero advances

    function _publicPair(bytes32 handle) internal returns (bool value, bytes memory proof) {
        bytes32[] memory hs = new bytes32[](1);
        hs[0] = handle;
        Plaintexts memory pt;
        (pt, proof) = decryptPublicWithSignatures(hs);
        value = pt.boolAt(0);
    }

    function _zeroAdvance() internal {
        _ready();
        _draw(60 * UNIT + 1); // above the limit: resolves to 0
        assertEq(debt(), 0);
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.OnSchedule));
    }

    function test_zeroDrawCanBeClosedAtOnce() public {
        _zeroAdvance();
        vm.prank(merchant);
        credit.requestClose(mid);
        bytes32 h = credit.advanceOf(mid).pendingClose;
        assertTrue(acl.isAllowedForDecryption(h), "only this flag is public");
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(credit.debtOf(mid))), "debt itself stays private");

        (bool isZero, bytes memory proof) = _publicPair(h);
        assertTrue(isZero);
        vm.prank(outsider); // anyone can finish it
        credit.closeZeroAdvance(mid, isZero, proof);
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.Repaid));
        assertEq(credit.advanceOf(mid).pendingClose, bytes32(0));
        assertFalse(credit.isActive(mid));

        _draw(40 * UNIT); // no waiting for a checkpoint
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), 40 * UNIT);
        assertEq(debt(), 44 * UNIT);
    }

    function test_onlyTheMerchantOwnerRequestsAClose() public {
        _zeroAdvance();
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyMerchantOwner.selector, mid, outsider));
        credit.requestClose(mid);
        vm.prank(lender);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyMerchantOwner.selector, mid, lender));
        credit.requestClose(mid);
    }

    function test_closeNeedsAnOpenAdvanceAndOnlyOneRequest() public {
        _ready();
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.NoActiveAdvance.selector, mid));
        credit.requestClose(mid);

        _draw(10 * UNIT);
        vm.prank(merchant);
        credit.requestClose(mid);
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.ClosePending.selector, mid));
        credit.requestClose(mid);
    }

    function test_closeFinishNeedsARequest() public {
        _zeroAdvance();
        vm.expectRevert(abi.encodeWithSelector(TillCredit.NoClosePending.selector, mid));
        credit.closeZeroAdvance(mid, true, "");
    }

    function test_anAdvanceWithDebtCannotBeClosed() public {
        _ready();
        _draw(30 * UNIT); // debt 33
        vm.prank(merchant);
        credit.requestClose(mid);
        bytes32 h = credit.advanceOf(mid).pendingClose;
        (bool isZero, bytes memory proof) = _publicPair(h);
        assertFalse(isZero, "debt is not zero");

        // claiming it is zero fails the signature check
        vm.expectRevert();
        credit.closeZeroAdvance(mid, true, proof);

        // the honest answer clears the request and keeps the advance open
        credit.closeZeroAdvance(mid, false, proof);
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.OnSchedule));
        assertEq(credit.advanceOf(mid).pendingClose, bytes32(0));
        assertEq(debt(), 33 * UNIT);
    }

    function test_closeCannotBeReplayed() public {
        _zeroAdvance();
        vm.prank(merchant);
        credit.requestClose(mid);
        (bool isZero, bytes memory proof) = _publicPair(credit.advanceOf(mid).pendingClose);
        credit.closeZeroAdvance(mid, isZero, proof);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.NoClosePending.selector, mid));
        credit.closeZeroAdvance(mid, isZero, proof);
    }

    function test_aFullyRepaidAdvanceCanAlsoBeClosedEarly() public {
        _ready();
        _draw(10 * UNIT); // debt 11
        _invoiceAndPay(p4, 40 * UNIT);
        _invoiceAndPay(p4, 40 * UNIT);
        assertEq(debt(), 0);
        vm.prank(merchant);
        credit.requestClose(mid);
        (bool isZero, bytes memory proof) = _publicPair(credit.advanceOf(mid).pendingClose);
        credit.closeZeroAdvance(mid, isZero, proof);
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.Repaid));
    }

    function test_closingVoidsAPendingCheckpoint() public {
        _zeroAdvance();
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        TillCredit.Advance memory a = credit.advanceOf(mid);
        (Plaintexts memory pt, bytes memory cpProof) = decryptPublicWithSignatures(a.pendingBehind, a.pendingRepaid);

        vm.prank(merchant);
        credit.requestClose(mid);
        (bool isZero, bytes memory proof) = _publicPair(credit.advanceOf(mid).pendingClose);
        credit.closeZeroAdvance(mid, isZero, proof);
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.Repaid));
        assertFalse(credit.advanceOf(mid).pending);

        // the old checkpoint can no longer overwrite the status
        vm.expectRevert(abi.encodeWithSelector(TillCredit.NoCheckpointPending.selector, mid));
        credit.finalizeCheckpoint(mid, pt.boolAt(0), pt.boolAt(1), cpProof);
    }

    function test_aCheckpointCannotFinalizeOnAClosedAdvance() public {
        _zeroAdvance();
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        // close happens before the checkpoint is finalized, but the checkpoint flag was already opened
        vm.prank(merchant);
        credit.requestClose(mid);
        (bool isZero, bytes memory proof) = _publicPair(credit.advanceOf(mid).pendingClose);
        credit.closeZeroAdvance(mid, isZero, proof);
        TillCredit.Advance memory a = credit.advanceOf(mid);
        assertEq(a.pendingBehind, bytes32(0));
    }

    // ----------------------------------------------------------------- withdrawUnused

    function _withdraw(uint64 amount) internal {
        (externalEuint64 ext, bytes memory proof) = encryptUint64(amount, address(credit), lender);
        vm.prank(lender);
        credit.withdrawUnused(ext, proof);
    }

    function test_lenderWithdrawsPartOfTheFreeLiquidity() public {
        _lenderDeposit(100 * UNIT);
        _withdraw(30 * UNIT);
        assertEq(balanceOf(lender, lenderKey), 30 * UNIT);
        assertEq(dec(credit.freeLiquidity(), address(credit), lenderKey), 70 * UNIT);
    }

    function test_withdrawingMoreThanIsFreeMovesOnlyTheFreeAmount() public {
        _lenderDeposit(100 * UNIT);
        _withdraw(1_000_000 * UNIT);
        assertEq(balanceOf(lender, lenderKey), 100 * UNIT);
        assertEq(dec(credit.freeLiquidity(), address(credit), lenderKey), 0);
        _withdraw(5 * UNIT); // nothing left: moves 0, does not revert
        assertEq(balanceOf(lender, lenderKey), 100 * UNIT);
    }

    function test_advancesLeaveTheFreeLiquidity() public {
        _lenderDeposit(100 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        _draw(50 * UNIT);
        assertEq(dec(credit.freeLiquidity(), address(credit), lenderKey), 50 * UNIT, "100 - 50 lent");

        _withdraw(80 * UNIT);
        assertEq(balanceOf(lender, lenderKey), 50 * UNIT, "only the 50 that was free");
        assertEq(dec(credit.freeLiquidity(), address(credit), lenderKey), 0);
    }

    function test_aWithdrawnPoolCannotFundADraw() public {
        _lenderDeposit(100 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        _withdraw(100 * UNIT);
        uint64 payoutBefore = balanceOf(payout, payoutKey);
        _draw(30 * UNIT);
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), 0, "nothing to lend");
        assertEq(debt(), 0);
        assertEq(balanceOf(payout, payoutKey), payoutBefore);
    }

    function test_donatedTokensAreNotLendable() public {
        _lenderDeposit(10 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        token.mint(outsider, 100 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(100 * UNIT, address(token), outsider);
        vm.prank(outsider);
        token.confidentialTransfer(address(credit), ext, proof); // plain transfer, no hook, not counted as liquidity

        _draw(50 * UNIT);
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), 0, "only the 10 booked as free counts");
        _withdraw(1000 * UNIT);
        assertEq(balanceOf(lender, lenderKey), 10 * UNIT);
    }

    function test_onlyTheLenderWithdraws() public {
        _lenderDeposit(100 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(10 * UNIT, address(credit), outsider);
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyLender.selector, outsider));
        credit.withdrawUnused(ext, proof);

        (ext, proof) = encryptUint64(10 * UNIT, address(credit), merchant);
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(TillCredit.OnlyLender.selector, merchant));
        credit.withdrawUnused(ext, proof);
    }

    function test_withdrawIsPausable() public {
        _lenderDeposit(100 * UNIT);
        vm.prank(admin);
        credit.pause();
        (externalEuint64 ext, bytes memory proof) = encryptUint64(10 * UNIT, address(credit), lender);
        vm.prank(lender);
        vm.expectRevert();
        credit.withdrawUnused(ext, proof);
    }

    function test_freeLiquidityAcl() public {
        _lenderDeposit(100 * UNIT);
        euint64 free = credit.freeLiquidity();
        assertTrue(allowed(free, lender));
        assertTrue(allowed(free, address(credit)));
        assertFalse(allowed(free, merchant));
        assertFalse(allowed(free, outsider));
        _withdraw(10 * UNIT);
        free = credit.freeLiquidity();
        assertTrue(allowed(free, lender));
        assertFalse(allowed(free, merchant));
    }

    function test_holdbacksNeverTouchFreeLiquidity() public {
        _lenderDeposit(100 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        _draw(50 * UNIT);
        _invoiceAndPay(p4, 40 * UNIT);
        assertEq(dec(credit.freeLiquidity(), address(credit), lenderKey), 50 * UNIT);
    }

    // ----------------------------------------------------------------------- events

    function _topics(Vm.Log[] memory logs, address emitter) internal pure returns (bytes32[] memory out) {
        out = new bytes32[](logs.length);
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == emitter) out[i] = logs[i].topics[0];
        }
    }

    function _has(bytes32[] memory topics, bytes32 topic) internal pure returns (bool) {
        for (uint256 i = 0; i < topics.length; i++) {
            if (topics[i] == topic) return true;
        }
        return false;
    }

    function test_theAppGetsEveryEventItNeeds() public {
        vm.recordLogs();
        _ready();
        uint256 id = _invoice(p4, 40 * UNIT);
        _fund(p4, 40 * UNIT);
        _draw(30 * UNIT);
        _pay(p4, id, 40 * UNIT);
        vm.warp(block.timestamp + 1 days);
        credit.checkpoint(mid);
        TillCredit.Advance memory a = credit.advanceOf(mid);
        (Plaintexts memory pt, bytes memory proof) = decryptPublicWithSignatures(a.pendingBehind, a.pendingRepaid);
        credit.finalizeCheckpoint(mid, pt.boolAt(0), pt.boolAt(1), proof);
        vm.warp(block.timestamp + SETTLEMENT_WINDOW);
        escrow.settle();
        _withdraw(1 * UNIT);

        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32[] memory r = _topics(logs, address(router));
        bytes32[] memory c = _topics(logs, address(credit));
        bytes32[] memory e = _topics(logs, address(escrow));
        assertTrue(_has(r, TillRouter.InvoiceCreated.selector), "InvoiceCreated");
        assertTrue(_has(r, TillRouter.InvoicePaid.selector), "InvoicePaid");
        assertTrue(_has(c, TillCredit.DrawRequested.selector), "DrawRequested");
        assertTrue(_has(c, TillCredit.Holdback.selector), "Holdback");
        assertTrue(_has(c, TillCredit.CheckpointOpened.selector), "CheckpointOpened");
        assertTrue(_has(c, TillCredit.CheckpointFinalized.selector), "CheckpointFinalized");
        assertTrue(_has(c, TillCredit.Withdrawn.selector), "Withdrawn");
        assertTrue(_has(e, bytes32(keccak256("Settled(uint256,bool)"))), "Settled");
    }

    function test_holdbackEventCarriesOnlyAHandle() public {
        _openAdvance(30 * UNIT);
        vm.recordLogs();
        _invoiceAndPay(p4, 40 * UNIT);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool found;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(credit) && logs[i].topics[0] == TillCredit.Holdback.selector) {
                found = true;
                assertEq(logs[i].data.length, 32);
                assertEq(uint256(logs[i].topics[1]), mid);
            }
        }
        assertTrue(found);
    }

    function test_holdbackHandleIsReadableByTheMerchantOnly() public {
        _openAdvance(30 * UNIT);
        vm.recordLogs();
        _invoiceAndPay(p4, 40 * UNIT);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(credit) && logs[i].topics[0] == TillCredit.Holdback.selector) {
                euint64 h = euint64.wrap(abi.decode(logs[i].data, (bytes32)));
                assertEq(dec(h, address(credit), merchantKey), 8 * UNIT, "20% of 40");
                assertTrue(allowed(h, merchant));
                assertFalse(allowed(h, lender), "lender cannot read a merchant repayment");
                assertFalse(allowed(h, p4), "payer cannot either");
                assertFalse(allowed(h, outsider));
            }
        }
    }

    function test_invoicePaidHandleIsThePaidFlag() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        vm.recordLogs();
        _pay(p1, id, 40 * UNIT);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (,,, ebool paid) = router.invoiceOf(mid, id);
        bool found;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(router) && logs[i].topics[0] == TillRouter.InvoicePaid.selector) {
                found = true;
                assertEq(abi.decode(logs[i].data, (bytes32)), ebool.unwrap(paid));
            }
        }
        assertTrue(found);
    }
}
