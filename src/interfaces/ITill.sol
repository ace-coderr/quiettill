// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";

/// @notice The slice of an ERC-7984 token the Till contracts call.
/// @dev `confidentialTransfer(address,euint64)` needs the caller to be allowed on `amount` and the token to be
///      allowed on it too (FHE.allowTransient). It never reverts on a too-small balance: it moves an encrypted 0
///      and returns the amount actually moved, so callers must use the returned handle.
interface IConfidentialToken {
    function confidentialTransfer(address to, euint64 amount) external returns (euint64 transferred);
}

interface ITillRegistry {
    function merchantOwner(uint256 merchantId) external view returns (address);
    function payoutOf(uint256 merchantId) external view returns (address);
    function isActive(uint256 merchantId) external view returns (bool);
    function currentPeriod() external view returns (uint64);
    function PER_PAYER_CAP() external view returns (uint64);
}

interface ITillBooks {
    function book(uint256 merchantId, address payer, euint64 amount, ebool ok) external;
    function trailingCreditRevenue(uint256 merchantId, uint64 nPeriods) external returns (euint64);
    function distinctPayersInWindow(uint256 merchantId, uint64 nPeriods) external view returns (uint32);
}

interface ITillCredit {
    function isActive(uint256 merchantId) external view returns (bool);
    function lender() external view returns (address);
    function applyRepayment(uint256 merchantId, euint64 amount, ebool ok) external returns (euint64 holdback);
}

interface ITillEscrow {
    function record(uint256 merchantId, euint64 amount) external;
}
