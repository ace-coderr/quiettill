// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";

contract OpHarness is ZamaBscConfig {
    function ops(externalEuint64 a, externalEuint64 b, bytes calldata pa, bytes calldata pb, uint8 which) external {
        euint64 x = FHE.fromExternal(a, pa);
        euint64 y = FHE.fromExternal(b, pb);
        if (which == 0) FHE.add(x, y);
        else if (which == 1) FHE.sub(x, y);
        else if (which == 2) FHE.mulDiv(x, uint64(5000), uint64(10000));
        else if (which == 3) FHE.min(x, y);
        else if (which == 4) FHE.min(x, uint64(77));
        else if (which == 5) FHE.select(FHE.le(x, y), x, y);
        else if (which == 6) FHE.le(x, y);
        else if (which == 7) FHE.eq(x, uint64(0));
        else if (which == 8) FHE.select(FHE.asEbool(true), x, y);
        else if (which == 9) FHE.mul(x, uint64(5000));
        else if (which == 10) FHE.div(x, uint64(10000));
        else if (which == 11) FHE.ge(x, y);
        else if (which == 12) FHE.and(FHE.ge(x, y), FHE.not(FHE.asEbool(false)));
    }
}

contract TillOpCostTest is TestFhevm {
    function test_opCosts() public {
        OpHarness h = new OpHarness();
        string[13] memory n = ["add","sub","mulDiv(x,5000,10000)","min(x,y)","min(x,scalar)","le+select","le","eq(x,0)","select(const)","mul(x,scalar)","div(x,scalar)","ge","ge+not+and"];
        for (uint8 i = 0; i < 13; i++) {
            (externalEuint64 a, bytes memory p) = encryptUint64(100, address(h), address(this));
            (externalEuint64 b, bytes memory p2) = encryptUint64(200, address(h), address(this));
            resetHCU();
            h.ops(a, b, p, p2, i);
            FhevmHCUMeter memory m = lastHCU();
            console2.log(string.concat(n[i], " | tx=", vm.toString(m.transaction), " depth=", vm.toString(m.maxHandle)));
        }
    }
}
