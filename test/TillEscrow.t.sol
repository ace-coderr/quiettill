// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";
import {TillBase} from "./TillBase.t.sol";
import {TillEscrow} from "../src/TillEscrow.sol";

contract TillEscrowTest is TillBase {
    function _advanceWithHoldbacks() internal {
        _openAdvance(50 * UNIT); // debt 55
        _invoiceAndPay(p4, 40 * UNIT); // holdback 8
        _invoiceAndPay(p4, 20 * UNIT); // holdback 4
    }

    function test_settleBeforeTheWindowReverts() public {
        _advanceWithHoldbacks();
        uint64 earliest = escrow.lastSettledAt() + SETTLEMENT_WINDOW;
        vm.expectRevert(abi.encodeWithSelector(TillEscrow.SettlementNotDue.selector, earliest));
        escrow.settle();
    }

    function test_settlePaysThePooledHoldbacksToTheLender() public {
        _advanceWithHoldbacks();
        uint256 epochBefore = escrow.epoch();
        vm.warp(block.timestamp + SETTLEMENT_WINDOW);

        vm.prank(outsider); // anyone may call
        escrow.settle();

        assertEq(escrow.epoch(), epochBefore + 1);
        euint64 settled = escrow.settledAmount(epochBefore);
        assertEq(dec(settled, address(escrow), lenderKey), 12 * UNIT, "8 + 4");
        assertEq(balanceOf(lender, lenderKey), 12 * UNIT, "lender holds the holdbacks");
    }

    function test_settleOnlyOncePerWindow() public {
        _advanceWithHoldbacks();
        vm.warp(block.timestamp + SETTLEMENT_WINDOW);
        escrow.settle();
        uint64 earliest = escrow.lastSettledAt() + SETTLEMENT_WINDOW;
        vm.expectRevert(abi.encodeWithSelector(TillEscrow.SettlementNotDue.selector, earliest));
        escrow.settle();
        vm.warp(block.timestamp + SETTLEMENT_WINDOW - 1);
        vm.expectRevert(abi.encodeWithSelector(TillEscrow.SettlementNotDue.selector, earliest));
        escrow.settle();
    }

    function test_emptyEpochSettlesWithoutATransfer() public {
        vm.warp(block.timestamp + SETTLEMENT_WINDOW);
        uint256 e = escrow.epoch();
        escrow.settle();
        assertEq(escrow.epoch(), e + 1);
        assertEq(euint64.unwrap(escrow.settledAmount(e)), bytes32(0));
    }

    function test_holdbacksOfLaterEpochsAreSettledSeparately() public {
        _openAdvance(50 * UNIT);
        _invoiceAndPay(p4, 40 * UNIT); // 8 in epoch 0
        uint256 first = escrow.epoch();
        vm.warp(block.timestamp + SETTLEMENT_WINDOW);
        escrow.settle();

        _invoiceAndPay(p4, 20 * UNIT); // 4 in epoch 1
        uint256 second = escrow.epoch();
        assertEq(second, first + 1);
        vm.warp(block.timestamp + SETTLEMENT_WINDOW);
        escrow.settle();

        assertEq(dec(escrow.settledAmount(first), address(escrow), lenderKey), 8 * UNIT);
        assertEq(dec(escrow.settledAmount(second), address(escrow), lenderKey), 4 * UNIT);
        assertEq(balanceOf(lender, lenderKey), 12 * UNIT);
        assertEq(dec(escrow.escrowOf(mid, first), address(escrow), merchantKey), 8 * UNIT);
        assertEq(dec(escrow.escrowOf(mid, second), address(escrow), merchantKey), 4 * UNIT);
    }

    // ----------------------------------------------------------------------- ACL

    /// @dev Merchant 1 repays 12 through holdbacks; a second merchant (owned by `outsider`) repays 4 in the same epoch.
    function _twoMerchantsInOneEpoch() internal returns (uint256 m1, uint256 m2) {
        _advanceWithHoldbacks();
        m1 = mid;

        address merchantOne = merchant;
        uint256 keyOne = merchantKey;
        vm.prank(outsider);
        m2 = registry.register("Second Shop", address(0xBEEF));
        mid = m2;
        merchant = outsider;
        merchantKey = outsiderKey;
        _openAdvance(50 * UNIT);
        _invoiceAndPay(p4, 20 * UNIT); // holdback 4
        mid = m1;
        merchant = merchantOne;
        merchantKey = keyOne;
    }

    function test_escrowAcl() public {
        (uint256 m1, uint256 m2) = _twoMerchantsInOneEpoch();
        uint256 e = escrow.epoch();
        euint64 one = escrow.escrowOf(m1, e);
        euint64 two = escrow.escrowOf(m2, e);
        euint64 pooled = escrow.pooledOf(e);

        assertEq(dec(one, address(escrow), merchantKey), 12 * UNIT);
        assertEq(dec(two, address(escrow), outsiderKey), 4 * UNIT);

        assertTrue(allowed(one, merchant), "merchant sees its own escrow");
        assertFalse(allowed(one, outsider), "another merchant does not");
        assertFalse(allowed(one, lender), "lender never sees a merchant escrow");
        assertFalse(allowed(one, p4));
        assertTrue(allowed(two, outsider));
        assertFalse(allowed(two, merchant));
        assertFalse(allowed(two, lender));

        assertTrue(allowed(pooled, address(escrow)));
        assertFalse(allowed(pooled, lender), "lender cannot read the pool before settlement");
        assertFalse(allowed(pooled, merchant), "merchant cannot read the pool");
        assertFalse(allowed(pooled, outsider));
        assertFalse(acl.isAllowedForDecryption(euint64.unwrap(pooled)));
    }

    function test_afterSettlementTheLenderSeesOnlyTheSettledAmount() public {
        (uint256 m1, uint256 m2) = _twoMerchantsInOneEpoch();
        uint256 e = escrow.epoch();
        euint64 one = escrow.escrowOf(m1, e);
        euint64 two = escrow.escrowOf(m2, e);
        euint64 pooled = escrow.pooledOf(e);
        vm.warp(block.timestamp + SETTLEMENT_WINDOW);
        escrow.settle();

        euint64 settled = escrow.settledAmount(e);
        assertEq(dec(settled, address(escrow), lenderKey), 16 * UNIT, "12 + 4 pooled");
        assertTrue(allowed(settled, lender));
        assertFalse(allowed(settled, merchant));
        assertFalse(allowed(settled, outsider));
        assertFalse(allowed(one, lender), "per-merchant escrow stays hidden from the lender");
        assertFalse(allowed(two, lender));
        assertFalse(allowed(pooled, lender), "the pool handle itself stays closed too");
        assertTrue(allowed(one, merchant));
        assertEq(balanceOf(lender, lenderKey), 16 * UNIT);
    }

    // ------------------------------------------------------------ gating & admin

    function test_recordOnlyFromTheRouter() public {
        vm.prank(outsider);
        vm.expectRevert(abi.encodeWithSelector(TillEscrow.OnlyRouter.selector, outsider));
        escrow.record(mid, euint64.wrap(bytes32(0)));

        vm.prank(address(credit));
        vm.expectRevert(abi.encodeWithSelector(TillEscrow.OnlyRouter.selector, address(credit)));
        escrow.record(mid, euint64.wrap(bytes32(0)));
    }

    function test_wiringHappensOnceAndOnlyByTheAdmin() public {
        vm.prank(outsider);
        vm.expectRevert();
        escrow.wire(outsider, address(credit));
        vm.prank(admin);
        vm.expectRevert(TillEscrow.AlreadyWired.selector);
        escrow.wire(outsider, address(credit));
    }

    function test_settleBeforeWiringReverts() public {
        TillEscrow fresh = new TillEscrow(address(token), address(registry), admin, 1 days);
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(TillEscrow.NotWired.selector);
        fresh.settle();
    }

    function test_escrowTakesTheLenderFromTheCreditContract() public view {
        assertEq(escrow.lender(), lender);
        assertEq(escrow.router(), address(router));
    }

    function test_constructorRejectsBadArguments() public {
        vm.expectRevert(TillEscrow.ZeroAddress.selector);
        new TillEscrow(address(0), address(registry), admin, 1 days);
        vm.expectRevert(TillEscrow.BadParameter.selector);
        new TillEscrow(address(token), address(registry), admin, 0);
    }

    function test_pausedEscrowCannotSettle() public {
        _advanceWithHoldbacks();
        vm.warp(block.timestamp + SETTLEMENT_WINDOW);
        vm.prank(admin);
        escrow.pause();
        vm.expectRevert();
        escrow.settle();
        vm.prank(outsider);
        vm.expectRevert();
        escrow.unpause();
        vm.prank(admin);
        escrow.unpause();
        escrow.settle();
    }
}
