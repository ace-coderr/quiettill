// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ITillRegistry} from "./interfaces/ITill.sol";

/// @title TillBooks
/// @notice Encrypted revenue buckets per merchant per period, plus plaintext distinct-payer counts.
/// @dev Written only by TillRouter, read by TillCredit. ACL: gross and credit revenue are readable by the
///      merchant owner only; per-payer counters are readable by nobody (contract-internal).
///      Admin role: `owner` wires router and credit once, nothing else.
contract TillBooks is ZamaBscConfig, Ownable {
    /// @dev Bounds the trailing sum: a window of n periods costs n-1 additions of 162k HCU each, in a tree of depth log2(n); 8 keeps requestDraw under the 5M depth cap.
    uint64 public constant MAX_WINDOW = 8;

    ITillRegistry public immutable registry;
    address public router;
    address public credit;

    mapping(uint256 merchantId => mapping(uint64 period => euint64)) private _gross;
    mapping(uint256 merchantId => mapping(uint64 period => euint64)) private _credit;
    /// @dev Amount already credited for one payer in one period. Invariant: never above PER_PAYER_CAP.
    mapping(uint256 merchantId => mapping(uint64 period => mapping(address payer => euint64))) private _counted;

    mapping(uint256 merchantId => mapping(uint64 period => uint32)) private _distinctInPeriod;
    mapping(uint256 merchantId => mapping(uint64 period => mapping(address payer => bool))) private _seen;
    /// @dev Latest period (+1, 0 = never) a payer paid in, and how many payers have each period as their latest.
    ///      Summing the buckets over a window counts every payer in it exactly once.
    mapping(uint256 merchantId => mapping(address payer => uint64)) private _latestPeriodPlusOne;
    mapping(uint256 merchantId => mapping(uint64 period => uint32)) private _latestBucket;

    event Wired(address router, address credit);
    event Booked(uint256 indexed merchantId, uint64 indexed period, address indexed payer);

    error AlreadyWired();
    error ZeroAddress();
    error OnlyRouter(address caller);
    error OnlyCredit(address caller);
    error BadWindow(uint64 nPeriods);

    constructor(address registry_, address admin) Ownable(admin) {
        if (registry_ == address(0)) revert ZeroAddress();
        registry = ITillRegistry(registry_);
    }

    /// @notice One-time wiring, done by the deployer right after deployment.
    function wire(address router_, address credit_) external onlyOwner {
        if (router != address(0)) revert AlreadyWired();
        if (router_ == address(0) || credit_ == address(0)) revert ZeroAddress();
        router = router_;
        credit = credit_;
        emit Wired(router_, credit_);
    }

    // ---------------------------------------------------------------------- write

    /// @notice Books one payment. `amount` and `ok` must already be usable by this contract (transient ACL).
    /// @dev Everything is gated by `ok`: an underpayment books 0 everywhere.
    ///      Gross revenue is a plain 64-bit sum: it would wrap only after 2^64 base units (18.4 trillion cUSDC)
    ///      of volume in one period, and it is never used for credit decisions.
    ///      credited = min(amount, PER_PAYER_CAP - counted). The subtraction cannot underflow because `counted`
    ///      only ever grows by `credited <= room`, and PER_PAYER_CAP is immutable.
    function book(uint256 merchantId, address payer, euint64 amount, ebool ok) external {
        if (msg.sender != router) revert OnlyRouter(msg.sender);

        uint64 period = registry.currentPeriod();
        address merchantOwner = registry.merchantOwner(merchantId);

        euint64 booked = FHE.select(ok, amount, FHE.asEuint64(0));

        euint64 gross = FHE.add(_gross[merchantId][period], booked);
        _gross[merchantId][period] = gross;
        FHE.allowThis(gross);
        FHE.allow(gross, merchantOwner);

        euint64 counted = _counted[merchantId][period][payer];
        euint64 room = FHE.sub(registry.PER_PAYER_CAP(), counted);
        euint64 credited = FHE.min(booked, room);

        euint64 newCounted = FHE.add(counted, credited);
        _counted[merchantId][period][payer] = newCounted;
        FHE.allowThis(newCounted);

        euint64 newCredit = FHE.add(_credit[merchantId][period], credited);
        _credit[merchantId][period] = newCredit;
        FHE.allowThis(newCredit);
        FHE.allow(newCredit, merchantOwner);

        _touchPayer(merchantId, period, payer);
        emit Booked(merchantId, period, payer);
    }

    /// @notice Sum of credit revenue over the last `nPeriods` periods, current one included. The result is usable
    ///         by TillCredit for the rest of the transaction only.
    function trailingCreditRevenue(uint256 merchantId, uint64 nPeriods) external returns (euint64 sum) {
        if (msg.sender != credit) revert OnlyCredit(msg.sender);
        if (nPeriods == 0 || nPeriods > MAX_WINDOW) revert BadWindow(nPeriods);

        uint64 current = registry.currentPeriod();
        uint64 start = current + 1 > nPeriods ? current + 1 - nPeriods : 0;

        // Collect the buckets that exist, then add them pairwise: depth log2(n) instead of n.
        euint64[] memory vals = new euint64[](nPeriods);
        uint256 count;
        for (uint64 p = start; p <= current; p++) {
            euint64 h = _credit[merchantId][p];
            if (FHE.isInitialized(h)) vals[count++] = h;
        }
        if (count == 0) {
            sum = FHE.asEuint64(0);
        } else {
            while (count > 1) {
                uint256 half = count / 2;
                for (uint256 i = 0; i < half; i++) {
                    vals[i] = FHE.add(vals[2 * i], vals[2 * i + 1]);
                }
                if (count % 2 == 1) vals[half] = vals[count - 1];
                count = (count + 1) / 2;
            }
            sum = vals[0];
        }
        FHE.allowTransient(sum, msg.sender);
    }

    // ----------------------------------------------------------------------- read

    /// @notice Encrypted gross revenue of a period. Decryptable by the merchant owner only.
    function grossRevenue(uint256 merchantId, uint64 period) external view returns (euint64) {
        return _gross[merchantId][period];
    }

    /// @notice Encrypted credit revenue (gross after the per-payer cap). Decryptable by the merchant owner only.
    function creditRevenue(uint256 merchantId, uint64 period) external view returns (euint64) {
        return _credit[merchantId][period];
    }

    /// @notice Payers that paid this merchant at least once in `period`.
    function distinctPayers(uint256 merchantId, uint64 period) external view returns (uint32) {
        return _distinctInPeriod[merchantId][period];
    }

    /// @notice Payers that paid this merchant at least once in the last `nPeriods` periods, each counted once.
    function distinctPayersInWindow(uint256 merchantId, uint64 nPeriods) external view returns (uint32 count) {
        if (nPeriods == 0 || nPeriods > MAX_WINDOW) revert BadWindow(nPeriods);
        uint64 current = registry.currentPeriod();
        uint64 start = current + 1 > nPeriods ? current + 1 - nPeriods : 0;
        for (uint64 p = start; p <= current; p++) {
            count += _latestBucket[merchantId][p];
        }
    }

    // -------------------------------------------------------------------- private

    function _touchPayer(uint256 merchantId, uint64 period, address payer) private {
        if (!_seen[merchantId][period][payer]) {
            _seen[merchantId][period][payer] = true;
            _distinctInPeriod[merchantId][period]++;
        }
        uint64 latest = _latestPeriodPlusOne[merchantId][payer];
        if (latest != period + 1) {
            if (latest != 0) _latestBucket[merchantId][latest - 1]--;
            _latestBucket[merchantId][period]++;
            _latestPeriodPlusOne[merchantId][payer] = period + 1;
        }
    }
}
