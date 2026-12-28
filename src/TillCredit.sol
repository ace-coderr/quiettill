// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";
import {IConfidentialToken, ITillRegistry, ITillBooks} from "./interfaces/ITill.sol";

/// @title TillCredit
/// @notice Single-lender revenue-based advances against a merchant's encrypted, per-payer-capped revenue.
/// @dev Roles: `lender` posts terms and is the only account whose deposits are accepted; `owner` (admin) pauses and
///      wires the router once. Terms are PUBLIC and snapshotted into each advance, so a later change never alters
///      an advance already drawn.
///
///      Plaintext on purpose: all terms (the merchant must be able to verify what it agreed to), the distinct-payer
///      gate, the advance status and the checkpoint schedule. Encrypted: draw, limit, approved, debt, repaid.
///
///      Overflow note: debt = (approved * factorBps) / 10000 multiplies in 64 bits before it divides (cheaper in HCU
///      depth than mulDiv). approved <= limit <= cap, and `postTerms` requires cap * factorBps to fit in 64 bits, so
///      the product can never wrap.
contract TillCredit is ZamaBscConfig, Ownable, Pausable, ReentrancyGuard, IERC7984Receiver {
    enum Status {
        None,
        OnSchedule,
        Behind,
        Repaid,
        Default
    }

    struct Terms {
        uint16 rateBps; // advance limit = rateBps of trailing credit revenue
        uint16 factorBps; // debt = approved * factorBps / 10000 (>= 10000)
        uint16 holdbackBps; // share of every payment held back to repay debt
        uint16 windowPeriods; // trailing window, in registry periods (includes the current one)
        uint16 termCheckpoints; // number of checkpoints in the term
        uint32 minDistinctPayers; // distinct payers required in the window
        uint32 checkpointLength; // seconds between checkpoints
        uint64 cap; // hard ceiling of one advance, token base units
        uint64 minRepayment; // least that must be repaid per checkpoint (PUBLIC: see README for why)
        bool posted;
    }

    struct Advance {
        Status status;
        bool pending; // a checkpoint was opened and not yet finalized
        uint16 checkpointIndex; // checkpoints opened so far
        uint16 behindStreak;
        uint16 holdbackBps; // snapshot
        uint16 termCheckpoints; // snapshot
        uint32 checkpointLength; // snapshot
        uint64 minRepayment; // snapshot
        uint64 nextCheckpointAt;
        bytes32 pendingBehind;
        bytes32 pendingRepaid;
        bytes32 pendingClose; // handle of eq(debt, 0) while a close check is open
    }

    uint256 private constant BPS = 10_000;

    IConfidentialToken public immutable token;
    ITillRegistry public immutable registry;
    ITillBooks public immutable books;
    address public immutable lender;
    address public router;

    Terms private _terms;
    mapping(uint256 merchantId => Advance) private _advances;
    mapping(uint256 merchantId => euint64) private _debt;
    mapping(uint256 merchantId => euint64) private _repaid; // repaid since the last checkpoint
    mapping(uint256 merchantId => euint64) private _limit;
    mapping(uint256 merchantId => euint64) private _approved;
    euint64 private _deposited; // everything the lender ever deposited
    euint64 private _free; // liquidity not lent out: deposits - advances paid - withdrawals

    event TermsPosted(uint16 rateBps, uint16 factorBps, uint16 holdbackBps, uint64 cap, uint16 windowPeriods, uint32 minDistinctPayers, uint32 checkpointLength, uint16 termCheckpoints, uint64 minRepayment);
    event Deposited(address indexed lender);
    event Withdrawn(address indexed lender, bytes32 movedHandle);
    event LimitPreviewed(uint256 indexed merchantId, bytes32 limitHandle);
    event Holdback(uint256 indexed merchantId, bytes32 holdbackHandle);
    event CloseRequested(uint256 indexed merchantId, bytes32 zeroHandle);
    event AdvanceClosed(uint256 indexed merchantId, bool wasZero);
    event DrawRequested(uint256 indexed merchantId);
    event CheckpointOpened(uint256 indexed merchantId, uint16 index, bytes32 behindHandle, bytes32 repaidHandle);
    event CheckpointFinalized(uint256 indexed merchantId, uint16 index, Status status, bool behind, bool repaid);
    event Wired(address router);

    error ZeroAddress();
    error AlreadyWired();
    error OnlyToken(address caller);
    error OnlyRouter(address caller);
    error OnlyLender(address caller);
    error OnlyMerchantOwner(uint256 merchantId, address caller);
    error MerchantInactive(uint256 merchantId);
    error BadTerms();
    error TermsNotPosted();
    error AdvanceNotAllowed(uint256 merchantId, Status status);
    error NotEnoughDistinctPayers(uint32 have, uint32 need);
    error NoActiveAdvance(uint256 merchantId);
    error CheckpointNotDue(uint256 merchantId, uint64 nextCheckpointAt);
    error CheckpointPending(uint256 merchantId);
    error NoCheckpointPending(uint256 merchantId);
    error ClosePending(uint256 merchantId);
    error NoClosePending(uint256 merchantId);

    constructor(address token_, address registry_, address books_, address lender_, address admin) Ownable(admin) {
        if (token_ == address(0) || registry_ == address(0) || books_ == address(0) || lender_ == address(0)) {
            revert ZeroAddress();
        }
        token = IConfidentialToken(token_);
        registry = ITillRegistry(registry_);
        books = ITillBooks(books_);
        lender = lender_;
    }

    function wire(address router_) external onlyOwner {
        if (router != address(0)) revert AlreadyWired();
        if (router_ == address(0)) revert ZeroAddress();
        router = router_;
        emit Wired(router_);
    }

    // ------------------------------------------------------------------- lender

    /// @notice Lender liquidity arrives with `token.confidentialTransferAndCall(credit, amount, "")`.
    /// @dev Only the token may call; only the lender's own deposits are accepted (a revert refunds everything).
    function onConfidentialTransferReceived(address, address from, euint64 amount, bytes calldata)
        external
        nonReentrant
        whenNotPaused
        returns (ebool)
    {
        if (msg.sender != address(token)) revert OnlyToken(msg.sender);
        if (from != lender) revert OnlyLender(from);

        euint64 total = FHE.add(_deposited, amount);
        _deposited = total;
        FHE.allowThis(total);
        FHE.allow(total, lender);

        euint64 free = FHE.add(_free, amount);
        _free = free;
        FHE.allowThis(free);
        FHE.allow(free, lender);

        ebool accepted = FHE.asEbool(true);
        FHE.allowTransient(accepted, msg.sender);
        emit Deposited(from);
        return accepted;
    }

    function postTerms(Terms calldata t) external whenNotPaused {
        if (msg.sender != lender) revert OnlyLender(msg.sender);
        if (
            t.rateBps == 0 || t.rateBps > BPS || t.factorBps < BPS || t.factorBps > 2 * BPS || t.holdbackBps == 0
                || t.holdbackBps > BPS || t.cap == 0 || t.windowPeriods == 0 || t.windowPeriods > 8
                || t.minDistinctPayers == 0 || t.checkpointLength == 0 || t.termCheckpoints == 0 || t.minRepayment == 0
        ) revert BadTerms();
        // The debt is computed as (approved * factorBps) / 10000 in 64 bits, with approved <= cap: the product must fit.
        if (uint256(t.cap) * t.factorBps > type(uint64).max) revert BadTerms();

        _terms = t;
        _terms.posted = true;
        emit TermsPosted(t.rateBps, t.factorBps, t.holdbackBps, t.cap, t.windowPeriods, t.minDistinctPayers, t.checkpointLength, t.termCheckpoints, t.minRepayment);
    }

    /// @notice Lender takes back liquidity that is not lent out. `amountInput` is encrypted for this contract and the lender.
    /// @dev moved = min(amount, free): asking for more than is free simply moves the free amount, and it can never
    ///      touch money owed to merchants' advances in flight because those left the pool when they were drawn.
    function withdrawUnused(externalEuint64 amountInput, bytes calldata proof) external nonReentrant whenNotPaused {
        if (msg.sender != lender) revert OnlyLender(msg.sender);

        euint64 amount = FHE.fromExternal(amountInput, proof);
        euint64 free = _free;
        euint64 wanted = FHE.min(amount, free);

        FHE.allowTransient(wanted, address(token));
        euint64 moved = token.confidentialTransfer(lender, wanted);

        euint64 newFree = FHE.sub(free, moved); // moved <= wanted <= free, so this cannot underflow
        _free = newFree;
        FHE.allowThis(newFree);
        FHE.allow(newFree, lender);

        emit Withdrawn(lender, FHE.toBytes32(moved));
    }

    /// @notice Liquidity not lent out. Decryptable by the lender only.
    function freeLiquidity() external view returns (euint64) {
        return _free;
    }

    // ----------------------------------------------------------------- merchant

    /// @notice Computes what a draw could be right now and lets the merchant (only) decrypt it. Same gates as
    ///         requestDraw: terms posted, caller is the merchant owner, no open advance, enough distinct payers.
    function previewLimit(uint256 merchantId) external nonReentrant whenNotPaused {
        Terms memory t = _terms;
        _checkDrawAllowed(merchantId, t);
        euint64 limit = _limitFor(merchantId, t);
        _storeLimit(merchantId, limit);
        emit LimitPreviewed(merchantId, FHE.toBytes32(limit));
    }

    /// @notice Draw an advance. `drawInput` is the encrypted amount wanted, encrypted for this contract and the caller.
    /// @dev limit = min(trailing * rateBps / 10000, cap); approved = draw <= limit ? draw : 0 (an oversize draw
    ///      yields 0, it does not revert, so the size of a draw cannot be probed through reverts).
    ///      The token reports what it really moved; debt is computed on that, not on `approved`, so a lender
    ///      that is short of liquidity can never leave a merchant owing money it did not receive.
    function requestDraw(uint256 merchantId, externalEuint64 drawInput, bytes calldata proof)
        external
        nonReentrant
        whenNotPaused
    {
        Terms memory t = _terms;
        _checkDrawAllowed(merchantId, t);

        euint64 debt = _payOut(merchantId, drawInput, proof, t);
        _openAdvance(merchantId, debt, t);

        emit DrawRequested(merchantId);
    }

    function _checkDrawAllowed(uint256 merchantId, Terms memory t) private view {
        if (!t.posted) revert TermsNotPosted();
        if (registry.merchantOwner(merchantId) != msg.sender) revert OnlyMerchantOwner(merchantId, msg.sender);
        if (!registry.isActive(merchantId)) revert MerchantInactive(merchantId);

        Status s = _advances[merchantId].status;
        if (s == Status.OnSchedule || s == Status.Behind || s == Status.Default) revert AdvanceNotAllowed(merchantId, s);

        uint32 payers = books.distinctPayersInWindow(merchantId, t.windowPeriods);
        if (payers < t.minDistinctPayers) revert NotEnoughDistinctPayers(payers, t.minDistinctPayers);
    }

    /// @dev limit = min(trailing * rateBps / 10000, cap)
    function _limitFor(uint256 merchantId, Terms memory t) private returns (euint64) {
        euint64 trailing = books.trailingCreditRevenue(merchantId, t.windowPeriods);
        return FHE.min(FHE.mulDiv(trailing, uint64(t.rateBps), uint64(BPS)), t.cap);
    }

    function _storeLimit(uint256 merchantId, euint64 limit) private {
        _limit[merchantId] = limit;
        FHE.allowThis(limit);
        FHE.allow(limit, msg.sender);
    }

    /// @dev Computes limit and approved, pays the merchant and returns the resulting debt.
    function _payOut(uint256 merchantId, externalEuint64 drawInput, bytes calldata proof, Terms memory t)
        private
        returns (euint64 debt)
    {
        euint64 draw = FHE.fromExternal(drawInput, proof);
        euint64 limit = _limitFor(merchantId, t);
        _storeLimit(merchantId, limit);
        euint64 approved = _approve(draw, limit);
        debt = _transferAndDebt(merchantId, approved, t);
    }

    /// @dev approved = draw if draw <= limit and draw <= free liquidity, else 0. The two comparisons run side by side.
    function _approve(euint64 draw, euint64 limit) private returns (euint64) {
        ebool fits = FHE.and(FHE.le(draw, limit), FHE.le(draw, _free));
        return FHE.select(fits, draw, FHE.asEuint64(0));
    }

    /// @dev The debt is computed from `approved` next to the transfer (not after it) to keep the sequential HCU
    ///      depth low, then zeroed if the token could not move the money.
    function _transferAndDebt(uint256 merchantId, euint64 approved, Terms memory t) private returns (euint64 debt) {
        FHE.allowTransient(approved, address(token));
        // Cannot wrap: approved <= cap, and postTerms keeps cap * factorBps within 64 bits.
        euint64 debtIfPaid = FHE.div(FHE.mul(approved, uint64(t.factorBps)), uint64(BPS));
        euint64 paid = token.confidentialTransfer(registry.payoutOf(merchantId), approved);
        // A transfer moves all of it or nothing, so "short" is exactly paid < approved.
        debt = FHE.select(FHE.lt(paid, approved), FHE.asEuint64(0), debtIfPaid);

        _approved[merchantId] = paid;
        FHE.allowThis(paid);
        FHE.allow(paid, msg.sender);
        FHE.allow(paid, lender);

        // approved <= free (see _approve) and paid <= approved, so this cannot underflow.
        euint64 newFree = FHE.sub(_free, paid);
        _free = newFree;
        FHE.allowThis(newFree);
        FHE.allow(newFree, lender);
    }

    function _openAdvance(uint256 merchantId, euint64 debt, Terms memory t) private {
        euint64 zero = FHE.asEuint64(0);

        _debt[merchantId] = debt;
        FHE.allowThis(debt);
        FHE.allow(debt, msg.sender);

        _repaid[merchantId] = zero;
        FHE.allowThis(zero);
        FHE.allow(zero, msg.sender);

        Advance storage a = _advances[merchantId];
        a.status = Status.OnSchedule;
        a.pending = false;
        a.checkpointIndex = 0;
        a.behindStreak = 0;
        a.holdbackBps = t.holdbackBps;
        a.termCheckpoints = t.termCheckpoints;
        a.checkpointLength = t.checkpointLength;
        a.minRepayment = t.minRepayment;
        a.nextCheckpointAt = uint64(block.timestamp) + t.checkpointLength;
        a.pendingBehind = bytes32(0);
        a.pendingRepaid = bytes32(0);
        a.pendingClose = bytes32(0);
    }

    // ------------------------------------------------------------------- router

    /// @notice Called by TillRouter for every payment to a merchant with an active advance. Returns the holdback.
    /// @dev holdback = ok ? min(amount * holdbackBps / 10000, debt) : 0. Because holdback <= debt by construction,
    ///      `debt - holdback` cannot underflow, and holdback <= amount, so the router's `amount - holdback` cannot either.
    function applyRepayment(uint256 merchantId, euint64 amount, ebool ok)
        external
        nonReentrant
        returns (euint64 holdback)
    {
        if (msg.sender != router) revert OnlyRouter(msg.sender);
        Advance storage a = _advances[merchantId];
        if (a.status != Status.OnSchedule && a.status != Status.Behind) revert NoActiveAdvance(merchantId);

        address merchantOwner = registry.merchantOwner(merchantId);
        euint64 debt = _debt[merchantId];

        euint64 share = FHE.mulDiv(amount, uint64(a.holdbackBps), uint64(BPS));
        holdback = FHE.select(ok, FHE.min(share, debt), FHE.asEuint64(0));

        euint64 newDebt = FHE.sub(debt, holdback);
        _debt[merchantId] = newDebt;
        FHE.allowThis(newDebt);
        FHE.allow(newDebt, merchantOwner);

        euint64 newRepaid = FHE.add(_repaid[merchantId], holdback);
        _repaid[merchantId] = newRepaid;
        FHE.allowThis(newRepaid);
        FHE.allow(newRepaid, merchantOwner);

        FHE.allowTransient(holdback, msg.sender);
        FHE.allowThis(holdback);
        FHE.allow(holdback, merchantOwner); // the merchant can read its own repayment history from the Holdback events
        emit Holdback(merchantId, FHE.toBytes32(holdback));
    }

    // -------------------------------------------------------------- checkpoints

    /// @notice Anyone can open the next checkpoint once it is due. Only two booleans become publicly decryptable.
    function checkpoint(uint256 merchantId) external nonReentrant whenNotPaused {
        Advance storage a = _advances[merchantId];
        if (a.status != Status.OnSchedule && a.status != Status.Behind) revert NoActiveAdvance(merchantId);
        if (a.pending) revert CheckpointPending(merchantId);
        if (block.timestamp < a.nextCheckpointAt) revert CheckpointNotDue(merchantId, a.nextCheckpointAt);

        address merchantOwner = registry.merchantOwner(merchantId);

        ebool behind = FHE.lt(_repaid[merchantId], a.minRepayment);
        ebool repaid = FHE.eq(_debt[merchantId], uint64(0));
        FHE.makePubliclyDecryptable(behind);
        FHE.makePubliclyDecryptable(repaid);

        a.pendingBehind = FHE.toBytes32(behind);
        a.pendingRepaid = FHE.toBytes32(repaid);
        a.pending = true;
        a.checkpointIndex += 1;
        // Keep the cadence while on time; after a late call restart it from now, so a lender cannot open two
        // checkpoints back to back and judge one repayment window twice.
        uint64 next = a.nextCheckpointAt + a.checkpointLength;
        if (next <= block.timestamp) next = uint64(block.timestamp) + a.checkpointLength;
        a.nextCheckpointAt = next;

        // Repayment progress restarts for the next checkpoint.
        euint64 zero = FHE.asEuint64(0);
        _repaid[merchantId] = zero;
        FHE.allowThis(zero);
        FHE.allow(zero, merchantOwner);

        emit CheckpointOpened(merchantId, a.checkpointIndex, a.pendingBehind, a.pendingRepaid);
    }

    /// @notice Store the public flags once the KMS proof for the two booleans checks out.
    /// @dev `FHE.checkSignatures` does not stop replays, so `pending` is cleared before anything else is stored.
    function finalizeCheckpoint(uint256 merchantId, bool behind, bool repaid, bytes calldata decryptionProof)
        external
        nonReentrant
        whenNotPaused
    {
        Advance storage a = _advances[merchantId];
        if (!a.pending) revert NoCheckpointPending(merchantId);
        if (a.status != Status.OnSchedule && a.status != Status.Behind) revert NoActiveAdvance(merchantId);

        bytes32[] memory handles = new bytes32[](2);
        handles[0] = a.pendingBehind;
        handles[1] = a.pendingRepaid;
        FHE.checkSignatures(handles, abi.encode(behind, repaid), decryptionProof);

        a.pending = false;
        a.pendingBehind = bytes32(0);
        a.pendingRepaid = bytes32(0);

        Status next;
        if (repaid) {
            next = Status.Repaid;
            a.behindStreak = 0;
        } else if (behind) {
            a.behindStreak += 1;
            next = a.behindStreak >= 2 ? Status.Default : Status.Behind;
        } else {
            a.behindStreak = 0;
            next = Status.OnSchedule;
        }
        // Debt still open when the term's last checkpoint closes.
        if (next != Status.Repaid && a.checkpointIndex >= a.termCheckpoints) next = Status.Default;

        a.status = next;
        emit CheckpointFinalized(merchantId, a.checkpointIndex, next, behind, repaid);
    }

    // ------------------------------------------------------------ closing an advance

    /// @notice Merchant asks to close an advance that owes nothing (for example a draw that resolved to 0, or one that
    ///         was repaid early). Only the one boolean eq(debt, 0) becomes publicly decryptable.
    function requestClose(uint256 merchantId) external nonReentrant whenNotPaused {
        if (registry.merchantOwner(merchantId) != msg.sender) revert OnlyMerchantOwner(merchantId, msg.sender);
        Advance storage a = _advances[merchantId];
        if (a.status != Status.OnSchedule && a.status != Status.Behind) revert NoActiveAdvance(merchantId);
        if (a.pendingClose != bytes32(0)) revert ClosePending(merchantId);

        ebool isZero = FHE.eq(_debt[merchantId], uint64(0));
        FHE.makePubliclyDecryptable(isZero);
        a.pendingClose = FHE.toBytes32(isZero);
        emit CloseRequested(merchantId, a.pendingClose);
    }

    /// @notice Anyone finishes the close with the public decryption proof. A true result marks the advance Repaid so
    ///         the merchant can draw again at once; a false result just clears the request.
    function closeZeroAdvance(uint256 merchantId, bool isZero, bytes calldata decryptionProof)
        external
        nonReentrant
        whenNotPaused
    {
        Advance storage a = _advances[merchantId];
        bytes32 handle = a.pendingClose;
        if (handle == bytes32(0)) revert NoClosePending(merchantId);

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = handle;
        FHE.checkSignatures(handles, abi.encode(isZero), decryptionProof);

        a.pendingClose = bytes32(0); // no replays
        if (isZero && (a.status == Status.OnSchedule || a.status == Status.Behind)) {
            a.status = Status.Repaid;
            a.pending = false; // a checkpoint opened meanwhile is void
            a.pendingBehind = bytes32(0);
            a.pendingRepaid = bytes32(0);
            a.behindStreak = 0;
        }
        emit AdvanceClosed(merchantId, isZero);
    }

    // -------------------------------------------------------------------- views

    function termsOf() external view returns (Terms memory) {
        return _terms;
    }

    function advanceOf(uint256 merchantId) external view returns (Advance memory) {
        return _advances[merchantId];
    }

    function isActive(uint256 merchantId) external view returns (bool) {
        Status s = _advances[merchantId].status;
        return s == Status.OnSchedule || s == Status.Behind;
    }

    /// @notice Encrypted outstanding debt. Decryptable by the merchant owner.
    function debtOf(uint256 merchantId) external view returns (euint64) {
        return _debt[merchantId];
    }

    /// @notice Encrypted repayment since the last checkpoint. Decryptable by the merchant owner.
    function repaidOf(uint256 merchantId) external view returns (euint64) {
        return _repaid[merchantId];
    }

    /// @notice Encrypted limit of the latest draw. Decryptable by the merchant owner only.
    function limitOf(uint256 merchantId) external view returns (euint64) {
        return _limit[merchantId];
    }

    /// @notice Encrypted amount the latest draw paid out. Decryptable by the merchant owner and the lender.
    function approvedOf(uint256 merchantId) external view returns (euint64) {
        return _approved[merchantId];
    }

    /// @notice Encrypted total the lender deposited. Decryptable by the lender.
    function depositedTotal() external view returns (euint64) {
        return _deposited;
    }

    // -------------------------------------------------------------------- admin

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }
}
