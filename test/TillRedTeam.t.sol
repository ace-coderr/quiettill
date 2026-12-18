// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {Plaintexts} from "@fhevm/forge/LibPlaintexts.sol";
import {TillBase} from "./TillBase.t.sol";
import {TillCredit} from "../src/TillCredit.sol";
import {TillRouter} from "../src/TillRouter.sol";

/// @dev A payout address that tries to re-enter the router on any call it receives.
contract TrapPayout {
    uint256 public calls;
    address public target;

    constructor(address target_) {
        target = target_;
    }

    fallback() external payable {
        calls++;
        (bool ok,) = target.call(abi.encodeWithSignature("pause()"));
        ok;
    }
}

/// @notice Red-team attack tests against the deployed core (Registry, Books, Credit, Escrow, Router).
/// @dev Each test is an attack and what it achieves. A test that asserts a revert shows the attack is closed. A test
///      named `finding_*` asserts behavior that is accepted or documented: the attack works, is bounded, and is
///      described in the README under "Red team". Nothing here changes the contracts.
contract TillRedTeamTest is TillBase {
    // ------------------------------------------------------------------ closed attacks

    function test_attack_forgedHookCallerCannotBookRevenue() public {
        _openAdvance(30 * UNIT);
        vm.prank(outsider);
        vm.expectRevert();
        router.onConfidentialTransferReceived(outsider, p1, euint64.wrap(bytes32(0)), abi.encode(mid, uint256(1)));
        vm.prank(outsider);
        vm.expectRevert();
        books.book(mid, outsider, euint64.wrap(bytes32(0)), ebool.wrap(bytes32(0)));
        vm.prank(outsider);
        vm.expectRevert();
        credit.applyRepayment(mid, euint64.wrap(bytes32(0)), ebool.wrap(bytes32(0)));
        vm.prank(outsider);
        vm.expectRevert();
        escrow.record(mid, euint64.wrap(bytes32(0)));
    }

    function test_attack_anInputProofIsBoundToItsOwner() public {
        // The attacker copies a payer's encrypted input and proof from the mempool and sends them from another address.
        uint256 id = _invoice(address(0), 10 * UNIT);
        _fund(p1, 10 * UNIT);
        _fund(outsider, 10 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(10 * UNIT, address(token), p1);
        vm.prank(outsider);
        vm.expectRevert();
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, id));
    }

    function test_attack_noReentrancyThroughAPayoutContract() public {
        _openAdvance(30 * UNIT);
        TrapPayout trap = new TrapPayout(address(router));
        vm.prank(merchant);
        registry.setPayout(mid, address(trap));
        _invoiceAndPay(p4, 40 * UNIT);
        assertEq(trap.calls(), 0, "a plain confidential transfer never calls the receiver, so there is nothing to re-enter");
        assertFalse(router.paused());
    }

    function test_attack_cannotPayAnotherPayersInvoice() public {
        uint256 id = _invoice(p1, 10 * UNIT);
        _fund(p2, 10 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(10 * UNIT, address(token), p2);
        vm.prank(p2);
        vm.expectRevert();
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, id));
    }

    function test_attack_cannotReadInvoiceOfAnotherMerchantThroughTheHandle() public {
        vm.prank(outsider);
        uint256 other = registry.register("Other", payout);
        uint256 id = _invoice(p1, 10 * UNIT);
        (,, euint64 amount,) = router.invoiceOf(mid, id);
        assertFalse(allowed(amount, outsider), "the other merchant owner has no access to this invoice");
        // asking the router about a different merchant's id returns that merchant's (empty) slot, never this one
        (, bool exists,,) = router.invoiceOf(other, id);
        assertFalse(exists);
    }

    function test_attack_underpaymentsDoNotMakeTheInvoiceReadable() public {
        uint256 id = _invoice(address(0), 10 * UNIT); // open invoice
        _fund(p1, 3 * UNIT);
        _pay(p1, id, 3 * UNIT);
        (,, euint64 amount, ebool paid) = router.invoiceOf(mid, id);
        assertFalse(allowed(amount, p1), "paying never grants the payer the invoice amount");
        assertFalse(allowedB(paid, p1), "an open invoice's shared paid flag is not given to a payer");
    }

    // ------------------------------------------------------ findings: accepted and documented

    /// @dev FINDING (low). The public distinct-payer counter counts payment ATTEMPTS, not successful payments:
    ///      counting only successes would put the success bit in public storage. A wallet that holds no money can
    ///      therefore be counted. The advance limit still comes from credit revenue, so it stays bounded by what
    ///      funded payers really paid.
    function test_finding_zeroBalanceWalletsCountAsDistinctPayers() public {
        _invoiceAndPay(p1, 40 * UNIT); // one real payer
        uint256 open = _invoice(address(0), 10 * UNIT);
        address s1 = makeAddr("sybil1");
        address s2 = makeAddr("sybil2");
        _pay(s1, open, 0); // never funded: the token moves 0
        _pay(s2, open, 0);
        assertEq(books.distinctPayers(mid, period()), 3, "three 'payers', two of them hold nothing");
        assertEq(creditRev(period()), 40 * UNIT, "but revenue credit is only what was really paid");
    }

    /// @dev FINDING (medium, lender trust). `requestDraw` uses the terms live at the moment of the transaction. A
    ///      lender that posts new terms after the merchant has looked at them (and before the draw is mined) changes
    ///      what the merchant signs up for. Planned fix for mainnet: the draw carries the hash of the terms it was
    ///      built on and reverts on a mismatch; terms posting goes through a timelock.
    function test_finding_termsCanChangeBetweenPreviewAndDraw() public {
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        TillCredit.Terms memory worse = _terms();
        worse.factorBps = 20_000; // the lender's maximum: owe 200%
        _postTerms(worse);
        _draw(30 * UNIT);
        assertEq(dec(credit.debtOf(mid), address(credit), merchantKey), 60 * UNIT, "owes 200% of what was advanced");
    }

    /// @dev FINDING (medium, admin trust). Pausing ONLY the router blocks every payment while the checkpoint clock keeps
    ///      running, so two checkpoints later the merchant is in Default through no fault of its own. The runbook pauses
    ///      Router and Credit together; see the next test.
    function test_finding_pausingOnlyTheRouterDefaultsMerchants() public {
        _openAdvance(30 * UNIT);
        vm.prank(admin);
        router.pause();
        for (uint256 i; i < 2; i++) {
            vm.warp(block.timestamp + 1 days);
            credit.checkpoint(mid);
            _finalizeNow();
        }
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.Default));
    }

    /// @dev The runbook: pause Router AND Credit. The clock cannot be advanced while Credit is paused, and after the
    ///      pause one strike at most is possible. Unpause the Router first and give the merchants one checkpoint length.
    function test_finding_pausingBothCostsAtMostOneStrike() public {
        _openAdvance(30 * UNIT);
        vm.startPrank(admin);
        router.pause();
        credit.pause();
        vm.stopPrank();
        vm.warp(block.timestamp + 5 days);

        vm.prank(admin);
        router.unpause();
        // credit stays paused: sales flow and repay, nobody can open a checkpoint yet
        vm.expectRevert();
        credit.checkpoint(mid);
        _invoiceAndPay(p4, 40 * UNIT); // holdback 8 >= minimum 5

        vm.prank(admin);
        credit.unpause();
        credit.checkpoint(mid);
        _finalizeNow();
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.OnSchedule), "the repayment during the pause counted");

        // even with nothing repaid, one missed checkpoint is one strike, never Default at once
        vm.warp(block.timestamp + 5 days);
        credit.checkpoint(mid);
        _finalizeNow();
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.Behind));
        assertEq(credit.advanceOf(mid).nextCheckpointAt, uint64(block.timestamp) + 1 days, "a late open restarts the cadence");
    }

    /// @dev FINDING (medium, admin trust). The admin can suspend a merchant. Payments to it then revert (and refund), the
    ///      checkpoints still run, and the merchant ends up in Default. Mainnet plan: the admin is a multisig behind a
    ///      timelock, and `checkpoint` skips suspended merchants (v1.1).
    function test_finding_suspendingAMerchantWithAnAdvanceDefaultsIt() public {
        _openAdvance(30 * UNIT);
        _fund(p4, 40 * UNIT);
        uint256 id = _invoice(p4, 40 * UNIT);
        vm.prank(admin);
        registry.setMerchantActive(mid, false);

        (externalEuint64 ext, bytes memory proof) = encryptUint64(40 * UNIT, address(token), p4);
        vm.prank(p4);
        vm.expectRevert(abi.encodeWithSelector(TillRouter.MerchantInactive.selector, mid));
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, id));

        for (uint256 i; i < 2; i++) {
            vm.warp(block.timestamp + 1 days);
            credit.checkpoint(mid);
            _finalizeNow();
        }
        assertEq(uint8(credit.advanceOf(mid).status), uint8(TillCredit.Status.Default));
    }

    // ------------------------------------------------------------------ numeric limits

    /// @dev euint64 bound. Total token supply can never pass 2^64-1, so one payer cannot overflow gross in a single
    ///      payment. Gross is a plain 64-bit sum and wraps only after more than 2^64 base units FLOW through a merchant
    ///      in one period (the same money paid and sent back). Nothing uses gross for a credit decision; the credit bucket
    ///      is capped per payer first, so the number the lender relies on stays exact.
    function test_finding_grossWrapsOnlyOnRecycledVolumeAndCreditDoesNot() public {
        uint64 big = type(uint64).max;
        uint256 id = _invoice(address(0), 1);
        _fund(p1, big);
        _pay(p1, id, big);

        // The merchant's payout wallet sends the same money back, and the payer pays again.
        (externalEuint64 ext, bytes memory proof) = encryptUint64(big, address(token), payout);
        vm.prank(payout);
        token.confidentialTransfer(p1, ext, proof);
        uint256 id2 = _invoice(address(0), 1);
        _pay(p1, id2, big);

        assertEq(gross(period()), big - 1, "2 x (2^64-1) wraps to 2^64-2");
        assertEq(creditRev(period()), PER_PAYER_CAP, "credit is capped per payer, so it is exact");
    }

    function test_attack_nearMaxPaymentDoesNotBreakTheHoldbackMath() public {
        _openAdvance(30 * UNIT);
        uint256 id = _invoice(address(0), 1);
        uint64 big = type(uint64).max - 10_000 * UNIT; // total supply stays below 2^64
        _fund(p4, big);
        uint256 before = balanceOf(payout, payoutKey);
        _pay(p4, id, big);
        // holdback is min(20% of the payment, the 33 cUSDC left of the debt): the rest goes to the merchant
        assertEq(uint256(balanceOf(payout, payoutKey)), before + uint256(big) - 33 * UNIT);
        assertEq(dec(credit.debtOf(mid), address(credit), merchantKey), 0);
    }

    // ----------------------------------------------------------------- stuck funds

    /// @dev Tokens sent with a plain transfer (no hook call) to the router are not accounted anywhere and cannot be
    ///      moved by anyone: there is no admin sweep, which is also why the admin cannot take user funds.
    function test_finding_plainTransferToTheRouterIsStuckAndHarmless() public {
        _fund(p1, 50 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(50 * UNIT, address(token), p1);
        vm.prank(p1);
        token.confidentialTransfer(address(router), ext, proof);

        uint64 before = balanceOf(payout, payoutKey);
        _invoiceAndPay(p2, 10 * UNIT);
        assertEq(balanceOf(payout, payoutKey), before + 10 * UNIT, "the stray balance is never forwarded");
    }

    // ------------------------------------------------------------------- helpers

    function _finalizeNow() internal {
        TillCredit.Advance memory a = credit.advanceOf(mid);
        (Plaintexts memory pt, bytes memory proof) = decryptPublicWithSignatures(a.pendingBehind, a.pendingRepaid);
        credit.finalizeCheckpoint(mid, pt.boolAt(0), pt.boolAt(1), proof);
    }
}
