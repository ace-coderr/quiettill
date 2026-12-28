// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";
import {
    IConfidentialToken,
    ITillRegistry,
    ITillBooks,
    ITillCredit,
    ITillEscrow
} from "./interfaces/ITill.sol";

/// @title TillRouter
/// @notice Payment entry point. Payers pay an invoice with
///         `token.confidentialTransferAndCall(router, amount, abi.encode(merchantId, invoiceId))`.
/// @dev Every state change is gated by the encrypted `ok = amount >= invoice && !alreadyPaid` through a select, and
///      `ok` is returned to the token, which refunds the whole transfer when it is false. Because the router forwards
///      nothing when `ok` is false, the refund always finds the full amount in the router's balance.
///
///      Roles: `owner` (admin) can pause; the router has no other privileged function. Only the token may call the
///      hook; only a merchant owner may create invoices for its merchant.
///
///      ACL: invoice amount and paid flag are decryptable by the merchant owner and the designated payer only.
contract TillRouter is ZamaBscConfig, Ownable, Pausable, ReentrancyGuard, IERC7984Receiver {
    struct Invoice {
        euint64 amount;
        ebool paid;
        address payer;
        bool exists;
    }

    IConfidentialToken public immutable token;
    ITillRegistry public immutable registry;
    ITillBooks public immutable books;
    ITillCredit public immutable credit;
    ITillEscrow public immutable escrow;

    mapping(uint256 merchantId => uint256) public invoiceCount;
    mapping(uint256 merchantId => mapping(uint256 invoiceId => Invoice)) private _invoices;

    event InvoiceCreated(uint256 indexed merchantId, uint256 indexed invoiceId, address indexed payer);
    /// @dev Emitted for every payment attempt. `paidHandle` is the encrypted paid flag: only its holders (merchant and
    ///      payer) can tell whether the attempt succeeded or was refunded.
    event InvoicePaid(uint256 indexed merchantId, uint256 indexed invoiceId, address indexed payer, bytes32 paidHandle);

    error ZeroAddress();
    error OnlyToken(address caller);
    error OnlyMerchantOwner(uint256 merchantId, address caller);
    error MerchantInactive(uint256 merchantId);
    error UnknownInvoice(uint256 merchantId, uint256 invoiceId);
    error WrongPayer(address expected, address actual);

    constructor(address token_, address registry_, address books_, address credit_, address escrow_, address admin)
        Ownable(admin)
    {
        if (
            token_ == address(0) || registry_ == address(0) || books_ == address(0) || credit_ == address(0)
                || escrow_ == address(0)
        ) revert ZeroAddress();
        token = IConfidentialToken(token_);
        registry = ITillRegistry(registry_);
        books = ITillBooks(books_);
        credit = ITillCredit(credit_);
        escrow = ITillEscrow(escrow_);
    }

    // ------------------------------------------------------------------ invoices

    /// @notice Merchant creates an invoice with an encrypted amount. `payer` is optional: a designated payer can read the
    ///         amount and the paid flag and is the only wallet allowed to pay. Naming the payer is the private choice.
    ///         With `address(0)` the invoice is open: anyone can pay it and only the merchant is granted the stored amount
    ///         (the merchant shares it with the customer itself). An open amount is not secret from someone determined:
    ///         each sender can read the result of its own attempt, underpayments are refunded, so it can be found by
    ///         raising payments until one succeeds.
    /// @dev `amountInput` must be encrypted for this contract and the caller.
    function createInvoice(uint256 merchantId, address payer, externalEuint64 amountInput, bytes calldata proof)
        external
        whenNotPaused
        returns (uint256 invoiceId)
    {
        if (registry.merchantOwner(merchantId) != msg.sender) revert OnlyMerchantOwner(merchantId, msg.sender);
        if (!registry.isActive(merchantId)) revert MerchantInactive(merchantId);
        euint64 amount = FHE.fromExternal(amountInput, proof);
        ebool paid = FHE.asEbool(false);

        invoiceId = ++invoiceCount[merchantId];
        _invoices[merchantId][invoiceId] = Invoice({amount: amount, paid: paid, payer: payer, exists: true});

        FHE.allowThis(amount);
        FHE.allow(amount, msg.sender);
        if (payer != address(0)) FHE.allow(amount, payer);

        FHE.allowThis(paid);
        FHE.allow(paid, msg.sender);
        if (payer != address(0)) FHE.allow(paid, payer);

        emit InvoiceCreated(merchantId, invoiceId, payer);
    }

    // ---------------------------------------------------------------------- hook

    /// @inheritdoc IERC7984Receiver
    function onConfidentialTransferReceived(address, address from, euint64 amount, bytes calldata data)
        external
        nonReentrant
        whenNotPaused
        returns (ebool ok)
    {
        if (msg.sender != address(token)) revert OnlyToken(msg.sender);

        (uint256 merchantId, uint256 invoiceId) = abi.decode(data, (uint256, uint256));
        Invoice storage inv = _invoices[merchantId][invoiceId];
        if (!inv.exists) revert UnknownInvoice(merchantId, invoiceId);
        if (inv.payer != address(0) && from != inv.payer) revert WrongPayer(inv.payer, from);
        if (!registry.isActive(merchantId)) revert MerchantInactive(merchantId);

        ok = FHE.and(FHE.ge(amount, inv.amount), FHE.not(inv.paid));

        bytes32 paidHandle = _markPaid(inv, ok, registry.merchantOwner(merchantId), from);
        _forward(merchantId, amount, ok);

        FHE.allowTransient(amount, address(books));
        FHE.allowTransient(ok, address(books));
        books.book(merchantId, from, amount, ok);

        FHE.allowTransient(ok, msg.sender);
        emit InvoicePaid(merchantId, invoiceId, from, paidHandle);
    }

    // --------------------------------------------------------------------- views

    function invoiceOf(uint256 merchantId, uint256 invoiceId)
        external
        view
        returns (address payer, bool exists, euint64 amount, ebool paid)
    {
        Invoice storage inv = _invoices[merchantId][invoiceId];
        return (inv.payer, inv.exists, inv.amount, inv.paid);
    }

    // --------------------------------------------------------------------- admin

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ------------------------------------------------------------------- private

    /// @dev Returns the handle the payer reads to learn the outcome. For a designated payer that is the invoice paid flag.
    ///      For an open invoice the paid flag may already be true because of someone else, so the payer gets this
    ///      attempt's own `ok` flag instead (the merchant can read both).
    function _markPaid(Invoice storage inv, ebool ok, address merchantOwner, address from) private returns (bytes32) {
        ebool paid = FHE.or(inv.paid, ok);
        inv.paid = paid;
        FHE.allowThis(paid);
        FHE.allow(paid, merchantOwner);
        if (inv.payer != address(0)) {
            FHE.allow(paid, inv.payer);
            return FHE.toBytes32(paid);
        }
        FHE.allowThis(ok);
        FHE.allow(ok, merchantOwner);
        FHE.allow(ok, from);
        return FHE.toBytes32(ok);
    }

    /// @dev Splits a payment into holdback (to escrow) and net (to the merchant payout), all gated by `ok`.
    ///      net = amount - holdback cannot underflow: TillCredit guarantees holdback <= amount.
    function _forward(uint256 merchantId, euint64 amount, ebool ok) private {
        bool advance = credit.isActive(merchantId);

        euint64 holdback;
        euint64 net = amount;
        if (advance) {
            FHE.allowTransient(amount, address(credit));
            FHE.allowTransient(ok, address(credit));
            holdback = credit.applyRepayment(merchantId, amount, ok);
            net = FHE.sub(amount, holdback);
        }

        net = FHE.select(ok, net, FHE.asEuint64(0));
        FHE.allowTransient(net, address(token));
        token.confidentialTransfer(registry.payoutOf(merchantId), net);

        if (advance) {
            FHE.allowTransient(holdback, address(token));
            euint64 moved = token.confidentialTransfer(address(escrow), holdback);
            FHE.allowTransient(moved, address(escrow));
            escrow.record(merchantId, moved);
        }
    }
}
