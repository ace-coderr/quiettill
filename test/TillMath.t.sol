// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";

/// @dev Both ways of computing the debt, on the same ciphertext.
contract DebtHarness is ZamaBscConfig {
    euint64 public oldWay;
    euint64 public newWay;

    function compute(externalEuint64 input, bytes calldata proof, uint64 factorBps) external {
        euint64 approved = FHE.fromExternal(input, proof);
        oldWay = FHE.mulDiv(approved, factorBps, uint64(10_000));
        newWay = FHE.div(FHE.mul(approved, factorBps), uint64(10_000));
        FHE.allowThis(oldWay);
        FHE.allow(oldWay, msg.sender);
        FHE.allowThis(newWay);
        FHE.allow(newWay, msg.sender);
    }
}

/// @notice TillCredit computes the debt as div(mul(approved, factor), 10000) instead of mulDiv. The two agree for
///         every amount its terms allow (approved * factor fits in 64 bits).
contract TillMathTest is TestFhevm {
    DebtHarness internal h;
    address internal who;
    uint256 internal key;

    function setUp() public override {
        super.setUp();
        h = new DebtHarness();
        (who, key) = makeAddrAndKey("who");
    }

    function _both(uint64 approved, uint64 factorBps) internal {
        (externalEuint64 ext, bytes memory proof) = encryptUint64(approved, address(h), who);
        vm.prank(who);
        h.compute(ext, proof, factorBps);
        uint64 expected = uint64(uint256(approved) * factorBps / 10_000);
        assertEq(decrypt(h.oldWay(), address(h), key), expected, "mulDiv");
        assertEq(decrypt(h.newWay(), address(h), key), expected, "div(mul)");
    }

    function testFuzz_newDebtFormulaMatchesTheOldOne(uint64 approved, uint16 factorBps) public {
        uint64 factor = uint64(bound(factorBps, 10_000, 20_000));
        approved = uint64(bound(approved, 0, type(uint64).max / factor));
        _both(approved, factor);
    }

    function test_newDebtFormulaAtTheBound() public {
        _both(type(uint64).max / 20_000, 20_000);
        _both(type(uint64).max / 11_000, 11_000);
        _both(type(uint64).max / 10_000, 10_000);
        _both(0, 11_000);
        _both(1, 19_999);
    }
}
