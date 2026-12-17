// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IConfidentialToken, ITillRegistry, ITillCredit} from "./interfaces/ITill.sol";

/// @title TillEscrow
/// @notice Holds the repayment holdbacks until the next settlement, then pays them to the lender in one transfer.
/// @dev Accounting is per settlement epoch, so settling never has to loop over merchants.
///      ACL: a merchant owner can decrypt its own per-epoch escrow; nobody can decrypt the pooled handle (it is
///      contract-internal); the lender can decrypt only the amount `settle` actually moved to it.
///      Roles: `owner` pauses and wires once. `settle` is permissionless.
contract TillEscrow is ZamaBscConfig, Ownable, Pausable, ReentrancyGuard {
    IConfidentialToken public immutable token;
    ITillRegistry public immutable registry;
    /// @notice Minimum seconds between two settlements.
    uint64 public immutable SETTLEMENT_WINDOW;

    address public router;
    address public lender;

    uint256 public epoch;
    uint64 public lastSettledAt;

    mapping(uint256 epoch_ => euint64) private _pooled;
    mapping(uint256 epoch_ => bool) private _hasRecords;
    mapping(uint256 epoch_ => euint64) private _settled;
    mapping(uint256 merchantId => mapping(uint256 epoch_ => euint64)) private _merchantEscrow;

    event Recorded(uint256 indexed merchantId, uint256 indexed epoch);
    event Settled(uint256 indexed epoch, bool hadHoldbacks);
    event Wired(address router, address lender);

    error ZeroAddress();
    error BadParameter();
    error AlreadyWired();
    error NotWired();
    error OnlyRouter(address caller);
    error SettlementNotDue(uint64 earliest);

    constructor(address token_, address registry_, address admin, uint64 settlementWindow) Ownable(admin) {
        if (token_ == address(0) || registry_ == address(0)) revert ZeroAddress();
        if (settlementWindow == 0) revert BadParameter();
        token = IConfidentialToken(token_);
        registry = ITillRegistry(registry_);
        SETTLEMENT_WINDOW = settlementWindow;
        lastSettledAt = uint64(block.timestamp);
    }

    /// @notice One-time wiring: the router that may record holdbacks and the credit contract whose lender is paid.
    function wire(address router_, address credit_) external onlyOwner {
        if (router != address(0)) revert AlreadyWired();
        if (router_ == address(0) || credit_ == address(0)) revert ZeroAddress();
        router = router_;
        lender = ITillCredit(credit_).lender();
        emit Wired(router_, lender);
    }

    /// @notice Router books a holdback it has just sent here. `amount` must be what the token really moved.
    function record(uint256 merchantId, euint64 amount) external {
        if (msg.sender != router) revert OnlyRouter(msg.sender);

        uint256 e = epoch;
        address merchantOwner = registry.merchantOwner(merchantId);

        euint64 pooled = FHE.add(_pooled[e], amount);
        _pooled[e] = pooled;
        FHE.allowThis(pooled);
        _hasRecords[e] = true;

        euint64 mine = FHE.add(_merchantEscrow[merchantId][e], amount);
        _merchantEscrow[merchantId][e] = mine;
        FHE.allowThis(mine);
        FHE.allow(mine, merchantOwner);

        emit Recorded(merchantId, e);
    }

    /// @notice Pay the pooled holdbacks of the closing epoch to the lender. Callable once per settlement window.
    function settle() external nonReentrant whenNotPaused {
        if (lender == address(0)) revert NotWired();
        uint64 earliest = lastSettledAt + SETTLEMENT_WINDOW;
        if (block.timestamp < earliest) revert SettlementNotDue(earliest);

        uint256 e = epoch;
        epoch = e + 1;
        lastSettledAt = uint64(block.timestamp);

        if (!_hasRecords[e]) {
            emit Settled(e, false);
            return;
        }

        euint64 total = _pooled[e];
        FHE.allowTransient(total, address(token));
        euint64 moved = token.confidentialTransfer(lender, total);

        _settled[e] = moved;
        FHE.allowThis(moved);
        FHE.allow(moved, lender);

        emit Settled(e, true);
    }

    /// @notice What `merchantId` has had held back in `epoch_`. Decryptable by the merchant owner only.
    function escrowOf(uint256 merchantId, uint256 epoch_) external view returns (euint64) {
        return _merchantEscrow[merchantId][epoch_];
    }

    /// @notice What settlement `epoch_` paid the lender. Decryptable by the lender only.
    function settledAmount(uint256 epoch_) external view returns (euint64) {
        return _settled[epoch_];
    }

    /// @notice Pooled handle of an epoch. Nobody can decrypt it; exposed for tests and auditing the ACL.
    function pooledOf(uint256 epoch_) external view returns (euint64) {
        return _pooled[epoch_];
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }
}
