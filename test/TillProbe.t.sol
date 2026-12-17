// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";
import {IFHEVMExecutor} from "@fhevm/forge/interfaces/IFHEVMExecutor.sol";
import {IACL} from "@fhevm/forge/interfaces/IACL.sol";
import {TillProbe} from "../src/TillProbe.sol";

/// @dev Stands in for the ERC-7984 token when unit testing the hook: it verifies the user's encrypted
///      input, gives the receiver transient access to the amount (as a real token does), then calls the hook.
contract TokenHarness is ZamaBscConfig {
    ebool public lastResult;

    /// @dev Verify the input and hand the amount to `probe` for the rest of the transaction.
    function prepare(TillProbe probe, externalEuint64 input, bytes calldata proof) external returns (euint64 amount) {
        amount = FHE.fromExternal(input, proof);
        FHE.allowTransient(amount, address(probe));
    }

    /// @dev Same as `send` but without granting the receiver access to the amount.
    function sendWithoutGrant(TillProbe probe, externalEuint64 input, bytes calldata proof) external {
        euint64 amount = FHE.fromExternal(input, proof);
        probe.onConfidentialTransferReceived(msg.sender, msg.sender, amount, "");
    }

    function send(TillProbe probe, externalEuint64 input, bytes calldata proof) external returns (ebool result) {
        euint64 amount = FHE.fromExternal(input, proof);
        FHE.allowTransient(amount, address(probe));
        result = probe.onConfidentialTransferReceived(msg.sender, msg.sender, amount, "");
        lastResult = result;
    }
}

contract TillProbeTest is TestFhevm {
    TillProbe internal probe;
    TokenHarness internal token;
    IACL internal acl;

    address internal alice;
    address internal bob;
    address internal owner;
    uint256 internal aliceKey;

    function setUp() public override {
        super.setUp();
        token = new TokenHarness();
        (alice, aliceKey) = makeAddrAndKey("alice");
        bob = makeAddr("bob");
        owner = makeAddr("owner");
        probe = new TillProbe(owner, address(token));
        acl = IACL(fhevm.protocol().acl);
    }

    // ---------------------------------------------------------------- helpers

    function _send(address from, uint64 value) internal returns (ebool) {
        (externalEuint64 input, bytes memory proof) = encryptUint64(value, address(token), from);
        vm.prank(from);
        return token.send(probe, input, proof);
    }

    function _readAs(string memory who, euint64 handle) internal returns (uint64) {
        return decrypt(handle, address(probe), who);
    }

    /// @dev `decrypt` is an internal SDK call, so a revert must be expected through an external wrapper.
    function decryptExternally(euint64 handle, string calldata who) external returns (uint64) {
        return decrypt(handle, address(probe), who);
    }

    // ------------------------------------------------------------------ logic

    function test_storesTheReceivedAmountPerSender() public {
        _send(alice, 100);
        _send(bob, 40);

        assertEq(_readAs("alice", probe.receivedOf(alice)), 100);
        assertEq(_readAs("bob", probe.receivedOf(bob)), 40);
    }

    function test_repeatDepositsFromOneSenderAccumulate() public {
        _send(alice, 100);
        _send(alice, 25);

        assertEq(_readAs("alice", probe.receivedOf(alice)), 125);
    }

    function test_totalAddsUp() public {
        _send(alice, 100);
        _send(bob, 40);
        _send(alice, 25);

        assertEq(_readAs("owner", probe.total()), 165);
        assertEq(_readAs("owner", probe.receivedOf(alice)), 125);
        assertEq(_readAs("owner", probe.receivedOf(bob)), 40);
    }

    function test_hookReportsSuccess() public {
        ebool ok = _send(alice, 7);
        assertTrue(plaintextOf(ok));
    }

    function test_overflowStoresNothingAndReportsFailure() public {
        _send(alice, type(uint64).max);
        ebool ok = _send(bob, 1); // total would wrap

        assertFalse(plaintextOf(ok), "hook must report failure so the token refunds");
        assertEq(plaintextOf(probe.total()), type(uint64).max, "total untouched");
        assertEq(plaintextOf(probe.receivedOf(bob)), 0, "sender amount untouched");
        assertEq(plaintextOf(probe.receivedOf(alice)), type(uint64).max);
    }

    function test_zeroAmountIsAccepted() public {
        ebool ok = _send(alice, 0);
        assertTrue(plaintextOf(ok));
        assertEq(plaintextOf(probe.total()), 0);
    }

    // ------------------------------------------------------------------- ACL

    function test_aclOnPerSenderAmount() public {
        _send(alice, 100);
        bytes32 h = euint64.unwrap(probe.receivedOf(alice));

        assertTrue(acl.persistAllowed(h, address(probe)), "contract keeps access (allowThis)");
        assertTrue(acl.persistAllowed(h, alice), "sender can read own amount");
        assertTrue(acl.persistAllowed(h, owner), "owner can read");
        assertFalse(acl.persistAllowed(h, bob), "another user cannot read");
        assertFalse(acl.persistAllowed(h, address(token)), "token has no persistent access");
    }

    function test_aclOnTotal() public {
        _send(alice, 100);
        _send(bob, 40);
        bytes32 h = euint64.unwrap(probe.total());

        assertTrue(acl.persistAllowed(h, address(probe)), "contract keeps access (allowThis)");
        assertTrue(acl.persistAllowed(h, owner), "owner can read the total");
        assertFalse(acl.persistAllowed(h, alice), "a depositor cannot read the total");
        assertFalse(acl.persistAllowed(h, bob));
    }

    function test_aclIsRefreshedOnEveryWrite() public {
        _send(alice, 100);
        bytes32 first = euint64.unwrap(probe.receivedOf(alice));
        _send(alice, 1);
        bytes32 second = euint64.unwrap(probe.receivedOf(alice));

        assertTrue(first != second, "FHE results are new handles");
        assertTrue(acl.persistAllowed(second, address(probe)));
        assertTrue(acl.persistAllowed(second, alice));
        assertTrue(acl.persistAllowed(second, owner));
    }

    /// @dev FHE handles are deterministic: on the very first deposit the sender amount and the total are
    ///      computed from identical operands, so they are the same handle and share one ACL entry. Both hold
    ///      the same value at that moment, so the sender learns nothing beyond their own deposit.
    function test_firstDepositShareOneHandleWithTheTotal() public {
        _send(alice, 100);
        assertEq(euint64.unwrap(probe.receivedOf(alice)), euint64.unwrap(probe.total()));
        assertEq(plaintextOf(probe.total()), 100);

        _send(bob, 40);
        assertTrue(euint64.unwrap(probe.receivedOf(alice)) != euint64.unwrap(probe.total()), "diverges after a 2nd sender");
    }

    function test_decryptByOtherUserIsRefused() public {
        _send(alice, 100);
        euint64 h = probe.receivedOf(alice);

        vm.expectRevert();
        this.decryptExternally(h, "bob");
    }

    function test_depositorCannotDecryptTotal() public {
        _send(alice, 100);
        _send(bob, 40);
        euint64 h = probe.total();

        vm.expectRevert();
        this.decryptExternally(h, "alice");
    }

    // -------------------------------------------------------------- access

    function test_hookRejectsCallersThatAreNotTheToken() public {
        (externalEuint64 input, bytes memory proof) = encryptUint64(5, address(token), alice);
        vm.prank(alice);
        euint64 amount = token.prepare(probe, input, proof); // not a transaction boundary: allowance still live

        vm.expectRevert(abi.encodeWithSelector(TillProbe.UnauthorizedToken.selector, alice));
        vm.prank(alice);
        probe.onConfidentialTransferReceived(alice, alice, amount, "");
    }

    function test_constructorRejectsZeroAddresses() public {
        vm.expectRevert(TillProbe.ZeroAddress.selector);
        new TillProbe(address(0), address(token));
        vm.expectRevert(TillProbe.ZeroAddress.selector);
        new TillProbe(owner, address(0));
    }

    function test_hookCannotUseAnAmountItWasNotGrantedAccessTo() public {
        // A caller that is the configured token but forgot FHE.allowTransient: the executor refuses the handle.
        (externalEuint64 input, bytes memory proof) = encryptUint64(5, address(token), alice);
        vm.prank(alice);
        vm.expectPartialRevert(IFHEVMExecutor.ACLNotAllowed.selector);
        token.sendWithoutGrant(probe, input, proof);
    }

    // ------------------------------------------------------------------ HCU

    function test_hcuTable() public {
        // Warm-up is deliberately not done: first call is the cold-sender case.
        uint256 coldTotal;
        uint256 coldDepth;
        uint256 warmTotal;
        uint256 warmDepth;
        uint256 newTotal;
        uint256 newDepth;
        uint256 getterTotal;

        (coldTotal, coldDepth) = _measureHook(alice, 100);
        (warmTotal, warmDepth) = _measureHook(alice, 25);
        (newTotal, newDepth) = _measureHook(bob, 40);

        resetHCU();
        probe.total();
        probe.receivedOf(alice);
        getterTotal = lastHCU().transaction;

        console2.log("");
        console2.log("HCU per function (cleartext stack metering, @fhevm/forge)");
        console2.log("-----------------------------------------------------------------");
        console2.log("function                                   tx HCU    depth HCU");
        console2.log("onConfidentialTransferReceived (new sender)  ", coldTotal, coldDepth);
        console2.log("onConfidentialTransferReceived (repeat)      ", warmTotal, warmDepth);
        console2.log("onConfidentialTransferReceived (2nd sender)  ", newTotal, newDepth);
        console2.log("total() / receivedOf()  (views, no FHE ops)  ", getterTotal, uint256(0));
        console2.log("-----------------------------------------------------------------");
        console2.log("protocol caps: 20,000,000 per tx, depth cap per tx applies to depth column");

        assertGt(coldTotal, 0);
        assertEq(getterTotal, 0);
        assertLe(coldTotal, 20_000_000, "within the per-transaction cap");
    }

    /// @dev Measures one deposit end to end through the harness. The harness only verifies the input and grants
    ///      access (no HCU), so the reading is the hook's. A transient grant does not survive separate top-level
    ///      test calls, hence one call into the harness rather than prepare() followed by the hook.
    function _measureHook(address from, uint64 value) internal returns (uint256 txHcu, uint256 depthHcu) {
        (externalEuint64 input, bytes memory proof) = encryptUint64(value, address(token), from);
        resetHCU();
        vm.prank(from);
        token.send(probe, input, proof);
        FhevmHCUMeter memory m = lastHCU();
        return (m.transaction, m.maxHandle);
    }
}
