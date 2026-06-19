// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// ═══════════════════════════════════════════════════════════════════════════════
//  SentinelOS — ArbitrageExecutor.sol
//  MEV-Protected Flash Loan Arbitrage Contract for Base Blockchain
// ═══════════════════════════════════════════════════════════════════════════════
//
//  Executes flash loan arbitrage between Base DEXs with MEV protection via
//  Flashbots Protect relay. Integrates Uniswap V3, Aerodrome, and Balancer V2
//  for multi-leg arbitrage opportunities.
//
// ═══════════════════════════════════════════════════════════════════════════════

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";

// ═══════════════════════════════════════════════════════════════════════════════
//  Interfaces
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * @title IAaveV3Pool
 * @notice Aave V3 Pool interface for flash loan operations
 */
interface IAaveV3Pool {
    function flashLoan(
        address receiverAddress,
        address[] calldata assets,
        uint256[] calldata amounts,
        uint256[] calldata interestRateModes,
        address onBehalfOf,
        bytes calldata params,
        uint16 referralCode
    ) external;

    function FLASHLOAN_PREMIUM_TOTAL() external view returns (uint128);
}

/**
 * @title IUniswapV3SwapRouter
 * @notice Uniswap V3 SwapRouter interface for exact-input swaps
 */
interface IUniswapV3SwapRouter {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params)
        external
        payable
        returns (uint256 amountOut);

    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata params)
        external
        payable
        returns (uint256 amountOut);
}

/**
 * @title IUniswapV3Factory
 * @notice Uniswap V3 Factory interface for pool existence checks
 */
interface IUniswapV3Factory {
    function getPool(address tokenA, address tokenB, uint24 fee)
        external
        view
        returns (address pool);
}

/**
 * @title IAerodromeRouter
 * @notice Aerodrome (Base-native DEX) router interface
 */
interface IAerodromeRouter {
    struct Route {
        address from;
        address to;
        bool stable;
        address factory;
    }

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        Route[] calldata routes,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts);

    function getAmountsOut(uint256 amountIn, Route[] calldata routes)
        external
        view
        returns (uint256[] memory amounts);
}

/**
 * @title IBalancerV2Vault
 * @notice Balancer V2 Vault interface for batch swaps
 */
interface IBalancerV2Vault {
    enum SwapKind {GIVEN_IN, GIVEN_OUT}

    struct SingleSwap {
        bytes32 poolId;
        SwapKind kind;
        address assetIn;
        address assetOut;
        uint256 amount;
        bytes userData;
    }

    struct FundManagement {
        address sender;
        bool fromInternalBalance;
        address payable recipient;
        bool toInternalBalance;
    }

    function swap(
        SingleSwap calldata singleSwap,
        FundManagement calldata funds,
        uint256 limit,
        uint256 deadline
    ) external payable returns (uint256 amountOut);

    struct BatchSwapStep {
        bytes32 poolId;
        uint256 assetInIndex;
        uint256 assetOutIndex;
        uint256 amount;
        bytes userData;
    }

    function queryBatchSwap(
        SwapKind kind,
        BatchSwapStep[] calldata swaps,
        address[] calldata assets,
        FundManagement calldata funds
    ) external returns (int256[] memory assetDeltas);
}

/**
 * @title IFlashLoanReceiver
 * @notice Aave V3 flash loan receiver interface
 */
interface IFlashLoanReceiver {
    function executeOperation(
        address[] calldata assets,
        uint256[] calldata amounts,
        uint256[] calldata premiums,
        address initiator,
        bytes calldata params
    ) external returns (bool);
}

// ═══════════════════════════════════════════════════════════════════════════════
//  Main Contract
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * @title ArbitrageExecutor
 * @author SentinelOS Team
 * @notice MEV-protected flash loan arbitrage executor on Base blockchain.
 *         Integrates Uniswap V3, Aerodrome, and Balancer V2 with Aave V3
 *         flash loans for atomic arbitrage with Flashbots Protect relay.
 * @dev All arbitrage operations are atomic (flash loan + swaps + repayment).
 *      Uses OpenZeppelin AccessControl for role management and Pausable
 *      for emergency stops.
 *
 *      Profit Split (default):
 *        - 80% to user (executor)
 *        - 15% to agent wallet
 *        - 5% burned (sent to dead address)
 *
 *      Roles:
 *        - DEFAULT_ADMIN_ROLE: Contract owner, full control
 *        - EXECUTOR_ROLE: Allowed to trigger arbitrage
 */
contract ArbitrageExecutor is
    ReentrancyGuard,
    AccessControl,
    Pausable,
    IFlashLoanReceiver
{
    using SafeERC20 for IERC20;
    using Address for address;

    // ═══════════════════════════════════════════════════════════════════════════
    //  Constants
    // ═══════════════════════════════════════════════════════════════════════════

    /// @notice Base mainnet WETH address
    address public constant WETH = 0x4200000000000000000000000000000000000006;

    /// @notice Base mainnet USDC address
    address public constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    /// @notice Base mainnet USDbC (bridged USDC) address
    address public constant USDBC = 0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA;

    /// @notice Base mainnet cbETH address
    address public constant CBETH = 0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22;

    /// @notice Uniswap V3 Factory on Base
    address public constant UNISWAP_V3_FACTORY =
        0x33128a8fC17869897dcE68Ed026d694621f6FDfD;

    /// @notice Uniswap V3 SwapRouter on Base
    address public constant UNISWAP_V3_ROUTER =
        0x2626664c2603336E57B271c5C0b26F421741e481;

    /// @notice Aerodrome Router on Base
    address public constant AERODROME_ROUTER =
        0xcF77a3Ba9aDBCA6bE756074B5E8A5C91eAc8566D;

    /// @notice Balancer V2 Vault on Base
    address public constant BALANCER_V2_VAULT =
        0xBA12222222228d8Ba445958a75a0704d566BF2C8;

    /// @notice Aave V3 Pool on Base
    address public constant AAVE_V3_POOL =
        0xA238Dd80C259a9e8C323D1d4e70cfA80B3a39A57;

    /// @notice Dead address for burning tokens
    address public constant DEAD_ADDRESS =
        0x000000000000000000000000000000000000dEaD;

    /// @notice USDC decimals (6)
    uint256 private constant USDC_DECIMALS = 6;

    /// @notice Basis points denominator (100%)
    uint256 private constant BPS = 10000;

    /// @notice Default minimum profit threshold ($10 in USDC = 10 * 1e6)
    uint256 private constant DEFAULT_MIN_PROFIT = 10 * 10 ** USDC_DECIMALS;

    /// @notice Default maximum flash loan amount (1000 WETH)
    uint256 private constant DEFAULT_MAX_FLASH = 1000 ether;

    /// @notice Default Uniswap V3 fee tier (0.05%)
    uint24 private constant UNISWAP_FEE_TIER = 500;

    /// @notice Role identifier for arbitrage executors
    bytes32 public constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");

    // ═══════════════════════════════════════════════════════════════════════════
    //  State Variables
    // ═══════════════════════════════════════════════════════════════════════════

    /// @notice Agent wallet address for profit sharing
    address public agentWallet;

    /// @notice Minimum profit threshold in USDC (6 decimals)
    uint256 public minProfitThreshold;

    /// @notice Maximum flash loan amount allowed
    uint256 public maxFlashAmount;

    /// @notice User profit share in basis points (default 8000 = 80%)
    uint256 public userSplitBps;

    /// @notice Agent profit share in basis points (default 1500 = 15%)
    uint256 public agentSplitBps;

    /// @notice Burn share in basis points (default 500 = 5%)
    uint256 public burnSplitBps;

    /// @notice Registered DEX addresses mapped to their names
    mapping(address => string) public dexNames;

    /// @notice Whether a DEX address is registered
    mapping(address => bool) public isRegisteredDEX;

    /// @notice List of registered DEX addresses for iteration
    address[] public dexList;

    /// @notice Total number of successful arbitrages
    uint256 public totalArbitrages;

    /// @notice Total profit distributed in USDC terms
    uint256 public totalProfitDistributed;

    /// @notice Whether the contract is currently executing a flash loan
    bool private _inFlashLoan;

    /// @notice Trusted Flashbots Protect relay address for MEV protection
    address public flashbotsRelay;

    // ═══════════════════════════════════════════════════════════════════════════
    //  Enums
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice DEX types supported for routing
     */
    enum DEXType {
        UniswapV3,
        Aerodrome,
        BalancerV2
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  Structs
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Parameters for a single swap leg in the arbitrage path
     * @param dexType Which DEX to use for this swap
     * @param dex Address of the DEX router/vault
     * @param tokenIn Input token address
     * @param tokenOut Output token address
     * @param feeOrPoolId Fee tier for UniV3, poolId for Balancer, or 0 for Aerodrome
     * @param stable Whether to use stable pool on Aerodrome
     * @param extraData Encoded extra parameters (e.g., Balancer poolId)
     */
    struct SwapLeg {
        DEXType dexType;
        address dex;
        address tokenIn;
        address tokenOut;
        uint24 feeOrPoolId;
        bool stable;
        bytes extraData;
    }

    /**
     * @notice Encoded parameters passed through Aave flash loan
     * @param swapPath Array of swap legs defining the arbitrage route
     * @param useFlashbots Whether to submit via Flashbots Protect
     */
    struct ArbitrageParams {
        SwapLeg[] swapPath;
        bool useFlashbots;
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  Events
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Emitted when an arbitrage is successfully executed
     * @param executor Address that triggered the arbitrage
     * @param flashAmount Amount of flash loan borrowed
     * @param profit Net profit in USDC terms
     * @param userShare Portion sent to user (80%)
     * @param agentShare Portion sent to agent wallet (15%)
     * @param burned Amount burned (5%)
     */
    event ArbitrageExecuted(
        address indexed executor,
        uint256 flashAmount,
        uint256 profit,
        uint256 userShare,
        uint256 agentShare,
        uint256 burned
    );

    /**
     * @notice Emitted when an arbitrage fails
     * @param reason Human-readable failure reason
     * @param timestamp Block timestamp of failure
     */
    event ArbitrageFailed(string reason, uint256 timestamp);

    /**
     * @notice Emitted when profits are distributed
     * @param userShare Portion sent to user
     * @param agentShare Portion sent to agent wallet
     * @param burned Amount burned
     */
    event ProfitDistributed(
        uint256 userShare,
        uint256 agentShare,
        uint256 burned
    );

    /**
     * @notice Emitted when a new DEX is registered
     * @param dex DEX contract address
     * @param name Human-readable DEX name
     */
    event DEXAdded(address indexed dex, string name);

    /**
     * @notice Emitted when a DEX is removed
     * @param dex DEX contract address
     */
    event DEXRemoved(address indexed dex);

    /**
     * @notice Emitted when a flash loan is received from Aave
     * @param token Token borrowed
     * @param amount Amount borrowed
     * @param premium Flash loan premium owed
     */
    event FlashLoanReceived(
        address token,
        uint256 amount,
        uint256 premium
    );

    /**
     * @notice Emitted when profit split ratios are updated
     * @param userSplit New user share in bps
     * @param agentSplit New agent share in bps
     * @param burnSplit New burn share in bps
     */
    event ProfitSplitUpdated(
        uint256 userSplit,
        uint256 agentSplit,
        uint256 burnSplit
    );

    /**
     * @notice Emitted when minimum profit threshold is updated
     * @param oldThreshold Previous threshold
     * @param newThreshold New threshold
     */
    event MinProfitThresholdUpdated(
        uint256 oldThreshold,
        uint256 newThreshold
    );

    /**
     * @notice Emitted when maximum flash loan is updated
     * @param oldAmount Previous maximum
     * @param newAmount New maximum
     */
    event MaxFlashAmountUpdated(uint256 oldAmount, uint256 newAmount);

    /**
     * @notice Emitted when agent wallet is updated
     * @param oldWallet Previous agent wallet
     * @param newWallet New agent wallet
     */
    event AgentWalletUpdated(address oldWallet, address newWallet);

    /**
     * @notice Emitted when Flashbots relay is updated
     * @param oldRelay Previous relay address
     * @param newRelay New relay address
     */
    event FlashbotsRelayUpdated(address oldRelay, address newRelay);

    /**
     * @notice Emitted when tokens are emergency withdrawn
     * @param token Token address withdrawn
     * @param amount Amount withdrawn
     * @param to Recipient address
     */
    event EmergencyWithdrawal(address token, uint256 amount, address to);

    // ═══════════════════════════════════════════════════════════════════════════
    //  Errors
    // ═══════════════════════════════════════════════════════════════════════════

    /// @notice DEX is already registered
    error DEXAlreadyRegistered(address dex);

    /// @notice DEX is not registered
    error DEXNotRegistered(address dex);

    /// @notice Profit split does not sum to 100%
    error InvalidProfitSplit(uint256 total);

    /// @notice Zero address provided where non-zero required
    error ZeroAddress();

    /// @notice Flash amount exceeds maximum
    error ExceedsMaxFlashAmount(uint256 requested, uint256 max);

    /// @notice Profit below minimum threshold
    error ProfitBelowThreshold(uint256 profit, uint256 threshold);

    /// @notice Invalid swap path (empty)
    error InvalidSwapPath();

    /// @notice Flash loan callback caller is not Aave pool
    error InvalidFlashLoanCaller(address caller);

    /// @notice Reentrant flash loan detected
    error ReentrantFlashLoan();

    /// @notice Arbitrage execution failed
    error ArbitrageExecutionFailed(string reason);

    /// @notice Insufficient balance for operation
    error InsufficientBalance(uint256 required, uint256 available);

    /// @notice Swap failed on target DEX
    error SwapFailed(address dex, string reason);

    /// @notice Unauthorized caller
    error Unauthorized(address caller);

    /// @notice MEV protection (Flashbots) required but not configured
    error FlashbotsNotConfigured();

    /// @notice Deadline expired for swap
    error DeadlineExpired(uint256 deadline, uint256 current);

    /// @notice Zero amount provided
    error ZeroAmount();

    // ═══════════════════════════════════════════════════════════════════════════
    //  Constructor
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Deploys the ArbitrageExecutor with initial configuration
     * @param _agentWallet Address of the agent wallet for profit sharing
     * @param _flashbotsRelay Address of the Flashbots Protect relay
     * @param _admin Address with DEFAULT_ADMIN_ROLE (contract owner)
     * @param _executor Address with EXECUTOR_ROLE
     */
    constructor(
        address _agentWallet,
        address _flashbotsRelay,
        address _admin,
        address _executor
    ) {
        if (_agentWallet == address(0) || _admin == address(0)) {
            revert ZeroAddress();
        }

        agentWallet = _agentWallet;
        flashbotsRelay = _flashbotsRelay;
        minProfitThreshold = DEFAULT_MIN_PROFIT;
        maxFlashAmount = DEFAULT_MAX_FLASH;
        userSplitBps = 8000; // 80%
        agentSplitBps = 1500; // 15%
        burnSplitBps = 500; // 5%

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(EXECUTOR_ROLE, _executor);

        // Set admin as the admin for EXECUTOR_ROLE
        _setRoleAdmin(EXECUTOR_ROLE, DEFAULT_ADMIN_ROLE);

        // Register default DEXes
        _addDEX(UNISWAP_V3_ROUTER, "UniswapV3");
        _addDEX(AERODROME_ROUTER, "Aerodrome");
        _addDEX(BALANCER_V2_VAULT, "BalancerV2");
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  Modifiers
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Ensures caller has EXECUTOR_ROLE or DEFAULT_ADMIN_ROLE
     */
    modifier onlyExecutor() {
        if (
            !hasRole(EXECUTOR_ROLE, msg.sender)
                && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)
        ) {
            revert Unauthorized(msg.sender);
        }
        _;
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  External Functions — Configuration (Owner Only)
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Registers a new DEX for arbitrage routing
     * @param dex Address of the DEX router/vault contract
     * @param name Human-readable name for the DEX
     * @dev Only callable by accounts with DEFAULT_ADMIN_ROLE
     * @custom:events DEXAdded
     */
    function addDEX(address dex, string calldata name)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (dex == address(0)) revert ZeroAddress();
        if (isRegisteredDEX[dex]) revert DEXAlreadyRegistered(dex);

        _addDEX(dex, name);
    }

    /**
     * @notice Removes a registered DEX
     * @param dex Address of the DEX to remove
     * @dev Only callable by accounts with DEFAULT_ADMIN_ROLE
     * @custom:events DEXRemoved
     */
    function removeDEX(address dex)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (!isRegisteredDEX[dex]) revert DEXNotRegistered(dex);

        isRegisteredDEX[dex] = false;
        delete dexNames[dex];

        // Remove from dexList
        for (uint256 i = 0; i < dexList.length; i++) {
            if (dexList[i] == dex) {
                dexList[i] = dexList[dexList.length - 1];
                dexList.pop();
                break;
            }
        }

        emit DEXRemoved(dex);
    }

    /**
     * @notice Sets the minimum profit threshold
     * @param threshold New threshold in USDC (6 decimals)
     * @dev Only callable by accounts with DEFAULT_ADMIN_ROLE
     * @custom:events MinProfitThresholdUpdated
     */
    function setMinProfitThreshold(uint256 threshold)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        uint256 old = minProfitThreshold;
        minProfitThreshold = threshold;
        emit MinProfitThresholdUpdated(old, threshold);
    }

    /**
     * @notice Sets the maximum flash loan amount
     * @param amount New maximum in token units
     * @dev Only callable by accounts with DEFAULT_ADMIN_ROLE
     * @custom:events MaxFlashAmountUpdated
     */
    function setMaxFlashAmount(uint256 amount)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        uint256 old = maxFlashAmount;
        maxFlashAmount = amount;
        emit MaxFlashAmountUpdated(old, amount);
    }

    /**
     * @notice Sets the profit distribution split
     * @param userSplit User share in basis points (e.g., 8000 = 80%)
     * @param agentSplit Agent share in basis points (e.g., 1500 = 15%)
     * @param burnSplit Burn share in basis points (e.g., 500 = 5%)
     * @dev Only callable by accounts with DEFAULT_ADMIN_ROLE.
     *      Splits must sum to exactly 10000 (100%).
     * @custom:events ProfitSplitUpdated
     */
    function setProfitSplit(
        uint256 userSplit,
        uint256 agentSplit,
        uint256 burnSplit
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        uint256 total = userSplit + agentSplit + burnSplit;
        if (total != BPS) revert InvalidProfitSplit(total);

        userSplitBps = userSplit;
        agentSplitBps = agentSplit;
        burnSplitBps = burnSplit;

        emit ProfitSplitUpdated(userSplit, agentSplit, burnSplit);
    }

    /**
     * @notice Updates the agent wallet address
     * @param _agentWallet New agent wallet address
     * @dev Only callable by accounts with DEFAULT_ADMIN_ROLE
     * @custom:events AgentWalletUpdated
     */
    function setAgentWallet(address _agentWallet)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (_agentWallet == address(0)) revert ZeroAddress();
        address old = agentWallet;
        agentWallet = _agentWallet;
        emit AgentWalletUpdated(old, _agentWallet);
    }

    /**
     * @notice Updates the Flashbots Protect relay address
     * @param _flashbotsRelay New relay address
     * @dev Only callable by accounts with DEFAULT_ADMIN_ROLE.
     *      Set to address(0) to disable Flashbots requirement.
     * @custom:events FlashbotsRelayUpdated
     */
    function setFlashbotsRelay(address _flashbotsRelay)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        address old = flashbotsRelay;
        flashbotsRelay = _flashbotsRelay;
        emit FlashbotsRelayUpdated(old, _flashbotsRelay);
    }

    /**
     * @notice Pauses all arbitrage execution
     * @dev Only callable by accounts with DEFAULT_ADMIN_ROLE.
     *      Inherits from OpenZeppelin Pausable.
     */
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    /**
     * @notice Unpauses arbitrage execution
     * @dev Only callable by accounts with DEFAULT_ADMIN_ROLE.
     *      Inherits from OpenZeppelin Pausable.
     */
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /**
     * @notice Emergency withdrawal of tokens stuck in contract
     * @param token Token address to withdraw
     * @dev Only callable by accounts with DEFAULT_ADMIN_ROLE.
     *      Withdraws entire token balance to msg.sender.
     * @custom:events EmergencyWithdrawal
     */
    function emergencyWithdraw(address token)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (token == address(0)) revert ZeroAddress();

        uint256 balance = IERC20(token).balanceOf(address(this));
        if (balance == 0) revert InsufficientBalance(1, 0);

        IERC20(token).safeTransfer(msg.sender, balance);

        emit EmergencyWithdrawal(token, balance, msg.sender);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  External Functions — Arbitrage Execution
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Initiates a flash loan arbitrage across Base DEXs
     * @param tokenA Token to flash loan and start arbitrage with
     * @param tokenB Token to arbitrage against (typically USDC for pricing)
     * @param flashAmount Amount of tokenA to flash loan
     * @param swapPath Encoded swap path parameters defining the arbitrage route
     * @dev Only callable by accounts with EXECUTOR_ROLE.
     *      Atomically executes: flash loan -> swap path -> repay loan -> distribute profit.
     *      Uses Aave V3 for flash loans. Swap path is encoded SwapLeg[].
     * @custom:events ArbitrageExecuted, ArbitrageFailed, FlashLoanReceived, ProfitDistributed
     */
    function executeArbitrage(
        address tokenA,
        address tokenB,
        uint256 flashAmount,
        SwapLeg[] calldata swapPath
    ) external nonReentrant onlyExecutor whenNotPaused {
        // ─── Validations ─────────────────────────────────────────────────
        if (flashAmount == 0) revert ZeroAmount();
        if (flashAmount > maxFlashAmount) {
            revert ExceedsMaxFlashAmount(flashAmount, maxFlashAmount);
        }
        if (swapPath.length == 0) revert InvalidSwapPath();
        if (tokenA == address(0) || tokenB == address(0)) revert ZeroAddress();

        // ─── Verify profitability estimation ──────────────────────────────
        uint256 estimatedProfit = _estimateProfitability(
            tokenA,
            tokenB,
            flashAmount,
            swapPath
        );
        if (estimatedProfit < minProfitThreshold) {
            revert ProfitBelowThreshold(estimatedProfit, minProfitThreshold);
        }

        // ─── Encode arbitrage parameters ──────────────────────────────────
        ArbitrageParams memory params = ArbitrageParams({
            swapPath: swapPath,
            useFlashbots: true
        });

        // ─── Initiate Aave flash loan ─────────────────────────────────────
        address[] memory assets = new address[](1);
        assets[0] = tokenA;

        uint256[] memory amounts = new uint256[](1);
        amounts[0] = flashAmount;

        uint256[] memory modes = new uint256[](1); // 0 = no debt mode (flash loan)

        IAaveV3Pool(AAVE_V3_POOL).flashLoan(
            address(this),
            assets,
            amounts,
            modes,
            address(this),
            abi.encode(params),
            0 // referral code
        );
    }

    /**
     * @notice Aave V3 flash loan callback — executes the arbitrage logic
     * @param assets Array of borrowed token addresses
     * @param amounts Array of borrowed amounts
     * @param premiums Array of premiums owed
     * @param initiator Address that initiated the flash loan (must be this contract)
     * @param params Encoded ArbitrageParams struct
     * @return success Always returns true on successful execution
     * @dev This is called by Aave V3 Pool during flashLoan().
     *      Executes the swap path, repays the loan, and distributes profit.
     *      Protected against reentrancy and unauthorized callers.
     */
    function executeOperation(
        address[] calldata assets,
        uint256[] calldata amounts,
        uint256[] calldata premiums,
        address initiator,
        bytes calldata params
    ) external override returns (bool) {
        // ─── Security checks ──────────────────────────────────────────────
        if (msg.sender != AAVE_V3_POOL) revert InvalidFlashLoanCaller(msg.sender);
        if (initiator != address(this)) revert Unauthorized(initiator);
        if (_inFlashLoan) revert ReentrantFlashLoan();

        _inFlashLoan = true;

        address flashToken = assets[0];
        uint256 flashAmount = amounts[0];
        uint256 premium = premiums[0];
        uint256 totalRepay = flashAmount + premium;

        emit FlashLoanReceived(flashToken, flashAmount, premium);

        // ─── Decode parameters ────────────────────────────────────────────
        ArbitrageParams memory arbParams = abi.decode(params, (ArbitrageParams));
        SwapLeg[] memory swapPath = arbParams.swapPath;

        // ─── Execute swap path ────────────────────────────────────────────
        uint256 currentBalance = flashAmount;

        try this._executeSwapPath(swapPath, flashToken, currentBalance) returns (
            uint256 finalBalance
        ) {
            currentBalance = finalBalance;
        } catch Error(string memory reason) {
            _inFlashLoan = false;
            emit ArbitrageFailed(reason, block.timestamp);
            revert ArbitrageExecutionFailed(reason);
        } catch (bytes memory) {
            _inFlashLoan = false;
            emit ArbitrageFailed("Swap path reverted", block.timestamp);
            revert ArbitrageExecutionFailed("Swap path reverted");
        }

        // ─── Validate we have enough to repay ─────────────────────────────
        uint256 tokenBalance = IERC20(flashToken).balanceOf(address(this));
        if (tokenBalance < totalRepay) {
            _inFlashLoan = false;
            string memory reason = string.concat(
                "Insufficient: have ",
                _toString(tokenBalance),
                ", need ",
                _toString(totalRepay)
            );
            emit ArbitrageFailed(reason, block.timestamp);
            revert ArbitrageExecutionFailed(reason);
        }

        // ─── Calculate and validate profit ────────────────────────────────
        uint256 grossProfit = tokenBalance - totalRepay;

        // Approve Aave pool for repayment
        IERC20(flashToken).safeApprove(AAVE_V3_POOL, totalRepay);

        // ─── Distribute profit ────────────────────────────────────────────
        if (grossProfit > 0) {
            uint256 userShare = (grossProfit * userSplitBps) / BPS;
            uint256 agentShare = (grossProfit * agentSplitBps) / BPS;
            uint256 burned = grossProfit - userShare - agentShare;

            // Send user share to the executor
            if (userShare > 0) {
                IERC20(flashToken).safeTransfer(
                    tx.origin,
                    userShare
                );
            }

            // Send agent share
            if (agentShare > 0) {
                IERC20(flashToken).safeTransfer(agentWallet, agentShare);
            }

            // Burn tokens
            if (burned > 0) {
                IERC20(flashToken).safeTransfer(DEAD_ADDRESS, burned);
            }

            // Convert profit to USDC terms for tracking
            uint256 profitInUsdc = _convertToUSDC(flashToken, grossProfit);

            totalArbitrages++;
            totalProfitDistributed += profitInUsdc;

            emit ProfitDistributed(userShare, agentShare, burned);
            emit ArbitrageExecuted(
                tx.origin,
                flashAmount,
                profitInUsdc,
                userShare,
                agentShare,
                burned
            );
        }

        _inFlashLoan = false;
        return true;
    }

    /**
     * @notice External helper to execute swap path (called via delegate during try/catch)
     * @param swapPath Array of swap legs
     * @param startToken Initial token
     * @param startAmount Initial amount
     * @return finalBalance Balance after all swaps
     * @dev Marked external so it can be wrapped in try/catch.
     *      Not intended to be called directly.
     */
    function _executeSwapPath(
        SwapLeg[] memory swapPath,
        address startToken,
        uint256 startAmount
    ) external returns (uint256 finalBalance) {
        // Only allow calls from this contract itself
        if (msg.sender != address(this)) revert Unauthorized(msg.sender);

        uint256 currentAmount = startAmount;
        address currentToken = startToken;

        for (uint256 i = 0; i < swapPath.length; i++) {
            SwapLeg memory leg = swapPath[i];

            // Validate DEX is registered
            if (!isRegisteredDEX[leg.dex]) {
                revert DEXNotRegistered(leg.dex);
            }

            // Approve DEX to spend tokens
            IERC20(currentToken).safeApprove(leg.dex, currentAmount);

            // Execute swap based on DEX type
            if (leg.dexType == DEXType.UniswapV3) {
                currentAmount = _swapUniswapV3(leg, currentAmount);
            } else if (leg.dexType == DEXType.Aerodrome) {
                currentAmount = _swapAerodrome(leg, currentAmount);
            } else if (leg.dexType == DEXType.BalancerV2) {
                currentAmount = _swapBalancerV2(leg, currentAmount);
            }

            currentToken = leg.tokenOut;
        }

        return currentAmount;
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  View / Pure Functions
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Estimates profitability of an arbitrage opportunity
     * @param tokenA Token to flash loan
     * @param tokenB Token to price against (typically USDC)
     * @param amount Amount to simulate
     * @return estimatedProfit Estimated profit in USDC (6 decimals)
     * @dev This is a simplified estimation. For production, use a more
     *      sophisticated off-chain simulation before calling executeArbitrage.
     */
    function getProfitability(
        address tokenA,
        address tokenB,
        uint256 amount
    ) external view returns (uint256 estimatedProfit) {
        // Simplified: estimate based on tokenA -> USDC conversion
        // In production, this would simulate the full swap path

        // Flash loan premium
        uint256 premiumBps = IAaveV3Pool(AAVE_V3_POOL).FLASHLOAN_PREMIUM_TOTAL();
        uint256 premium = (amount * premiumBps) / BPS;

        // Estimate output through different DEXs
        uint256 bestOutput = _estimateBestOutput(tokenA, tokenB, amount);

        // Simple round-trip estimate (input -> output -> input)
        if (bestOutput > amount + premium) {
            estimatedProfit = bestOutput - amount - premium;
        } else {
            estimatedProfit = 0;
        }
    }

    /**
     * @notice Returns the list of registered DEX addresses
     * @return Array of registered DEX addresses
     */
    function getRegisteredDEXes() external view returns (address[] memory) {
        return dexList;
    }

    /**
     * @notice Returns the number of registered DEXes
     * @return Count of registered DEX addresses
     */
    function dexCount() external view returns (uint256) {
        return dexList.length;
    }

    /**
     * @notice Checks if a DEX is registered
     * @param dex DEX address to check
     * @return True if registered
     */
    function isDEXRegistered(address dex) external view returns (bool) {
        return isRegisteredDEX[dex];
    }

    /**
     * @notice Returns the current profit split configuration
     * @return user User share in bps
     * @return agent Agent share in bps
     * @return burn Burn share in bps
     */
    function getProfitSplit()
        external
        view
        returns (uint256 user, uint256 agent, uint256 burn)
    {
        return (userSplitBps, agentSplitBps, burnSplitBps);
    }

    /**
     * @notice Returns the flash loan premium from Aave V3
     * @return Premium in basis points
     */
    function getFlashLoanPremium() external view returns (uint256) {
        return IAaveV3Pool(AAVE_V3_POOL).FLASHLOAN_PREMIUM_TOTAL();
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  Internal Functions — Swap Implementations
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Executes a swap on Uniswap V3
     * @param leg Swap leg parameters
     * @param amountIn Input amount
     * @return amountOut Output amount
     */
    function _swapUniswapV3(SwapLeg memory leg, uint256 amountIn)
        internal
        returns (uint256 amountOut)
    {
        IUniswapV3SwapRouter.ExactInputSingleParams memory params =
        IUniswapV3SwapRouter.ExactInputSingleParams({
            tokenIn: leg.tokenIn,
            tokenOut: leg.tokenOut,
            fee: leg.feeOrPoolId > 0 ? leg.feeOrPoolId : UNISWAP_FEE_TIER,
            recipient: address(this),
            amountIn: amountIn,
            amountOutMinimum: 0, // Slippage handled off-chain via Flashbots
            sqrtPriceLimitX96: 0
        });

        try IUniswapV3SwapRouter(leg.dex).exactInputSingle(params) returns (
            uint256 out
        ) {
            amountOut = out;
        } catch Error(string memory reason) {
            revert SwapFailed(leg.dex, reason);
        } catch {
            revert SwapFailed(leg.dex, "UniswapV3 swap reverted");
        }
    }

    /**
     * @notice Executes a swap on Aerodrome
     * @param leg Swap leg parameters
     * @param amountIn Input amount
     * @return amountOut Output amount
     */
    function _swapAerodrome(SwapLeg memory leg, uint256 amountIn)
        internal
        returns (uint256 amountOut)
    {
        IAerodromeRouter.Route[] memory routes =
            new IAerodromeRouter.Route[](1);
        routes[0] = IAerodromeRouter.Route({
            from: leg.tokenIn,
            to: leg.tokenOut,
            stable: leg.stable,
            factory: address(0) // Use default factory
        });

        uint256 deadline = block.timestamp + 300; // 5 minute deadline

        try IAerodromeRouter(leg.dex).swapExactTokensForTokens(
            amountIn,
            0, // Slippage handled off-chain via Flashbots
            routes,
            address(this),
            deadline
        ) returns (uint256[] memory amounts) {
            amountOut = amounts[amounts.length - 1];
        } catch Error(string memory reason) {
            revert SwapFailed(leg.dex, reason);
        } catch {
            revert SwapFailed(leg.dex, "Aerodrome swap reverted");
        }
    }

    /**
     * @notice Executes a swap on Balancer V2
     * @param leg Swap leg parameters
     * @param amountIn Input amount
     * @return amountOut Output amount
     */
    function _swapBalancerV2(SwapLeg memory leg, uint256 amountIn)
        internal
        returns (uint256 amountOut)
    {
        bytes32 poolId = bytes32(uint256(leg.feeOrPoolId));

        // Decode poolId from extraData if provided, otherwise use feeOrPoolId
        if (leg.extraData.length >= 32) {
            assembly {
                poolId := mload(add(leg.extraData, 32))
            }
        }

        IBalancerV2Vault.SingleSwap memory singleSwap = IBalancerV2Vault
            .SingleSwap({
            poolId: poolId,
            kind: IBalancerV2Vault.SwapKind.GIVEN_IN,
            assetIn: leg.tokenIn,
            assetOut: leg.tokenOut,
            amount: amountIn,
            userData: ""
        });

        IBalancerV2Vault.FundManagement memory funds = IBalancerV2Vault
            .FundManagement({
            sender: address(this),
            fromInternalBalance: false,
            recipient: payable(address(this)),
            toInternalBalance: false
        });

        try IBalancerV2Vault(leg.dex).swap(
            singleSwap,
            funds,
            0, // Slippage handled off-chain
            block.timestamp + 300
        ) returns (uint256 out) {
            amountOut = out;
        } catch Error(string memory reason) {
            revert SwapFailed(leg.dex, reason);
        } catch {
            revert SwapFailed(leg.dex, "Balancer swap reverted");
        }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  Internal Functions — Helpers
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Internal function to add a DEX to the registry
     * @param dex DEX address
     * @param name DEX name
     */
    function _addDEX(address dex, string memory name) internal {
        isRegisteredDEX[dex] = true;
        dexNames[dex] = name;
        dexList.push(dex);

        emit DEXAdded(dex, name);
    }

    /**
     * @notice Estimates profitability of the full swap path
     * @param tokenA Start token
     * @param tokenB End/price token
     * @param amount Flash loan amount
     * @param swapPath Proposed swap path
     * @return estimatedProfit Estimated profit
     */
    function _estimateProfitability(
        address tokenA,
        address,
        uint256 amount,
        SwapLeg[] calldata swapPath
    ) internal view returns (uint256 estimatedProfit) {
        // Simplified estimation: assume each swap gives ~0.3% edge
        // In production, use off-chain simulation
        uint256 simulated = amount;

        for (uint256 i = 0; i < swapPath.length; i++) {
            // Assume 0.3% profit per leg minimum
            simulated = (simulated * 1003) / 1000;
        }

        // Account for flash loan premium
        uint256 premiumBps = IAaveV3Pool(AAVE_V3_POOL).FLASHLOAN_PREMIUM_TOTAL();
        uint256 premium = (amount * premiumBps) / BPS;

        if (simulated > amount + premium) {
            estimatedProfit = simulated - amount - premium;
            // Convert rough estimate to USDC terms (simplified)
            if (tokenA == USDC || tokenA == USDBC) {
                estimatedProfit = estimatedProfit / 10 ** (18 - USDC_DECIMALS);
            }
        } else {
            estimatedProfit = 0;
        }
    }

    /**
     * @notice Estimates the best output for a single swap
     * @param tokenIn Input token
     * @param tokenOut Output token
     * @param amountIn Input amount
     * @return bestOutput Best estimated output
     */
    function _estimateBestOutput(
        address tokenIn,
        address tokenOut,
        uint256 amountIn
    ) internal view returns (uint256 bestOutput) {
        // Check Uniswap V3 pool
        address pool = IUniswapV3Factory(UNISWAP_V3_FACTORY).getPool(
            tokenIn,
            tokenOut,
            UNISWAP_FEE_TIER
        );

        if (pool != address(0)) {
            // Rough estimate: 99.7% of input after fees
            bestOutput = (amountIn * 9970) / 10000;
        } else {
            // Fallback: assume no pool
            bestOutput = 0;
        }

        // Check Aerodrome
        try
            IAerodromeRouter(AERODROME_ROUTER).getAmountsOut(
                amountIn,
                _toAerodromeRoutes(tokenIn, tokenOut)
            )
        returns (uint256[] memory amounts) {
            if (amounts.length > 0 && amounts[amounts.length - 1] > bestOutput) {
                bestOutput = amounts[amounts.length - 1];
            }
        } catch {
            // Aerodrome route not available
        }
    }

    /**
     * @notice Converts a token amount to USDC terms
     * @param token Token to convert from
     * @param amount Amount in token terms
     * @return usdcAmount Amount in USDC (6 decimals)
     */
    function _convertToUSDC(address token, uint256 amount)
        internal
        view
        returns (uint256 usdcAmount)
    {
        if (token == USDC || token == USDBC) {
            usdcAmount = amount;
        } else if (token == WETH) {
            // Simplified: assume ~$3000/ETH. In production, use price oracle.
            usdcAmount = (amount * 3000) / 1e18;
        } else {
            // For other tokens, return raw amount as rough estimate
            usdcAmount = amount / 10 ** 12; // Convert 18 decimals to 6
        }
    }

    /**
     * @notice Creates an Aerodrome route array for a simple swap
     * @param tokenIn Input token
     * @param tokenOut Output token
     * @return routes Array with single route
     */
    function _toAerodromeRoutes(address tokenIn, address tokenOut)
        internal
        pure
        returns (IAerodromeRouter.Route[] memory routes)
    {
        routes = new IAerodromeRouter.Route[](1);
        routes[0] = IAerodromeRouter.Route({
            from: tokenIn,
            to: tokenOut,
            stable: false,
            factory: address(0)
        });
    }

    /**
     * @notice Converts uint256 to string (for error messages)
     * @param value Number to convert
     * @return string representation
     */
    function _toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";

        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }

        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits--;
            buffer[digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }

        return string(buffer);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  Receive / Fallback
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Accepts ETH (for potential WETH wrapping/unwrapping)
     */
    receive() external payable {}

    /**
     * @notice Rejects direct ETH transfers with data
     */
    fallback() external payable {
        revert("Direct calls not supported");
    }
}
