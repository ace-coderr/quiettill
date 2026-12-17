// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";

/// @title TillProbe
/// @notice Phase 0 probe: receives ERC-7984 confidential transfers through the receiver hook,
///         keeps an encrypted amount per sender and an encrypted running total.
/// @dev Only the configured ERC-7984 token may call the hook. The token hands this contract the
///      `amount` handle with transient ACL access, so there is no user-supplied external input here
///      and therefore no `FHE.fromExternal` call: the amount was already verified by the token.
contract TillProbe is ZamaBscConfig, IERC7984Receiver {
    /// @notice Account allowed to decrypt the running total and every per-sender amount.
    address public immutable owner;

    /// @notice The only ERC-7984 token whose transfers this probe accepts.
    address public immutable token;

    mapping(address sender => euint64) private _received;
    euint64 private _total;

    error UnauthorizedToken(address caller);
    error ZeroAddress();

    event Received(address indexed from);

    constructor(address owner_, address token_) {
        if (owner_ == address(0) || token_ == address(0)) revert ZeroAddress();
        owner = owner_;
        token = token_;
    }

    /// @inheritdoc IERC7984Receiver
    /// @dev Both running sums are overflow-guarded: on overflow nothing is stored and the hook returns
    ///      an encrypted `false`, which makes the token refund the transfer.
    function onConfidentialTransferReceived(
        address, /* operator */
        address from,
        euint64 amount,
        bytes calldata /* data */
    ) external returns (ebool) {
        if (msg.sender != token) revert UnauthorizedToken(msg.sender);
        emit Received(from);

        euint64 prevSender = _received[from];
        euint64 prevTotal = _total;

        euint64 newSender = FHE.add(prevSender, amount);
        euint64 newTotal = FHE.add(prevTotal, amount);

        // Unsigned wrap-around check: a sum smaller than an addend means it overflowed.
        // `prevSender` and `prevTotal` may be uninitialized (never written); FHE ops treat that as 0.
        ebool fine = FHE.and(FHE.ge(newSender, amount), FHE.ge(newTotal, amount));

        // select(fine, new, old): the library reads an uninitialized `old` as 0.
        euint64 storedSender = FHE.select(fine, newSender, prevSender);
        euint64 storedTotal = FHE.select(fine, newTotal, prevTotal);

        _received[from] = storedSender;
        _total = storedTotal;

        // The contract must keep access to its own state; the sender may read their own amount;
        // the owner may read both.
        FHE.allowThis(storedSender);
        FHE.allow(storedSender, from);
        FHE.allow(storedSender, owner);

        FHE.allowThis(storedTotal);
        FHE.allow(storedTotal, owner);

        // The token reads the callback result to decide on a refund.
        FHE.allowTransient(fine, msg.sender);

        return fine;
    }

    /// @notice Encrypted amount received from `sender`. Readable by `sender`, `owner` and this contract.
    function receivedOf(address sender) external view returns (euint64) {
        return _received[sender];
    }

    /// @notice Encrypted running total of everything received. Readable by `owner` and this contract.
    function total() external view returns (euint64) {
        return _total;
    }
}
