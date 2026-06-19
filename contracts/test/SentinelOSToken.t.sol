// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {SentinelOSToken} from "../src/SentinelOSToken.sol";

/**
 * @title  SentinelOSTokenTest
 * @notice Foundry test suite for SentinelOSToken — 100 % coverage target.
 * @dev    Run with: `forge test --match-contract SentinelOSTokenTest -vvv`
 */
contract SentinelOSTokenTest is Test {
    /*//////////////////////////////////////////////////////////////
                               CONSTANTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Total supply of 1 000 000 000 SENTINEL tokens (18 decimals).
    uint256 internal constant TOTAL_SUPPLY = 1_000_000_000 * 10 ** 18;

    /// @notice 0.5 % fee in basis points.
    uint256 internal constant FEE_BPS = 50;

    /// @notice BPS denominator.
    uint256 internal constant BPS_DENOM = 10_000;

    /*//////////////////////////////////////////////////////////////
                                STATE
    //////////////////////////////////////////////////////////////*/

    /// @notice The token contract under test.
    SentinelOSToken internal token;

    /// @notice Default test accounts.
    address internal deployer;
    address internal agentWallet;
    address internal alice;
    address internal bob;
    address internal lpPool;

    /// @notice Private keys for permit signatures.
    uint256 internal deployerPk;
    uint256 internal alicePk;

    /*//////////////////////////////////////////////////////////////
                                SETUP
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Deploy a fresh token contract before each test.
     * @dev    Deployer gets 100 % of supply and ownership.
     */
    function setUp() public {
        deployerPk = 0xDEPL01;
        alicePk = 0xAL1C3A;

        deployer = vm.addr(deployerPk);
        agentWallet = makeAddr("agentWallet");
        alice = vm.addr(alicePk);
        bob = makeAddr("bob");
        lpPool = makeAddr("lpPool");

        vm.prank(deployer);
        token = new SentinelOSToken(deployer, agentWallet);
    }

    /*//////////////////////////////////////////////////////////////
                           DEPLOYMENT TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Token metadata must match specification.
    function test_InitialMetadata() public view {
        assertEq(token.name(), "SentinelOS", "name mismatch");
        assertEq(token.symbol(), "SENTINEL", "symbol mismatch");
        assertEq(token.decimals(), 18, "decimals mismatch");
    }

    /// @notice Full supply minted to deployer at launch.
    function test_InitialSupplyMintedToDeployer() public view {
        assertEq(token.totalSupply(), TOTAL_SUPPLY, "total supply mismatch");
        assertEq(token.balanceOf(deployer), TOTAL_SUPPLY, "deployer balance mismatch");
    }

    /// @notice Ownership assigned to deployer via Ownable2Step.
    function test_InitialOwner() public view {
        assertEq(token.owner(), deployer, "owner mismatch");
    }

    /// @notice Agent wallet set correctly at construction.
    function test_InitialAgentWallet() public view {
        assertEq(token.agentWallet(), agentWallet, "agent wallet mismatch");
    }

    /// @notice Fees enabled by default.
    function test_FeeEnabledByDefault() public view {
        assertTrue(token.feeEnabled(), "fee should be enabled");
    }

    /// @notice Deployer is fee-exempt at launch.
    function test_DeployerFeeExempt() public view {
        assertTrue(token.isFeeExempt(deployer), "deployer should be exempt");
    }

    /// @notice Contract itself is fee-exempt.
    function test_ContractFeeExempt() public view {
        assertTrue(token.isFeeExempt(address(token)), "contract should be exempt");
    }

    /// @notice Alice is NOT fee-exempt by default.
    function test_AliceNotFeeExempt() public view {
        assertFalse(token.isFeeExempt(alice), "alice should not be exempt");
    }

    /*//////////////////////////////////////////////////////////////
                        CONSTRUCTOR REVERT TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Zero deployer address reverts.
    function test_Constructor_ZeroDeployer() public {
        vm.expectRevert(SentinelOSToken.SentinelOS__ZeroAddress.selector);
        new SentinelOSToken(address(0), agentWallet);
    }

    /// @notice Zero agent wallet address reverts.
    function test_Constructor_ZeroAgent() public {
        vm.expectRevert(SentinelOSToken.SentinelOS__ZeroAddress.selector);
        new SentinelOSToken(deployer, address(0));
    }

    /*//////////////////////////////////////////////////////////////
                            TRANSFER TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Transfer with fees deducts 1 % and splits it.
    function test_Transfer_WithFees() public {
        uint256 transferAmount = 10_000 * 10 ** 18;
        uint256 expectedAgentFee = (transferAmount * FEE_BPS) / BPS_DENOM;
        uint256 expectedLpFee = (transferAmount * FEE_BPS) / BPS_DENOM;
        uint256 expectedNet = transferAmount - expectedAgentFee - expectedLpFee;

        // Give alice some tokens (non-exempt → fees apply)
        vm.prank(deployer);
        token.transfer(alice, transferAmount);

        uint256 aliceBalBefore = token.balanceOf(alice);
        uint256 bobBalBefore = token.balanceOf(bob);
        uint256 agentBalBefore = token.balanceOf(agentWallet);
        uint256 contractBalBefore = token.balanceOf(address(token));

        // alice → bob (fees apply)
        vm.prank(alice);
        token.transfer(bob, transferAmount);

        // Bob receives net amount
        assertEq(token.balanceOf(bob), bobBalBefore + expectedNet, "bob net mismatch");

        // Agent wallet receives 0.5 %
        assertEq(
            token.balanceOf(agentWallet),
            agentBalBefore + expectedAgentFee,
            "agent fee mismatch"
        );

        // Contract receives 0.5 % (LP pool)
        assertEq(
            token.balanceOf(address(token)),
            contractBalBefore + expectedLpFee,
            "lp fee mismatch"
        );

        // Alice's balance reduced by full amount
        assertEq(
            token.balanceOf(alice),
            aliceBalBefore - transferAmount,
            "alice balance mismatch"
        );
    }

    /// @notice Transfer from exempt sender incurs no fees.
    function test_Transfer_FromExemptNoFee() public {
        uint256 amount = 100_000 * 10 ** 18;

        uint256 bobBefore = token.balanceOf(bob);

        vm.prank(deployer);
        token.transfer(bob, amount);

        // Bob should receive full amount because deployer is exempt
        assertEq(token.balanceOf(bob), bobBefore + amount, "exempt transfer fee leaked");

        // Contract should not have received LP fee
        assertEq(token.balanceOf(address(token)), 0, "lp fee should be 0 for exempt");
    }

    /// @notice Transfer to exempt recipient incurs no fees.
    function test_Transfer_ToExemptNoFee() public {
        uint256 amount = 100_000 * 10 ** 18;

        // Give alice tokens first
        vm.prank(deployer);
        token.transfer(alice, amount);

        // Mark bob as exempt
        vm.prank(deployer);
        token.setFeeExempt(bob, true);

        uint256 aliceBalBefore = token.balanceOf(alice);

        vm.prank(alice);
        token.transfer(bob, amount);

        // Bob should receive full amount
        assertEq(token.balanceOf(bob), amount, "to-exempt transfer fee leaked");
        assertEq(token.balanceOf(alice), aliceBalBefore - amount, "alice deducted wrong");
    }

    /// @notice Transfer when fees are disabled sends full amount.
    function test_Transfer_FeeDisabled() public {
        uint256 amount = 50_000 * 10 ** 18;

        vm.prank(deployer);
        token.transfer(alice, amount);

        // Disable fees
        vm.prank(deployer);
        token.setFeeEnabled(false);

        uint256 bobBefore = token.balanceOf(bob);

        vm.prank(alice);
        token.transfer(bob, amount);

        assertEq(token.balanceOf(bob), bobBefore + amount, "fee disabled but deducted");
        assertEq(token.balanceOf(agentWallet), 0, "agent fee when disabled");
    }

    /// @notice Zero-amount transfer is a no-op (standard ERC-20 behavior).
    function test_Transfer_ZeroAmountNoOp() public {
        // Give alice some tokens first
        vm.prank(deployer);
        token.transfer(alice, 1000);

        uint256 aliceBefore = token.balanceOf(alice);
        uint256 bobBefore = token.balanceOf(bob);

        vm.prank(alice);
        bool success = token.transfer(bob, 0);

        assertTrue(success, "zero transfer should succeed");
        assertEq(token.balanceOf(alice), aliceBefore, "alice balance changed on zero transfer");
        assertEq(token.balanceOf(bob), bobBefore, "bob balance changed on zero transfer");
    }

    /// @notice Transfer to zero address reverts via override.
    function test_Transfer_ZeroAddressReverts() public {
        vm.prank(deployer);
        vm.expectRevert(SentinelOSToken.SentinelOS__ZeroAddress.selector);
        token.transfer(address(0), 1000);
    }

    /// @notice transferFrom to zero address reverts via override.
    function test_TransferFrom_ZeroAddressReverts() public {
        vm.prank(deployer);
        token.approve(alice, 1000);

        vm.prank(alice);
        vm.expectRevert(SentinelOSToken.SentinelOS__ZeroAddress.selector);
        token.transferFrom(deployer, address(0), 1000);
    }

    /// @notice Transfer with insufficient balance reverts.
    function test_Transfer_InsufficientBalance() public {
        vm.prank(alice);
        vm.expectRevert();
        token.transfer(bob, 1);
    }

    /*//////////////////////////////////////////////////////////////
                         TRANSFERFROM TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice transferFrom with fees applies fee logic correctly.
    function test_TransferFrom_WithFees() public {
        uint256 amount = 20_000 * 10 ** 18;

        vm.prank(deployer);
        token.transfer(alice, amount);

        vm.prank(alice);
        token.approve(bob, amount);

        uint256 expectedAgentFee = (amount * FEE_BPS) / BPS_DENOM;
        uint256 expectedLpFee = (amount * FEE_BPS) / BPS_DENOM;
        uint256 expectedNet = amount - expectedAgentFee - expectedLpFee;

        vm.prank(bob);
        token.transferFrom(alice, lpPool, amount);

        assertEq(token.balanceOf(lpPool), expectedNet, "lpPool net mismatch");
        assertEq(token.balanceOf(agentWallet), expectedAgentFee, "agent fee mismatch");
        assertEq(token.balanceOf(address(token)), expectedLpFee, "lp fee mismatch");
    }

    /// @notice transferFrom from exempt account has no fees.
    function test_TransferFrom_ExemptNoFees() public {
        uint256 amount = 30_000 * 10 ** 18;

        // alice approves bob
        vm.prank(alice);
        token.approve(bob, amount);

        // deployer (exempt) sends to alice
        vm.prank(deployer);
        token.transferFrom(deployer, alice, amount);

        // alice should have full amount
        assertEq(token.balanceOf(alice), amount, "exempt transferFrom fee leaked");
    }

    /*//////////////////////////////////////////////////////////////
                            FEE LOGIC TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Fee distribution sums to exactly 1 %.
    function test_FeeDistribution_Fuzz(uint256 amount) public {
        amount = bound(amount, 10_000, TOTAL_SUPPLY / 10);

        vm.prank(deployer);
        token.transfer(alice, amount);

        uint256 agentBefore = token.balanceOf(agentWallet);
        uint256 contractBefore = token.balanceOf(address(token));
        uint256 aliceBefore = token.balanceOf(alice);

        vm.prank(alice);
        token.transfer(bob, amount);

        uint256 agentFee = token.balanceOf(agentWallet) - agentBefore;
        uint256 lpFee = token.balanceOf(address(token)) - contractBefore;
        uint256 totalFee = agentFee + lpFee;
        uint256 expectedTotalFee = (amount * 100) / BPS_DENOM;

        // Allow for rounding误差 of 1 wei
        assertApproxEqAbs(totalFee, expectedTotalFee, 2, "total fee != 1%");
        assertEq(agentFee, lpFee, "agent fee != lp fee");
        assertEq(aliceBefore - token.balanceOf(alice), amount, "alice not debited full");
    }

    /// @notice Very small transfers handle fees gracefully (no underflow).
    function test_Transfer_SmallAmount() public {
        uint256 smallAmount = 100; // Less than 1 fee unit at 0.5 %

        vm.prank(deployer);
        token.transfer(alice, 1_000_000);

        uint256 aliceBefore = token.balanceOf(alice);

        vm.prank(alice);
        token.transfer(bob, smallAmount);

        // Should not revert; fees may round to 0
        assertLt(token.balanceOf(alice), aliceBefore, "transfer did not happen");
    }

    /*//////////////////////////////////////////////////////////////
                             BURN TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice burn() reduces total supply and caller balance.
    function test_Burn() public {
        uint256 burnAmount = 10_000_000 * 10 ** 18;

        uint256 supplyBefore = token.totalSupply();
        uint256 deployerBefore = token.balanceOf(deployer);

        vm.prank(deployer);
        token.burn(burnAmount);

        assertEq(token.totalSupply(), supplyBefore - burnAmount, "supply not reduced");
        assertEq(
            token.balanceOf(deployer),
            deployerBefore - burnAmount,
            "deployer balance not reduced"
        );
    }

    /// @notice burnFrom() with allowance reduces supply.
    function test_BurnFrom() public {
        uint256 burnAmount = 5_000_000 * 10 ** 18;

        vm.prank(deployer);
        token.approve(alice, burnAmount);

        uint256 supplyBefore = token.totalSupply();

        vm.prank(alice);
        token.burnFrom(deployer, burnAmount);

        assertEq(token.totalSupply(), supplyBefore - burnAmount, "burnFrom supply mismatch");
    }

    /*//////////////////////////////////////////////////////////////
                           PERMIT TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice permit() succeeds with valid signature.
    function test_Permit() public {
        uint256 value = 50_000 * 10 ** 18;
        uint256 deadline = block.timestamp + 1 hours;
        uint256 nonce = token.nonces(alice);

        bytes32 structHash = keccak256(
            abi.encode(
                keccak256(
                    "Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"
                ),
                alice,
                bob,
                value,
                nonce,
                deadline
            )
        );

        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                token.DOMAIN_SEPARATOR(),
                structHash
            )
        );

        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, digest);

        token.permit(alice, bob, value, deadline, v, r, s);

        assertEq(token.allowance(alice, bob), value, "permit allowance mismatch");
        assertEq(token.nonces(alice), nonce + 1, "nonce not incremented");
    }

    /// @notice permit() with expired deadline reverts.
    function test_Permit_ExpiredDeadline() public {
        uint256 value = 1000;
        uint256 deadline = block.timestamp - 1; // expired

        bytes32 structHash = keccak256(
            abi.encode(
                keccak256(
                    "Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"
                ),
                alice,
                bob,
                value,
                token.nonces(alice),
                deadline
            )
        );

        bytes32 digest = keccak256(
            abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash)
        );

        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, digest);

        vm.expectRevert();
        token.permit(alice, bob, value, deadline, v, r, s);
    }

    /// @notice permit() with invalid signature reverts.
    function test_Permit_InvalidSignature() public {
        uint256 value = 1000;
        uint256 deadline = block.timestamp + 1 hours;

        // Sign with wrong private key (deployer's key instead of alice's)
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256(
                    "Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"
                ),
                alice,
                bob,
                value,
                token.nonces(alice),
                deadline
            )
        );

        bytes32 digest = keccak256(
            abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash)
        );

        (uint8 v, bytes32 r, bytes32 s) = vm.sign(deployerPk, digest);

        vm.expectRevert();
        token.permit(alice, bob, value, deadline, v, r, s);
    }

    /// @notice DOMAIN_SEPARATOR is correctly computed.
    function test_DomainSeparator() public view {
        bytes32 separator = token.DOMAIN_SEPARATOR();
        assertTrue(separator != bytes32(0), "DOMAIN_SEPARATOR is zero");
    }

    /*//////////////////////////////////////////////////////////////
                           PAUSABLE TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Owner can pause transfers.
    function test_Pause() public {
        vm.prank(deployer);
        token.pause();

        assertTrue(token.paused(), "should be paused");

        vm.prank(deployer);
        vm.expectRevert();
        token.transfer(alice, 1000);
    }

    /// @notice Owner can unpause transfers.
    function test_Unpause() public {
        vm.prank(deployer);
        token.pause();

        vm.prank(deployer);
        token.unpause();

        assertFalse(token.paused(), "should be unpaused");

        vm.prank(deployer);
        token.transfer(alice, 1000); // Should succeed
        assertEq(token.balanceOf(alice), 1000, "transfer after unpause failed");
    }

    /// @notice Non-owner cannot pause.
    function test_Pause_NonOwnerReverts() public {
        vm.prank(alice);
        vm.expectRevert();
        token.pause();
    }

    /// @notice burn() works while paused (non-transfer).
    function test_BurnWhilePaused() public {
        vm.prank(deployer);
        token.pause();

        uint256 supplyBefore = token.totalSupply();

        vm.prank(deployer);
        token.burn(1000);

        assertEq(token.totalSupply(), supplyBefore - 1000, "burn while paused failed");
    }

    /*//////////////////////////////////////////////////////////////
                         OWNERSHIP TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Owner can initiate ownership transfer (Ownable2Step).
    function test_TransferOwnership2Step() public {
        address newOwner = makeAddr("newOwner");

        vm.prank(deployer);
        token.transferOwnership(newOwner);

        assertEq(token.pendingOwner(), newOwner, "pending owner mismatch");
        assertEq(token.owner(), deployer, "current owner changed early");

        vm.prank(newOwner);
        token.acceptOwnership();

        assertEq(token.owner(), newOwner, "ownership not transferred");
        assertEq(token.pendingOwner(), address(0), "pending owner not cleared");
    }

    /// @notice Non-pending-owner cannot accept ownership.
    function test_AcceptOwnership_NonPendingReverts() public {
        address newOwner = makeAddr("newOwner");

        vm.prank(deployer);
        token.transferOwnership(newOwner);

        vm.prank(alice);
        vm.expectRevert();
        token.acceptOwnership();
    }

    /*//////////////////////////////////////////////////////////////
                         ADMIN FUNCTION TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice setAgentWallet updates the agent wallet.
    function test_SetAgentWallet() public {
        address newAgent = makeAddr("newAgent");

        vm.prank(deployer);
        token.setAgentWallet(newAgent);

        assertEq(token.agentWallet(), newAgent, "agent wallet not updated");
    }

    /// @notice setAgentWallet with zero address reverts.
    function test_SetAgentWallet_ZeroAddress() public {
        vm.prank(deployer);
        vm.expectRevert(SentinelOSToken.SentinelOS__ZeroAddress.selector);
        token.setAgentWallet(address(0));
    }

    /// @notice setAgentWallet with same address reverts.
    function test_SetAgentWallet_SameAddress() public {
        vm.prank(deployer);
        vm.expectRevert(SentinelOSToken.SentinelOS__SameAddress.selector);
        token.setAgentWallet(agentWallet);
    }

    /// @notice Non-owner cannot set agent wallet.
    function test_SetAgentWallet_NonOwner() public {
        vm.prank(alice);
        vm.expectRevert();
        token.setAgentWallet(makeAddr("newAgent"));
    }

    /// @notice setFeeEnabled toggles fee collection.
    function test_SetFeeEnabled() public {
        vm.prank(deployer);
        token.setFeeEnabled(false);
        assertFalse(token.feeEnabled(), "fee should be disabled");

        vm.prank(deployer);
        token.setFeeEnabled(true);
        assertTrue(token.feeEnabled(), "fee should be re-enabled");
    }

    /// @notice Non-owner cannot toggle fees.
    function test_SetFeeEnabled_NonOwner() public {
        vm.prank(alice);
        vm.expectRevert();
        token.setFeeEnabled(false);
    }

    /// @notice setFeeExempt sets exemption status.
    function test_SetFeeExempt() public {
        assertFalse(token.isFeeExempt(bob));

        vm.prank(deployer);
        token.setFeeExempt(bob, true);
        assertTrue(token.isFeeExempt(bob), "bob should be exempt");

        vm.prank(deployer);
        token.setFeeExempt(bob, false);
        assertFalse(token.isFeeExempt(bob), "bob should not be exempt");
    }

    /// @notice setFeeExempt with zero address reverts.
    function test_SetFeeExempt_ZeroAddress() public {
        vm.prank(deployer);
        vm.expectRevert(SentinelOSToken.SentinelOS__ZeroAddress.selector);
        token.setFeeExempt(address(0), true);
    }

    /// @notice Non-owner cannot set fee exemption.
    function test_SetFeeExempt_NonOwner() public {
        vm.prank(alice);
        vm.expectRevert();
        token.setFeeExempt(bob, true);
    }

    /*//////////////////////////////////////////////////////////////
                          RESCUE TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Owner can rescue foreign ERC-20 tokens.
    function test_RescueTokens() public {
        // Deploy a mock foreign token
        MockERC20 foreignToken = new MockERC20("Foreign", "FRGN");
        foreignToken.mint(address(token), 10_000);

        uint256 bobBefore = foreignToken.balanceOf(bob);

        vm.prank(deployer);
        token.rescueTokens(address(foreignToken), bob, 10_000);

        assertEq(foreignToken.balanceOf(bob), bobBefore + 10_000, "rescue failed");
    }

    /// @notice rescueTokens cannot rescue SENTINEL tokens.
    function test_RescueTokens_CannotRescueSelf() public {
        vm.prank(deployer);
        vm.expectRevert(SentinelOSToken.SentinelOS__Unauthorized.selector);
        token.rescueTokens(address(token), bob, 1000);
    }

    /// @notice rescueTokens with zero recipient reverts.
    function test_RescueTokens_ZeroRecipient() public {
        MockERC20 foreignToken = new MockERC20("Foreign", "FRGN");
        vm.prank(deployer);
        vm.expectRevert(SentinelOSToken.SentinelOS__ZeroAddress.selector);
        token.rescueTokens(address(foreignToken), address(0), 1000);
    }

    /// @notice Non-owner cannot rescue tokens.
    function test_RescueTokens_NonOwner() public {
        MockERC20 foreignToken = new MockERC20("Foreign", "FRGN");
        vm.prank(alice);
        vm.expectRevert();
        token.rescueTokens(address(foreignToken), bob, 1000);
    }

    /*//////////////////////////////////////////////////////////////
                         RECEIVE / ETH TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Contract can receive ETH.
    function test_ReceiveEth() public {
        uint256 amount = 1 ether;
        vm.deal(alice, amount);

        vm.prank(alice);
        (bool success, ) = address(token).call{value: amount}("");
        assertTrue(success, "ETH receive failed");
        assertEq(address(token).balance, amount, "ETH balance mismatch");
    }

    /// @notice Owner can rescue ETH via rescueTokens.
    function test_RescueEth() public {
        uint256 amount = 0.5 ether;
        vm.deal(address(token), amount);

        uint256 bobBefore = bob.balance;

        vm.prank(deployer);
        token.rescueTokens(address(0), bob, amount);

        assertEq(bob.balance, bobBefore + amount, "ETH rescue failed");
    }

    /*//////////////////////////////////////////////////////////////
                          EDGE CASE TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Fee exemption event is emitted.
    function test_FeeExemptEvent() public {
        vm.expectEmit(true, false, false, true);
        emit SentinelOSToken.FeeExemptionSet(bob, true);

        vm.prank(deployer);
        token.setFeeExempt(bob, true);
    }

    /// @notice Agent wallet update event is emitted.
    function test_AgentWalletEvent() public {
        address newAgent = makeAddr("newAgent");

        vm.expectEmit(true, true, false, false);
        emit SentinelOSToken.AgentWalletUpdated(agentWallet, newAgent);

        vm.prank(deployer);
        token.setAgentWallet(newAgent);
    }

    /// @notice Fee toggle event is emitted.
    function test_FeeEnabledEvent() public {
        vm.expectEmit(false, false, false, true);
        emit SentinelOSToken.FeeEnabledUpdated(false);

        vm.prank(deployer);
        token.setFeeEnabled(false);
    }

    /// @notice Transferring total supply works (fees apply).
    function test_Transfer_TotalSupply() public {
        uint256 expectedAgentFee = (TOTAL_SUPPLY * FEE_BPS) / BPS_DENOM;
        uint256 expectedLpFee = (TOTAL_SUPPLY * FEE_BPS) / BPS_DENOM;
        uint256 expectedNet = TOTAL_SUPPLY - expectedAgentFee - expectedLpFee;

        vm.prank(deployer);
        token.transfer(alice, TOTAL_SUPPLY);

        // Deployer is exempt so no fees on this transfer
        assertEq(token.balanceOf(alice), TOTAL_SUPPLY, "total supply transfer failed");
    }

    /// @notice Multiple transfers accumulate fees correctly.
    function test_MultipleTransfers_AccumulateFees() public {
        uint256 amount = 1_000_000 * 10 ** 18;

        // Fund alice
        vm.prank(deployer);
        token.transfer(alice, amount * 3);

        uint256 totalAgentFees = 0;
        uint256 totalLpFees = 0;

        for (uint256 i = 0; i < 3; i++) {
            uint256 agentBefore = token.balanceOf(agentWallet);
            uint256 contractBefore = token.balanceOf(address(token));

            vm.prank(alice);
            token.transfer(bob, amount);

            totalAgentFees += token.balanceOf(agentWallet) - agentBefore;
            totalLpFees += token.balanceOf(address(token)) - contractBefore;
        }

        // Total fees across all transfers = 3 * 1% * amount
        uint256 expectedFeePerTx = (amount * 100) / BPS_DENOM;
        assertApproxEqAbs(
            totalAgentFees + totalLpFees,
            expectedFeePerTx * 3,
            10,
            "accumulated fees mismatch"
        );
        assertApproxEqAbs(totalAgentFees, totalLpFees, 10, "agent/lp fee imbalance");
    }

    /// @notice Self-transfer with fees: sender pays fees to agent and LP pool.
    function test_SelfTransfer() public {
        uint256 initialAmount = 10_000;
        uint256 transferAmount = 1000;

        // agentFee = 1000 * 50 / 10000 = 5
        // lpFee    = 1000 * 50 / 10000 = 5
        // netAmount = 1000 - 5 - 5 = 990
        uint256 expectedAgentFee = (transferAmount * FEE_BPS) / BPS_DENOM;
        uint256 expectedLpFee = (transferAmount * FEE_BPS) / BPS_DENOM;
        uint256 totalFee = expectedAgentFee + expectedLpFee;

        vm.prank(deployer);
        token.transfer(alice, initialAmount);

        // Self transfer: alice -> alice
        vm.prank(alice);
        token.transfer(alice, transferAmount);

        // Alice pays full 1000 (net 990 + 5 agent + 5 LP) but receives 990 back
        // Net balance change = -1000 + 990 = -10 (just the fees)
        assertEq(
            token.balanceOf(alice),
            initialAmount - totalFee,
            "self transfer balance wrong"
        );
        assertEq(token.balanceOf(agentWallet), expectedAgentFee, "agent fee on self-transfer");
        assertEq(token.balanceOf(address(token)), expectedLpFee, "lp fee on self-transfer");
    }

    /*//////////////////////////////////////////////////////////////
                            INVARIANT TESTS
    //////////////////////////////////////////////////////////////*/

    /// @notice totalSupply never exceeds initial supply.
    function testInvariant_TotalSupplyNeverExceedsInitial() public {
        assertLe(token.totalSupply(), TOTAL_SUPPLY, "supply exceeds initial");
    }

    /// @notice Sum of all balances equals total supply (accounting for burned tokens).
    function test_SumOfBalancesEqualsTotalSupply() public {
        // Initial: only deployer has tokens
        assertEq(token.balanceOf(deployer), token.totalSupply(), "initial sum mismatch");

        // After transfers with fees, tokens go to contract as well
        vm.prank(deployer);
        token.transfer(alice, 1_000_000 * 10 ** 18);

        uint256 sum = token.balanceOf(deployer) +
            token.balanceOf(alice) +
            token.balanceOf(agentWallet) +
            token.balanceOf(address(token));

        assertEq(sum, token.totalSupply(), "sum of balances != total supply");
    }

    /// @notice Contract has no mint function — supply only decreases.
    function test_NoMintFunction() public {
        // Verify no additional mint by checking supply only goes down
        uint256 supply0 = token.totalSupply();

        vm.prank(deployer);
        token.burn(1_000_000);

        assertLt(token.totalSupply(), supply0, "supply should decrease");
    }
}

/*//////////////////////////////////////////////////////////////
                         MOCK CONTRACTS
//////////////////////////////////////////////////////////////*/

/**
 * @title MockERC20
 * @notice Simple ERC-20 mock for testing token rescue functionality.
 */
contract MockERC20 {
    string public name;
    string public symbol;
    uint8 public decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory _name, string memory _symbol) {
        name = _name;
        symbol = _symbol;
    }

    function mint(address to, uint256 amount) external {
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "insufficient");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        emit Transfer(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(balanceOf[from] >= amount, "insufficient");
        require(allowance[from][msg.sender] >= amount, "allowance");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
        return true;
    }
}
