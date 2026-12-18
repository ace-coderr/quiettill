// SPDX-License-Identifier: MIT
// Kept only to prove red-team finding RT-A against the first deployed desk. Not part of the product.
pragma solidity ^0.8.24;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ITillRegistry} from "../../src/interfaces/ITill.sol";

interface ITillBooksReaderV1 {
    function creditRevenue(uint256 merchantId, uint64 period) external view returns (euint64);
}

/// @title ProofDesk
/// @notice "Prove my revenue without showing it": a verifier (landlord, supplier, marketplace) asks whether a
///         merchant's verified revenue over the last N periods is at least one rung of a fixed public ladder. The
///         merchant approves or declines each request. On approval the contract computes
///         `ge(trailing credit revenue, rung)` and only the verifier and the merchant can decrypt that one boolean.
///         Nobody learns the revenue itself.
/// @dev Revenue used is TillBooks' credit revenue (gross after the per-payer cap), never gross.
///
///      Reading the revenue: TillBooks only lets TillCredit sum buckets, so ProofDesk cannot ask it to. Instead the
///      merchant (who can decrypt each period bucket) grants this contract ACL access to the CURRENT bucket handles
///      right before approving (`ACL.allow(handle, proofDesk)`, one transaction per non-empty bucket in the window;
///      `missingGrants` lists them). `approve` refuses any bucket that has not been granted, so a stale grant (a payment
///      arrived in between and replaced the handle) simply fails and the merchant grants again. ProofDesk's code can only
///      compute the comparison below; it never reveals a bucket.
///
///      Anti binary search (a verifier that may ask any threshold can bisect the exact revenue):
///        1. thresholds come from a fixed ladder, no arbitrary number can be asked;
///        2. at most ONE approved proof per verifier per merchant per epoch;
///        3. at most `maxPerEpoch` approved proofs per merchant per epoch, whoever asks;
///        4. the merchant approves each request, and requests expire after `requestTtl`.
///      What this bounds and what it does not: a fresh verifier address gets around (2) but never around (3), and the
///      merchant is the last gate. Across epochs a patient verifier can still narrow revenue to the width of the
///      ladder rungs it sees, which is disclosed by design (see README "What still leaks").
contract ProofDeskV1 is ZamaBscConfig, ReentrancyGuard {
    enum Status {
        None,
        Pending,
        Approved,
        Declined
    }

    struct Proof {
        address verifier;
        uint256 merchantId;
        uint64 createdAt;
        uint64 decidedAt;
        uint8 window; // trailing periods, 1..MAX_WINDOW (current period included)
        uint8 rung; // index into the public ladder
        Status status;
        bytes32 answer; // handle of the encrypted boolean, set on approval
    }

    uint8 public constant RUNGS = 7;
    uint8 public constant MAX_WINDOW = 8;

    ITillRegistry public immutable registry;
    ITillBooksReaderV1 public immutable books;
    /// @notice Length of one rate-limit epoch, seconds.
    uint64 public immutable epochLength;
    /// @notice Most approved proofs one merchant can give per epoch, whoever asks.
    uint16 public immutable maxPerEpoch;
    /// @notice A pending request can no longer be approved after this many seconds.
    uint64 public immutable requestTtl;

    uint256 public proofCount;
    mapping(uint256 id => Proof) private _proofs;
    mapping(uint256 merchantId => mapping(uint64 epoch => uint16)) private _approvedInEpoch;
    mapping(uint256 merchantId => mapping(address verifier => mapping(uint64 epoch => bool))) private _verifierUsed;

    event ProofRequested(uint256 indexed id, uint256 indexed merchantId, address indexed verifier, uint8 window, uint8 rung);
    event ProofApproved(uint256 indexed id, uint256 indexed merchantId, address indexed verifier, bytes32 answerHandle);
    event ProofDeclined(uint256 indexed id, uint256 indexed merchantId, address indexed verifier);

    error ZeroAddress();
    error BadParams();
    error BadWindow(uint8 window);
    error BadRung(uint8 rung);
    error MerchantInactive(uint256 merchantId);
    error UnknownProof(uint256 id);
    error NotPending(uint256 id);
    error OnlyMerchantOwner(uint256 merchantId, address caller);
    error RequestExpired(uint256 id);
    error VerifierLimit(uint256 merchantId, address verifier, uint64 epoch);
    error MerchantLimit(uint256 merchantId, uint64 epoch);
    error NotGranted(uint64 period);

    constructor(address registry_, address books_, uint64 epochLength_, uint16 maxPerEpoch_, uint64 requestTtl_) {
        if (registry_ == address(0) || books_ == address(0)) revert ZeroAddress();
        if (epochLength_ == 0 || maxPerEpoch_ == 0 || requestTtl_ == 0) revert BadParams();
        registry = ITillRegistry(registry_);
        books = ITillBooksReaderV1(books_);
        epochLength = epochLength_;
        maxPerEpoch = maxPerEpoch_;
        requestTtl = requestTtl_;
    }

    // ---------------------------------------------------------------------- ladder

    /// @notice The only thresholds that can be asked, in token base units (6 decimals): 100, 250, 500, 1,000, 2,500, 5,000, 10,000.
    function ladder(uint8 rung) public pure returns (uint64) {
        if (rung == 0) return 100e6;
        if (rung == 1) return 250e6;
        if (rung == 2) return 500e6;
        if (rung == 3) return 1_000e6;
        if (rung == 4) return 2_500e6;
        if (rung == 5) return 5_000e6;
        if (rung == 6) return 10_000e6;
        revert BadRung(rung);
    }

    // --------------------------------------------------------------------- request

    /// @notice Ask: is this merchant's verified revenue over the last `window` periods at least ladder[rung]?
    function request(uint256 merchantId, uint8 window, uint8 rung) external returns (uint256 id) {
        if (window == 0 || window > MAX_WINDOW) revert BadWindow(window);
        if (rung >= RUNGS) revert BadRung(rung);
        if (!registry.isActive(merchantId)) revert MerchantInactive(merchantId);

        id = ++proofCount;
        _proofs[id] = Proof({
            verifier: msg.sender,
            merchantId: merchantId,
            createdAt: uint64(block.timestamp),
            decidedAt: 0,
            window: window,
            rung: rung,
            status: Status.Pending,
            answer: bytes32(0)
        });
        emit ProofRequested(id, merchantId, msg.sender, window, rung);
    }

    /// @notice The merchant says no. Costs nothing against the rate limits.
    function decline(uint256 id) external {
        Proof storage p = _pendingFor(id);
        p.status = Status.Declined;
        p.decidedAt = uint64(block.timestamp);
        emit ProofDeclined(id, p.merchantId, p.verifier);
    }

    /// @notice The merchant says yes. Computes the answer and lets only the verifier and the merchant decrypt it.
    function approve(uint256 id) external nonReentrant {
        Proof storage p = _pendingFor(id);
        if (block.timestamp > uint256(p.createdAt) + requestTtl) revert RequestExpired(id);

        uint64 epoch = uint64(block.timestamp) / epochLength;
        if (_verifierUsed[p.merchantId][p.verifier][epoch]) revert VerifierLimit(p.merchantId, p.verifier, epoch);
        if (_approvedInEpoch[p.merchantId][epoch] >= maxPerEpoch) revert MerchantLimit(p.merchantId, epoch);

        // Effects first: nothing below can re-enter this proof or the counters.
        p.status = Status.Approved;
        p.decidedAt = uint64(block.timestamp);
        _verifierUsed[p.merchantId][p.verifier][epoch] = true;
        _approvedInEpoch[p.merchantId][epoch] += 1;

        // The encrypted bit is XOR-ed with a fresh random bit twice. The value does not change, but the handle is new for
        // every approval: identical questions on identical books would otherwise produce the same handle, which would let
        // anyone see that nothing changed between two answers and would share one handle's permissions between verifiers.
        ebool mask = FHE.randEbool();
        ebool answer = FHE.xor(FHE.xor(FHE.ge(_trailingCredit(p.merchantId, p.window), ladder(p.rung)), mask), mask);
        FHE.allowThis(answer);
        FHE.allow(answer, p.verifier);
        FHE.allow(answer, msg.sender);
        p.answer = FHE.toBytes32(answer);

        emit ProofApproved(id, p.merchantId, p.verifier, p.answer);
    }

    // ------------------------------------------------------------------------ read

    function proofOf(uint256 id) external view returns (Proof memory) {
        if (id == 0 || id > proofCount) revert UnknownProof(id);
        return _proofs[id];
    }

    /// @notice True when a request was never answered and is past its time limit.
    function isExpired(uint256 id) external view returns (bool) {
        Proof storage p = _proofs[id];
        return p.status == Status.Pending && block.timestamp > uint256(p.createdAt) + requestTtl;
    }

    function approvedInEpoch(uint256 merchantId, uint64 epoch) external view returns (uint16) {
        return _approvedInEpoch[merchantId][epoch];
    }

    function verifierUsed(uint256 merchantId, address verifier, uint64 epoch) external view returns (bool) {
        return _verifierUsed[merchantId][verifier][epoch];
    }

    function currentEpoch() external view returns (uint64) {
        return uint64(block.timestamp) / epochLength;
    }

    /// @notice Period buckets of the window that exist but have not been granted to this contract yet. The merchant
    ///         calls `ACL.allow(handle, proofDesk)` for each before `approve`.
    function missingGrants(uint256 merchantId, uint8 window) external view returns (bytes32[] memory out) {
        if (window == 0 || window > MAX_WINDOW) revert BadWindow(window);
        uint64 current = registry.currentPeriod();
        uint64 start = current + 1 > window ? current + 1 - window : 0;
        bytes32[] memory tmp = new bytes32[](window);
        uint256 n;
        for (uint64 per = start; per <= current; per++) {
            euint64 h = books.creditRevenue(merchantId, per);
            if (FHE.isInitialized(h) && !FHE.isAllowed(h, address(this))) tmp[n++] = euint64.unwrap(h);
        }
        out = new bytes32[](n);
        for (uint256 i; i < n; i++) out[i] = tmp[i];
    }

    // --------------------------------------------------------------------- private

    function _pendingFor(uint256 id) private view returns (Proof storage p) {
        if (id == 0 || id > proofCount) revert UnknownProof(id);
        p = _proofs[id];
        if (p.status != Status.Pending) revert NotPending(id);
        if (registry.merchantOwner(p.merchantId) != msg.sender) revert OnlyMerchantOwner(p.merchantId, msg.sender);
    }

    /// @dev Sum of the granted credit buckets, added pairwise (depth log2 n like TillBooks).
    function _trailingCredit(uint256 merchantId, uint8 window) private returns (euint64 sum) {
        uint64 current = registry.currentPeriod();
        uint64 start = current + 1 > window ? current + 1 - window : 0;
        euint64[] memory vals = new euint64[](window);
        uint256 count;
        for (uint64 per = start; per <= current; per++) {
            euint64 h = books.creditRevenue(merchantId, per);
            if (!FHE.isInitialized(h)) continue;
            if (!FHE.isAllowed(h, address(this))) revert NotGranted(per);
            vals[count++] = h;
        }
        if (count == 0) return FHE.asEuint64(0);
        while (count > 1) {
            uint256 half = count / 2;
            for (uint256 i = 0; i < half; i++) vals[i] = FHE.add(vals[2 * i], vals[2 * i + 1]);
            if (count % 2 == 1) vals[half] = vals[count - 1];
            count = (count + 1) / 2;
        }
        sum = vals[0];
    }
}
