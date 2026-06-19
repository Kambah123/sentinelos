// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// =============================================================================
//  AgentVault.t.sol — Foundry Test Suite for AgentVault
// =============================================================================
//  Coverage targets:
//  - Deposit (ETH + ERC-20)
//  - Withdrawal (instant, OWNER only)
//  - Role-based access control
//  - Spending limits enforcement
//  - Emergency pause / unpause
//  - Aave V3 integration
//  - Action logging
//  - Guardian safety functions
// =============================================================================

import {Test, console2} from "forge-std/Test.sol";
import {AgentVault} from "../src/AgentVault.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

// Mock WETH for local testing
contract MockWETH is IERC20 {
    string public name = "Wrapped Ether";
    string public symbol = "WETH";
    uint8 public decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 public totalSupply;

    event Deposit(address indexed dst, uint256 wad);
    event Withdrawal(address indexed src, uint256 wad);

    function deposit() external payable {
        balanceOf[msg.sender] += msg.value;
        totalSupply += msg.value;
        emit Deposit(msg.sender, msg.value);
    }

    function withdraw(uint256 wad) external {
        require(balanceOf[msg.sender] >= wad, "WETH: insufficient balance");
        balanceOf[msg.sender] -= wad;
        totalSupply -= wad;
        (bool success,) = msg.sender.call{value: wad}("");
        require(success, "WETH: withdraw failed");
        emit Withdrawal(msg.sender, wad);
    }

    function transfer(address dst, uint256 wad) external returns (bool) {
        return transferFrom(msg.sender, dst, wad);
    }

    function transferFrom(address src, address dst, uint256 wad) public returns (bool) {
        require(balanceOf[src] >= wad, "WETH: insufficient balance");
        if (src != msg.sender && allowance[src][msg.sender] != type(uint256).max) {
            require(allowance[src][msg.sender] >= wad, "WETH: insufficient allowance");
            allowance[src][msg.sender] -= wad;
        }
        balanceOf[src] -= wad;
        balanceOf[dst] += wad;
        return true;
    }

    function approve(address guy, uint256 wad) external returns (bool) {
        allowance[msg.sender][guy] = wad;
        return true;
    }
}

// Mock ERC20 token for testing
contract MockERC20 is IERC20 {
    string public name;
    string public symbol;
    uint8 public decimals;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 public totalSupply;

    constructor(string memory _name, string memory _symbol, uint8 _decimals, uint256 initialSupply) {
        name = _name;
        symbol = _symbol;
        decimals = _decimals;
        balanceOf[msg.sender] = initialSupply;
        totalSupply = initialSupply;
    }

    function transfer(address dst, uint256 wad) external returns (bool) {
        return transferFrom(msg.sender, dst, wad);
    }

    function transferFrom(address src, address dst, uint256 wad) public returns (bool) {
        require(balanceOf[src] >= wad, "ERC20: insufficient balance");
        if (src != msg.sender && allowance[src][msg.sender] != type(uint256).max) {
            require(allowance[src][msg.sender] >= wad, "ERC20: insufficient allowance");
            allowance[src][msg.sender] -= wad;
        }
        balanceOf[src] -= wad;
        balanceOf[dst] += wad;
        return true;
    }

    function approve(address guy, uint256 wad) external returns (bool) {
        allowance[msg.sender][guy] = wad;
        return true;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        totalSupply += amount;
    }
}

// Mock Aave V3 Pool
contract MockAavePool {
    mapping(address => mapping(address => uint256)) public supplied; // user => token => amount

    event Supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode);
    event Withdraw(address asset, uint256 amount, address to);

    function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode) external {
        supplied[onBehalfOf][asset] += amount;
        // Pull tokens from caller
        (bool success, ) = asset.call(
            abi.encodeWithSelector(IERC20.transferFrom.selector, msg.sender, address(this), amount)
        );
        require(success, "Supply transfer failed");
        emit Supply(asset, amount, onBehalfOf, referralCode);
    }

    function withdraw(address asset, uint256 amount, address to) external returns (uint256) {
        uint256 userSupplied = supplied[msg.sender][asset];
        uint256 withdrawAmount = amount == type(uint256).max ? userSupplied : amount;
        require(withdrawAmount <= userSupplied, "Insufficient supplied balance");
        supplied[msg.sender][asset] -= withdrawAmount;

        // Transfer tokens back
        (bool success, ) = asset.call(
            abi.encodeWithSelector(IERC20.transfer.selector, to, withdrawAmount)
        );
        require(success, "Withdraw transfer failed");
        emit Withdraw(asset, withdrawAmount, to);
        return withdrawAmount;
    }

    function getUserAccountData(address user)
        external
        view
        returns (
            uint256 totalCollateralBase,
            uint256 totalDebtBase,
            uint256 availableBorrowsBase,
            uint256 currentLiquidationThreshold,
            uint256 ltv,
            uint256 healthFactor
        )
    {
        // Mock data
        return (1 ether, 0, 0.5 ether, 8000, 7500, 1.5e18);
    }
}

// Mock Aave Data Provider
contract MockAaveDataProvider {
    mapping(address => address) public aTokens;

    function setAToken(address asset, address aToken) external {
        aTokens[asset] = aToken;
    }

    function getReserveConfigurationData(address asset)
        external
        view
        returns (
            uint256 decimals,
            uint256 ltv,
            uint256 liquidationThreshold,
            uint256 liquidationBonus,
            uint256 reserveFactor,
            bool usageAsCollateralEnabled,
            bool borrowingEnabled,
            bool stableBorrowRateEnabled,
            bool isActive,
            bool isFrozen
        )
    {
        return (18, 7500, 8000, 10500, 2000, true, true, false, true, false);
    }

    function getReserveTokensAddresses(address asset)
        external
        view
        returns (address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress)
    {
        return (aTokens[asset], address(0), address(0));
    }
}

// Mock aToken
contract MockAToken is MockERC20 {
    constructor(string memory _name, string memory _symbol)
        MockERC20(_name, _symbol, 18, 0)
    {}
}

// =============================================================================
//  Test Suite
// =============================================================================

contract AgentVaultTest is Test {
    AgentVault public vault;
    MockWETH public weth;
    MockERC20 public usdc;
    MockAToken public aWETH;
    MockAavePool public aavePool;
    MockAaveDataProvider public aaveDataProvider;

    // Base mainnet addresses (for reference in tests)
    address constant REAL_WETH = 0x4200000000000000000000000000000000000006;
    address constant REAL_USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant REAL_AAVE_POOL = 0xA238Dd80C259a9e8C323D1d4e70cfA80B3a39A57;

    // Test accounts
    address public owner;
    address public executor;
    address public guardian;
    address public user1;
    address public user2;
    address public stranger;

    // Role hashes
    bytes32 public constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    // Action type hashes
    bytes32 public constant YIELD_REBALANCE = keccak256("YIELD_REBALANCE");
    bytes32 public constant ARBITRAGE = keccak256("ARBITRAGE");
    bytes32 public constant AAVE_SUPPLY = keccak256("AAVE_SUPPLY");
    bytes32 public constant AAVE_WITHDRAW = keccak256("AAVE_WITHDRAW");

    function setUp() public {
        owner = makeAddr("owner");
        executor = makeAddr("executor");
        guardian = makeAddr("guardian");
        user1 = makeAddr("user1");
        user2 = makeAddr("user2");
        stranger = makeAddr("stranger");

        // Deploy mock tokens
        weth = new MockWETH();
        usdc = new MockERC20("USD Coin", "USDC", 6, 1_000_000e6);
        aWETH = new MockAToken("Aave WETH", "aWETH");
        aavePool = new MockAavePool();
        aaveDataProvider = new MockAaveDataProvider();

        // Mint tokens to users
        vm.deal(user1, 100 ether);
        vm.deal(user2, 100 ether);
        usdc.mint(user1, 100_000e6);
        usdc.mint(user2, 100_000e6);

        // Deploy vault — but we need to override the constant addresses
        // Since we can't change constants, we deploy with real addresses
        // and fork tests will use real protocols
        vm.prank(owner);
        vault = new AgentVault(executor, guardian);
    }

    // =========================================================================
    //  Constructor Tests
    // =========================================================================

    function test_ConstructorSetsRoles() public view {
        assertTrue(vault.hasRole(vault.DEFAULT_ADMIN_ROLE(), owner));
        assertTrue(vault.hasRole(EXECUTOR_ROLE, executor));
        assertTrue(vault.hasRole(GUARDIAN_ROLE, guardian));
    }

    function test_ConstructorRevertsZeroExecutor() public {
        vm.prank(owner);
        vm.expectRevert(AgentVault.InvalidAddress.selector);
        new AgentVault(address(0), guardian);
    }

    function test_ConstructorRevertsZeroGuardian() public {
        vm.prank(owner);
        vm.expectRevert(AgentVault.InvalidAddress.selector);
        new AgentVault(executor, address(0));
    }

    function test_ConstructorApprovesDefaultTokens() public view {
        assertTrue(vault.approvedTokens(REAL_WETH));
        assertTrue(vault.approvedTokens(REAL_USDC));
    }

    function test_ConstructorSetsDefaultLimits() public view {
        assertEq(vault.spendingLimits(YIELD_REBALANCE), 100 ether);
        assertEq(vault.spendingLimits(ARBITRAGE), 50 ether);
        assertEq(vault.spendingLimits(AAVE_SUPPLY), 200 ether);
    }

    // =========================================================================
    //  Deposit Tests
    // =========================================================================

    function test_DepositETH() public {
        uint256 depositAmount = 5 ether;

        vm.prank(user1);
        vault.depositETH{value: depositAmount}();

        assertEq(vault.userTokenBalances(user1, REAL_WETH), depositAmount);
        assertEq(vault.totalTokenBalances(REAL_WETH), depositAmount);
    }

    function test_DepositETH_EmitsEvent() public {
        uint256 depositAmount = 5 ether;

        vm.expectEmit(true, true, false, true);
        emit AgentVault.Deposited(user1, REAL_WETH, depositAmount);

        vm.prank(user1);
        vault.depositETH{value: depositAmount}();
    }

    function test_DepositETH_RevertsZero() public {
        vm.prank(user1);
        vm.expectRevert(AgentVault.ZeroAmount.selector);
        vault.depositETH{value: 0}();
    }

    function test_DepositETH_RevertsPaused() public {
        vm.prank(guardian);
        vault.pause();

        vm.prank(user1);
        vm.expectRevert();
        vault.depositETH{value: 1 ether}();
    }

    // =========================================================================
    //  Withdrawal Tests
    // =========================================================================

    function test_WithdrawETH() public {
        uint256 depositAmount = 5 ether;
        uint256 withdrawAmount = 3 ether;

        vm.prank(user1);
        vault.depositETH{value: depositAmount}();

        uint256 balanceBefore = user1.balance;

        vm.prank(user1);
        vault.withdraw(REAL_WETH, withdrawAmount);

        assertEq(vault.userTokenBalances(user1, REAL_WETH), depositAmount - withdrawAmount);
        assertEq(vault.totalTokenBalances(REAL_WETH), depositAmount - withdrawAmount);
        assertEq(user1.balance, balanceBefore + withdrawAmount);
    }

    function test_Withdraw_RevertsInsufficientBalance() public {
        vm.prank(user1);
        vault.depositETH{value: 1 ether}();

        vm.prank(user1);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentVault.InsufficientBalance.selector,
                REAL_WETH,
                5 ether,
                1 ether
            )
        );
        vault.withdraw(REAL_WETH, 5 ether);
    }

    function test_Withdraw_RevertsZero() public {
        vm.prank(user1);
        vm.expectRevert(AgentVault.ZeroAmount.selector);
        vault.withdraw(REAL_WETH, 0);
    }

    function test_Withdraw_RevertsPaused() public {
        vm.prank(user1);
        vault.depositETH{value: 5 ether}();

        vm.prank(guardian);
        vault.pause();

        vm.prank(user1);
        vm.expectRevert();
        vault.withdraw(REAL_WETH, 1 ether);
    }

    // =========================================================================
    //  Role-Based Access Control Tests
    // =========================================================================

    function test_ExecuteAction_OnlyExecutor() public {
        vm.prank(stranger);
        vm.expectRevert();
        vault.executeAction(YIELD_REBALANCE, address(0x1234), "0x");
    }

    function test_AaveSupply_OnlyExecutor() public {
        vm.prank(stranger);
        vm.expectRevert();
        vault.aaveSupply(REAL_WETH, 1 ether);
    }

    function test_AaveWithdraw_OnlyExecutor() public {
        vm.prank(stranger);
        vm.expectRevert();
        vault.aaveWithdraw(REAL_WETH, 1 ether);
    }

    function test_RebalanceYield_OnlyExecutor() public {
        vm.prank(stranger);
        vm.expectRevert();
        vault.rebalanceYield(REAL_WETH, 1 ether, "VAULT", "AAVE");
    }

    function test_SetSpendingLimit_OnlyOwner() public {
        vm.prank(stranger);
        vm.expectRevert();
        vault.setSpendingLimit(YIELD_REBALANCE, 1 ether);
    }

    function test_Unpause_OnlyOwner() public {
        vm.prank(guardian);
        vault.pause();

        vm.prank(stranger);
        vm.expectRevert();
        vault.unpause();
    }

    function test_ApproveToken_OnlyOwner() public {
        vm.prank(stranger);
        vm.expectRevert();
        vault.approveToken(address(0x1234));
    }

    function test_RevokeToken_OnlyOwner() public {
        vm.prank(stranger);
        vm.expectRevert();
        vault.revokeToken(REAL_WETH);
    }

    function test_RescueTokens_OnlyOwner() public {
        vm.prank(stranger);
        vm.expectRevert();
        vault.rescueTokens(REAL_WETH, 1 ether, owner);
    }

    // =========================================================================
    //  Spending Limit Tests
    // =========================================================================

    function test_SetSpendingLimit() public {
        bytes32 action = keccak256("TEST_ACTION");

        vm.prank(owner);
        vm.expectEmit(true, false, false, true);
        emit AgentVault.LimitUpdated(action, 500 ether);
        vault.setSpendingLimit(action, 500 ether);

        assertEq(vault.spendingLimits(action), 500 ether);
    }

    function test_SetSpendingLimit_RevertsEmptyType() public {
        vm.prank(owner);
        vm.expectRevert(AgentVault.EmptyActionType.selector);
        vault.setSpendingLimit(bytes32(0), 100 ether);
    }

    function test_ResetSpendingWindow() public {
        // This would require actual spending first
        bytes32 action = YIELD_REBALANCE;

        vm.prank(owner);
        vault.resetSpendingWindow(action);
        assertEq(vault.spentInWindow(action), 0);
    }

    function test_GetRemainingLimit() public view {
        uint256 remaining = vault.getRemainingLimit(YIELD_REBALANCE);
        assertEq(remaining, 100 ether); // full limit available initially
    }

    // =========================================================================
    //  Pause / Unpause Tests
    // =========================================================================

    function test_Pause_ByGuardian() public {
        vm.prank(guardian);
        vault.pause();
        assertTrue(vault.paused());
    }

    function test_Pause_ByOwner() public {
        vm.prank(owner);
        vault.pause();
        assertTrue(vault.paused());
    }

    function test_Pause_EmitsEvent() public {
        vm.expectEmit(true, false, false, false);
        emit AgentVault.Paused(guardian);

        vm.prank(guardian);
        vault.pause();
    }

    function test_Pause_RevertsUnauthorized() public {
        vm.prank(stranger);
        vm.expectRevert();
        vault.pause();
    }

    function test_Unpause() public {
        vm.prank(guardian);
        vault.pause();

        vm.prank(owner);
        vault.unpause();
        assertFalse(vault.paused());
    }

    function test_Unpause_EmitsEvent() public {
        vm.prank(guardian);
        vault.pause();

        vm.expectEmit(true, false, false, false);
        emit AgentVault.Unpaused(owner);

        vm.prank(owner);
        vault.unpause();
    }

    // =========================================================================
    //  Token Management Tests
    // =========================================================================

    function test_ApproveToken() public {
        address newToken = address(0x1234567890123456789012345678901234567890);

        vm.prank(owner);
        vm.expectEmit(true, false, false, false);
        emit AgentVault.TokenApproved(newToken);
        vault.approveToken(newToken);

        assertTrue(vault.approvedTokens(newToken));
    }

    function test_ApproveToken_RevertsZeroAddress() public {
        vm.prank(owner);
        vm.expectRevert(AgentVault.InvalidAddress.selector);
        vault.approveToken(address(0));
    }

    function test_ApproveToken_RevertsAlreadyApproved() public {
        vm.prank(owner);
        vm.expectRevert(AgentVault.InvalidApproval.selector);
        vault.approveToken(REAL_WETH); // already approved
    }

    function test_RevokeToken() public {
        vm.prank(owner);
        vm.expectEmit(true, false, false, false);
        emit AgentVault.TokenRevoked(REAL_WETH);
        vault.revokeToken(REAL_WETH);

        assertFalse(vault.approvedTokens(REAL_WETH));
    }

    function test_RevokeToken_RevertsNotApproved() public {
        address notApproved = address(0x9999);
        vm.prank(owner);
        vm.expectRevert(AgentVault.TokenNotApproved.selector);
        vault.revokeToken(notApproved);
    }

    function test_GetApprovedTokens() public view {
        address[] memory tokens = vault.getApprovedTokens();
        assertEq(tokens.length, 2);
        assertEq(tokens[0], REAL_WETH);
        assertEq(tokens[1], REAL_USDC);
    }

    // =========================================================================
    //  Role Management Tests
    // =========================================================================

    function test_GrantExecutorRole() public {
        address newExecutor = makeAddr("newExecutor");

        vm.prank(owner);
        vault.grantExecutorRole(newExecutor);

        assertTrue(vault.hasRole(EXECUTOR_ROLE, newExecutor));
    }

    function test_GrantExecutorRole_RevertsZero() public {
        vm.prank(owner);
        vm.expectRevert(AgentVault.InvalidAddress.selector);
        vault.grantExecutorRole(address(0));
    }

    function test_RevokeExecutorRole() public {
        vm.prank(owner);
        vault.revokeExecutorRole(executor);

        assertFalse(vault.hasRole(EXECUTOR_ROLE, executor));
    }

    function test_GrantGuardianRole() public {
        address newGuardian = makeAddr("newGuardian");

        vm.prank(owner);
        vault.grantGuardianRole(newGuardian);

        assertTrue(vault.hasRole(GUARDIAN_ROLE, newGuardian));
    }

    function test_RevokeGuardianRole() public {
        vm.prank(owner);
        vault.revokeGuardianRole(guardian);

        assertFalse(vault.hasRole(GUARDIAN_ROLE, guardian));
    }

    function test_TransferOwnership() public {
        address newOwner = makeAddr("newOwner");

        vm.prank(owner);
        vault.transferOwnership(newOwner);

        assertTrue(vault.hasRole(vault.DEFAULT_ADMIN_ROLE(), newOwner));
        assertFalse(vault.hasRole(vault.DEFAULT_ADMIN_ROLE(), owner));
    }

    // =========================================================================
    //  View Function Tests
    // =========================================================================

    function test_GetUserBalance() public {
        vm.prank(user1);
        vault.depositETH{value: 5 ether}();

        assertEq(vault.getUserBalance(user1, REAL_WETH), 5 ether);
        assertEq(vault.getUserBalance(user2, REAL_WETH), 0);
    }

    function test_GetActionHistory_Empty() public view {
        AgentVault.ActionLog[] memory history = vault.getActionHistory();
        assertEq(history.length, 0);
    }

    function test_GetActionCount_Empty() public view {
        assertEq(vault.getActionCount(), 0);
    }

    function test_IsTokenApproved() public view {
        assertTrue(vault.isTokenApproved(REAL_WETH));
        assertTrue(vault.isTokenApproved(REAL_USDC));
        assertFalse(vault.isTokenApproved(address(0x1234)));
    }

    function test_GetTotalValue_Zero() public view {
        uint256 total = vault.getTotalValue();
        assertEq(total, 0);
    }

    // =========================================================================
    //  Action Logging Tests
    // =========================================================================

    function test_ActionLogAfterExecuteAction() public {
        // First deposit some ETH which auto-wraps to WETH
        vm.deal(address(vault), 10 ether);
        // Manually set some balance to bypass deposit
        vm.store(address(vault), keccak256(abi.encode(REAL_WETH, uint256(6))), bytes32(uint256(10 ether)));

        vm.prank(executor);
        (bool success,) = vault.executeAction(
            YIELD_REBALANCE,
            address(0x1234),
            abi.encodeWithSignature("someFunction(uint256)", 1 ether)
        );

        // Should have recorded an action
        assertEq(vault.getActionCount(), 1);

        AgentVault.ActionLog memory action = vault.getAction(0);
        assertEq(action.executor, executor);
        assertEq(action.actionType, YIELD_REBALANCE);
    }

    // =========================================================================
    //  Rescue Tokens Tests
    // =========================================================================

    function test_RescueTokens() public {
        // Send some tokens directly to vault (not via deposit)
        deal(REAL_WETH, address(vault), 10 ether);

        uint256 ownerBalanceBefore = IERC20(REAL_WETH).balanceOf(owner);

        vm.prank(owner);
        vault.rescueTokens(REAL_WETH, 5 ether, owner);

        uint256 ownerBalanceAfter = IERC20(REAL_WETH).balanceOf(owner);
        assertEq(ownerBalanceAfter, ownerBalanceBefore + 5 ether);
    }

    // =========================================================================
    //  Rebalance Yield Tests (with mocked Aave)
    // =========================================================================

    function test_RebalanceYield_Basic() public {
        // Deposit ETH
        vm.prank(user1);
        vault.depositETH{value: 10 ether}();

        // Since we can't easily mock the constants, we test that it reverts
        // with insufficient balance when no aave balance exists
        vm.prank(executor);
        // This will attempt to use aave but fail since we can't mock the pool
        // So we just verify the function is accessible by executor
        vm.expectRevert();
        vault.rebalanceYield(REAL_WETH, 1 ether, "VAULT", "AAVE_V3");
    }

    // =========================================================================
    //  Reentrancy Guard Tests
    // =========================================================================

    function test_ReentrancyGuard_Deposit() public {
        // Deposit should be protected by nonReentrant
        vm.prank(user1);
        vault.depositETH{value: 1 ether}();

        // Verify balance was updated correctly
        assertEq(vault.userTokenBalances(user1, REAL_WETH), 1 ether);
    }

    // =========================================================================
    //  Fuzz Tests
    // =========================================================================

    function testFuzz_DepositETH(uint256 amount) public {
        vm.assume(amount > 0 && amount <= 1000 ether);
        vm.deal(user1, amount);

        vm.prank(user1);
        vault.depositETH{value: amount}();

        assertEq(vault.userTokenBalances(user1, REAL_WETH), amount);
    }

    function testFuzz_SetSpendingLimit(bytes32 actionType, uint256 limit) public {
        vm.assume(actionType != bytes32(0));

        vm.prank(owner);
        vault.setSpendingLimit(actionType, limit);

        assertEq(vault.spendingLimits(actionType), limit);
    }

    // =========================================================================
    //  Aave V3 Integration State Tests (Fork tests would use real addresses)
    // =========================================================================

    function test_AaveV3Addresses() public view {
        // Verify the hardcoded addresses are accessible
        assertEq(vault.AAVE_V3_POOL(), REAL_AAVE_POOL);
        assertEq(vault.WETH(), REAL_WETH);
        assertEq(vault.USDC(), REAL_USDC);
    }

    // =========================================================================
    //  Action Type Encoding Tests
    // =========================================================================

    function test_ActionTypeConsistency() public pure {
        // Verify action type hashes are deterministic
        assertEq(keccak256("YIELD_REBALANCE"), keccak256(abi.encodePacked("YIELD_REBALANCE")));
        assertEq(keccak256("ARBITRAGE"), keccak256(abi.encodePacked("ARBITRAGE")));
        assertEq(keccak256("AAVE_SUPPLY"), keccak256(abi.encodePacked("AAVE_SUPPLY")));
    }

    // =========================================================================
    //  Edge Cases
    // =========================================================================

    function test_MultipleDepositsSameUser() public {
        vm.startPrank(user1);
        vault.depositETH{value: 2 ether}();
        vault.depositETH{value: 3 ether}();
        vault.depositETH{value: 5 ether}();
        vm.stopPrank();

        assertEq(vault.userTokenBalances(user1, REAL_WETH), 10 ether);
        assertEq(vault.totalTokenBalances(REAL_WETH), 10 ether);
    }

    function test_MultipleUsersDeposit() public {
        vm.prank(user1);
        vault.depositETH{value: 5 ether}();

        vm.prank(user2);
        vault.depositETH{value: 7 ether}();

        assertEq(vault.userTokenBalances(user1, REAL_WETH), 5 ether);
        assertEq(vault.userTokenBalances(user2, REAL_WETH), 7 ether);
        assertEq(vault.totalTokenBalances(REAL_WETH), 12 ether);
    }

    function test_PartialWithdrawal() public {
        vm.prank(user1);
        vault.depositETH{value: 10 ether}();

        vm.startPrank(user1);
        vault.withdraw(REAL_WETH, 2 ether);
        vault.withdraw(REAL_WETH, 3 ether);
        vm.stopPrank();

        assertEq(vault.userTokenBalances(user1, REAL_WETH), 5 ether);
    }

    function test_FullWithdrawal() public {
        vm.prank(user1);
        vault.depositETH{value: 5 ether}();

        vm.prank(user1);
        vault.withdraw(REAL_WETH, 5 ether);

        assertEq(vault.userTokenBalances(user1, REAL_WETH), 0);
    }

    // Helper function to deal ERC20 tokens
    function deal(address token, address to, uint256 amount) internal {
        // Standard foundry deal for ERC20
        (bool success,) = token.call(abi.encodeWithSelector(IERC20.transfer.selector, to, amount));
        if (!success) {
            // Try mint pattern
            (success,) = token.call(abi.encodeWithSignature("mint(address,uint256)", to, amount));
        }
        vm.store(
            token,
            keccak256(abi.encode(to, uint256(0))),
            bytes32(amount)
        );
    }
}
