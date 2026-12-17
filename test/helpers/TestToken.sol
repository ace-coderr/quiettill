// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @dev Real OpenZeppelin ERC-7984 (same implementation family as the cUSDCMock wrapper) with a public mint, so the
///      cleartext test stack exercises the genuine transfer / receiver-hook / refund logic.
contract TestToken is ZamaBscConfig, ERC7984 {
    constructor() ERC7984("Test cUSDC", "tcUSDC", "") {}

    function mint(address to, uint64 amount) external {
        _mint(to, FHE.asEuint64(amount));
    }
}
