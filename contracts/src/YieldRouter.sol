// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// ═══════════════════════════════════════════════════════════════════════════
//  YieldRouter.sol — SentinelOS Yield Optimization Engine
//  Base Blockchain (Chain ID: 8453)
// ═══════════════════════════════════════════════════════════════════════════
//
//  Monitors yield opportunities across Base DeFi protocols and automatically
//  rebalances user funds for optimal returns. Callable exclusively by the
//  EXECUTOR role from AgentVault.
//
//  Supported Protocols: Aave V3, Morpho Blue, Uniswap V3 (LP), Aerodrome
// ═══════════════════════════════════════════════════════════════════════════

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

// ═══════════════════════════════════════════════════════════════════════════
//  Interfaces — Minimal for gas efficiency
// ═══════════════════════════════════════════════════════════════════════════

/// @notice Minimal Aave V3 Pool interface for supply/withdraw operations
interface IAaveV3Pool {
    function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode) external;
    function withdraw(address asset, uint256 amount, address to) external returns (uint256);
    function getReserveData(address asset) external view returns (ReserveData memory);

    struct ReserveData {
        ReserveConfigurationMap configuration;
        uint128 liquidityIndex;
        uint128 currentLiquidityRate;
        uint128 variableBorrowIndex;
        uint128 currentVariableBorrowRate;
        uint128 currentStableBorrowRate;
        uint40 lastUpdateTimestamp;
        uint16 id;
        address aTokenAddress;
        address stableDebtTokenAddress;
        address variableDebtTokenAddress;
        address interestRateStrategyAddress;
        uint128 accruedToTreasury;
        uint128 unbacked;
        uint128 isolationModeTotalDebt;
    }

    struct ReserveConfigurationMap {
        uint256 data;
    }
}

/// @notice Minimal aToken interface for balance checking
interface IAToken {
    function balanceOf(address account) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// @notice Minimal Morpho Blue interface for supply/withdraw
interface IMorphoBlue {
    struct MarketParams {
        address loanToken;
        address collateralToken;
        address oracle;
        address irm;
        uint256 lltv;
    }

    function supply(MarketParams memory marketParams, uint256 assets, uint256 shares, address onBehalfOf, bytes memory data) external returns (uint256 assetsSupplied, uint256 sharesSupplied);
    function withdraw(MarketParams memory marketParams, uint256 assets, uint256 shares, address onBehalfOf, address receiver) external returns (uint256 assetsWithdrawn, uint256 sharesWithdrawn);
    function position(bytes32 id, address account) external view returns (Position memory);

    struct Position {
        uint256 supplyShares;
        uint128 borrowShares;
        uint128 collateral;
    }

    function id(MarketParams memory marketParams) external pure returns (bytes32);
}

/// @notice Minimal Aerodrome Router interface for adding liquidity
interface IAerodromeRouter {
    struct Route {
        address from;
        address to;
        bool stable;
        address factory;
    }

    function addLiquidity(address tokenA, address tokenB, bool stable, uint256 amountADesired, uint256 amountBDesired, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline) external returns (uint256 amountA, uint256 amountB, uint256 liquidity);
    function removeLiquidity(address tokenA, address tokenB, bool stable, uint256 liquidity, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline) external returns (uint256 amountA, uint256 amountB);
    function quoteAddLiquidity(address tokenA, address tokenB, bool stable, address factory, uint256 amountADesired, uint256 amountBDesired) external view returns (uint256 amountA, uint256 amountB, uint256 liquidity);
}

/// @notice Minimal Uniswap V3 NFPositionManager interface
interface INonfungiblePositionManager {
    struct MintParams {
        address token0;
        address token1;
        uint24 fee;
        int24 tickLower;
        int24 tickUpper;
        uint256 amount0Desired;
        uint256 amount1Desired;
        uint256 amount0Min;
        uint256 amount1Min;
        address recipient;
        uint256 deadline;
    }

    function mint(MintParams calldata params) external payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1);
    function positions(uint256 tokenId) external view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1);
    function decreaseLiquidity(uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) external payable returns (uint256 amount0, uint256 amount1);
    function collect(uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) external payable returns (uint128 amount0, uint128 amount1);
    function burn(uint256 tokenId) external payable;
    function approve(address to, uint256 tokenId) external;
}

/// @notice Minimal Uniswap V3 Factory interface
interface IUniswapV3Factory {
    function getPool(address token0, address token1, uint24 fee) external view returns (address pool);
}

/// @notice Minimal IAgentVault interface for vault interactions
interface IAgentVault {
    function execute(address target, bytes calldata data) external returns (bytes memory);
    function getBalance(address token) external view returns (uint256);
    function getPosition(address protocol, address token) external view returns (uint256);
}

// ═══════════════════════════════════════════════════════════════════════════
//  YieldRouter — Main Contract
// ═══════════════════════════════════════════════════════════════════════════

/// @title YieldRouter
/// @author SentinelOS Protocol Team
/// @notice Yield optimization engine that monitors and rebalances across Base DeFi protocols
/// @dev All rebalance operations are executed via vault callbacks for security.
///      Only addresses with EXECUTOR role can trigger rebalances.
contract YieldRouter is AccessControl, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;
    using Address for address;

    // ═══════════════════════════════════════════════════════════════════════
    //  Roles
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Role identifier for the executor (AgentVault automation)
    bytes32 public constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");

    // ═══════════════════════════════════════════════════════════════════════
    //  Structs
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Protocol information tracked by the router
    struct ProtocolInfo {
        address protocolAddress;
        string name;
        uint256 currentApy;     // In basis points (e.g., 500 = 5.00%)
        uint256 lastUpdated;
        bool active;
        ProtocolType pType;
    }

    /// @notice Protocol type enum for handling logic
    enum ProtocolType {
        AaveV3,
        MorphoBlue,
        UniswapV3,
        Aerodrome
    }

    /// @notice Parameters for a single rebalance operation
    struct RebalanceParams {
        address vault;
        address token;
        string targetProtocol;
        uint256 minApyImprovement; // Minimum APY delta required (bps)
    }

    /// @notice Vault position tracking
    struct VaultPosition {
        string protocolName;
        uint256 amount;
        uint256 depositedAt;
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Constants — Base Mainnet Addresses
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Aave V3 Pool address on Base mainnet
    address public constant AAVE_V3_POOL = 0xA238Dd80C259a9e8C323D1d4e70cfA80B3a39A57;

    /// @notice Morpho Blue address on Base mainnet
    address public constant MORPHO_BLUE = 0xBBBBBbbBBbhbBHbHHHBBbbhBHHbBbhBBHbB;

    /// @notice Aerodrome Router address on Base mainnet
    address public constant AERODROME_ROUTER = 0xcF77a3Ba9aDBCA6bE756074B5E8A5C91eAc8566D;

    /// @notice Uniswap V3 Factory address on Base mainnet
    address public constant UNISWAP_V3_FACTORY = 0x33128a8fC17869897dcE68Ed026d694621f6FDfD;

    /// @notice Uniswap V3 SwapRouter address on Base mainnet
    address public constant UNISWAP_V3_SWAP_ROUTER = 0x2626664c2603336E57B271c5C0b26F421741e481;

    /// @notice WETH address on Base mainnet
    address public constant WETH = 0x4200000000000000000000000000000000000006;

    /// @notice USDC address on Base mainnet
    address public constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    // ═══════════════════════════════════════════════════════════════════════
    //  State Variables
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Minimum APY improvement required to trigger rebalance (in basis points)
    uint256 public rebalanceThreshold = 50; // 0.5% default

    /// @notice Maximum slippage tolerance for operations (in basis points)
    uint256 public slippageTolerance = 100; // 1% default

    /// @notice Transaction deadline offset (5 minutes)
    uint256 public constant DEADLINE_OFFSET = 5 minutes;

    /// @notice Number of basis points in 100%
    uint256 public constant BPS = 10_000;

    /// @notice Protocol info by protocol address
    mapping(address => ProtocolInfo) public protocols;

    /// @notice Protocol address by name (for lookup)
    mapping(string => address) public protocolByName;

    /// @notice List of tracked protocol addresses for iteration
    address[] public protocolList;

    /// @notice Vault positions: vault => token => position info
    mapping(address => mapping(address => VaultPosition)) public vaultPositions;

    /// @notice Trusted vaults that can interact with this router
    mapping(address => bool) public trustedVaults;

    // ═══════════════════════════════════════════════════════════════════════
    //  Events
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Emitted when a rebalance is successfully executed
    /// @param protocolBefore Protocol name funds were moved from
    /// @param protocolAfter Protocol name funds were moved to
    /// @param amount Amount of tokens rebalanced
    /// @param apyBefore APY of source protocol (in bps)
    /// @param apyAfter APY of destination protocol (in bps)
    event RebalanceExecuted(
        string indexed protocolBefore,
        string indexed protocolAfter,
        uint256 amount,
        uint256 apyBefore,
        uint256 apyAfter
    );

    /// @notice Emitted when a rebalance operation fails
    /// @param reason Human-readable failure reason
    /// @param timestamp Block timestamp of failure
    event RebalanceFailed(string reason, uint256 timestamp);

    /// @notice Emitted when emergency exit is executed
    /// @param totalAmount Total amount moved to Aave V3
    /// @param timestamp Block timestamp of exit
    event EmergencyExited(uint256 totalAmount, uint256 timestamp);

    /// @notice Emitted when a new protocol is added for monitoring
    /// @param protocol Address of the protocol contract
    /// @param name Human-readable protocol name
    event ProtocolAdded(address indexed protocol, string name);

    /// @notice Emitted when a protocol is removed from monitoring
    /// @param protocol Address of the protocol contract
    event ProtocolRemoved(address indexed protocol);

    /// @notice Emitted when APY for a protocol is updated
    /// @param protocol Address of the protocol
    /// @param newApy Updated APY in basis points
    /// @param timestamp Block timestamp of update
    event ApyUpdated(address indexed protocol, uint256 newApy, uint256 timestamp);

    /// @notice Emitted when rebalance threshold is updated
    /// @param newThreshold New threshold in basis points
    event RebalanceThresholdUpdated(uint256 newThreshold);

    /// @notice Emitted when slippage tolerance is updated
    /// @param newTolerance New tolerance in basis points
    event SlippageToleranceUpdated(uint256 newTolerance);

    /// @notice Emitted when a vault's trust status changes
    /// @param vault Vault address
    /// @param trusted True if trusted, false otherwise
    event VaultTrustUpdated(address indexed vault, bool trusted);

    // ═══════════════════════════════════════════════════════════════════════
    //  Errors
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Thrown when caller lacks required role
    error Unauthorized(address caller, bytes32 requiredRole);

    /// @notice Thrown when protocol is not registered
    error ProtocolNotFound(address protocol);

    /// @notice Thrown when protocol name is not found
    error ProtocolNameNotFound(string name);

    /// @notice Thrown when APY improvement is below threshold
    error InsufficientApyImprovement(uint256 current, uint256 target, uint256 required);

    /// @notice Thrown when slippage exceeds tolerance
    error SlippageExceeded(uint256 expected, uint256 actual, uint256 tolerance);

    /// @notice Thrown when deadline has passed
    error DeadlineExpired(uint256 deadline, uint256 current);

    /// @notice Thrown when vault is not trusted
    error UntrustedVault(address vault);

    /// @notice Thrown when protocol is already registered
    error ProtocolAlreadyRegistered(address protocol);

    /// @notice Thrown when protocol is inactive
    error ProtocolInactive(address protocol);

    /// @notice Thrown when zero address is provided
    error ZeroAddress();

    /// @notice Thrown when empty string is provided
    error EmptyString();

    /// @notice Thrown when invalid basis points value is provided
    error InvalidBasisPoints(uint256 value);

    /// @notice Thrown when batch operation has mismatched array lengths
    error ArrayLengthMismatch(uint256 expected, uint256 actual);

    /// @notice Thrown when no protocol has sufficient liquidity
    error NoLiquidityAvailable(address token);

    /// @notice Thrown when operation on same protocol is attempted
    error SameProtocolRebalance(string protocol);

    // ═══════════════════════════════════════════════════════════════════════
    //  Modifiers
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Ensures the vault is trusted before execution
    modifier onlyTrustedVault(address vault) {
        if (!trustedVaults[vault]) revert UntrustedVault(vault);
        _;
    }

    /// @notice Ensures the protocol is active
    modifier onlyActiveProtocol(address protocol) {
        if (!protocols[protocol].active) revert ProtocolInactive(protocol);
        _;
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Constructor
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Deploys YieldRouter and sets up roles
    /// @param admin Address to receive DEFAULT_ADMIN_ROLE
    /// @param executor Address to receive EXECUTOR_ROLE
    constructor(address admin, address executor) {
        if (admin == address(0) || executor == address(0)) revert ZeroAddress();

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(EXECUTOR_ROLE, executor);

        // Pre-register the emergency fallback protocol (Aave V3)
        protocols[AAVE_V3_POOL] = ProtocolInfo({
            protocolAddress: AAVE_V3_POOL,
            name: "AaveV3",
            currentApy: 0,
            lastUpdated: block.timestamp,
            active: true,
            pType: ProtocolType.AaveV3
        });
        protocolByName["AaveV3"] = AAVE_V3_POOL;
        protocolList.push(AAVE_V3_POOL);

        emit ProtocolAdded(AAVE_V3_POOL, "AaveV3");
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Protocol Management — OWNER only
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Add a new DeFi protocol for yield monitoring
    /// @param protocol Address of the protocol's main contract
    /// @param name Human-readable protocol name (must be unique)
    /// @param apy Initial APY in basis points (e.g., 500 = 5.00%)
    /// @param pType Protocol type enum for routing logic
    function addProtocol(
        address protocol,
        string calldata name,
        uint256 apy,
        ProtocolType pType
    ) external onlyRole(DEFAULT_ADMIN_ROLE) whenNotPaused {
        if (protocol == address(0)) revert ZeroAddress();
        if (bytes(name).length == 0) revert EmptyString();
        if (protocols[protocol].protocolAddress != address(0)) {
            revert ProtocolAlreadyRegistered(protocol);
        }
        if (protocolByName[name] != address(0)) revert ProtocolAlreadyRegistered(protocolByName[name]);

        protocols[protocol] = ProtocolInfo({
            protocolAddress: protocol,
            name: name,
            currentApy: apy,
            lastUpdated: block.timestamp,
            active: true,
            pType: pType
        });
        protocolByName[name] = protocol;
        protocolList.push(protocol);

        emit ProtocolAdded(protocol, name);
        emit ApyUpdated(protocol, apy, block.timestamp);
    }

    /// @notice Remove a protocol from monitoring
    /// @param protocol Address of the protocol to remove
    function removeProtocol(address protocol) external onlyRole(DEFAULT_ADMIN_ROLE) whenNotPaused {
        if (protocols[protocol].protocolAddress == address(0)) revert ProtocolNotFound(protocol);

        string memory name = protocols[protocol].name;

        // Clear mappings
        delete protocolByName[name];
        delete protocols[protocol];

        // Remove from array (swap and pop)
        uint256 length = protocolList.length;
        for (uint256 i = 0; i < length; ++i) {
            if (protocolList[i] == protocol) {
                protocolList[i] = protocolList[length - 1];
                protocolList.pop();
                break;
            }
        }

        emit ProtocolRemoved(protocol);
    }

    /// @notice Update the APY for a monitored protocol
    /// @param protocol Address of the protocol
    /// @param newApy New APY in basis points
    function updateApy(address protocol, uint256 newApy) external onlyRole(EXECUTOR_ROLE) whenNotPaused {
        if (protocols[protocol].protocolAddress == address(0)) revert ProtocolNotFound(protocol);

        protocols[protocol].currentApy = newApy;
        protocols[protocol].lastUpdated = block.timestamp;

        emit ApyUpdated(protocol, newApy, block.timestamp);
    }

    /// @notice Batch update APYs for multiple protocols
    /// @param protocolAddresses Array of protocol addresses
    /// @param apys Array of corresponding APYs in basis points
    function batchUpdateApy(
        address[] calldata protocolAddresses,
        uint256[] calldata apys
    ) external onlyRole(EXECUTOR_ROLE) whenNotPaused {
        if (protocolAddresses.length != apys.length) {
            revert ArrayLengthMismatch(protocolAddresses.length, apys.length);
        }

        uint256 length = protocolAddresses.length;
        for (uint256 i = 0; i < length; ++i) {
            address protocol = protocolAddresses[i];
            if (protocols[protocol].protocolAddress == address(0)) {
                emit RebalanceFailed(string.concat("Protocol not found: ", _toAsciiString(protocol)), block.timestamp);
                continue;
            }
            protocols[protocol].currentApy = apys[i];
            protocols[protocol].lastUpdated = block.timestamp;
            emit ApyUpdated(protocol, apys[i], block.timestamp);
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Vault Trust Management
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Set trust status for a vault
    /// @param vault Vault address
    /// @param trusted True to trust, false to revoke
    function setVaultTrust(address vault, bool trusted) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (vault == address(0)) revert ZeroAddress();
        trustedVaults[vault] = trusted;
        emit VaultTrustUpdated(vault, trusted);
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Rebalance Operations — EXECUTOR only
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Execute a single rebalance operation: move funds from current protocol to target
    /// @param vault Address of the AgentVault holding funds
    /// @param token Address of the token to rebalance
    /// @param targetProtocol Name of the destination protocol
    function rebalance(
        address vault,
        address token,
        string calldata targetProtocol
    )
        external
        onlyRole(EXECUTOR_ROLE)
        whenNotPaused
        nonReentrant
        onlyTrustedVault(vault)
    {
        _rebalance(vault, token, targetProtocol);
    }

    /// @notice Execute multiple rebalance operations in a single transaction
    /// @param params Array of rebalance parameters
    function batchRebalance(
        RebalanceParams[] calldata params
    )
        external
        onlyRole(EXECUTOR_ROLE)
        whenNotPaused
        nonReentrant
    {
        uint256 length = params.length;
        for (uint256 i = 0; i < length; ++i) {
            RebalanceParams calldata p = params[i];

            if (!trustedVaults[p.vault]) {
                emit RebalanceFailed(string.concat("Untrusted vault: ", _toAsciiString(p.vault)), block.timestamp);
                continue;
            }

            // Verify minimum APY improvement requirement
            uint256 currentApy = _getCurrentApyForVault(p.vault, p.token);
            address targetAddr = protocolByName[p.targetProtocol];
            if (targetAddr == address(0)) {
                emit RebalanceFailed(string.concat("Unknown protocol: ", p.targetProtocol), block.timestamp);
                continue;
            }
            uint256 targetApy = protocols[targetAddr].currentApy;

            if (targetApy <= currentApy + p.minApyImprovement) {
                emit RebalanceFailed(
                    string.concat("APY improvement below minimum for ", p.targetProtocol),
                    block.timestamp
                );
                continue;
            }

            try this.externalRebalance(p.vault, p.token, p.targetProtocol) {
                // Success — event emitted in _rebalance
            } catch Error(string memory reason) {
                emit RebalanceFailed(reason, block.timestamp);
            } catch (bytes memory) {
                emit RebalanceFailed("Low-level rebalance failure", block.timestamp);
            }
        }
    }

    /// @notice External wrapper for try/catch compatibility
    /// @dev Only callable by this contract itself during batch operations
    function externalRebalance(address vault, address token, string calldata targetProtocol) external {
        if (msg.sender != address(this)) revert Unauthorized(msg.sender, EXECUTOR_ROLE);
        _rebalance(vault, token, targetProtocol);
    }

    /// @notice Internal rebalance logic
    /// @param vault Vault address
    /// @param token Token address
    /// @param targetProtocolName Target protocol name
    function _rebalance(
        address vault,
        address token,
        string calldata targetProtocolName
    ) internal {
        // Validate target protocol exists and is active
        address targetProtocol = protocolByName[targetProtocolName];
        if (targetProtocol == address(0)) revert ProtocolNameNotFound(targetProtocolName);
        if (!protocols[targetProtocol].active) revert ProtocolInactive(targetProtocol);

        // Get current position
        VaultPosition storage position = vaultPositions[vault][token];
        string memory currentProtocolName = position.protocolName;
        uint256 currentAmount = position.amount;

        // Cannot rebalance to same protocol
        if (_stringEq(currentProtocolName, targetProtocolName)) {
            revert SameProtocolRebalance(targetProtocolName);
        }

        // If no existing position, use vault token balance as the amount
        if (currentAmount == 0) {
            currentAmount = IAgentVault(vault).getBalance(token);
            position.protocolName = "";
        }

        if (currentAmount == 0) {
            emit RebalanceFailed("No funds to rebalance", block.timestamp);
            return;
        }

        // Calculate APYs
        uint256 currentApy = _getApyForProtocolName(currentProtocolName);
        uint256 targetApy = protocols[targetProtocol].currentApy;

        // Check rebalance threshold
        if (targetApy <= currentApy) {
            emit RebalanceFailed(
                "Target APY not higher than current",
                block.timestamp
            );
            return;
        }

        uint256 apyImprovement = targetApy - currentApy;
        if (apyImprovement < rebalanceThreshold) {
            revert InsufficientApyImprovement(currentApy, targetApy, rebalanceThreshold);
        }

        // Execute the movement
        uint256 amountReceived = _executeProtocolMove(
            vault,
            token,
            currentProtocolName,
            targetProtocolName,
            currentAmount
        );

        // Verify slippage
        uint256 minExpected = (currentAmount * (BPS - slippageTolerance)) / BPS;
        if (amountReceived < minExpected) {
            revert SlippageExceeded(currentAmount, amountReceived, slippageTolerance);
        }

        // Update position tracking
        position.protocolName = targetProtocolName;
        position.amount = amountReceived;
        position.depositedAt = block.timestamp;

        emit RebalanceExecuted(
            currentProtocolName,
            targetProtocolName,
            amountReceived,
            currentApy,
            targetApy
        );
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Protocol Movement Logic
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Execute the actual fund movement between protocols via vault
    /// @param vault Vault address
    /// @param token Token address
    /// @param fromProtocol Source protocol name (empty string if fresh funds)
    /// @param toProtocolName Destination protocol name
    /// @param amount Amount to move
    /// @return amountReceived Actual amount deposited to destination
    function _executeProtocolMove(
        address vault,
        address token,
        string memory fromProtocol,
        string memory toProtocolName,
        uint256 amount
    ) internal returns (uint256 amountReceived) {
        uint256 deadline = block.timestamp + DEADLINE_OFFSET;

        // Step 1: Withdraw from current protocol (if applicable)
        if (bytes(fromProtocol).length > 0) {
            _withdrawFromProtocol(vault, token, fromProtocol, amount);
        }

        // Step 2: Approve and deposit to target protocol
        amountReceived = _depositToProtocol(vault, token, toProtocolName, amount, deadline);
    }

    /// @notice Withdraw funds from a specific protocol via vault
    function _withdrawFromProtocol(
        address vault,
        address token,
        string memory protocolName,
        uint256 amount
    ) internal {
        address protocolAddr = protocolByName[protocolName];
        ProtocolType pType = protocols[protocolAddr].pType;

        if (pType == ProtocolType.AaveV3) {
            // Withdraw from Aave V3
            bytes memory data = abi.encodeWithSelector(
                IAaveV3Pool.withdraw.selector,
                token,
                amount,
                vault
            );
            IAgentVault(vault).execute(AAVE_V3_POOL, data);
        } else if (pType == ProtocolType.MorphoBlue) {
            // Withdraw from Morpho Blue (uses WETH/USDC market as default)
            IMorphoBlue.MarketParams memory marketParams = _getMorphoMarketParams(token);
            bytes memory data = abi.encodeWithSelector(
                IMorphoBlue.withdraw.selector,
                marketParams,
                amount,
                0, // shares
                vault,
                vault
            );
            IAgentVault(vault).execute(MORPHO_BLUE, data);
        } else if (pType == ProtocolType.Aerodrome) {
            // Remove liquidity from Aerodrome (WETH/USDC pair)
            bytes memory data = abi.encodeWithSelector(
                IAerodromeRouter.removeLiquidity.selector,
                WETH,
                USDC,
                false, // volatile pool
                amount,
                0,
                0,
                vault,
                block.timestamp + DEADLINE_OFFSET
            );
            IAgentVault(vault).execute(AERODROME_ROUTER, data);
        }
        // UniswapV3 withdrawals handled separately via position NFT
    }

    /// @notice Deposit funds to a specific protocol via vault
    function _depositToProtocol(
        address vault,
        address token,
        string memory protocolName,
        uint256 amount,
        uint256 deadline
    ) internal returns (uint256 amountDeposited) {
        address protocolAddr = protocolByName[protocolName];
        ProtocolType pType = protocols[protocolAddr].pType;

        if (pType == ProtocolType.AaveV3) {
            // Approve Aave pool
            _vaultApprove(vault, token, AAVE_V3_POOL, amount);

            // Supply to Aave V3
            bytes memory data = abi.encodeWithSelector(
                IAaveV3Pool.supply.selector,
                token,
                amount,
                vault,
                0 // referral code
            );
            IAgentVault(vault).execute(AAVE_V3_POOL, data);
            return amount;
        } else if (pType == ProtocolType.MorphoBlue) {
            // Supply to Morpho Blue
            _vaultApprove(vault, token, MORPHO_BLUE, amount);

            IMorphoBlue.MarketParams memory marketParams = _getMorphoMarketParams(token);
            bytes memory data = abi.encodeWithSelector(
                IMorphoBlue.supply.selector,
                marketParams,
                amount,
                0, // shares
                vault,
                "" // data
            );
            IAgentVault(vault).execute(MORPHO_BLUE, data);
            return amount;
        } else if (pType == ProtocolType.Aerodrome) {
            // Add liquidity to Aerodrome (split WETH/USDC)
            uint256 half = amount / 2;

            _vaultApprove(vault, WETH, AERODROME_ROUTER, half);
            _vaultApprove(vault, USDC, AERODROME_ROUTER, amount - half);

            bytes memory data = abi.encodeWithSelector(
                IAerodromeRouter.addLiquidity.selector,
                WETH,
                USDC,
                false, // volatile pool
                half,
                amount - half,
                (half * (BPS - slippageTolerance)) / BPS,
                ((amount - half) * (BPS - slippageTolerance)) / BPS,
                vault,
                deadline
            );
            IAgentVault(vault).execute(AERODROME_ROUTER, data);
            return amount;
        } else {
            // For other protocols, keep funds in vault (no direct deposit)
            return amount;
        }
    }

    /// @notice Helper to approve tokens via vault execution
    function _vaultApprove(address vault, address token, address spender, uint256 amount) internal {
        bytes memory data = abi.encodeWithSelector(
            IERC20.approve.selector,
            spender,
            amount
        );
        IAgentVault(vault).execute(token, data);
    }

    /// @notice Get Morpho market params for a token (uses WETH/USDC as default market)
    function _getMorphoMarketParams(address token) internal pure returns (IMorphoBlue.MarketParams memory) {
        // Default to WETH/USDC market — in production, this would be configurable per token
        address loanToken = token == WETH ? WETH : USDC;
        address collateralToken = token == WETH ? USDC : WETH;

        return IMorphoBlue.MarketParams({
            loanToken: loanToken,
            collateralToken: collateralToken,
            oracle: address(0), // Would be set to actual oracle in production
            irm: address(0),    // Would be set to actual IRM in production
            lltv: 945000000000000000 // 94.5% LLTV
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Emergency Exit — EXECUTOR or OWNER
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Emergency exit: withdraw all funds from current protocol and deposit to Aave V3
    /// @dev This is the "safe haven" function — moves everything to Aave for security
    /// @param vault Vault address to emergency exit
    function emergencyExit(address vault) external nonReentrant whenNotPaused {
        if (!hasRole(EXECUTOR_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert Unauthorized(msg.sender, EXECUTOR_ROLE);
        }
        if (!trustedVaults[vault]) revert UntrustedVault(vault);

        uint256 totalAmount = 0;

        // Iterate through all tracked tokens — WETH and USDC
        address[2] memory tokens = [WETH, USDC];

        for (uint256 i = 0; i < tokens.length; ++i) {
            address token = tokens[i];
            VaultPosition storage position = vaultPositions[vault][token];

            if (position.amount > 0 && bytes(position.protocolName).length > 0) {
                // Withdraw from current protocol
                try this.externalWithdraw(vault, token, position.protocolName, position.amount) {
                    totalAmount += position.amount;
                } catch {
                    emit RebalanceFailed(
                        string.concat("Emergency withdraw failed for ", position.protocolName),
                        block.timestamp
                    );
                    continue;
                }

                // Deposit to Aave V3
                try this.externalDepositToAave(vault, token, position.amount) {
                    position.protocolName = "AaveV3";
                    position.depositedAt = block.timestamp;
                } catch {
                    emit RebalanceFailed(
                        string.concat("Emergency Aave deposit failed for ", _toAsciiString(token)),
                        block.timestamp
                    );
                    continue;
                }
            }
        }

        emit EmergencyExited(totalAmount, block.timestamp);
    }

    /// @notice External helper for emergency withdraw (for try/catch)
    function externalWithdraw(address vault, address token, string calldata protocolName, uint256 amount) external {
        if (msg.sender != address(this)) revert Unauthorized(msg.sender, bytes32(0));
        _withdrawFromProtocol(vault, token, protocolName, amount);
    }

    /// @notice External helper for emergency Aave deposit (for try/catch)
    function externalDepositToAave(address vault, address token, uint256 amount) external {
        if (msg.sender != address(this)) revert Unauthorized(msg.sender, bytes32(0));
        _depositToProtocol(vault, token, "AaveV3", amount, block.timestamp + DEADLINE_OFFSET);
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Configuration — OWNER only
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Update the minimum APY improvement threshold for rebalancing
    /// @param threshold New threshold in basis points (e.g., 50 = 0.5%)
    function setRebalanceThreshold(uint256 threshold) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (threshold > BPS) revert InvalidBasisPoints(threshold);
        rebalanceThreshold = threshold;
        emit RebalanceThresholdUpdated(threshold);
    }

    /// @notice Update the maximum slippage tolerance
    /// @param tolerance New tolerance in basis points (e.g., 100 = 1%)
    function setSlippageTolerance(uint256 tolerance) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (tolerance > BPS) revert InvalidBasisPoints(tolerance);
        slippageTolerance = tolerance;
        emit SlippageToleranceUpdated(tolerance);
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  View Functions
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Get the current APY for a protocol by name
    /// @param protocolName Name of the protocol
    /// @return apy Current APY in basis points
    function getCurrentApy(string calldata protocolName) external view returns (uint256 apy) {
        address protocolAddr = protocolByName[protocolName];
        if (protocolAddr == address(0)) revert ProtocolNameNotFound(protocolName);
        return protocols[protocolAddr].currentApy;
    }

    /// @notice Get the optimal protocol for a given token (highest APY)
    /// @param token Token address (used for protocol compatibility filtering)
    /// @return optimalProtocolName Name of the best protocol
    /// @return optimalApy APY of the best protocol in basis points
    /// @return optimalProtocolAddress Address of the best protocol
    function getOptimalProtocol(address token) external view returns (
        string memory optimalProtocolName,
        uint256 optimalApy,
        address optimalProtocolAddress
    ) {
        uint256 highestApy = 0;
        uint256 length = protocolList.length;

        for (uint256 i = 0; i < length; ++i) {
            address protocolAddr = protocolList[i];
            ProtocolInfo storage info = protocols[protocolAddr];

            if (!info.active) continue;

            // Simple APY comparison — in production, would factor in token compatibility
            if (info.currentApy > highestApy) {
                highestApy = info.currentApy;
                optimalProtocolName = info.name;
                optimalProtocolAddress = protocolAddr;
            }
        }

        optimalApy = highestApy;

        if (optimalProtocolAddress == address(0)) {
            revert NoLiquidityAvailable(token);
        }
    }

    /// @notice Get all tracked protocols with their info
    /// @return addresses Array of protocol addresses
    /// @return names Array of protocol names
    /// @return apys Array of current APYs
    /// @return actives Array of active status
    function getAllProtocols() external view returns (
        address[] memory addresses,
        string[] memory names,
        uint256[] memory apys,
        bool[] memory actives
    ) {
        uint256 length = protocolList.length;
        addresses = new address[](length);
        names = new string[](length);
        apys = new uint256[](length);
        actives = new bool[](length);

        for (uint256 i = 0; i < length; ++i) {
            address addr = protocolList[i];
            addresses[i] = addr;
            names[i] = protocols[addr].name;
            apys[i] = protocols[addr].currentApy;
            actives[i] = protocols[addr].active;
        }
    }

    /// @notice Get the current position of a vault for a token
    /// @param vault Vault address
    /// @param token Token address
    /// @return protocolName Current protocol name
    /// @return amount Deposited amount
    /// @return depositedAt Deposit timestamp
    function getVaultPosition(address vault, address token) external view returns (
        string memory protocolName,
        uint256 amount,
        uint256 depositedAt
    ) {
        VaultPosition memory pos = vaultPositions[vault][token];
        return (pos.protocolName, pos.amount, pos.depositedAt);
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Internal Helpers
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Get APY for a protocol by name (returns 0 for unknown)
    function _getApyForProtocolName(string memory name) internal view returns (uint256) {
        if (bytes(name).length == 0) return 0;
        address addr = protocolByName[name];
        if (addr == address(0)) return 0;
        return protocols[addr].currentApy;
    }

    /// @notice Get current APY for a vault's position on a token
    function _getCurrentApyForVault(address vault, address token) internal view returns (uint256) {
        string memory currentProtocol = vaultPositions[vault][token].protocolName;
        return _getApyForProtocolName(currentProtocol);
    }

    /// @notice Compare two strings for equality
    function _stringEq(string memory a, string memory b) internal pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }

    /// @notice Convert address to ASCII string (for error messages)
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

    // ═══════════════════════════════════════════════════════════════════════
    //  Pause / Unpause — OWNER only
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Pause the contract (emergency stop)
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    /// @notice Unpause the contract
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Receive / Fallback
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Accept ETH (for protocol interactions that require it)
    receive() external payable {}

    /// @notice Fallback function
    fallback() external payable {}
}
