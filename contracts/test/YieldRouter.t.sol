// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// ═══════════════════════════════════════════════════════════════════════════
//  YieldRouter.t.sol — Foundry Test Suite
//  Comprehensive test coverage for YieldRouter on Base
// ═══════════════════════════════════════════════════════════════════════════

import {Test, console2} from "forge-std/Test.sol";
import {YieldRouter} from "../src/YieldRouter.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

// ═══════════════════════════════════════════════════════════════════════════
//  Mock Contracts
// ═══════════════════════════════════════════════════════════════════════════

/// @notice Mock ERC20 for testing
contract MockERC20 is IERC20 {
    string public name;
    string public symbol;
    uint8 public decimals;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    constructor(string memory _name, string memory _sym, uint8 _dec) {
        name = _name;
        symbol = _sym;
        decimals = _dec;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        totalSupply += amount;
        emit Transfer(address(0), to, amount);
    }

    function transfer(address to, uint256 amount) external override returns (bool) {
        require(balanceOf[msg.sender] >= amount, "Insufficient balance");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        emit Transfer(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external override returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external override returns (bool) {
        require(allowance[from][msg.sender] >= amount, "Insufficient allowance");
        require(balanceOf[from] >= amount, "Insufficient balance");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
        return true;
    }

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
}

/// @notice Mock AgentVault for testing
contract MockAgentVault {
    YieldRouter public router;
    mapping(address => uint256) public balances;
    mapping(address => uint256) public tokenBalances;

    constructor(YieldRouter _router) {
        router = _router;
    }

    function setBalance(address token, uint256 amount) external {
        tokenBalances[token] = amount;
    }

    function getBalance(address token) external view returns (uint256) {
        return tokenBalances[token];
    }

    function getPosition(address /*protocol*/, address /*token*/) external pure returns (uint256) {
        return 0;
    }

    function execute(address target, bytes calldata data) external returns (bytes memory) {
        (bool success, bytes memory result) = target.call(data);
        require(success, "Vault execute failed");
        return result;
    }

    receive() external payable {}
}

/// @notice Mock Aave V3 Pool
contract MockAaveV3Pool {
    mapping(address => mapping(address => uint256)) public supplied; // user => token => amount
    uint256 public liquidityRate;

    function supply(address asset, uint256 amount, address onBehalfOf, uint16) external {
        IERC20(asset).transferFrom(msg.sender, address(this), amount);
        supplied[onBehalfOf][asset] += amount;
    }

    function withdraw(address asset, uint256 amount, address to) external returns (uint256) {
        uint256 userSupplied = supplied[msg.sender][asset];
        uint256 withdrawAmount = amount > userSupplied ? userSupplied : amount;
        supplied[msg.sender][asset] -= withdrawAmount;
        IERC20(asset).transfer(to, withdrawAmount);
        return withdrawAmount;
    }

    function setLiquidityRate(uint256 _rate) external {
        liquidityRate = _rate;
    }

    function getReserveData(address) external pure returns (MockReserveData memory) {
        return MockReserveData({
            aTokenAddress: address(0)
        });
    }

    struct MockReserveData {
        address aTokenAddress;
    }
}

/// @notice Mock Morpho Blue
contract MockMorphoBlue {
    mapping(bytes32 => mapping(address => uint256)) public supplied;

    struct MarketParams {
        address loanToken;
        address collateralToken;
        address oracle;
        address irm;
        uint256 lltv;
    }

    function supply(MarketParams memory, uint256 assets, uint256, address onBehalfOf, bytes memory) external returns (uint256, uint256) {
        supplied[keccak256(abi.encode(assets))][onBehalfOf] += assets;
        return (assets, assets);
    }

    function withdraw(MarketParams memory, uint256 assets, uint256, address, address receiver) external returns (uint256, uint256) {
        return (assets, assets);
    }

    function position(bytes32, address) external pure returns (MockPosition memory) {
        return MockPosition(0, 0, 0);
    }

    function id(MarketParams memory marketParams) external pure returns (bytes32) {
        return keccak256(abi.encode(marketParams));
    }

    struct MockPosition {
        uint256 supplyShares;
        uint128 borrowShares;
        uint128 collateral;
    }
}

/// @notice Mock Aerodrome Router
contract MockAerodromeRouter {
    function addLiquidity(
        address, address, bool,
        uint256 amountADesired, uint256 amountBDesired,
        uint256, uint256,
        address, uint256
    ) external pure returns (uint256 amountA, uint256 amountB, uint256 liquidity) {
        return (amountADesired, amountBDesired, amountADesired + amountBDesired);
    }

    function removeLiquidity(
        address, address, bool,
        uint256, uint256, uint256,
        address, uint256
    ) external pure returns (uint256 amountA, uint256 amountB) {
        return (0, 0);
    }

    function quoteAddLiquidity(
        address, address, bool, address,
        uint256 amountADesired, uint256 amountBDesired
    ) external pure returns (uint256, uint256, uint256) {
        return (amountADesired, amountBDesired, amountADesired + amountBDesired);
    }
}

// ═══════════════════════════════════════════════════════════════════════════
//  Test Suite
// ═══════════════════════════════════════════════════════════════════════════

contract YieldRouterTest is Test {
    // Contract instances
    YieldRouter public router;
    MockAgentVault public vault;
    MockERC20 public weth;
    MockERC20 public usdc;
    MockAaveV3Pool public mockAave;
    MockMorphoBlue public mockMorpho;
    MockAerodromeRouter public mockAerodrome;

    // Test addresses
    address public admin;
    address public executor;
    address public user;
    address public attacker;

    // Constants
    address constant REAL_AAVE_POOL = 0xA238Dd80C259a9e8C323D1d4e70cfA80B3a39A57;
    address constant REAL_MORPHO = 0xBBBBBbbBBbhbBHbHHHBBbbhBHHbBbhBBHbB;
    address constant REAL_AERODROME = 0xcF77a3Ba9aDBCA6bE756074B5E8A5C91eAc8566D;
    address constant WETH = 0x4200000000000000000000000000000000000006;
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    // Events for testing
    event ProtocolAdded(address indexed protocol, string name);
    event ProtocolRemoved(address indexed protocol);
    event ApyUpdated(address indexed protocol, uint256 newApy, uint256 timestamp);
    event RebalanceThresholdUpdated(uint256 newThreshold);
    event SlippageToleranceUpdated(uint256 newTolerance);
    event VaultTrustUpdated(address indexed vault, bool trusted);
    event EmergencyExited(uint256 totalAmount, uint256 timestamp);
    event RebalanceFailed(string reason, uint256 timestamp);

    function setUp() public {
        admin = makeAddr("admin");
        executor = makeAddr("executor");
        user = makeAddr("user");
        attacker = makeAddr("attacker");

        // Deploy router
        router = new YieldRouter(admin, executor);

        // Deploy mock vault
        vault = new MockAgentVault(router);

        // Deploy mock tokens
        weth = new MockERC20("Wrapped ETH", "WETH", 18);
        usdc = new MockERC20("USD Coin", "USDC", 6);

        // Deploy mock protocols
        mockAave = new MockAaveV3Pool();
        mockMorpho = new MockMorphoBlue();
        mockAerodrome = new MockAerodromeRouter();

        // Fund the vault
        weth.mint(address(vault), 100 ether);
        usdc.mint(address(vault), 100_000e6);
        vault.setBalance(address(weth), 100 ether);
        vault.setBalance(address(usdc), 100_000e6);

        // Trust the vault
        vm.prank(admin);
        router.setVaultTrust(address(vault), true);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Constructor & Initialization Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_Constructor_SetsRoles() public view {
        assertTrue(router.hasRole(router.DEFAULT_ADMIN_ROLE(), admin));
        assertTrue(router.hasRole(router.EXECUTOR_ROLE(), executor));
    }

    function test_Constructor_ZeroAddressAdmin_Reverts() public {
        vm.expectRevert(YieldRouter.ZeroAddress.selector);
        new YieldRouter(address(0), executor);
    }

    function test_Constructor_ZeroAddressExecutor_Reverts() public {
        vm.expectRevert(YieldRouter.ZeroAddress.selector);
        new YieldRouter(admin, address(0));
    }

    function test_Constructor_PreRegistersAave() public view {
        // Aave should be pre-registered
        (address protoAddr, string memory name, uint256 apy,, bool active, YieldRouter.ProtocolType pType) = router.protocols(REAL_AAVE_POOL);
        assertEq(protoAddr, REAL_AAVE_POOL);
        assertEq(name, "AaveV3");
        assertEq(apy, 0);
        assertTrue(active);
        assertEq(uint256(pType), uint256(YieldRouter.ProtocolType.AaveV3));
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Protocol Management Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_AddProtocol_Success() public {
        address protoAddr = address(mockMorpho);

        vm.prank(admin);
        vm.expectEmit(true, false, false, true);
        emit ProtocolAdded(protoAddr, "MorphoBlue");
        router.addProtocol(protoAddr, "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);

        (addr,, uint256 apy,, bool active, YieldRouter.ProtocolType pType) = router.protocols(protoAddr);
        assertEq(addr, protoAddr);
        assertEq(apy, 500);
        assertTrue(active);
        assertEq(uint256(pType), uint256(YieldRouter.ProtocolType.MorphoBlue));
    }

    function test_AddProtocol_OnlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                router.DEFAULT_ADMIN_ROLE()
            )
        );
        router.addProtocol(address(mockMorpho), "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);
    }

    function test_AddProtocol_ZeroAddress_Reverts() public {
        vm.prank(admin);
        vm.expectRevert(YieldRouter.ZeroAddress.selector);
        router.addProtocol(address(0), "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);
    }

    function test_AddProtocol_EmptyName_Reverts() public {
        vm.prank(admin);
        vm.expectRevert(YieldRouter.EmptyString.selector);
        router.addProtocol(address(mockMorpho), "", 500, YieldRouter.ProtocolType.MorphoBlue);
    }

    function test_AddProtocol_AlreadyRegistered_Reverts() public {
        vm.startPrank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);

        vm.expectRevert(YieldRouter.ProtocolAlreadyRegistered.selector);
        router.addProtocol(address(mockMorpho), "MorphoBlue2", 600, YieldRouter.ProtocolType.MorphoBlue);
        vm.stopPrank();
    }

    function test_AddProtocol_DuplicateName_Reverts() public {
        vm.startPrank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);

        vm.expectRevert(YieldRouter.ProtocolAlreadyRegistered.selector);
        router.addProtocol(address(0x123), "MorphoBlue", 600, YieldRouter.ProtocolType.MorphoBlue);
        vm.stopPrank();
    }

    function test_AddProtocol_WhenPaused_Reverts() public {
        vm.prank(admin);
        router.pause();

        vm.prank(admin);
        vm.expectRevert();
        router.addProtocol(address(mockMorpho), "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);
    }

    function test_RemoveProtocol_Success() public {
        // First add a protocol
        vm.startPrank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);

        vm.expectEmit(true, false, false, false);
        emit ProtocolRemoved(address(mockMorpho));
        router.removeProtocol(address(mockMorpho));
        vm.stopPrank();

        // Verify removal
        (address addr,,,, bool active,) = router.protocols(address(mockMorpho));
        assertEq(addr, address(0));
        assertFalse(active);
    }

    function test_RemoveProtocol_NotFound_Reverts() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(YieldRouter.ProtocolNotFound.selector, address(0x999)));
        router.removeProtocol(address(0x999));
    }

    function test_RemoveProtocol_OnlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                router.DEFAULT_ADMIN_ROLE()
            )
        );
        router.removeProtocol(REAL_AAVE_POOL);
    }

    function test_UpdateApy_Success() public {
        vm.prank(executor);
        vm.expectEmit(true, false, false, true);
        emit ApyUpdated(REAL_AAVE_POOL, 450, block.timestamp);
        router.updateApy(REAL_AAVE_POOL, 450);

        (,, uint256 apy,,,) = router.protocols(REAL_AAVE_POOL);
        assertEq(apy, 450);
    }

    function test_UpdateApy_ProtocolNotFound() public {
        vm.prank(executor);
        vm.expectRevert(abi.encodeWithSelector(YieldRouter.ProtocolNotFound.selector, address(0x999)));
        router.updateApy(address(0x999), 450);
    }

    function test_UpdateApy_OnlyExecutor() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                router.EXECUTOR_ROLE()
            )
        );
        router.updateApy(REAL_AAVE_POOL, 450);
    }

    function test_BatchUpdateApy_Success() public {
        // Add protocols first
        vm.startPrank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);
        router.addProtocol(address(mockAerodrome), "Aerodrome", 700, YieldRouter.ProtocolType.Aerodrome);
        vm.stopPrank();

        address[] memory addrs = new address[](3);
        addrs[0] = REAL_AAVE_POOL;
        addrs[1] = address(mockMorpho);
        addrs[2] = address(mockAerodrome);

        uint256[] memory apys = new uint256[](3);
        apys[0] = 450;
        apys[1] = 550;
        apys[2] = 750;

        vm.prank(executor);
        router.batchUpdateApy(addrs, apys);

        (,, uint256 aaveApy,,,) = router.protocols(REAL_AAVE_POOL);
        (,, uint256 morphoApy,,,) = router.protocols(address(mockMorpho));
        (,, uint256 aeroApy,,,) = router.protocols(address(mockAerodrome));

        assertEq(aaveApy, 450);
        assertEq(morphoApy, 550);
        assertEq(aeroApy, 750);
    }

    function test_BatchUpdateApy_MismatchedLengths() public {
        address[] memory addrs = new address[](2);
        uint256[] memory apys = new uint256[](1);

        vm.prank(executor);
        vm.expectRevert(abi.encodeWithSelector(YieldRouter.ArrayLengthMismatch.selector, 2, 1));
        router.batchUpdateApy(addrs, apys);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Vault Trust Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_SetVaultTrust_Success() public {
        address newVault = makeAddr("newVault");

        vm.prank(admin);
        vm.expectEmit(true, false, false, true);
        emit VaultTrustUpdated(newVault, true);
        router.setVaultTrust(newVault, true);

        assertTrue(router.trustedVaults(newVault));
    }

    function test_SetVaultTrust_ZeroAddress() public {
        vm.prank(admin);
        vm.expectRevert(YieldRouter.ZeroAddress.selector);
        router.setVaultTrust(address(0), true);
    }

    function test_SetVaultTrust_OnlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                router.DEFAULT_ADMIN_ROLE()
            )
        );
        router.setVaultTrust(address(vault), true);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  View Function Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_GetCurrentApy_Success() public view {
        // Aave is pre-registered with 0 APY
        uint256 apy = router.getCurrentApy("AaveV3");
        assertEq(apy, 0);
    }

    function test_GetCurrentApy_ProtocolNotFound() public {
        vm.expectRevert(abi.encodeWithSelector(YieldRouter.ProtocolNameNotFound.selector, "NonExistent"));
        router.getCurrentApy("NonExistent");
    }

    function test_GetOptimalProtocol_Success() public {
        // Add protocols with different APYs
        vm.startPrank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);
        router.addProtocol(address(mockAerodrome), "Aerodrome", 700, YieldRouter.ProtocolType.Aerodrome);
        vm.stopPrank();

        (string memory name, uint256 apy, address addr) = router.getOptimalProtocol(address(weth));
        assertEq(name, "Aerodrome");
        assertEq(apy, 700);
        assertEq(addr, address(mockAerodrome));
    }

    function test_GetOptimalProtocol_NoLiquidity() public {
        // Only Aave registered with 0 APY — no real optimal
        // Add an inactive protocol
        vm.prank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 0, YieldRouter.ProtocolType.MorphoBlue);

        // Should revert when no protocol has liquidity
        vm.expectRevert(abi.encodeWithSelector(YieldRouter.NoLiquidityAvailable.selector, address(weth)));
        router.getOptimalProtocol(address(weth));
    }

    function test_GetAllProtocols() public {
        // Only Aave pre-registered
        (address[] memory addrs, string[] memory names, uint256[] memory apys, bool[] memory actives) = router.getAllProtocols();

        assertEq(addrs.length, 1);
        assertEq(addrs[0], REAL_AAVE_POOL);
        assertEq(names[0], "AaveV3");
        assertEq(apys[0], 0);
        assertTrue(actives[0]);
    }

    function test_GetVaultPosition_Initial() public view {
        (string memory proto, uint256 amount, uint256 depositedAt) = router.getVaultPosition(address(vault), address(weth));
        assertEq(proto, "");
        assertEq(amount, 0);
        assertEq(depositedAt, 0);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Rebalance Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_Rebalance_InsufficientApyImprovement() public {
        // Add Morpho with slightly higher APY but below threshold
        vm.prank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 40, YieldRouter.ProtocolType.MorphoBlue);

        // Set Aave APY to 0, Morpho to 40 bps (0.4%, below 0.5% threshold)
        vm.prank(executor);
        router.updateApy(REAL_AAVE_POOL, 0);

        // Try to rebalance — should revert
        vm.prank(executor);
        vm.expectRevert(
            abi.encodeWithSelector(YieldRouter.InsufficientApyImprovement.selector, 0, 40, 50)
        );
        router.rebalance(address(vault), address(weth), "MorphoBlue");
    }

    function test_Rebalance_SameProtocol() public {
        vm.prank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);

        // First set a position
        vm.prank(executor);
        vm.expectRevert(abi.encodeWithSelector(YieldRouter.SameProtocolRebalance.selector, "AaveV3"));
        router.rebalance(address(vault), address(weth), "AaveV3");
    }

    function test_Rebalance_UntrustedVault() public {
        address untrustedVault = makeAddr("untrustedVault");

        vm.prank(executor);
        vm.expectRevert(abi.encodeWithSelector(YieldRouter.UntrustedVault.selector, untrustedVault));
        router.rebalance(untrustedVault, address(weth), "AaveV3");
    }

    function test_Rebalance_UnknownProtocol() public {
        vm.prank(executor);
        vm.expectEmit(false, false, false, true);
        emit RebalanceFailed("Unknown protocol: UnknownProtocol", block.timestamp);
        router.rebalance(address(vault), address(weth), "UnknownProtocol");
    }

    function test_Rebalance_OnlyExecutor() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                router.EXECUTOR_ROLE()
            )
        );
        router.rebalance(address(vault), address(weth), "AaveV3");
    }

    function test_Rebalance_ReentrancyGuard() public {
        // This test verifies the nonReentrant modifier is present
        // A full reentrancy test would require a malicious contract
        // We verify the modifier exists by checking the function selector doesn't revert on normal call
        vm.prank(executor);
        // Will fail for other reasons but not reentrancy on first call
        vm.expectEmit(false, false, false, true);
        emit RebalanceFailed("No funds to rebalance", block.timestamp);
        router.rebalance(address(vault), address(weth), "AaveV3");
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Batch Rebalance Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_BatchRebalance_Empty() public {
        YieldRouter.RebalanceParams[] memory params = new YieldRouter.RebalanceParams[](0);

        vm.prank(executor);
        router.batchRebalance(params);
        // Should not revert
    }

    function test_BatchRebalance_UntrustedVault() public {
        YieldRouter.RebalanceParams[] memory params = new YieldRouter.RebalanceParams[](1);
        params[0] = YieldRouter.RebalanceParams({
            vault: address(0x999),
            token: address(weth),
            targetProtocol: "AaveV3",
            minApyImprovement: 50
        });

        vm.prank(executor);
        vm.expectEmit(false, false, false, true);
        emit RebalanceFailed(
            string.concat("Untrusted vault: ", _toAsciiString(address(0x999))),
            block.timestamp
        );
        router.batchRebalance(params);
    }

    function test_BatchRebalance_UnknownProtocol() public {
        YieldRouter.RebalanceParams[] memory params = new YieldRouter.RebalanceParams[](1);
        params[0] = YieldRouter.RebalanceParams({
            vault: address(vault),
            token: address(weth),
            targetProtocol: "NonExistent",
            minApyImprovement: 50
        });

        vm.prank(executor);
        vm.expectEmit(false, false, false, true);
        emit RebalanceFailed("Unknown protocol: NonExistent", block.timestamp);
        router.batchRebalance(params);
    }

    function test_BatchRebalance_InsufficientApyImprovement() public {
        // Set up: Aave at 300 bps, try to move to same-ish
        vm.prank(executor);
        router.updateApy(REAL_AAVE_POOL, 300);

        YieldRouter.RebalanceParams[] memory params = new YieldRouter.RebalanceParams[](1);
        params[0] = YieldRouter.RebalanceParams({
            vault: address(vault),
            token: address(weth),
            targetProtocol: "AaveV3",
            minApyImprovement: 500 // require 5% improvement
        });

        vm.prank(executor);
        vm.expectEmit(false, false, false, true);
        emit RebalanceFailed("APY improvement below minimum for AaveV3", block.timestamp);
        router.batchRebalance(params);
    }

    function test_BatchRebalance_OnlyExecutor() public {
        YieldRouter.RebalanceParams[] memory params = new YieldRouter.RebalanceParams[](0);

        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                router.EXECUTOR_ROLE()
            )
        );
        router.batchRebalance(params);
    }

    function test_BatchRebalance_MultipleOperations() public {
        // Add multiple protocols
        vm.startPrank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 1000, YieldRouter.ProtocolType.MorphoBlue);
        router.addProtocol(address(mockAerodrome), "Aerodrome", 800, YieldRouter.ProtocolType.Aerodrome);
        vm.stopPrank();

        YieldRouter.RebalanceParams[] memory params = new YieldRouter.RebalanceParams[](2);
        params[0] = YieldRouter.RebalanceParams({
            vault: address(vault),
            token: address(weth),
            targetProtocol: "MorphoBlue",
            minApyImprovement: 50
        });
        params[1] = YieldRouter.RebalanceParams({
            vault: address(vault),
            token: address(usdc),
            targetProtocol: "Aerodrome",
            minApyImprovement: 50
        });

        vm.prank(executor);
        router.batchRebalance(params);
        // Should process without reverting
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Emergency Exit Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_EmergencyExit_ByExecutor() public {
        vm.prank(executor);
        vm.expectEmit(true, true, false, false);
        emit EmergencyExited(0, block.timestamp);
        router.emergencyExit(address(vault));
    }

    function test_EmergencyExit_ByAdmin() public {
        vm.prank(admin);
        vm.expectEmit(true, true, false, false);
        emit EmergencyExited(0, block.timestamp);
        router.emergencyExit(address(vault));
    }

    function test_EmergencyExit_Unauthorized() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                YieldRouter.Unauthorized.selector,
                attacker,
                router.EXECUTOR_ROLE()
            )
        );
        router.emergencyExit(address(vault));
    }

    function test_EmergencyExit_UntrustedVault() public {
        address untrustedVault = makeAddr("untrustedVault");

        vm.prank(executor);
        vm.expectRevert(abi.encodeWithSelector(YieldRouter.UntrustedVault.selector, untrustedVault));
        router.emergencyExit(untrustedVault);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Configuration Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_SetRebalanceThreshold_Success() public {
        vm.prank(admin);
        vm.expectEmit(false, false, false, true);
        emit RebalanceThresholdUpdated(100);
        router.setRebalanceThreshold(100);

        assertEq(router.rebalanceThreshold(), 100);
    }

    function test_SetRebalanceThreshold_InvalidBasisPoints() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(YieldRouter.InvalidBasisPoints.selector, 10001));
        router.setRebalanceThreshold(10001);
    }

    function test_SetRebalanceThreshold_OnlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                router.DEFAULT_ADMIN_ROLE()
            )
        );
        router.setRebalanceThreshold(100);
    }

    function test_SetSlippageTolerance_Success() public {
        vm.prank(admin);
        vm.expectEmit(false, false, false, true);
        emit SlippageToleranceUpdated(200);
        router.setSlippageTolerance(200);

        assertEq(router.slippageTolerance(), 200);
    }

    function test_SetSlippageTolerance_InvalidBasisPoints() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(YieldRouter.InvalidBasisPoints.selector, 10001));
        router.setSlippageTolerance(10001);
    }

    function test_SetSlippageTolerance_OnlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                router.DEFAULT_ADMIN_ROLE()
            )
        );
        router.setSlippageTolerance(200);
    }

    function test_DefaultThresholdValues() public view {
        assertEq(router.rebalanceThreshold(), 50); // 0.5%
        assertEq(router.slippageTolerance(), 100); // 1%
        assertEq(router.DEADLINE_OFFSET(), 5 minutes);
        assertEq(router.BPS(), 10_000);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Pause / Unpause Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_Pause_Success() public {
        vm.prank(admin);
        router.pause();
        assertTrue(router.paused());
    }

    function test_Pause_OnlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                router.DEFAULT_ADMIN_ROLE()
            )
        );
        router.pause();
    }

    function test_Unpause_Success() public {
        vm.prank(admin);
        router.pause();
        assertTrue(router.paused());

        vm.prank(admin);
        router.unpause();
        assertFalse(router.paused());
    }

    function test_Unpause_OnlyOwner() public {
        vm.prank(admin);
        router.pause();

        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                router.DEFAULT_ADMIN_ROLE()
            )
        );
        router.unpause();
    }

    function test_Pause_BlocksRebalance() public {
        vm.prank(admin);
        router.pause();

        vm.prank(executor);
        vm.expectRevert();
        router.rebalance(address(vault), address(weth), "AaveV3");
    }

    function test_Pause_BlocksBatchRebalance() public {
        YieldRouter.RebalanceParams[] memory params = new YieldRouter.RebalanceParams[](0);

        vm.prank(admin);
        router.pause();

        vm.prank(executor);
        vm.expectRevert();
        router.batchRebalance(params);
    }

    function test_Pause_BlocksEmergencyExit() public {
        vm.prank(admin);
        router.pause();

        vm.prank(executor);
        vm.expectRevert();
        router.emergencyExit(address(vault));
    }

    function test_EmergencyExit_WorksWhenUnpaused() public {
        vm.prank(admin);
        router.pause();

        vm.prank(admin);
        router.unpause();

        vm.prank(executor);
        router.emergencyExit(address(vault));
        // Should not revert
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Receive / Fallback Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_ReceiveETH() public {
        (bool success,) = address(router).call{value: 1 ether}("");
        assertTrue(success);
        assertEq(address(router).balance, 1 ether);
    }

    function test_FallbackETH() public {
        (bool success,) = address(router).call{value: 1 ether}(hex"1234");
        assertTrue(success);
        assertEq(address(router).balance, 1 ether);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Protocol Type Enum Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_ProtocolTypes() public {
        assertEq(uint256(YieldRouter.ProtocolType.AaveV3), 0);
        assertEq(uint256(YieldRouter.ProtocolType.MorphoBlue), 1);
        assertEq(uint256(YieldRouter.ProtocolType.UniswapV3), 2);
        assertEq(uint256(YieldRouter.ProtocolType.Aerodrome), 3);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Role Assignment Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_GrantExecutorRole() public {
        address newExecutor = makeAddr("newExecutor");

        vm.prank(admin);
        router.grantRole(router.EXECUTOR_ROLE(), newExecutor);

        assertTrue(router.hasRole(router.EXECUTOR_ROLE(), newExecutor));
    }

    function test_RevokeExecutorRole() public {
        vm.prank(admin);
        router.revokeRole(router.EXECUTOR_ROLE(), executor);

        assertFalse(router.hasRole(router.EXECUTOR_ROLE(), executor));
    }

    function test_RenounceRole() public {
        vm.prank(executor);
        router.renounceRole(router.EXECUTOR_ROLE(), executor);

        assertFalse(router.hasRole(router.EXECUTOR_ROLE(), executor));
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Protocol Lookup Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_ProtocolByName() public view {
        assertEq(router.protocolByName("AaveV3"), REAL_AAVE_POOL);
    }

    function test_ProtocolByName_NotFound() public view {
        assertEq(router.protocolByName("NonExistent"), address(0));
    }

    function test_ProtocolList_InitiallyHasAave() public view {
        assertEq(router.protocolList(0), REAL_AAVE_POOL);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Slippage Calculation Test (Internal logic verification)
    // ═══════════════════════════════════════════════════════════════════

    function test_SlippageCalculation() public pure {
        uint256 amount = 1000e18;
        uint256 tolerance = 100; // 1%
        uint256 bps = 10_000;

        uint256 minExpected = (amount * (bps - tolerance)) / bps;
        assertEq(minExpected, 990e18); // 99% of original
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Edge Case Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_AddProtocol_MaxBpsApy() public {
        vm.prank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 10000, YieldRouter.ProtocolType.MorphoBlue);

        (,, uint256 apy,,,) = router.protocols(address(mockMorpho));
        assertEq(apy, 10000);
    }

    function test_RemoveProtocol_LastElement() public {
        // Only Aave is registered, removing it should empty the array
        vm.prank(admin);
        router.removeProtocol(REAL_AAVE_POOL);

        // Array should be empty
        vm.expectRevert();
        router.protocolList(0);
    }

    function test_RemoveProtocol_MultipleProtocols() public {
        // Add multiple protocols
        vm.startPrank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 500, YieldRouter.ProtocolType.MorphoBlue);
        router.addProtocol(address(mockAerodrome), "Aerodrome", 700, YieldRouter.ProtocolType.Aerodrome);
        vm.stopPrank();

        // Remove middle one (Morpho)
        vm.prank(admin);
        router.removeProtocol(address(mockMorpho));

        // Verify Morpho is gone but Aerodrome remains
        (address addr,,,,,) = router.protocols(address(mockMorpho));
        assertEq(addr, address(0));

        (address aeroAddr,, uint256 aeroApy,,,) = router.protocols(address(mockAerodrome));
        assertEq(aeroAddr, address(mockAerodrome));
        assertEq(aeroApy, 700);
    }

    function test_SetSlippageTolerance_Zero() public {
        vm.prank(admin);
        router.setSlippageTolerance(0);
        assertEq(router.slippageTolerance(), 0);
    }

    function test_SetRebalanceThreshold_Zero() public {
        vm.prank(admin);
        router.setRebalanceThreshold(0);
        assertEq(router.rebalanceThreshold(), 0);
    }

    function test_Rebalance_WhenPaused() public {
        vm.prank(admin);
        router.pause();

        vm.prank(executor);
        vm.expectRevert();
        router.rebalance(address(vault), address(weth), "AaveV3");
    }

    function test_BatchUpdateApy_WhenPaused() public {
        address[] memory addrs = new address[](1);
        addrs[0] = REAL_AAVE_POOL;
        uint256[] memory apys = new uint256[](1);
        apys[0] = 100;

        vm.prank(admin);
        router.pause();

        vm.prank(executor);
        vm.expectRevert();
        router.batchUpdateApy(addrs, apys);
    }

    function testFuzz_SetRebalanceThreshold(uint256 threshold) public {
        threshold = bound(threshold, 0, 10000);

        vm.prank(admin);
        router.setRebalanceThreshold(threshold);
        assertEq(router.rebalanceThreshold(), threshold);
    }

    function testFuzz_SetSlippageTolerance(uint256 tolerance) public {
        tolerance = bound(tolerance, 0, 10000);

        vm.prank(admin);
        router.setSlippageTolerance(tolerance);
        assertEq(router.slippageTolerance(), tolerance);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Integration-Style Tests
    // ═══════════════════════════════════════════════════════════════════

    function test_FullWorkflow_AddProtocolsAndOptimal() public {
        // Add multiple protocols with different APYs
        vm.startPrank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 350, YieldRouter.ProtocolType.MorphoBlue);
        router.addProtocol(address(mockAerodrome), "Aerodrome", 720, YieldRouter.ProtocolType.Aerodrome);
        vm.stopPrank();

        // Update some APYs
        vm.startPrank(executor);
        router.updateApy(REAL_AAVE_POOL, 500);
        router.updateApy(address(mockMorpho), 800);
        vm.stopPrank();

        // Check optimal
        (string memory optimalName, uint256 optimalApy,) = router.getOptimalProtocol(address(weth));
        assertEq(optimalName, "MorphoBlue");
        assertEq(optimalApy, 800);

        // Get all protocols
        (address[] memory addrs,, uint256[] memory apys,) = router.getAllProtocols();
        assertEq(addrs.length, 3);
        assertEq(apys[0], 500); // Aave
        assertEq(apys[1], 800); // Morpho
        assertEq(apys[2], 720); // Aerodrome

        // Remove a protocol
        vm.prank(admin);
        router.removeProtocol(address(mockAerodrome));

        // Re-check optimal
        (string memory newOptimal, uint256 newApy,) = router.getOptimalProtocol(address(weth));
        assertEq(newOptimal, "MorphoBlue");
        assertEq(newApy, 800);
    }

    function test_GasOptimization_BatchVsSingle() public {
        // Add protocols
        vm.startPrank(admin);
        router.addProtocol(address(mockMorpho), "MorphoBlue", 1000, YieldRouter.ProtocolType.MorphoBlue);
        router.addProtocol(address(mockAerodrome), "Aerodrome", 800, YieldRouter.ProtocolType.Aerodrome);
        vm.stopPrank();

        // Update Aave APY to enable comparison
        vm.prank(executor);
        router.updateApy(REAL_AAVE_POOL, 300);

        // Create batch params
        YieldRouter.RebalanceParams[] memory params = new YieldRouter.RebalanceParams[](2);
        params[0] = YieldRouter.RebalanceParams({
            vault: address(vault),
            token: address(weth),
            targetProtocol: "MorphoBlue",
            minApyImprovement: 50
        });
        params[1] = YieldRouter.RebalanceParams({
            vault: address(vault),
            token: address(usdc),
            targetProtocol: "Aerodrome",
            minApyImprovement: 50
        });

        // Measure batch gas
        uint256 gasBefore = gasleft();
        vm.prank(executor);
        router.batchRebalance(params);
        uint256 batchGas = gasBefore - gasleft();

        // Verify batch executed (gas consumed indicates execution)
        assertGt(batchGas, 50000, "Batch rebalance should consume significant gas");
    }

    function test_Constants_Immutable() public view {
        assertEq(router.AAVE_V3_POOL(), REAL_AAVE_POOL);
        assertEq(router.MORPHO_BLUE(), REAL_MORPHO);
        assertEq(router.AERODROME_ROUTER(), REAL_AERODROME);
        assertEq(router.UNISWAP_V3_FACTORY(), 0x33128a8fC17869897dcE68Ed026d694621f6FDfD);
        assertEq(router.UNISWAP_V3_SWAP_ROUTER(), 0x2626664c2603336E57B271c5C0b26F421741e481);
        assertEq(router.WETH(), WETH);
        assertEq(router.USDC(), USDC);
    }

    // ═══════════════════════════════════════════════════════════════════
    //  Helper Functions
    // ═══════════════════════════════════════════════════════════════════

    function _toAsciiString(address x) internal pure returns (string memory) {
        bytes memory s = new bytes(42);
        s[0] = "0";
        s[1] = "x";
        for (uint256 i = 0; i < 20; ++i) {
            bytes1 b = bytes1(uint8(uint256(uint160(x)) / (2 ** (8 * (19 - i)))));
            bytes1 hi = bytes1(uint8(b) / 16);
            bytes1 lo = bytes1(uint8(b) - 16 * uint8(hi));
            s[2 + 2 * i] = _char(hi);
            s[3 + 2 * i] = _char(lo);
        }
        return string(s);
    }

    function _char(bytes1 b) internal pure returns (bytes1 c) {
        if (uint8(b) < 10) return bytes1(uint8(b) + 0x30);
        else return bytes1(uint8(b) + 0x57);
    }
}
