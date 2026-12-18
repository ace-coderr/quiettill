// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ITillRegistry} from "./interfaces/ITill.sol";

interface ITillBooksReader {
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
///        2. at most ONE approved proof per verifier per merchant in any rolling `epochLength` seconds;
///        3. at most `maxPerEpoch` approved proofs per merchant in any rolling `epochLength` seconds, whoever asks;
///        4. the merchant approves each request, and requests expire after `requestTtl`.
///      Limits 2 and 3 are ROLLING windows, not calendar days: with calendar buckets a verifier could be answered at
///      23:59 and again at 00:01, doubling the rate at every boundary (red-team finding RT-A).
///      Spam control: one open request per verifier per merchant, and the merchant can close its inbox with `setClosed`.
///      What this bounds and what it does not: a fresh verifier address gets around (2) but never around (3), and the
///      merchant is the last gate. Over many windows a patient verifier can still narrow revenue to the width of the
///      ladder rungs it sees, which is disclosed by design (see README "What still leaks").
contract ProofDesk is ZamaBscConfig, ReentrancyGuard {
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
    ITillBooksReader public immutable books;
    /// @notice Length of one rate-limit epoch, seconds.
    uint64 public immutable epochLength;
    /// @notice Most approved proofs one merchant can give per epoch, whoever asks.
    uint16 public immutable maxPerEpoch;
    /// @notice A pending request can no longer be approved after this many seconds.
    uint64 public immutable requestTtl;

    uint256 public proofCount;
    mapping(uint256 id => Proof) private _proofs;
    /// @dev Last `maxPerEpoch` approval times per merchant, used as a ring: the slot at `_head` holds the oldest one.
    mapping(uint256 merchantId => mapping(uint16 slot => uint64)) private _ring;
    mapping(uint256 merchantId => uint16) private _head;
    mapping(uint256 merchantId => mapping(address verifier => uint64)) private _lastApproved;
    /// @dev The request a verifier currently has open on a merchant (0 = none).
    mapping(uint256 merchantId => mapping(address verifier => uint256)) private _openRequest;
    /// @dev Request ids per merchant and per verifier, so an inbox reads only its own requests, newest page first, no
    ///      matter how many requests other tills receive (a flood on one till cannot bury another's inbox).
    mapping(uint256 merchantId => uint256[]) private _byMerchant;
    mapping(address verifier => uint256[]) private _byVerifier;
    /// @notice A merchant that closed its inbox accepts no new requests.
    mapping(uint256 merchantId => bool) public closed;

    event ProofRequested(uint256 indexed id, uint256 indexed merchantId, address indexed verifier, uint8 window, uint8 rung);
    event ProofApproved(uint256 indexed id, uint256 indexed merchantId, address indexed verifier, bytes32 answerHandle);
    event ProofDeclined(uint256 indexed id, uint256 indexed merchantId, address indexed verifier);
    event InboxClosed(uint256 indexed merchantId, bool closed);

    error ZeroAddress();
    error BadParams();
    error BadWindow(uint8 window);
    error BadRung(uint8 rung);
    error MerchantInactive(uint256 merchantId);
    error UnknownProof(uint256 id);
    error NotPending(uint256 id);
    error OnlyMerchantOwner(uint256 merchantId, address caller);
    error RequestExpired(uint256 id);
    /// @dev `availableAt` is the unix time at which the limit frees up again.
    error VerifierLimit(uint256 merchantId, address verifier, uint64 availableAt);
    error MerchantLimit(uint256 merchantId, uint64 availableAt);
    error NotGranted(uint64 period);
    error AlreadyPending(uint256 id);
    error InboxIsClosed(uint256 merchantId);

    constructor(address registry_, address books_, uint64 epochLength_, uint16 maxPerEpoch_, uint64 requestTtl_) {
        if (registry_ == address(0) || books_ == address(0)) revert ZeroAddress();
        if (epochLength_ == 0 || maxPerEpoch_ == 0 || requestTtl_ == 0) revert BadParams();
        registry = ITillRegistry(registry_);
        books = ITillBooksReader(books_);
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
        if (closed[merchantId]) revert InboxIsClosed(merchantId);

        uint256 open = _openRequest[merchantId][msg.sender];
        if (open != 0) {
            Proof storage prev = _proofs[open];
            if (prev.status == Status.Pending && block.timestamp <= uint256(prev.createdAt) + requestTtl) {
                revert AlreadyPending(open);
            }
        }

        id = ++proofCount;
        _openRequest[merchantId][msg.sender] = id;
        _byMerchant[merchantId].push(id);
        _byVerifier[msg.sender].push(id);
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

    /// @notice The merchant opens or closes its inbox. A closed inbox refuses new requests (pending ones stay).
    function setClosed(uint256 merchantId, bool value) external {
        if (registry.merchantOwner(merchantId) != msg.sender) revert OnlyMerchantOwner(merchantId, msg.sender);
        closed[merchantId] = value;
        emit InboxClosed(merchantId, value);
    }

    /// @notice The merchant says yes. Computes the answer and lets only the verifier and the merchant decrypt it.
    function approve(uint256 id) external nonReentrant {
        Proof storage p = _pendingFor(id);
        if (block.timestamp > uint256(p.createdAt) + requestTtl) revert RequestExpired(id);

        uint64 nowTs = uint64(block.timestamp);
        uint64 last = _lastApproved[p.merchantId][p.verifier];
        if (last != 0 && nowTs < last + epochLength) revert VerifierLimit(p.merchantId, p.verifier, last + epochLength);
        uint16 head = _head[p.merchantId];
        uint64 oldest = _ring[p.merchantId][head];
        if (oldest != 0 && nowTs < oldest + epochLength) revert MerchantLimit(p.merchantId, oldest + epochLength);

        // Effects first: nothing below can re-enter this proof or the counters.
        p.status = Status.Approved;
        p.decidedAt = nowTs;
        _lastApproved[p.merchantId][p.verifier] = nowTs;
        _ring[p.merchantId][head] = nowTs;
        _head[p.merchantId] = (head + 1) % maxPerEpoch;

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

    function merchantProofCount(uint256 merchantId) external view returns (uint256) {
        return _byMerchant[merchantId].length;
    }

    function verifierProofCount(address verifier) external view returns (uint256) {
        return _byVerifier[verifier].length;
    }

    /// @notice The `count` newest request ids of a merchant, newest first, skipping the `skip` newest.
    function proofIdsOfMerchant(uint256 merchantId, uint256 skip, uint256 count) external view returns (uint256[] memory) {
        return _page(_byMerchant[merchantId], skip, count);
    }

    /// @notice The `count` newest request ids of a verifier, newest first, skipping the `skip` newest.
    function proofIdsOfVerifier(address verifier, uint256 skip, uint256 count) external view returns (uint256[] memory) {
        return _page(_byVerifier[verifier], skip, count);
    }

    /// @notice Approved proofs of this merchant inside the rolling window that ends now.
    function approvedRecently(uint256 merchantId) external view returns (uint16 n) {
        for (uint16 i; i < maxPerEpoch; i++) {
            uint64 t = _ring[merchantId][i];
            if (t != 0 && block.timestamp < uint256(t) + epochLength) n++;
        }
    }

    /// @notice When the merchant can approve again (0 or a past time = now).
    function merchantAvailableAt(uint256 merchantId) external view returns (uint64) {
        uint64 oldest = _ring[merchantId][_head[merchantId]];
        return oldest == 0 ? 0 : oldest + epochLength;
    }

    /// @notice When this verifier can be answered again by this merchant (0 or a past time = now).
    function verifierAvailableAt(uint256 merchantId, address verifier) external view returns (uint64) {
        uint64 last = _lastApproved[merchantId][verifier];
        return last == 0 ? 0 : last + epochLength;
    }

    /// @notice The request this verifier currently has open on the merchant (0 = none; may be expired or decided).
    function openRequestOf(uint256 merchantId, address verifier) external view returns (uint256) {
        return _openRequest[merchantId][verifier];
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

    function _page(uint256[] storage ids, uint256 skip, uint256 count) private view returns (uint256[] memory out) {
        uint256 n = ids.length;
        if (skip >= n) return new uint256[](0);
        uint256 take = n - skip < count ? n - skip : count;
        out = new uint256[](take);
        for (uint256 i; i < take; i++) out[i] = ids[n - 1 - skip - i];
    }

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
