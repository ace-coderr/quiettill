// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @title TillRegistry
/// @notice Merchant onboarding and the plaintext policy parameters shared by the other Till contracts.
/// @dev Holds no encrypted data. Admin roles: `owner` can pause and suspend/reinstate merchants; it cannot
///      change PERIOD or PER_PAYER_CAP (both immutable, so the per-payer-cap invariant in TillBooks always holds).
contract TillRegistry is Ownable, Pausable {
    struct Merchant {
        address owner; // administers the merchant and is the only account allowed to decrypt its books
        address payout; // receives net payments and approved advances
        bool active;
        string name;
    }

    /// @notice Length of one revenue bucket in seconds (86400 = 1 day on testnet, 604800 = 1 week on mainnet).
    uint64 public immutable PERIOD;

    /// @notice Most one payer can add to a merchant's credit revenue in a single period (token base units).
    uint64 public immutable PER_PAYER_CAP;

    uint256 public merchantCount;
    mapping(uint256 merchantId => Merchant) private _merchants;

    event MerchantRegistered(uint256 indexed merchantId, address indexed owner, address payout, string name);
    event PayoutChanged(uint256 indexed merchantId, address payout);
    event MerchantActiveChanged(uint256 indexed merchantId, bool active);

    error ZeroAddress();
    error BadName();
    error BadParameter();
    error UnknownMerchant(uint256 merchantId);
    error NotMerchantOwner(uint256 merchantId, address caller);

    constructor(address admin, uint64 period, uint64 perPayerCap) Ownable(admin) {
        if (period == 0 || perPayerCap == 0) revert BadParameter();
        PERIOD = period;
        PER_PAYER_CAP = perPayerCap;
    }

    // ------------------------------------------------------------------ merchants

    function register(string calldata name, address payout) external whenNotPaused returns (uint256 merchantId) {
        uint256 len = bytes(name).length;
        if (len == 0 || len > 64) revert BadName();
        if (payout == address(0)) revert ZeroAddress();

        merchantId = ++merchantCount;
        _merchants[merchantId] = Merchant({owner: msg.sender, payout: payout, active: true, name: name});
        emit MerchantRegistered(merchantId, msg.sender, payout, name);
    }

    function setPayout(uint256 merchantId, address payout) external whenNotPaused {
        Merchant storage m = _existing(merchantId);
        if (m.owner != msg.sender) revert NotMerchantOwner(merchantId, msg.sender);
        if (payout == address(0)) revert ZeroAddress();
        m.payout = payout;
        emit PayoutChanged(merchantId, payout);
    }

    /// @notice Admin switch for abusive or compromised merchants.
    function setMerchantActive(uint256 merchantId, bool active) external onlyOwner {
        _existing(merchantId).active = active;
        emit MerchantActiveChanged(merchantId, active);
    }

    // ---------------------------------------------------------------------- views

    function merchantOwner(uint256 merchantId) external view returns (address) {
        return _existing(merchantId).owner;
    }

    function payoutOf(uint256 merchantId) external view returns (address) {
        return _existing(merchantId).payout;
    }

    function isActive(uint256 merchantId) external view returns (bool) {
        return _merchants[merchantId].active;
    }

    function nameOf(uint256 merchantId) external view returns (string memory) {
        return _existing(merchantId).name;
    }

    function periodAt(uint256 timestamp) public view returns (uint64) {
        return uint64(timestamp / PERIOD);
    }

    function currentPeriod() external view returns (uint64) {
        return periodAt(block.timestamp);
    }

    // ---------------------------------------------------------------------- admin

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function _existing(uint256 merchantId) private view returns (Merchant storage m) {
        m = _merchants[merchantId];
        if (m.owner == address(0)) revert UnknownMerchant(merchantId);
    }
}
