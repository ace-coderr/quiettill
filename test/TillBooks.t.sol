// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {TillBase} from "./TillBase.t.sol";
import {TillBooks} from "../src/TillBooks.sol";
import {TillRegistry} from "../src/TillRegistry.sol";

contract TillBooksTest is TillBase {
    // -------------------------------------------------------------------- buckets

    function test_grossAndCreditBucketsAddUp() public {
        _seedRevenue();
        assertEq(gross(period()), 120 * UNIT);
        assertEq(creditRev(period()), 120 * UNIT);
    }

    function test_eachPeriodHasItsOwnBucket() public {
        uint64 first = period();
        _invoiceAndPay(p1, 10 * UNIT);
        vm.warp(block.timestamp + PERIOD);
        _invoiceAndPay(p1, 25 * UNIT);

        assertEq(period(), first + 1);
        assertEq(gross(first), 10 * UNIT);
        assertEq(gross(first + 1), 25 * UNIT);
    }

    function test_untouchedPeriodIsUninitialised() public view {
        assertEq(euint64.unwrap(books.grossRevenue(mid, period())), bytes32(0));
        assertEq(euint64.unwrap(books.creditRevenue(mid, period() + 5)), bytes32(0));
    }

    function test_merchantsHaveSeparateBooks() public {
        vm.prank(outsider);
        uint256 other = registry.register("Other Shop", outsider);
        assertEq(other, 2);

        _invoiceAndPay(p1, 10 * UNIT);
        assertEq(euint64.unwrap(books.grossRevenue(other, period())), bytes32(0));
    }

    // ------------------------------------------------------------ per-payer cap

    function test_payerCapLimitsCreditNotGross() public {
        // cap is 100: one payer paying 60 then 90 adds 150 gross but only 100 credit.
        _invoiceAndPay(p1, 60 * UNIT);
        _invoiceAndPay(p1, 90 * UNIT);
        assertEq(gross(period()), 150 * UNIT, "gross is the real revenue");
        assertEq(creditRev(period()), 100 * UNIT, "credit is capped per payer");
    }

    function test_payerCapIsPerPayer() public {
        _invoiceAndPay(p1, 150 * UNIT);
        _invoiceAndPay(p2, 150 * UNIT);
        assertEq(gross(period()), 300 * UNIT);
        assertEq(creditRev(period()), 200 * UNIT, "100 for each payer");
    }

    function test_payerCapResetsEveryPeriod() public {
        _invoiceAndPay(p1, 150 * UNIT);
        vm.warp(block.timestamp + PERIOD);
        _invoiceAndPay(p1, 150 * UNIT);
        assertEq(creditRev(period() - 1), 100 * UNIT);
        assertEq(creditRev(period()), 100 * UNIT);
    }

    function test_afterTheCapNothingMoreIsCredited() public {
        _invoiceAndPay(p1, 100 * UNIT);
        _invoiceAndPay(p1, 40 * UNIT);
        _invoiceAndPay(p1, 40 * UNIT);
        assertEq(gross(period()), 180 * UNIT);
        assertEq(creditRev(period()), 100 * UNIT);
    }

    function test_refundedPaymentAddsNothingToTheBooks() public {
        _fund(p1, 40 * UNIT);
        uint256 id = _invoice(p1, 40 * UNIT);
        _pay(p1, id, 39 * UNIT);
        assertEq(gross(period()), 0);
    }

    // ------------------------------------------------------------ distinct payers

    function test_distinctPayersCountsEachPayerOncePerPeriod() public {
        _invoiceAndPay(p1, 5 * UNIT);
        _invoiceAndPay(p1, 5 * UNIT);
        _invoiceAndPay(p2, 5 * UNIT);
        assertEq(books.distinctPayers(mid, period()), 2);
        assertEq(books.distinctPayersInWindow(mid, 7), 2);
    }

    function test_windowCountsAPayerOnceAcrossPeriods() public {
        _invoiceAndPay(p1, 5 * UNIT);
        vm.warp(block.timestamp + PERIOD);
        _invoiceAndPay(p1, 5 * UNIT);
        vm.warp(block.timestamp + PERIOD);
        _invoiceAndPay(p2, 5 * UNIT);

        assertEq(books.distinctPayersInWindow(mid, 7), 2, "p1 once, p2 once");
        assertEq(books.distinctPayersInWindow(mid, 1), 1, "only p2 in the latest period");
        assertEq(books.distinctPayersInWindow(mid, 2), 2, "p1 paid one period before p2");
    }

    function test_oldPayersFallOutOfTheWindow() public {
        _invoiceAndPay(p1, 5 * UNIT);
        _invoiceAndPay(p2, 5 * UNIT);
        vm.warp(block.timestamp + 3 * PERIOD);
        assertEq(books.distinctPayersInWindow(mid, 3), 0);
        assertEq(books.distinctPayersInWindow(mid, 4), 2);
    }

    function test_windowBoundsAreEnforced() public {
        vm.expectRevert(abi.encodeWithSelector(TillBooks.BadWindow.selector, 0));
        books.distinctPayersInWindow(mid, 0);
        vm.expectRevert(abi.encodeWithSelector(TillBooks.BadWindow.selector, 9));
        books.distinctPayersInWindow(mid, 9);
    }

    function test_distinctCountNeverUnderflowsWhenPayersMoveBetweenPeriods() public {
        for (uint256 i = 0; i < 5; i++) {
            _invoiceAndPay(p1, UNIT);
            _invoiceAndPay(p2, UNIT);
            vm.warp(block.timestamp + PERIOD);
        }
        assertEq(books.distinctPayersInWindow(mid, 8), 2);
    }

    // -------------------------------------------------------------- caller gating

    function test_onlyRouterCanBook() public {
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillBooks.OnlyRouter.selector, outsider));
        books.book(mid, p1, euint64.wrap(bytes32(0)), ebool.wrap(bytes32(0)));

        vm.prank(address(credit));
        vm.expectRevert(abi.encodeWithSelector(TillBooks.OnlyRouter.selector, address(credit)));
        books.book(mid, p1, euint64.wrap(bytes32(0)), ebool.wrap(bytes32(0)));
    }

    function test_onlyCreditCanReadTrailingRevenue() public {
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillBooks.OnlyCredit.selector, outsider));
        books.trailingCreditRevenue(mid, 7);

        vm.prank(address(router));
        vm.expectRevert(abi.encodeWithSelector(TillBooks.OnlyCredit.selector, address(router)));
        books.trailingCreditRevenue(mid, 7);
    }

    function test_wiringHappensOnceAndOnlyByTheAdmin() public {
        vm.prank(outsider);
        vm.expectRevert();
        books.wire(outsider, outsider);

        vm.prank(admin);
        vm.expectRevert(TillBooks.AlreadyWired.selector);
        books.wire(outsider, outsider);

        TillBooks fresh = new TillBooks(address(registry), admin);
        vm.prank(admin);
        vm.expectRevert(TillBooks.ZeroAddress.selector);
        fresh.wire(address(0), address(1));
    }

    function test_booksNeedARegistry() public {
        vm.expectRevert(TillBooks.ZeroAddress.selector);
        new TillBooks(address(0), admin);
    }

    // ------------------------------------------------------------------------ ACL

    function test_bucketAclIsMerchantOnly() public {
        _seedRevenue();
        euint64 g = books.grossRevenue(mid, period());
        euint64 c = books.creditRevenue(mid, period());
        for (uint256 i = 0; i < 2; i++) {
            euint64 h = i == 0 ? g : c;
            assertTrue(allowed(h, address(books)), "books keeps access");
            assertTrue(allowed(h, merchant), "merchant");
            assertFalse(allowed(h, lender), "lender");
            assertFalse(allowed(h, p1), "payer");
            assertFalse(allowed(h, outsider), "outsider");
            assertFalse(allowed(h, payout), "payout address");
            assertFalse(allowed(h, address(router)), "router has no standing access");
            assertFalse(allowed(h, address(credit)), "credit has no standing access");
            assertFalse(acl.isAllowedForDecryption(euint64.unwrap(h)), "not public");
        }
    }

    function test_merchantCannotReadAnotherMerchantsBooks() public {
        vm.prank(outsider);
        uint256 other = registry.register("Other Shop", outsider);
        _invoiceAndPay(p1, 10 * UNIT);
        euint64 g = books.grossRevenue(mid, period());
        assertFalse(allowed(g, outsider), "other merchant");
        assertEq(registry.merchantOwner(other), outsider);
    }

    // ---------------------------------------------------------------- registry

    function test_registerStoresNameAndPayout() public view {
        assertEq(registry.nameOf(mid), "Quiet Coffee");
        assertEq(registry.payoutOf(mid), payout);
        assertEq(registry.merchantOwner(mid), merchant);
        assertTrue(registry.isActive(mid));
        assertEq(registry.merchantCount(), 1);
    }

    function test_registerRejectsBadInput() public {
        vm.expectRevert(TillRegistry.BadName.selector);
        registry.register("", payout);
        vm.expectRevert(TillRegistry.ZeroAddress.selector);
        registry.register("x", address(0));
        vm.expectRevert(TillRegistry.BadName.selector);
        registry.register("0123456789012345678901234567890123456789012345678901234567890123456789", payout);
    }

    function test_onlyMerchantOwnerChangesPayout() public {
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillRegistry.NotMerchantOwner.selector, mid, outsider));
        registry.setPayout(mid, outsider);

        vm.prank(merchant);
        registry.setPayout(mid, p4);
        assertEq(registry.payoutOf(mid), p4);

        vm.prank(merchant);
        vm.expectRevert(TillRegistry.ZeroAddress.selector);
        registry.setPayout(mid, address(0));
    }

    function test_unknownMerchantReverts() public {
        vm.expectRevert(abi.encodeWithSelector(TillRegistry.UnknownMerchant.selector, 77));
        registry.merchantOwner(77);
    }

    function test_onlyAdminSuspendsMerchants() public {
        vm.prank(merchant);
        vm.expectRevert();
        registry.setMerchantActive(mid, false);
        vm.prank(admin);
        registry.setMerchantActive(mid, false);
        assertFalse(registry.isActive(mid));
    }

    function test_registryPausesRegistrations() public {
        vm.prank(admin);
        registry.pause();
        vm.expectRevert();
        registry.register("Another", payout);
        vm.prank(outsider);
        vm.expectRevert();
        registry.unpause();
    }

    function test_periodLengthIsFixedAtDeploy() public {
        assertEq(registry.PERIOD(), PERIOD);
        TillRegistry weekly = new TillRegistry(admin, 7 days, PER_PAYER_CAP);
        assertEq(weekly.PERIOD(), 7 days);
        assertEq(weekly.periodAt(7 days * 3 + 5), 3);
        vm.expectRevert(TillRegistry.BadParameter.selector);
        new TillRegistry(admin, 0, PER_PAYER_CAP);
        vm.expectRevert(TillRegistry.BadParameter.selector);
        new TillRegistry(admin, 1 days, 0);
    }
}
