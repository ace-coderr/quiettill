// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";
import {TillBase} from "./TillBase.t.sol";
import {TillCredit} from "../src/TillCredit.sol";

/// @dev Property tests: the encrypted arithmetic must match plain integer maths for any amounts.
contract TillFuzzTest is TillBase {
    uint256 private constant CAP = 200e6; // advance cap in _terms()

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }

    /// @dev holdback = min(pay * 20%, debt); debt' = debt - holdback; merchant gets pay - holdback.
    function testFuzz_holdbackMath(uint64 drawSeed, uint64 paySeed) public {
        uint64 draw = uint64(bound(drawSeed, 1, 60e6));
        uint64 pay = uint64(bound(paySeed, 1, 1_000_000e6));

        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        _draw(draw);

        uint256 debt0 = uint256(draw) * 11_000 / 10_000;
        assertEq(debt(), debt0, "debt after the draw");

        uint64 payoutBefore = balanceOf(payout, payoutKey);
        _invoiceAndPay(p4, pay);

        uint256 holdback = _min(uint256(pay) * 2000 / 10_000, debt0);
        assertEq(debt(), debt0 - holdback, "debt after the payment");
        assertEq(balanceOf(payout, payoutKey), payoutBefore + pay - holdback, "net to the merchant");
        assertEq(dec(escrow.escrowOf(mid, escrow.epoch()), address(escrow), merchantKey), holdback, "escrowed");
        assertLe(holdback, pay, "never more than the payment");
        assertLe(holdback, debt0, "never more than the debt");
    }

    /// @dev limit = min(50% of credit revenue, cap); approved = draw if draw <= limit else 0; debt = 110% of approved.
    function testFuzz_limitMath(uint64 a1, uint64 a2, uint64 a3, uint64 drawSeed) public {
        a1 = uint64(bound(a1, 1, 500e6));
        a2 = uint64(bound(a2, 1, 500e6));
        a3 = uint64(bound(a3, 1, 500e6));
        uint64 draw = uint64(bound(drawSeed, 0, 400e6));

        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _invoiceAndPay(p1, a1);
        _invoiceAndPay(p2, a2);
        _invoiceAndPay(p3, a3);
        _draw(draw);

        uint256 creditRevenue = _min(a1, PER_PAYER_CAP) + _min(a2, PER_PAYER_CAP) + _min(a3, PER_PAYER_CAP);
        uint256 limit = _min(creditRevenue * 5000 / 10_000, CAP);
        uint256 approved = draw <= limit ? draw : 0;

        assertEq(dec(credit.limitOf(mid), address(credit), merchantKey), limit, "limit");
        assertEq(dec(credit.approvedOf(mid), address(credit), merchantKey), approved, "approved");
        assertEq(debt(), approved * 11_000 / 10_000, "debt");
        assertLe(approved, limit);
    }

    /// @dev One payer paying twice: credit never passes the per-payer cap and never passes gross.
    function testFuzz_payerCap(uint64 a, uint64 b) public {
        a = uint64(bound(a, 1, 1_000_000e6));
        b = uint64(bound(b, 1, 1_000_000e6));
        _invoiceAndPay(p1, a);
        _invoiceAndPay(p1, b);

        uint256 c1 = _min(a, PER_PAYER_CAP);
        uint256 c2 = _min(b, PER_PAYER_CAP - c1);
        assertEq(gross(period()), uint256(a) + b, "gross");
        assertEq(creditRev(period()), c1 + c2, "credit");
        assertLe(creditRev(period()), PER_PAYER_CAP, "cap");
    }

    /// @dev Any underpayment is returned in full and books nothing.
    function testFuzz_underpaymentIsRefunded(uint64 invoiceSeed, uint64 paidSeed) public {
        uint64 invoiceAmount = uint64(bound(invoiceSeed, 1, 1_000_000e6));
        uint64 paid = uint64(bound(paidSeed, 0, invoiceAmount - 1));
        _fund(p1, invoiceAmount);
        uint256 id = _invoice(p1, invoiceAmount);
        _pay(p1, id, paid);
        assertEq(balanceOf(p1, k1), invoiceAmount, "all returned");
        assertEq(balanceOf(payout, payoutKey), 0, "merchant got nothing");
        assertEq(gross(period()), 0, "nothing booked");
    }

    /// @dev Terms are accepted exactly when debt = cap * factor / 10000 fits in 64 bits.
    function testFuzz_termsOverflowGuard(uint64 cap, uint16 factorBps) public {
        factorBps = uint16(bound(factorBps, 10_000, 20_000));
        cap = uint64(bound(cap, 1, type(uint64).max));
        TillCredit.Terms memory t = _terms();
        t.cap = cap;
        t.factorBps = factorBps;
        bool fits = uint256(cap) * factorBps / 10_000 <= type(uint64).max;
        vm.prank(lender);
        if (!fits) vm.expectRevert(TillCredit.BadTerms.selector);
        credit.postTerms(t);
    }

    /// @dev Several payments in a row: debt only goes down, never below zero, and total repaid + debt stays constant.
    function testFuzz_debtOnlyShrinksAndConserves(uint64 d, uint64 p1v, uint64 p2v, uint64 p3v) public {
        uint64 draw = uint64(bound(d, 1, 60e6));
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        _draw(draw);

        uint256 debt0 = uint256(draw) * 11_000 / 10_000;
        uint256 previous = debt0;
        uint64[3] memory pays = [
            uint64(bound(p1v, 1, 500e6)),
            uint64(bound(p2v, 1, 500e6)),
            uint64(bound(p3v, 1, 500e6))
        ];
        for (uint256 i = 0; i < 3; i++) {
            _invoiceAndPay(p4, pays[i]);
            uint256 now_ = debt();
            assertLe(now_, previous, "debt never grows");
            previous = now_;
        }
        uint256 heldBack = dec(escrow.escrowOf(mid, escrow.epoch()), address(escrow), merchantKey);
        assertEq(heldBack + previous, debt0, "held back + debt left = original debt");
    }
}
