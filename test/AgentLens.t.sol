// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {AgentLens, IIdentityRegistry} from "../scripts/lens/AgentLens.sol";

/// Just enough of the ERC-8004 Identity Registry for the lookup: sequential ids from 0, and a transfer clears the wallet.
contract MockRegistry {
    address[] private _owners;
    address[] private _wallets;
    string[] private _uris;

    function register(string calldata uri) external returns (uint256) {
        _owners.push(msg.sender);
        _wallets.push(msg.sender);
        _uris.push(uri);
        return _owners.length - 1;
    }

    function transfer(uint256 id, address to) external {
        require(_owners[id] == msg.sender);
        _owners[id] = to;
        _wallets[id] = address(0);
    }

    function ownerOf(uint256 id) external view returns (address) {
        require(id < _owners.length, "no such id");
        return _owners[id];
    }

    function balanceOf(address who) external view returns (uint256 n) {
        for (uint256 i; i < _owners.length; i++) {
            if (_owners[i] == who) n++;
        }
    }

    function getAgentWallet(uint256 id) external view returns (address) {
        return _wallets[id];
    }

    function tokenURI(uint256 id) external view returns (string memory) {
        return _uris[id];
    }
}

contract AgentLensTest is Test {
    AgentLens lens = new AgentLens();
    MockRegistry registry = new MockRegistry();
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address mallory = makeAddr("mallory");

    function _register(address who, string memory uri) internal returns (uint256) {
        vm.prank(who);
        return registry.register(uri);
    }

    function _find(address who) internal view returns (bool found, uint256 id, bool tooLong, string memory uri) {
        return lens.find(IIdentityRegistry(address(registry)), who);
    }

    function test_emptyRegistry() public view {
        (bool found,,,) = _find(alice);
        assertFalse(found);
    }

    function test_findsAnIdentityAmongMany() public {
        for (uint256 i; i < 37; i++) {
            _register(address(uint160(1000 + i)), "x");
        }
        uint256 mine = _register(alice, "https://example.org/alice.json");
        _register(bob, "y");
        (bool found, uint256 id, bool tooLong, string memory uri) = _find(alice);
        assertTrue(found);
        assertEq(id, mine);
        assertFalse(tooLong);
        assertEq(uri, "https://example.org/alice.json");
    }

    function test_findsTheFirstId() public {
        _register(alice, "a");
        (bool found, uint256 id,,) = _find(alice);
        assertTrue(found);
        assertEq(id, 0);
    }

    function test_newestIdentityWins() public {
        _register(alice, "old");
        _register(bob, "b");
        uint256 newer = _register(alice, "new");
        (, uint256 id,, string memory uri) = _find(alice);
        assertEq(id, newer);
        assertEq(uri, "new");
    }

    function test_notFound() public {
        _register(bob, "b");
        (bool found,,,) = _find(alice);
        assertFalse(found);
    }

    /// Someone mints an identity with a flattering name and pushes it to another address: that address is not "registered".
    function test_anIdentityPushedOntoAnAddressDoesNotCount() public {
        uint256 id = _register(mallory, "data:fake");
        vm.prank(mallory);
        registry.transfer(id, alice);
        (bool found,,,) = _find(alice);
        assertFalse(found);
    }

    function test_oversizedUriIsNotReturned() public {
        _register(alice, string(new bytes(9000)));
        (bool found,, bool tooLong, string memory uri) = _find(alice);
        assertTrue(found);
        assertTrue(tooLong);
        assertEq(bytes(uri).length, 0);
    }
}
