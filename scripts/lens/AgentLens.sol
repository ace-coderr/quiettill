// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IIdentityRegistry {
    function balanceOf(address owner) external view returns (uint256);
    function ownerOf(uint256 agentId) external view returns (address);
    function getAgentWallet(uint256 agentId) external view returns (address);
    function tokenURI(uint256 agentId) external view returns (string memory);
}

/// @notice Read-only helper for the ERC-8004 Identity Registry. It is never deployed: its creation code is sent with an
/// eth_call, so one request answers "does this address have an identity, and which one". The registry has no index by
/// owner and public RPCs do not serve logs far enough back, so the lookup walks the ids, newest first.
contract AgentLens {
    uint256 private constant MAX_URI = 8192;

    /// @return found true only when `who` both holds the identity and is its verified agent wallet. An identity that
    /// was minted by someone else and transferred to `who` does not count: transferring clears the agent wallet.
    function find(IIdentityRegistry registry, address who)
        external
        view
        returns (bool found, uint256 agentId, bool uriTooLong, string memory uri)
    {
        if (registry.balanceOf(who) == 0) return (false, 0, false, "");
        for (uint256 i = _count(registry); i > 0;) {
            unchecked {
                --i;
            }
            if (registry.ownerOf(i) == who && registry.getAgentWallet(i) == who) {
                string memory u = registry.tokenURI(i);
                if (bytes(u).length > MAX_URI) return (true, i, true, "");
                return (true, i, false, u);
            }
        }
    }

    /// @dev Ids are sequential from 0 and are never burned, so the first missing one is the count.
    function _count(IIdentityRegistry registry) private view returns (uint256) {
        if (!_exists(registry, 0)) return 0;
        uint256 lo = 0;
        uint256 hi = 1;
        while (_exists(registry, hi)) {
            lo = hi;
            hi *= 2;
        }
        while (hi - lo > 1) {
            uint256 mid = (lo + hi) / 2;
            if (_exists(registry, mid)) lo = mid;
            else hi = mid;
        }
        return hi;
    }

    function _exists(IIdentityRegistry registry, uint256 id) private view returns (bool) {
        try registry.ownerOf(id) returns (address) {
            return true;
        } catch {
            return false;
        }
    }
}
