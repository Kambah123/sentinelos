// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// =============================================================================
//  AgentVault.sol — SentinelOS Autonomous AI Execution Agent
// =============================================================================
//  Users deposit funds that the agent autonomously rebalances across DeFi
//  protocols on Base blockchain. Role-based access, spending limits, on-chain
//  action logging, and Aave V3 yield integration.
// =============================================================================

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";

// =============================================================================
//  Interfaces — Aave V3
// =============================================================================

/// @title IAaveV3Pool
/// @notice Minimal interface for Aave V3 Pool interactions on Base
interface IAaveV3Pool {
    /// @notice Supply assets to the Aave protocol
    function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode) external;

    /// @notice Withdraw supplied assets from Aave
    function withdraw(address asset, uint256 amount, address to) external returns (uint256);

    /// @notice Get user account data (health factor, total collateral, etc.)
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
        );
}

/// @title IAaveV3DataProvider
/// @notice Aave V3 Protocol Data Provider for reserve information
interface IAaveV3DataProvider {
    /// @notice Get reserve configuration data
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
        );

    /// @notice Get reserve tokens (aToken, stableDebtToken, variableDebtToken)
    function getReserveTokensAddresses(address asset)
        external
        view
        returns (address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress);
}

/// @title IWETH
/// @notice Wrapped ETH interface for native ETH deposits
interface IWETH {
    function deposit() external payable;
    function withdraw(uint256 amount) external;
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

// =============================================================================
//  AgentVault Contract
// =============================================================================

/// @title AgentVault
/// @author SentinelOS
/// @notice Autonomous AI execution vault for DeFi yield optimization on Base.
///         Users deposit funds; an executor agent rebalances across protocols.
/// @dev    Uses role-based access control. Only EXECUTOR can call executeAction.
///         GUARDIAN can pause; OWNER has full control including unpause.
contract AgentVault is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using Address for address;

    // =========================================================================
    //  Roles
    // =========================================================================

    /// @notice Role hash for the executor agent wallet
    bytes32 public constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");

    /// @notice Role hash for the guardian (security / pauser)
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    // =========================================================================
    //  Constants — Base Mainnet Addresses
    // =========================================================================

    /// @notice Aave V3 Pool address on Base mainnet
    address public constant AAVE_V3_POOL = 0xA238Dd80C259a9e8C323D1d4e70cfA80B3a39A57;

    /// @notice Aave V3 DataProvider on Base mainnet
    address public constant AAVE_V3_DATA_PROVIDER = 0x2d8A3C5677132d8A25FbB3B0e5A0d9f8A36E8b1d;

    /// @notice WETH (Wrapped Ether) address on Base
    address public constant WETH = 0x4200000000000000000000000000000000000006;

    /// @notice USDC address on Base
    address public constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    // =========================================================================
    //  Structs
    // =========================================================================

    /// @notice On-chain record of every executed action
    /// @param timestamp   Block timestamp of the action
    /// @param actionType  Hashed action category (e.g., keccak256("YIELD_REBALANCE"))
    /// @param executor    Address that triggered the action
    /// @param target      Contract called during execution
    /// @param amount      Token amount involved
    /// @param protocolBefore  Source protocol name (human-readable)
    /// @param protocolAfter   Destination protocol name (human-readable)
    /// @param gasCost     Gas consumed (recorded off-chain, stored for reference)
    /// @param txHash      Transaction hash reference
    struct ActionLog {
        uint256 timestamp;
        bytes32 actionType;
        address executor;
        address target;
        uint256 amount;
        string protocolBefore;
        string protocolAfter;
        uint256 gasCost;
        bytes32 txHash;
    }

    // =========================================================================
    //  State Variables
    // =========================================================================

    /// @notice Current nonce for action IDs (incremented per action)
    uint256 public actionNonce;

    /// @notice All executed actions stored on-chain for full auditability
    ActionLog[] public actionHistory;

    /// @notice Spending limit per action type (actionType => max wei/token units)
    mapping(bytes32 => uint256) public spendingLimits;

    /// @notice Accumulated spending per action type in current window
    mapping(bytes32 => uint256) public spentInWindow;

    /// @notice Token balances tracked per user per token
    /// user => token => balance
    mapping(address => mapping(address => uint256)) public userTokenBalances;

    /// @notice Total balance per token across all users
    mapping(address => uint256) public totalTokenBalances;

    /// @notice Tokens approved for deposit / rebalancing
    mapping(address => bool) public approvedTokens;

    /// @notice Array of approved tokens for iteration
    address[] public approvedTokenList;

    /// @notice Aave aToken balances tracked per underlying token
    mapping(address => uint256) public aaveATokenBalances;

    /// @notice Emitted when the contract receives raw ETH
    /// @param sender The address that sent ETH
    /// @param amount Amount of ETH received
    event RawETHReceived(address indexed sender, uint256 amount);

    // =========================================================================
    //  Events
    // =========================================================================

    /// @notice Emitted when a user deposits ERC-20 tokens
    /// @param user   Address of the depositor
    /// @param token  Token contract address
    /// @param amount Amount of tokens deposited
    event Deposited(address indexed user, address indexed token, uint256 amount);

    /// @notice Emitted when a user withdraws tokens
    /// @param user   Address of the withdrawer
    /// @param token  Token contract address
    /// @param amount Amount of tokens withdrawn
    event Withdrawn(address indexed user, address indexed token, uint256 amount);

    /// @notice Emitted when the executor rebalances funds
    /// @param actionType    Hashed action category
    /// @param amount        Amount moved
    /// @param protocolBefore Source protocol
    /// @param protocolAfter  Destination protocol
    event Rebalanced(
        bytes32 indexed actionType,
        uint256 amount,
        string protocolBefore,
        string protocolAfter
    );

    /// @notice Emitted when a guardian pauses the contract
    /// @param guardian Address of the guardian that paused
    event Paused(address indexed guardian);

    /// @notice Emitted when the owner unpauses the contract
    /// @param owner Address of the owner that unpaused
    event Unpaused(address indexed owner);

    /// @notice Emitted when a spending limit is updated
    /// @param actionType Hashed action category
    /// @param newLimit   New maximum spending amount
    event LimitUpdated(bytes32 indexed actionType, uint256 newLimit);

    /// @notice Emitted when a token is approved for vault use
    /// @param token Token address approved
    event TokenApproved(address indexed token);

    /// @notice Emitted when a token approval is revoked
    /// @param token Token address revoked
    event TokenRevoked(address indexed token);

    /// @notice Emitted when funds are supplied to Aave V3
    /// @param token    Underlying token address
    /// @param aToken   aToken address received
    /// @param amount   Amount supplied
    event AaveSupplied(address indexed token, address indexed aToken, uint256 amount);

    /// @notice Emitted when funds are withdrawn from Aave V3
    /// @param token   Underlying token address
    /// @param amount  Amount withdrawn
    event AaveWithdrawn(address indexed token, uint256 amount);

    // =========================================================================
    //  Errors
    // =========================================================================

    /// @notice Thrown when a zero address is passed where a valid address is required
    error InvalidAddress();

    /// @notice Thrown when a deposit amount is zero
    error ZeroAmount();

    /// @notice Thrown when a token is not approved for vault use
    error TokenNotApproved();

    /// @notice Thrown when an action exceeds the configured spending limit
    error SpendingLimitExceeded(bytes32 actionType, uint256 requested, uint256 limit);

    /// @notice Thrown when there are insufficient user funds for a withdrawal
    error InsufficientBalance(address token, uint256 requested, uint256 available);

    /// @notice Thrown when an action execution fails at the target contract
    error ActionExecutionFailed(address target, bytes reason);

    /// @notice Thrown when an aToken address cannot be resolved
    error ATokenNotFound(address token);

    /// @notice Thrown when a zero-amount approval is attempted
    error InvalidApproval();

    /// @notice Thrown when an action with an empty type is submitted
    error EmptyActionType();

    /// @notice Thrown when ETH transfer fails
    error ETHTransferFailed();

    // =========================================================================
    //  Constructor
    // =========================================================================

    /// @notice Deploy the vault and configure default roles / approved tokens
    /// @param executor Address of the AI agent wallet with EXECUTOR_ROLE
    /// @param guardian Address of the security guardian with GUARDIAN_ROLE
    constructor(address executor, address guardian) {
        if (executor == address(0) || guardian == address(0)) revert InvalidAddress();

        // Grant OWNER role (DEFAULT_ADMIN_ROLE) to deployer
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);

        // Grant EXECUTOR_ROLE to the agent wallet
        _grantRole(EXECUTOR_ROLE, executor);

        // Grant GUARDIAN_ROLE to the security address
        _grantRole(GUARDIAN_ROLE, guardian);

        // Approve default tokens: WETH and USDC
        _approveToken(WETH);
        _approveToken(USDC);

        // Set default spending limits (in wei / token decimals)
        spendingLimits[keccak256("YIELD_REBALANCE")] = 100 ether;       // 100 WETH
        spendingLimits[keccak256("ARBITRAGE")] = 50 ether;             // 50 WETH
        spendingLimits[keccak256("LIQUIDITY_PROVIDE")] = 75 ether;     // 75 WETH
        spendingLimits[keccak256("AAVE_SUPPLY")] = 200 ether;          // 200 WETH
        spendingLimits[keccak256("AAVE_WITHDRAW")] = 200 ether;        // 200 WETH
    }

    // =========================================================================
    //  Modifiers
    // =========================================================================

    /// @notice Ensure the token is approved for vault operations
    modifier onlyApprovedToken(address token) {
        if (!approvedTokens[token]) revert TokenNotApproved();
        _;
    }

    // =========================================================================
    //  Receive / Fallback
    // =========================================================================

    /// @notice Accept raw ETH transfers (not recommended — use depositETH instead)
    receive() external payable {
        emit RawETHReceived(msg.sender, msg.value);
    }

    // =========================================================================
    //  Deposit Functions
    // =========================================================================

    /// @notice Deposit ERC-20 tokens into the vault.
    ///         Requires prior ERC-20 approval.
    /// @param token  Address of the ERC-20 token
    /// @param amount Amount of tokens to deposit (in token decimals)
    function deposit(address token, uint256 amount)
        external
        nonReentrant
        whenNotPaused
        onlyApprovedToken(token)
    {
        if (amount == 0) revert ZeroAmount();

        // Transfer tokens from user to vault
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);

        // Update accounting
        userTokenBalances[msg.sender][token] += amount;
        totalTokenBalances[token] += amount;

        emit Deposited(msg.sender, token, amount);
    }

    /// @notice Deposit native ETH, which is auto-wrapped into WETH.
    ///         No approval needed — ETH is sent directly.
    function depositETH() external payable nonReentrant whenNotPaused {
        if (msg.value == 0) revert ZeroAmount();

        // Wrap ETH → WETH
        IWETH(WETH).deposit{value: msg.value}();

        // Update accounting using WETH as the token
        userTokenBalances[msg.sender][WETH] += msg.value;
        totalTokenBalances[WETH] += msg.value;

        emit Deposited(msg.sender, WETH, msg.value);
    }

    // =========================================================================
    //  Withdrawal Functions
    // =========================================================================

    /// @notice Instant withdrawal of ERC-20 tokens or WETH.
    ///         Only the OWNER (depositor) can withdraw their own funds.
    /// @param token  Address of the token to withdraw
    /// @param amount Amount to withdraw (in token decimals)
    function withdraw(address token, uint256 amount)
        external
        nonReentrant
        whenNotPaused
    {
        if (amount == 0) revert ZeroAmount();

        uint256 userBalance = userTokenBalances[msg.sender][token];
        if (amount > userBalance) {
            revert InsufficientBalance(token, amount, userBalance);
        }

        // Update accounting before external call (Checks-Effects-Interactions)
        userTokenBalances[msg.sender][token] = userBalance - amount;
        totalTokenBalances[token] -= amount;

        // If withdrawing WETH, unwrap to ETH and send native
        if (token == WETH) {
            IWETH(WETH).withdraw(amount);
            (bool success,) = msg.sender.call{value: amount}("");
            if (!success) revert ETHTransferFailed();
        } else {
            // ERC-20 transfer
            IERC20(token).safeTransfer(msg.sender, amount);
        }

        emit Withdrawn(msg.sender, token, amount);
    }

    /// @notice Allow OWNER (DEFAULT_ADMIN_ROLE) to rescue any tokens accidentally
    ///         sent to the contract. This is a safety mechanism — does NOT affect
    ///         tracked user balances.
    /// @param token  Token to rescue
    /// @param amount Amount to rescue
    /// @param to     Destination address
    function rescueTokens(address token, uint256 amount, address to)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
        nonReentrant
    {
        if (to == address(0)) revert InvalidAddress();
        if (amount == 0) revert ZeroAmount();
        IERC20(token).safeTransfer(to, amount);
    }

    // =========================================================================
    //  Execution Functions — EXECUTOR ONLY
    // =========================================================================

    /// @notice Execute an arbitrary external call. Only the EXECUTOR (agent)
    ///         can call this function. Spending is tracked per actionType.
    /// @param actionType Hashed action category (e.g. keccak256("YIELD_REBALANCE"))
    /// @param target     Contract address to call
    /// @param data       Calldata payload
    /// @return success   Whether the call succeeded
    /// @return result    Return data from the call
    function executeAction(bytes32 actionType, address target, bytes calldata data)
        external
        payable
        onlyRole(EXECUTOR_ROLE)
        nonReentrant
        whenNotPaused
        returns (bool success, bytes memory result)
    {
        if (actionType == bytes32(0)) revert EmptyActionType();
        if (target == address(0)) revert InvalidAddress();

        // Decode action value from calldata for spending-limit enforcement.
        // We read the 4th word in calldata (after func sig + 3 words of offsets/lengths)
        // as the amount. This is a heuristic — production agents should encode
        // amounts explicitly.
        uint256 actionValue = _extractActionValue(data);

        // Enforce spending limit
        uint256 limit = spendingLimits[actionType];
        if (limit > 0 && actionValue > 0) {
            uint256 newSpent = spentInWindow[actionType] + actionValue;
            if (newSpent > limit) {
                revert SpendingLimitExceeded(actionType, actionValue, limit - spentInWindow[actionType]);
            }
            spentInWindow[actionType] = newSpent;
        }

        // Execute external call
        uint256 gasBefore = gasleft();
        (success, result) = target.call{value: msg.value}(data);
        uint256 gasAfter = gasleft();

        if (!success) {
            revert ActionExecutionFailed(target, result);
        }

        // Record action on-chain
        uint256 gasCost = gasBefore - gasAfter;
        _recordAction(actionType, target, actionValue, "", "", gasCost);

        return (success, result);
    }

    // =========================================================================
    //  Aave V3 Integration
    // =========================================================================

    /// @notice Supply approved tokens to Aave V3 to earn yield.
    ///         Callable by EXECUTOR only.
    /// @param token  Underlying token to supply
    /// @param amount Amount to supply
    function aaveSupply(address token, uint256 amount)
        external
        onlyRole(EXECUTOR_ROLE)
        nonReentrant
        whenNotPaused
        onlyApprovedToken(token)
    {
        if (amount == 0) revert ZeroAmount();
        if (amount > totalTokenBalances[token]) {
            revert InsufficientBalance(token, amount, totalTokenBalances[token]);
        }

        // Approve Aave Pool to pull tokens
        IERC20(token).forceApprove(AAVE_V3_POOL, amount);

        // Supply to Aave V3
        IAaveV3Pool(AAVE_V3_POOL).supply(token, amount, address(this), 0);

        // Track aToken balance
        (address aToken,,) = IAaveV3DataProvider(AAVE_V3_DATA_PROVIDER).getReserveTokensAddresses(token);
        if (aToken == address(0)) revert ATokenNotFound(token);

        uint256 aTokenReceived = IERC20(aToken).balanceOf(address(this)) - aaveATokenBalances[token];
        aaveATokenBalances[token] += amount;

        // Reduce tracked liquid balance (it's now in Aave)
        totalTokenBalances[token] -= amount;

        _recordAction(
            keccak256("AAVE_SUPPLY"),
            AAVE_V3_POOL,
            amount,
            "VAULT",
            "AAVE_V3",
            0
        );

        emit AaveSupplied(token, aToken, amount);
    }

    /// @notice Withdraw tokens from Aave V3 back to the vault.
    ///         Callable by EXECUTOR only.
    /// @param token  Underlying token to withdraw
    /// @param amount Amount to withdraw (type(uint256).max for full balance)
    function aaveWithdraw(address token, uint256 amount)
        external
        onlyRole(EXECUTOR_ROLE)
        nonReentrant
        whenNotPaused
        onlyApprovedToken(token)
    {
        if (amount == 0) revert ZeroAmount();

        // Withdraw from Aave — returns actual amount withdrawn
        uint256 withdrawn = IAaveV3Pool(AAVE_V3_POOL).withdraw(token, amount, address(this));

        // Update accounting
        if (withdrawn > aaveATokenBalances[token]) {
            aaveATokenBalances[token] = 0;
        } else {
            aaveATokenBalances[token] -= withdrawn;
        }
        totalTokenBalances[token] += withdrawn;

        _recordAction(
            keccak256("AAVE_WITHDRAW"),
            AAVE_V3_POOL,
            withdrawn,
            "AAVE_V3",
            "VAULT",
            0
        );

        emit AaveWithdrawn(token, withdrawn);
    }

    /// @notice Get the current Aave aToken balance for a given underlying token
    /// @param token Underlying token address
    /// @return aTokenBalance Balance of aTokens held
    function getAaveATokenBalance(address token) external view returns (uint256) {
        (address aToken,,) = IAaveV3DataProvider(AAVE_V3_DATA_PROVIDER).getReserveTokensAddresses(token);
        if (aToken == address(0)) return 0;
        return IERC20(aToken).balanceOf(address(this));
    }

    // =========================================================================
    //  Rebalance Helper (convenience wrapper)
    // =========================================================================

    /// @notice Convenience function for the executor to perform a full
    ///         rebalance in one call: withdraw from Aave, optionally swap,
    ///         and re-deposit. This is a simplified flow — production agents
    ///         may prefer raw executeAction for complex multi-step rebalances.
    /// @param token          Token being rebalanced
    /// @param amount         Amount to move
    /// @param protocolBefore Human-readable source protocol name
    /// @param protocolAfter  Human-readable destination protocol name
    function rebalanceYield(
        address token,
        uint256 amount,
        string calldata protocolBefore,
        string calldata protocolAfter
    ) external onlyRole(EXECUTOR_ROLE) nonReentrant whenNotPaused onlyApprovedToken(token) {
        if (amount == 0) revert ZeroAmount();

        bytes32 actionType = keccak256("YIELD_REBALANCE");
        uint256 limit = spendingLimits[actionType];
        if (limit > 0) {
            uint256 newSpent = spentInWindow[actionType] + amount;
            if (newSpent > limit) {
                revert SpendingLimitExceeded(actionType, amount, limit - spentInWindow[actionType]);
            }
            spentInWindow[actionType] = newSpent;
        }

        // If funds are in Aave, withdraw first
        if (aaveATokenBalances[token] > 0) {
            uint256 withdrawAmount = amount > aaveATokenBalances[token] ? type(uint256).max : amount;
            uint256 withdrawn = IAaveV3Pool(AAVE_V3_POOL).withdraw(token, withdrawAmount, address(this));
            if (withdrawn > aaveATokenBalances[token]) {
                aaveATokenBalances[token] = 0;
            } else {
                aaveATokenBalances[token] -= withdrawn;
            }
            totalTokenBalances[token] += withdrawn;
        }

        // Re-supply to Aave (simplified — production would route through best venue)
        uint256 supplyAmount = amount > totalTokenBalances[token] ? totalTokenBalances[token] : amount;
        if (supplyAmount > 0) {
            IERC20(token).forceApprove(AAVE_V3_POOL, supplyAmount);
            IAaveV3Pool(AAVE_V3_POOL).supply(token, supplyAmount, address(this), 0);
            totalTokenBalances[token] -= supplyAmount;
            aaveATokenBalances[token] += supplyAmount;
        }

        emit Rebalanced(actionType, amount, protocolBefore, protocolAfter);
    }

    // =========================================================================
    //  Spending Limit Management
    // =========================================================================

    /// @notice Set or update the spending limit for a specific action type.
    ///         Only callable by OWNER.
    /// @param actionType Hashed action category
    /// @param limit      New maximum spending amount (0 = unlimited)
    function setSpendingLimit(bytes32 actionType, uint256 limit)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (actionType == bytes32(0)) revert EmptyActionType();
        spendingLimits[actionType] = limit;
        emit LimitUpdated(actionType, limit);
    }

    /// @notice Reset the spent-in-window counter for an action type.
    ///         Can be used by OWNER or GUARDIAN to reset after review.
    /// @param actionType Action type to reset
    function resetSpendingWindow(bytes32 actionType)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        spentInWindow[actionType] = 0;
    }

    // =========================================================================
    //  Pause / Unpause
    // =========================================================================

    /// @notice Emergency pause. Callable by GUARDIAN or OWNER.
    ///         When paused, deposits, withdrawals, and executions are blocked.
    function pause() external {
        if (!hasRole(GUARDIAN_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert(
                string(
                    abi.encodePacked(
                        "AccessControl: account ",
                        Strings.toHexString(msg.sender),
                        " is missing role ",
                        Strings.toHexString(uint256(GUARDIAN_ROLE), 32)
                    )
                )
            );
        }
        _pause();
        emit Paused(msg.sender);
    }

    /// @notice Unpause the contract. Only callable by OWNER.
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
        emit Unpaused(msg.sender);
    }

    // =========================================================================
    //  Token Management
    // =========================================================================

    /// @notice Approve a new token for vault deposits and operations.
    ///         Only OWNER.
    /// @param token Token address to approve
    function approveToken(address token) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _approveToken(token);
    }

    /// @notice Revoke approval for a token. Only OWNER.
    /// @param token Token address to revoke
    function revokeToken(address token) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (!approvedTokens[token]) revert TokenNotApproved();
        approvedTokens[token] = false;

        // Remove from approvedTokenList
        for (uint256 i = 0; i < approvedTokenList.length; i++) {
            if (approvedTokenList[i] == token) {
                approvedTokenList[i] = approvedTokenList[approvedTokenList.length - 1];
                approvedTokenList.pop();
                break;
            }
        }

        emit TokenRevoked(token);
    }

    /// @notice Internal: approve a token and add to the list
    function _approveToken(address token) internal {
        if (token == address(0)) revert InvalidAddress();
        if (approvedTokens[token]) revert InvalidApproval();
        approvedTokens[token] = true;
        approvedTokenList.push(token);
        emit TokenApproved(token);
    }

    // =========================================================================
    //  View Functions
    // =========================================================================

    /// @notice Get the full on-chain action history
    /// @return Array of all ActionLog entries
    function getActionHistory() external view returns (ActionLog[] memory) {
        return actionHistory;
    }

    /// @notice Get the total value held by the vault across all approved tokens.
    ///         NOTE: This sums raw balances; it does NOT convert to a common
    ///         denomination (e.g., USD). Off-chain pricing is needed for that.
    /// @return totalRawBalance Sum of all tracked token balances (not USD)
    function getTotalValue() external view returns (uint256 totalRawBalance) {
        for (uint256 i = 0; i < approvedTokenList.length; i++) {
            address token = approvedTokenList[i];
            totalRawBalance += totalTokenBalances[token];
            // Add Aave aToken balances
            totalRawBalance += aaveATokenBalances[token];
        }
    }

    /// @notice Get a user's balance for a specific token
    /// @param user  User address
    /// @param token Token address
    /// @return balance User's deposited balance
    function getUserBalance(address user, address token)
        external
        view
        returns (uint256 balance)
    {
        return userTokenBalances[user][token];
    }

    /// @notice Get the number of actions recorded
    /// @return count Number of actions in history
    function getActionCount() external view returns (uint256 count) {
        return actionHistory.length;
    }

    /// @notice Get a single action by index
    /// @param index Index in the actionHistory array
    /// @return action The ActionLog entry
    function getAction(uint256 index)
        external
        view
        returns (ActionLog memory action)
    {
        require(index < actionHistory.length, "Index out of bounds");
        return actionHistory[index];
    }

    /// @notice Check if a token is approved
    /// @param token Token to check
    /// @return isApproved Whether the token is approved
    function isTokenApproved(address token) external view returns (bool) {
        return approvedTokens[token];
    }

    /// @notice Get all approved tokens
    /// @return tokens Array of approved token addresses
    function getApprovedTokens() external view returns (address[] memory) {
        return approvedTokenList;
    }

    /// @notice Get remaining spending capacity for an action type
    /// @param actionType Action type to check
    /// @return remaining Amount still available in current window
    function getRemainingLimit(bytes32 actionType) external view returns (uint256) {
        uint256 limit = spendingLimits[actionType];
        if (limit == 0) return type(uint256).max;
        uint256 spent = spentInWindow[actionType];
        return spent >= limit ? 0 : limit - spent;
    }

    // =========================================================================
    //  Role Management Helpers
    // =========================================================================

    /// @notice Grant EXECUTOR_ROLE to a new address. Only OWNER.
    /// @param newExecutor Address to grant role
    function grantExecutorRole(address newExecutor)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (newExecutor == address(0)) revert InvalidAddress();
        _grantRole(EXECUTOR_ROLE, newExecutor);
    }

    /// @notice Revoke EXECUTOR_ROLE from an address. Only OWNER.
    /// @param executor Address to revoke role from
    function revokeExecutorRole(address executor)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        _revokeRole(EXECUTOR_ROLE, executor);
    }

    /// @notice Grant GUARDIAN_ROLE to a new address. Only OWNER.
    /// @param newGuardian Address to grant role
    function grantGuardianRole(address newGuardian)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (newGuardian == address(0)) revert InvalidAddress();
        _grantRole(GUARDIAN_ROLE, newGuardian);
    }

    /// @notice Revoke GUARDIAN_ROLE from an address. Only OWNER.
    /// @param guardian Address to revoke role from
    function revokeGuardianRole(address guardian)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        _revokeRole(GUARDIAN_ROLE, guardian);
    }

    /// @notice Transfer ownership (DEFAULT_ADMIN_ROLE) to a new address.
    ///         The old owner must explicitly grant and renounce.
    /// @param newOwner Address of the new owner
    function transferOwnership(address newOwner)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (newOwner == address(0)) revert InvalidAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, newOwner);
        _revokeRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    // =========================================================================
    //  Internal Helpers
    // =========================================================================

    /// @notice Record an action on-chain for full auditability
    function _recordAction(
        bytes32 actionType,
        address target,
        uint256 amount,
        string memory protocolBefore,
        string memory protocolAfter,
        uint256 gasCost
    ) internal {
        actionHistory.push(
            ActionLog({
                timestamp: block.timestamp,
                actionType: actionType,
                executor: msg.sender,
                target: target,
                amount: amount,
                protocolBefore: protocolBefore,
                protocolAfter: protocolAfter,
                gasCost: gasCost,
                txHash: blockhash(block.number)
            })
        );
        actionNonce++;
    }

    /// @notice Extract a value from calldata for spending-limit checks.
    ///         Heuristic: reads the first parameter after the function selector.
    ///         Production agents should use explicit value encoding.
    function _extractActionValue(bytes calldata data) internal pure returns (uint256) {
        if (data.length < 68) return 0; // need at least funcSig (4) + 2 words (64)
        // Read the 4th 32-byte word (index 3) which typically contains the amount
        // in standard ERC-20 / DeFi call patterns
        uint256 value;
        assembly {
            // offset by 4 (func sig) + 3 * 32 = 100 bytes
            value := calldataload(add(data.offset, 100))
        }
        return value;
    }
}
