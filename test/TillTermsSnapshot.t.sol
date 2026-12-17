// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TillBase} from "./TillBase.t.sol";
import {TillCredit} from "../src/TillCredit.sol";

/// @notice New public terms must only apply to NEW draws: an advance keeps the terms it was drawn under.
contract TillTermsSnapshotTest is TillBase {
    function test_existingAdvanceKeepsItsTerms() public {
        _openAdvance(60 * UNIT); // drawn under _terms(): holdback 20%, checkpoint every 1 day, 4 checkpoints, min 5
        TillCredit.Advance memory before_ = credit.advanceOf(mid);
        uint64 debtBefore = debt();
        assertEq(debtBefore, 66 * UNIT, "60 * 110%");

        // the lender changes everything
        TillCredit.Terms memory t = _terms();
        t.holdbackBps = 5000;
        t.factorBps = 15_000;
        t.checkpointLength = 6 hours;
        t.termCheckpoints = 8;
        t.minRepayment = 1e6;
        t.rateBps = 1000;
        _postTerms(t);

        TillCredit.Advance memory after_ = credit.advanceOf(mid);
        assertEq(after_.holdbackBps, before_.holdbackBps, "holdback snapshot");
        assertEq(after_.termCheckpoints, before_.termCheckpoints, "term length snapshot");
        assertEq(after_.checkpointLength, before_.checkpointLength, "cadence snapshot");
        assertEq(after_.minRepayment, before_.minRepayment, "minimum snapshot");
        assertEq(after_.nextCheckpointAt, before_.nextCheckpointAt, "schedule untouched");
        assertEq(debt(), debtBefore, "debt untouched");

        // a payment still holds back 20%, not the new 50%
        _invoiceAndPay(p4, 40 * UNIT);
        assertEq(debt(), debtBefore - 8 * UNIT, "old holdback rate applies to the old advance");

        // and the old cadence still applies at the checkpoint
        vm.warp(before_.nextCheckpointAt);
        credit.checkpoint(mid);
        assertEq(credit.advanceOf(mid).nextCheckpointAt, before_.nextCheckpointAt + 1 days);
    }

    function test_newTermsApplyToTheNextDraw() public {
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _seedRevenue();

        TillCredit.Terms memory t = _terms();
        t.holdbackBps = 5000;
        t.checkpointLength = 6 hours;
        t.termCheckpoints = 8;
        _postTerms(t);

        _draw(40 * UNIT);
        TillCredit.Advance memory a = credit.advanceOf(mid);
        assertEq(a.holdbackBps, 5000);
        assertEq(a.checkpointLength, 6 hours);
        assertEq(a.termCheckpoints, 8);
        assertEq(a.nextCheckpointAt, block.timestamp + 6 hours);
    }
}
