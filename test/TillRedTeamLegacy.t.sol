// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TillBase} from "./TillBase.t.sol";
import {ProofDeskV1} from "./legacy/ProofDeskV1.sol";

/// @notice The red-team finding RT-A, shown on the desk that was live before the fix (calendar-day limits).
contract TillRedTeamLegacyTest is TillBase {
    function test_v1DoubledTheRateAtMidnight() public {
        ProofDeskV1 old = new ProofDeskV1(address(registry), address(books), 1 days, 3, 2 days);
        address verifier = makeAddr("verifier");
        _seedRevenue();
        vm.warp((block.timestamp / 1 days + 1) * 1 days - 60);

        uint256 a = _askOld(old, verifier, 0);
        _approveOld(old, a);
        vm.warp(block.timestamp + 120);
        uint256 b = _askOld(old, verifier, 3);
        _approveOld(old, b);
        // Both approvals succeeded inside two minutes: the per-day limit was only a calendar bucket.
        assertEq(uint8(old.proofOf(b).status), uint8(ProofDeskV1.Status.Approved), "v1 answered the same verifier twice in two minutes");
    }

    function _askOld(ProofDeskV1 d, address who, uint8 rung) internal returns (uint256 id) {
        vm.prank(who);
        id = d.request(mid, 7, rung);
    }

    function _approveOld(ProofDeskV1 d, uint256 id) internal {
        bytes32[] memory hs = d.missingGrants(mid, 7);
        for (uint256 i; i < hs.length; i++) {
            vm.prank(merchant);
            acl.allow(hs[i], address(d));
        }
        vm.prank(merchant);
        d.approve(id);
    }
}
