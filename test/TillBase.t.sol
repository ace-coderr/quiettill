// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {IACL} from "@fhevm/forge/interfaces/IACL.sol";
import {TillRegistry} from "../src/TillRegistry.sol";
import {TillBooks} from "../src/TillBooks.sol";
import {TillCredit} from "../src/TillCredit.sol";
import {TillEscrow} from "../src/TillEscrow.sol";
import {TillRouter} from "../src/TillRouter.sol";

/// @dev Interface to the test ERC-7984 token, which is built with a newer solc and deployed from its artifact.
interface ITestToken {
    function mint(address to, uint64 amount) external;
    function confidentialTransferAndCall(
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof,
        bytes calldata data
    ) external returns (euint64 transferred);
    function confidentialTransfer(address to, externalEuint64 encryptedAmount, bytes calldata inputProof)
        external
        returns (euint64 transferred);
    function confidentialBalanceOf(address account) external view returns (euint64);
}

/// @notice Shared fixture: the real Till contracts wired together on top of a real OpenZeppelin ERC-7984 token,
///         running on the cleartext FHEVM stack (Zama forge library).
abstract contract TillBase is TestFhevm {
    uint64 internal constant PERIOD = 1 days;
    uint64 internal constant PER_PAYER_CAP = 100e6;
    uint64 internal constant SETTLEMENT_WINDOW = 1 days;
    uint64 internal constant UNIT = 1e6;

    ITestToken internal token;
    TillRegistry internal registry;
    TillBooks internal books;
    TillCredit internal credit;
    TillEscrow internal escrow;
    TillRouter internal router;
    IACL internal acl;

    address internal admin = makeAddr("admin");
    address internal merchant;
    uint256 internal merchantKey;
    address internal payout;
    uint256 internal payoutKey;
    address internal lender;
    uint256 internal lenderKey;
    address internal p1;
    uint256 internal k1;
    address internal p2;
    uint256 internal k2;
    address internal p3;
    uint256 internal k3;
    address internal p4;
    uint256 internal k4;
    address internal outsider;
    uint256 internal outsiderKey;

    uint256 internal mid; // merchant id

    function setUp() public virtual override {
        super.setUp();
        vm.warp(100 days); // start on a clean period boundary

        (merchant, merchantKey) = makeAddrAndKey("merchant");
        (payout, payoutKey) = makeAddrAndKey("payout");
        (lender, lenderKey) = makeAddrAndKey("lender");
        (p1, k1) = makeAddrAndKey("p1");
        (p2, k2) = makeAddrAndKey("p2");
        (p3, k3) = makeAddrAndKey("p3");
        (p4, k4) = makeAddrAndKey("p4");
        (outsider, outsiderKey) = makeAddrAndKey("outsider");

        token = ITestToken(deployCode("TestToken.sol:TestToken"));
        registry = new TillRegistry(admin, PERIOD, PER_PAYER_CAP);
        books = new TillBooks(address(registry), admin);
        credit = new TillCredit(address(token), address(registry), address(books), lender, admin);
        escrow = new TillEscrow(address(token), address(registry), admin, SETTLEMENT_WINDOW);
        router =
            new TillRouter(address(token), address(registry), address(books), address(credit), address(escrow), admin);

        vm.startPrank(admin);
        books.wire(address(router), address(credit));
        credit.wire(address(router));
        escrow.wire(address(router), address(credit));
        vm.stopPrank();

        acl = IACL(fhevm.protocol().acl);

        vm.prank(merchant);
        mid = registry.register("Quiet Coffee", payout);
    }

    // ------------------------------------------------------------- scenario helpers

    function _terms() internal pure returns (TillCredit.Terms memory t) {
        t = TillCredit.Terms({
            rateBps: 5000, // limit = 50% of trailing credit revenue
            factorBps: 11_000, // owe 110% of what was advanced
            holdbackBps: 2000, // 20% of every payment goes to repayment
            windowPeriods: 7,
            termCheckpoints: 4,
            minDistinctPayers: 3,
            checkpointLength: 1 days,
            cap: 200e6,
            minRepayment: 5e6,
            posted: false
        });
    }

    function _postTerms(TillCredit.Terms memory t) internal {
        vm.prank(lender);
        credit.postTerms(t);
    }

    function _lenderDeposit(uint64 amount) internal {
        token.mint(lender, amount);
        (externalEuint64 ext, bytes memory proof) = encryptUint64(amount, address(token), lender);
        vm.prank(lender);
        token.confidentialTransferAndCall(address(credit), ext, proof, "");
    }

    function _fund(address who, uint64 amount) internal {
        token.mint(who, amount);
    }

    function _invoice(address payer, uint64 amount) internal returns (uint256 id) {
        (externalEuint64 ext, bytes memory proof) = encryptUint64(amount, address(router), merchant);
        vm.prank(merchant);
        id = router.createInvoice(mid, payer, ext, proof);
    }

    function _pay(address payer, uint256 invoiceId, uint64 amount) internal {
        (externalEuint64 ext, bytes memory proof) = encryptUint64(amount, address(token), payer);
        vm.prank(payer);
        token.confidentialTransferAndCall(address(router), ext, proof, abi.encode(mid, invoiceId));
    }

    /// @dev Creates an invoice for `payer` and pays it in full.
    function _invoiceAndPay(address payer, uint64 amount) internal returns (uint256 id) {
        _fund(payer, amount);
        id = _invoice(payer, amount);
        _pay(payer, id, amount);
    }

    /// @dev Three different payers pay 40 each: gross 120, credit 120, three distinct payers.
    function _seedRevenue() internal {
        _invoiceAndPay(p1, 40 * UNIT);
        _invoiceAndPay(p2, 40 * UNIT);
        _invoiceAndPay(p3, 40 * UNIT);
    }

    function _draw(uint64 amount) internal {
        (externalEuint64 ext, bytes memory proof) = encryptUint64(amount, address(credit), merchant);
        vm.prank(merchant);
        credit.requestDraw(mid, ext, proof);
    }

    /// @dev Lender funded, terms posted, revenue seeded and a draw of `amount` taken.
    function _openAdvance(uint64 amount) internal {
        _lenderDeposit(1000 * UNIT);
        _postTerms(_terms());
        _seedRevenue();
        _draw(amount);
    }

    // ----------------------------------------------------------------- reading values

    function balanceOf(address who, uint256 key) internal returns (uint64) {
        euint64 h = token.confidentialBalanceOf(who);
        if (euint64.unwrap(h) == bytes32(0)) return 0; // never held any token
        return decrypt(h, address(token), key);
    }

    function dec(euint64 handle, address viaContract, uint256 key) internal returns (uint64) {
        return decrypt(handle, viaContract, key);
    }

    function decB(ebool handle, address viaContract, uint256 key) internal returns (bool) {
        return decrypt(handle, viaContract, key);
    }

    /// @dev `decrypt` is an internal SDK call, so reverts must be observed through an external wrapper.
    function decExt(euint64 handle, address viaContract, uint256 key) external returns (uint64) {
        return decrypt(handle, viaContract, key);
    }

    function decBExt(ebool handle, address viaContract, uint256 key) external returns (bool) {
        return decrypt(handle, viaContract, key);
    }

    function canDecrypt(euint64 handle, address viaContract, uint256 key) internal returns (bool) {
        try this.decExt(handle, viaContract, key) returns (uint64) {
            return true;
        } catch {
            return false;
        }
    }

    function canDecryptB(ebool handle, address viaContract, uint256 key) internal returns (bool) {
        try this.decBExt(handle, viaContract, key) returns (bool) {
            return true;
        } catch {
            return false;
        }
    }

    function allowed(euint64 h, address who) internal view returns (bool) {
        return acl.persistAllowed(euint64.unwrap(h), who);
    }

    function allowedB(ebool h, address who) internal view returns (bool) {
        return acl.persistAllowed(ebool.unwrap(h), who);
    }

    function period() internal view returns (uint64) {
        return registry.currentPeriod();
    }

    function gross(uint64 p) internal returns (uint64) {
        return dec(books.grossRevenue(mid, p), address(books), merchantKey);
    }

    function creditRev(uint64 p) internal returns (uint64) {
        return dec(books.creditRevenue(mid, p), address(books), merchantKey);
    }

    function debt() internal returns (uint64) {
        return dec(credit.debtOf(mid), address(credit), merchantKey);
    }
}
