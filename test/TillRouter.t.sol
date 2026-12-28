// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {Vm} from "forge-std/Vm.sol";
import {TillBase} from "./TillBase.t.sol";
import {TillRouter} from "../src/TillRouter.sol";

contract TillRouterTest is TillBase {
    // ------------------------------------------------------------------ happy path

    function test_fullPaymentGoesToPayout() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        _pay(p1, id, 40 * UNIT);

        assertEq(balanceOf(payout, payoutKey), 40 * UNIT, "merchant payout");
        assertEq(balanceOf(p1, k1), 0, "payer spent it");
    }

    function test_paidFlagIsSetAndReadableByMerchantAndPayer() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        (,, euint64 amount, ebool paidBefore) = router.invoiceOf(mid, id);
        assertFalse(decB(paidBefore, address(router), merchantKey));

        _pay(p1, id, 40 * UNIT);
        (address payer, bool exists, euint64 amountAfter, ebool paid) = router.invoiceOf(mid, id);
        assertEq(payer, p1);
        assertTrue(exists);
        assertTrue(decB(paid, address(router), merchantKey), "merchant sees paid");
        assertTrue(decB(paid, address(router), k1), "payer sees paid");
        assertEq(dec(amountAfter, address(router), merchantKey), 40 * UNIT, "merchant sees invoice amount");
        assertEq(dec(amount, address(router), k1), 40 * UNIT, "payer sees invoice amount");
    }

    function test_overpaymentIsAccepted() public {
        _fund(p1, 50 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        _pay(p1, id, 50 * UNIT);

        assertEq(balanceOf(payout, payoutKey), 50 * UNIT, "whole overpayment is kept by the merchant");
        assertEq(gross(period()), 50 * UNIT);
    }

    // --------------------------------------------------------------- refund paths

    function test_underpaymentIsRefundedInFull() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        _pay(p1, id, 30 * UNIT);

        assertEq(balanceOf(p1, k1), 40 * UNIT, "payer got everything back");
        assertEq(balanceOf(payout, payoutKey), 0, "merchant received nothing");

        (,,, ebool paid) = router.invoiceOf(mid, id);
        assertFalse(decB(paid, address(router), merchantKey), "invoice stays unpaid");
        assertEq(gross(period()), 0, "nothing booked as revenue");
        assertEq(creditRev(period()), 0);
    }

    function test_invoiceCanBePaidAfterAnUnderpayment() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        _pay(p1, id, 10 * UNIT);
        _pay(p1, id, 40 * UNIT);

        (,,, ebool paid) = router.invoiceOf(mid, id);
        assertTrue(decB(paid, address(router), merchantKey));
        assertEq(balanceOf(payout, payoutKey), 40 * UNIT);
        assertEq(gross(period()), 40 * UNIT);
    }

    function test_secondPaymentOfAPaidInvoiceIsRefunded() public {
        _fund(p1, 100 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        _pay(p1, id, 40 * UNIT);
        _pay(p1, id, 40 * UNIT);

        assertEq(balanceOf(payout, payoutKey), 40 * UNIT, "merchant is paid once");
        assertEq(balanceOf(p1, k1), 60 * UNIT, "second payment came back");
        assertEq(gross(period()), 40 * UNIT, "booked once");
    }

    function test_zeroPaymentIsRefundedAndBooksNothing() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        _pay(p1, id, 0);
        assertEq(balanceOf(p1, k1), 40 * UNIT);
        assertEq(gross(period()), 0);
    }

    // -------------------------------------------------------------- hook reverts

    function test_wrongPayerReverts() public {
        _fund(p2, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(40 * UNIT, address(token), p2);
        vm.prank(p2);
        vm.expectRevert(abi.encodeWithSelector(TillRouter.WrongPayer.selector, p1, p2));
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, id));
        assertEq(balanceOf(p2, k2), 40 * UNIT, "nothing moved");
    }

    function test_unknownInvoiceReverts() public {
        _fund(p1, 40 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(40 * UNIT, address(token), p1);
        vm.prank(p1);
        vm.expectRevert(abi.encodeWithSelector(TillRouter.UnknownInvoice.selector, mid, 99));
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, 99));
    }

    function test_hookCannotBeCalledByAnyoneButTheToken() public {
        (externalEuint64 ext, bytes memory proof) = encryptUint64(1, address(router), outsider);
        ext;
        proof;
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillRouter.OnlyToken.selector, outsider));
        router.onConfidentialTransferReceived(outsider, outsider, euint64.wrap(bytes32(0)), abi.encode(mid, 1));

        vm.prank(address(registry));
        vm.expectRevert(abi.encodeWithSelector(TillRouter.OnlyToken.selector, address(registry)));
        router.onConfidentialTransferReceived(p1, p1, euint64.wrap(bytes32(0)), abi.encode(mid, 1));
    }

    function test_paymentToADeactivatedMerchantReverts() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        vm.prank(admin);
        registry.setMerchantActive(mid, false);

        (externalEuint64 ext, bytes memory proof) = encryptUint64(40 * UNIT, address(token), p1);
        vm.prank(p1);
        vm.expectRevert(abi.encodeWithSelector(TillRouter.MerchantInactive.selector, mid));
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, id));
    }

    function test_pausedRouterRejectsPayments() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        vm.prank(admin);
        router.pause();

        (externalEuint64 ext, bytes memory proof) = encryptUint64(40 * UNIT, address(token), p1);
        vm.prank(p1);
        vm.expectRevert();
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, id));

        vm.prank(admin);
        router.unpause();
        _pay(p1, id, 40 * UNIT);
        assertEq(balanceOf(payout, payoutKey), 40 * UNIT);
    }

    // ------------------------------------------------------------------ invoices

    function test_onlyMerchantOwnerCreatesInvoices() public {
        (externalEuint64 ext, bytes memory proof) = encryptUint64(40 * UNIT, address(router), outsider);
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillRouter.OnlyMerchantOwner.selector, mid, outsider));
        router.createInvoice(mid, p1, ext, proof);
    }

    function test_openInvoiceAnyoneCanPayAndOnlyTheMerchantReadsIt() public {
        _fund(p2, 40 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(40 * UNIT, address(router), merchant);
        vm.prank(merchant);
        uint256 id = router.createInvoice(mid, address(0), ext, proof);

        (address payer,, euint64 amountH, ebool paidH) = router.invoiceOf(mid, id);
        assertEq(payer, address(0));
        assertTrue(allowed(amountH, merchant));
        assertFalse(allowed(amountH, p2), "an open invoice amount is not shared with anyone else");

        vm.recordLogs();
        _pay(p2, id, 40 * UNIT);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 okHandle;
        for (uint256 k = 0; k < logs.length; k++) {
            if (logs[k].emitter == address(router) && logs[k].topics[0] == TillRouter.InvoicePaid.selector) {
                okHandle = abi.decode(logs[k].data, (bytes32));
            }
        }
        assertTrue(okHandle != bytes32(0));
        assertTrue(decB(ebool.wrap(okHandle), address(router), k2), "the payer reads its own result");
        (,,, paidH) = router.invoiceOf(mid, id);
        assertTrue(decB(paidH, address(router), merchantKey), "the merchant reads the paid flag");
        assertEq(balanceOf(p2, k2), 0, "paid");
    }

    /// @dev A known limit of open invoices, kept on purpose and written up in "What still leaks": anyone may pay one, and
    ///      the sender of each attempt can read its own result. Refunded attempts cost only gas, so a stranger can raise
    ///      the amount until one succeeds, which tells them the invoice amount to within one step.
    function test_openInvoiceAmountCanBeFoundByRaisingPayments() public {
        uint64 secret = 37 * UNIT;
        uint256 id = _invoice(address(0), secret);
        _fund(outsider, 100 * UNIT);

        uint64 lastRefused;
        uint64 firstAccepted;
        for (uint64 guess = 5 * UNIT; guess <= 100 * UNIT; guess += 5 * UNIT) {
            if (_probe(id, guess)) {
                firstAccepted = guess;
                break;
            }
            lastRefused = guess;
        }
        assertEq(lastRefused, 35 * UNIT, "learned: more than 35");
        assertEq(firstAccepted, 40 * UNIT, "learned: at most 40");
        assertEq(balanceOf(outsider, outsiderKey), 60 * UNIT, "the refused attempts cost nothing but gas");
    }

    /// @dev The same attempt on an invoice with a named payer is turned away before any comparison is made.
    function test_designatedInvoiceCannotBeProbed() public {
        uint256 id = _invoice(p1, 37 * UNIT);
        _fund(outsider, 100 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(5 * UNIT, address(token), outsider);
        vm.expectRevert(abi.encodeWithSelector(TillRouter.WrongPayer.selector, p1, outsider));
        vm.prank(outsider);
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, id));
    }

    /// @dev Pays `guess` as a stranger and reads the result the way that stranger can: from the handle in the event.
    function _probe(uint256 id, uint64 guess) private returns (bool accepted) {
        vm.recordLogs();
        _pay(outsider, id, guess);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 k = 0; k < logs.length; k++) {
            if (logs[k].emitter == address(router) && logs[k].topics[0] == TillRouter.InvoicePaid.selector) {
                return decB(ebool.wrap(abi.decode(logs[k].data, (bytes32))), address(router), outsiderKey);
            }
        }
        revert("no InvoicePaid event");
    }

    function test_openInvoiceSecondPaymentIsRefunded() public {
        _fund(p1, 40 * UNIT);
        _fund(p2, 40 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(40 * UNIT, address(router), merchant);
        vm.prank(merchant);
        uint256 id = router.createInvoice(mid, address(0), ext, proof);
        _pay(p1, id, 40 * UNIT);
        _pay(p2, id, 40 * UNIT);
        assertEq(balanceOf(p2, k2), 40 * UNIT, "the second payer is refunded");
    }

    function test_invoiceIdsCountUpPerMerchant() public {
        assertEq(_invoice(p1, 1 * UNIT), 1);
        assertEq(_invoice(p2, 1 * UNIT), 2);
        assertEq(router.invoiceCount(mid), 2);
    }

    function test_invoiceAclIsMerchantAndPayerOnly() public {
        uint256 id = _invoice(p1, 40 * UNIT);
        (,, euint64 amount, ebool paid) = router.invoiceOf(mid, id);

        assertTrue(allowed(amount, address(router)), "router keeps access");
        assertTrue(allowed(amount, merchant));
        assertTrue(allowed(amount, p1));
        assertFalse(allowed(amount, p2), "another payer");
        assertFalse(allowed(amount, lender), "lender");
        assertFalse(allowed(amount, outsider), "outsider");
        assertFalse(allowed(amount, payout), "payout address is not the merchant owner");

        assertTrue(allowedB(paid, address(router)));
        assertTrue(allowedB(paid, merchant));
        assertTrue(allowedB(paid, p1));
        assertFalse(allowedB(paid, p2));
        assertFalse(allowedB(paid, lender));
        assertFalse(allowedB(paid, outsider));
    }

    function test_paidFlagAclAfterPaymentStaysMerchantAndPayerOnly() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        _pay(p1, id, 40 * UNIT);
        (,,, ebool paid) = router.invoiceOf(mid, id);
        assertTrue(allowedB(paid, merchant));
        assertTrue(allowedB(paid, p1));
        assertFalse(allowedB(paid, p2));
        assertFalse(allowedB(paid, lender));
        assertFalse(allowedB(paid, address(token)));
    }

    // ---------------------------------------------------------------- admin roles

    function test_onlyAdminCanPauseTheRouter() public {
        vm.prank(outsider);
        vm.expectRevert();
        router.pause();
        vm.prank(merchant);
        vm.expectRevert();
        router.pause();
    }

    function test_routerEmitsNoAmounts() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        vm.recordLogs();
        _pay(p1, id, 40 * UNIT);
        // The only Till event on the router is InvoicePaid(merchantId, invoiceId, payer, paidHandle): the data is one ciphertext handle.
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool found;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(router) && logs[i].topics[0] == TillRouter.InvoicePaid.selector) {
                found = true;
                assertEq(logs[i].data.length, 32, "only the encrypted paid-flag handle");
            }
        }
        assertTrue(found);
    }
}
