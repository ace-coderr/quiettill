// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";

/// @dev The receiver callback of OpenZeppelin confidential contracts v0.6.0-rc.0: it returns its own selector.
interface ISelectorReceiver {
    function onConfidentialTransferReceived(address operator, address from, euint64 amount, bytes calldata data)
        external
        returns (bytes4);
}

/// @dev A local stand-in for a token of that version, used to test the deploy script's token check. It accepts or
///      rejects a receiver the new way and never refunds by itself. It moves no balances.
contract SelectorCallbackToken {
    error ERC7984InvalidReceiver(address receiver);

    function confidentialTransferAndCall(address to, euint64 amount, bytes calldata data) external returns (euint64) {
        if (to.code.length > 0) {
            bytes4 answer = ISelectorReceiver(to).onConfidentialTransferReceived(msg.sender, msg.sender, amount, data);
            if (answer != ISelectorReceiver.onConfidentialTransferReceived.selector) revert ERC7984InvalidReceiver(to);
        }
        return amount;
    }
}
