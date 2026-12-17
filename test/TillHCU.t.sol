// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";
import {Plaintexts} from "@fhevm/forge/LibPlaintexts.sol";
import {TillBase} from "./TillBase.t.sol";
import {TillCredit} from "../src/TillCredit.sol";

/// @notice Measures homomorphic complexity units (HCU) of every state-changing Till entry point, as full
///         transactions. The live BSC testnet caps are 20,000,000 HCU per transaction and 5,000,000 HCU of
///         sequential depth per transaction; anything above 5M is flagged.
contract TillHCUTest is TillBase {
    uint256 internal constant FLAG = 5_000_000;
    uint256 internal constant TX_CAP = 20_000_000;
    uint256 internal constant DEPTH_CAP = 5_000_000;

    string[] internal names;
    uint256[] internal txs;
    uint256[] internal depths;

    function _record(string memory name) internal {
        FhevmHCUMeter memory m = lastHCU();
        names.push(name);
        txs.push(m.transaction);
        depths.push(m.maxHandle);
        assertLe(m.transaction, TX_CAP, string.concat(name, ": over the 20M per-tx cap"));
        assertLe(m.maxHandle, DEPTH_CAP, string.concat(name, ": over the 5M depth cap"));
    }

    function test_hcuTable() public {
        // ---- register / postTerms: no homomorphic operations at all.
        resetHCU();
        vm.prank(outsider);
        registry.register("Measure Shop", payout);
        _record("TillRegistry.register");

        // ---- lender deposit (token transferAndCall + TillCredit hook).
        token.mint(lender, 1000 * UNIT);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(1000 * UNIT, address(token), lender);
        resetHCU();
        vm.prank(lender);
        token.confidentialTransferAndCall(address(credit), ext, proof, "");
        _record("lender deposit (token + TillCredit hook)");

        resetHCU();
        _postTerms(_terms());
        _record("TillCredit.postTerms");

        // ---- invoices
        (ext, proof) = encryptUint64(40 * UNIT, address(router), merchant);
        resetHCU();
        vm.prank(merchant);
        router.createInvoice(mid, p1, ext, proof);
        _record("TillRouter.createInvoice");

        // ---- payment, first of the month: books are cold, no advance.
        _fund(p1, 40 * UNIT);
        (ext, proof) = encryptUint64(40 * UNIT, address(token), p1);
        resetHCU();
        vm.prank(p1);
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, uint256(1)));
        _record("pay invoice, no advance (token + router hook)");

        // ---- underpayment (refund path)
        _fund(p2, 40 * UNIT);
        uint256 id2 = _invoice(p2, 40 * UNIT);
        (ext, proof) = encryptUint64(10 * UNIT, address(token), p2);
        resetHCU();
        vm.prank(p2);
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, id2));
        _record("pay invoice, underpayment refunded");

        // ---- complete the revenue so a draw is possible
        _pay(p2, id2, 40 * UNIT);
        _invoiceAndPay(p3, 40 * UNIT);

        // ---- preview of the limit (same computation as the draw, up to the limit)
        resetHCU();
        vm.prank(merchant);
        credit.previewLimit(mid);
        _record("TillCredit.previewLimit");

        // ---- draw, with every bucket of the 7-period window holding revenue (worst case for the trailing sum)
        for (uint256 i = 0; i < 6; i++) {
            vm.warp(block.timestamp + 1 days);
            _invoiceAndPay(p1, 10 * UNIT);
        }
        (ext, proof) = encryptUint64(50 * UNIT, address(credit), merchant);
        resetHCU();
        vm.prank(merchant);
        credit.requestDraw(mid, ext, proof);
        _record("TillCredit.requestDraw");

        // ---- payment with an active advance (holdback path)
        _fund(p4, 40 * UNIT);
        uint256 id4 = _invoice(p4, 40 * UNIT);
        (ext, proof) = encryptUint64(40 * UNIT, address(token), p4);
        resetHCU();
        vm.prank(p4);
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, id4));
        _record("pay invoice, active advance (holdback path)");

        // ---- close check and lender withdrawal
        resetHCU();
        vm.prank(merchant);
        credit.requestClose(mid);
        _record("TillCredit.requestClose");
        {
            bytes32[] memory hs = new bytes32[](1);
            hs[0] = credit.advanceOf(mid).pendingClose;
            (Plaintexts memory cpt, bytes memory cproof) = decryptPublicWithSignatures(hs);
            resetHCU();
            credit.closeZeroAdvance(mid, cpt.boolAt(0), cproof);
            _record("TillCredit.closeZeroAdvance");
        }
        (ext, proof) = encryptUint64(5 * UNIT, address(credit), lender);
        resetHCU();
        vm.prank(lender);
        credit.withdrawUnused(ext, proof);
        _record("TillCredit.withdrawUnused");

        // ---- checkpoint and finalize
        vm.warp(block.timestamp + 1 days);
        resetHCU();
        credit.checkpoint(mid);
        _record("TillCredit.checkpoint");

        TillCredit.Advance memory a = credit.advanceOf(mid);
        (Plaintexts memory pt, bytes memory pf) = decryptPublicWithSignatures(a.pendingBehind, a.pendingRepaid);
        resetHCU();
        credit.finalizeCheckpoint(mid, pt.boolAt(0), pt.boolAt(1), pf);
        _record("TillCredit.finalizeCheckpoint");

        // ---- settlement
        vm.warp(block.timestamp + SETTLEMENT_WINDOW);
        resetHCU();
        escrow.settle();
        _record("TillEscrow.settle");

        console2.log("");
        console2.log("HCU per transaction (live caps: 20,000,000 per tx, 5,000,000 depth)");
        console2.log("----------------------------------------------------------------------");
        for (uint256 i = 0; i < names.length; i++) {
            console2.log(
                string.concat(names[i], " | tx=", vm.toString(txs[i]), " depth=", vm.toString(depths[i]), txs[i] > FLAG ? " | FLAG over 5M" : "")
            );
        }
    }
}
