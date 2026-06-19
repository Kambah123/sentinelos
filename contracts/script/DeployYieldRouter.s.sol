// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// ═══════════════════════════════════════════════════════════════════════════
//  DeployYieldRouter.s.sol — SentinelOS YieldRouter Deployment Script
//  Base Mainnet (Chain ID: 8453)
// ═══════════════════════════════════════════════════════════════════════════
//
//  Usage:
//    forge script script/DeployYieldRouter.s.sol --rpc-url $BASE_RPC \\
//      --broadcast --verify --etherscan-api-key $BASESCAN_API_KEY
//
//  Environment Variables Required:
//    - DEPLOYER_PRIVATE_KEY : Private key of the deployer account
//    - ADMIN_ADDRESS        : Address to receive DEFAULT_ADMIN_ROLE
//    - EXECUTOR_ADDRESS     : Address to receive EXECUTOR_ROLE (AgentVault)
//
//  Optional:
//    - INITIAL_THRESHOLD    : Rebalance threshold in bps (default: 50 = 0.5%)
//    - INITIAL_SLIPPAGE     : Slippage tolerance in bps (default: 100 = 1%)
// ═══════════════════════════════════════════════════════════════════════════

import {Script, console2} from "forge-std/Script.sol";
import {YieldRouter} from "../src/YieldRouter.sol";

// ═══════════════════════════════════════════════════════════════════════════
//  Protocol Configurations
// ═══════════════════════════════════════════════════════════════════════════

/// @notice Configuration for a protocol to be registered at deployment
struct ProtocolConfig {
    address protocolAddress;
    string name;
    uint256 initialApy;          // In basis points
    YieldRouter.ProtocolType pType;
}

/// @notice Vault addresses to trust at deployment
struct VaultConfig {
    address vault;
    string description;
}

// ═══════════════════════════════════════════════════════════════════════════
//  Deployment Script
// ═══════════════════════════════════════════════════════════════════════════

contract DeployYieldRouter is Script {

    // ═══════════════════════════════════════════════════════════════════════
    //  Base Mainnet Constants
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Base mainnet chain ID
    uint256 public constant BASE_CHAIN_ID = 8453;

    /// @notice Aave V3 Pool on Base mainnet
    address public constant AAVE_V3_POOL = 0xA238Dd80C259a9e8C323D1d4e70cfA80B3a39A57;

    /// @notice Morpho Blue on Base mainnet
    address public constant MORPHO_BLUE = 0xBBBBBbbBBbhbBHbHHHBBbbhBHHbBbhBBHbB;

    /// @notice Aerodrome Router on Base mainnet
    address public constant AERODROME_ROUTER = 0xcF77a3Ba9aDBCA6bE756074B5E8A5C91eAc8566D;

    /// @notice Uniswap V3 Factory on Base mainnet
    address public constant UNISWAP_V3_FACTORY = 0x33128a8fC17869897dcE68Ed026d694621f6FDfD;

    /// @notice Uniswap V3 SwapRouter on Base mainnet
    address public constant UNISWAP_V3_SWAP_ROUTER = 0x2626664c2603336E57B271c5C0b26F421741e481;

    /// @notice WETH on Base mainnet
    address public constant WETH = 0x4200000000000000000000000000000000000006;

    /// @notice USDC on Base mainnet
    address public constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    // ═══════════════════════════════════════════════════════════════════════
    //  Deployment State
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Deployed YieldRouter instance
    YieldRouter public yieldRouter;

    /// @notice Deployment address
    address public deploymentAddress;

    /// @notice Deployment block number
    uint256 public deploymentBlock;

    /// @notice Deployment timestamp
    uint256 public deploymentTimestamp;

    /// @notice Protocol configurations for post-deployment registration
    ProtocolConfig[] public protocolConfigs;

    /// @notice Vault configurations for post-deployment trust setup
    VaultConfig[] public vaultConfigs;

    // ═══════════════════════════════════════════════════════════════════════
    //  Events
    // ═══════════════════════════════════════════════════════════════════════

    event DeploymentComplete(
        address indexed yieldRouter,
        address indexed admin,
        address indexed executor,
        uint256 blockNumber,
        uint256 timestamp
    );

    event ProtocolRegistered(
        address indexed protocol,
        string name,
        uint256 initialApy
    );

    event VaultTrusted(
        address indexed vault,
        string description
    );

    event ConfigurationSet(
        uint256 rebalanceThreshold,
        uint256 slippageTolerance
    );

    // ═══════════════════════════════════════════════════════════════════════
    //  Deployment
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Main deployment entry point
    /// @dev Reads environment variables and deploys the full YieldRouter system
    function run() external {
        // Validate chain
        uint256 chainId = block.chainid;
        if (chainId != BASE_CHAIN_ID && !isTestnet(chainId)) {
            console2.log("WARNING: Deploying to non-Base chain:", chainId);
        }

        // Load configuration from environment
        address admin = loadAddress("ADMIN_ADDRESS");
        address executor = loadAddress("EXECUTOR_ADDRESS");
        uint256 rebalanceThreshold = loadUintOrDefault("INITIAL_THRESHOLD", 50);
        uint256 slippageTolerance = loadUintOrDefault("INITIAL_SLIPPAGE", 100);

        console2.log("=================================================");
        console2.log("  SentinelOS YieldRouter Deployment");
        console2.log("=================================================");
        console2.log("Chain ID        :", chainId);
        console2.log("Admin           :", admin);
        console2.log("Executor        :", executor);
        console2.log("Rebalance Thresh:", rebalanceThreshold, "bps");
        console2.log("Slippage Toler  :", slippageTolerance, "bps");
        console2.log("=================================================");

        // Begin broadcast
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        vm.startBroadcast(deployerKey);

        // Step 1: Deploy YieldRouter
        yieldRouter = deployYieldRouter(admin, executor);

        // Step 2: Set configuration
        configureYieldRouter(rebalanceThreshold, slippageTolerance);

        // Step 3: Register additional protocols
        registerProtocols();

        // Step 4: Trust vaults
        trustVaults();

        vm.stopBroadcast();

        // Record deployment info
        deploymentAddress = address(yieldRouter);
        deploymentBlock = block.number;
        deploymentTimestamp = block.timestamp;

        // Emit summary event
        emit DeploymentComplete(
            address(yieldRouter),
            admin,
            executor,
            block.number,
            block.timestamp
        );

        // Log deployment summary
        logDeploymentSummary(admin, executor, rebalanceThreshold, slippageTolerance);
    }

    /// @notice Deploy the YieldRouter contract
    /// @param admin Address to receive DEFAULT_ADMIN_ROLE
    /// @param executor Address to receive EXECUTOR_ROLE
    /// @return router Deployed YieldRouter instance
    function deployYieldRouter(
        address admin,
        address executor
    ) internal returns (YieldRouter router) {
        console2.log("\n[1/4] Deploying YieldRouter...");

        // Validate addresses
        require(admin != address(0), "ADMIN_ADDRESS cannot be zero");
        require(executor != address(0), "EXECUTOR_ADDRESS cannot be zero");
        require(admin != executor, "Admin and executor should be different");

        // Deploy
        router = new YieldRouter(admin, executor);

        console2.log("  YieldRouter deployed at:", address(router));
        console2.log("  Pre-registered Aave V3 at:", AAVE_V3_POOL);

        return router;
    }

    /// @notice Configure initial thresholds and slippage
    function configureYieldRouter(
        uint256 rebalanceThreshold,
        uint256 slippageTolerance
    ) internal {
        console2.log("\n[2/4] Configuring YieldRouter...");

        yieldRouter.setRebalanceThreshold(rebalanceThreshold);
        yieldRouter.setSlippageTolerance(slippageTolerance);

        emit ConfigurationSet(rebalanceThreshold, slippageTolerance);

        console2.log("  Rebalance threshold set:", rebalanceThreshold, "bps");
        console2.log("  Slippage tolerance set :", slippageTolerance, "bps");
    }

    /// @notice Register additional protocols beyond the pre-registered Aave V3
    function registerProtocols() internal {
        console2.log("\n[3/4] Registering protocols...");

        // Default protocol configurations for Base mainnet
        // Override with PROTOCOL_COUNT and PROTOCOL_N_* environment variables

        uint256 protocolCount = loadUintOrDefault("PROTOCOL_COUNT", 0);

        if (protocolCount == 0) {
            // Use default protocol registrations
            _registerDefaultProtocols();
        } else {
            // Use environment-specified protocols
            for (uint256 i = 0; i < protocolCount; ++i) {
                string memory prefix = string.concat("PROTOCOL_", vm.toString(i), "_");
                address protoAddr = loadAddress(string.concat(prefix, "ADDRESS"));
                string memory name = vm.envString(string.concat(prefix, "NAME"));
                uint256 apy = loadUintOrDefault(string.concat(prefix, "APY"), 0);
                uint256 pTypeUint = loadUintOrDefault(string.concat(prefix, "TYPE"), 0);

                yieldRouter.addProtocol(
                    protoAddr,
                    name,
                    apy,
                    YieldRouter.ProtocolType(pTypeUint)
                );

                emit ProtocolRegistered(protoAddr, name, apy);
                console2.log("  Registered:", name, "at", protoAddr, "APY:", apy, "bps");
            }
        }

        console2.log("  Total protocols registered:", _getProtocolCount());
    }

    /// @notice Register the default set of protocols for Base mainnet
    function _registerDefaultProtocols() internal {
        // Morpho Blue
        yieldRouter.addProtocol(
            MORPHO_BLUE,
            "MorphoBlue",
            0, // Will be updated by oracle keeper
            YieldRouter.ProtocolType.MorphoBlue
        );
        emit ProtocolRegistered(MORPHO_BLUE, "MorphoBlue", 0);
        console2.log("  Registered: MorphoBlue at", MORPHO_BLUE);

        // Aerodrome
        yieldRouter.addProtocol(
            AERODROME_ROUTER,
            "Aerodrome",
            0, // Will be updated by oracle keeper
            YieldRouter.ProtocolType.Aerodrome
        );
        emit ProtocolRegistered(AERODROME_ROUTER, "Aerodrome", 0);
        console2.log("  Registered: Aerodrome at", AERODROME_ROUTER);
    }

    /// @notice Trust vaults for rebalancing operations
    function trustVaults() internal {
        console2.log("\n[4/4] Trusting vaults...");

        uint256 vaultCount = loadUintOrDefault("VAULT_COUNT", 0);

        if (vaultCount == 0) {
            // Check for single vault configuration
            try vm.envAddress("VAULT_0_ADDRESS") returns (address vaultAddr) {
                if (vaultAddr != address(0)) {
                    string memory desc = _envStringOrDefault("VAULT_0_DESC", "AgentVault");
                    yieldRouter.setVaultTrust(vaultAddr, true);
                    emit VaultTrusted(vaultAddr, desc);
                    console2.log("  Trusted vault:", vaultAddr, "(", desc, ")");
                }
            } catch {
                console2.log("  No vaults configured. Trust vaults manually post-deployment.");
            }
        } else {
            for (uint256 i = 0; i < vaultCount; ++i) {
                string memory prefix = string.concat("VAULT_", vm.toString(i), "_");
                address vaultAddr = loadAddress(string.concat(prefix, "ADDRESS"));
                string memory desc = _envStringOrDefault(string.concat(prefix, "DESC"), "Vault");

                yieldRouter.setVaultTrust(vaultAddr, true);
                emit VaultTrusted(vaultAddr, desc);
                console2.log("  Trusted vault:", vaultAddr, "(", desc, ")");
            }
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Post-Deployment Verification
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Verify deployment configuration after deployment
    /// @dev Call this manually after deployment with: forge script script/DeployYieldRouter.s.sol --sig 'verify()'
    function verify() external view {
        require(address(yieldRouter) != address(0), "YieldRouter not deployed");

        console2.log("\n========== Deployment Verification ==========");
        console2.log("YieldRouter    :", address(yieldRouter));
        console2.log("Block          :", block.number);
        console2.log("Timestamp      :", block.timestamp);
        console2.log("");

        // Roles
        console2.log("--- Roles ---");
        // Role verification requires admin address from environment
        console2.log("Check roles manually with cast call");
        console2.log("");

        // Configuration
        console2.log("--- Configuration ---");
        console2.log("Rebalance threshold:", yieldRouter.rebalanceThreshold(), "bps");
        console2.log("Slippage tolerance :", yieldRouter.slippageTolerance(), "bps");
        console2.log("Deadline offset    :", yieldRouter.DEADLINE_OFFSET(), "seconds");
        console2.log("");

        // Protocols
        console2.log("--- Protocols ---");
        (address[] memory addrs, string[] memory names, uint256[] memory apys, bool[] memory actives) =
            yieldRouter.getAllProtocols();

        for (uint256 i = 0; i < addrs.length; ++i) {
            console2.log(
                string(abi.encodePacked(i + 1, ". ", names[i])),
                "-",
                addrs[i],
                "- APY:", apys[i],
                "bps - Active:", actives[i]
            );
        }

        console2.log("=============================================\n");
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Post-Deployment Actions
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Add a protocol after initial deployment
    /// @param protocol Address of the protocol contract
    /// @param name Human-readable protocol name
    /// @param apy Initial APY in basis points
    /// @param pType Protocol type enum value
    function addProtocolPostDeploy(
        address protocol,
        string calldata name,
        uint256 apy,
        uint256 pType
    ) external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        vm.startBroadcast(deployerKey);

        yieldRouter.addProtocol(protocol, name, apy, YieldRouter.ProtocolType(pType));

        vm.stopBroadcast();

        console2.log("Added protocol:", name, "at", protocol);
    }

    /// @notice Trust a vault after initial deployment
    /// @param vault Vault address to trust
    function trustVaultPostDeploy(address vault) external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        vm.startBroadcast(deployerKey);

        yieldRouter.setVaultTrust(vault, true);

        vm.stopBroadcast();

        console2.log("Trusted vault:", vault);
    }

    /// @notice Update APY for a protocol (executor function)
    /// @param protocol Protocol address
    /// @param newApy New APY in basis points
    function updateApy(address protocol, uint256 newApy) external {
        uint256 executorKey = vm.envUint("EXECUTOR_PRIVATE_KEY");
        vm.startBroadcast(executorKey);

        yieldRouter.updateApy(protocol, newApy);

        vm.stopBroadcast();

        console2.log("Updated APY for", protocol, "to", newApy, "bps");
    }

    /// @notice Execute emergency exit (admin or executor)
    /// @param vault Vault to emergency exit
    function emergencyExit(address vault) external {
        uint256 key = loadUintOrDefault("EMERGENCY_PRIVATE_KEY", vm.envUint("DEPLOYER_PRIVATE_KEY"));
        vm.startBroadcast(key);

        yieldRouter.emergencyExit(vault);

        vm.stopBroadcast();

        console2.log("Emergency exit executed for vault:", vault);
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  Utility Functions
    // ═══════════════════════════════════════════════════════════════════════

    /// @notice Check if current chain is a known testnet
    function isTestnet(uint256 chainId) internal pure returns (bool) {
        // Base Sepolia = 84532
        return chainId == 84532 || chainId == 31337 || chainId == 1337;
    }

    /// @notice Load an address from environment variable
    function loadAddress(string memory envVar) internal view returns (address) {
        return vm.envAddress(envVar);
    }

    /// @notice Load a uint from environment, with fallback default
    function loadUintOrDefault(string memory envVar, uint256 defaultValue) internal view returns (uint256) {
        try vm.envUint(envVar) returns (uint256 value) {
            return value;
        } catch {
            return defaultValue;
        }
    }

    /// @notice Load a string from environment with fallback
    function _envStringOrDefault(string memory envVar, string memory defaultValue) internal view returns (string memory) {
        try vm.envString(envVar) returns (string memory value) {
            return value;
        } catch {
            return defaultValue;
        }
    }

    /// @notice Get the current protocol count
    function _getProtocolCount() internal view returns (uint256) {
        (address[] memory addrs,,,) = yieldRouter.getAllProtocols();
        return addrs.length;
    }

    /// @notice Log the full deployment summary
    function logDeploymentSummary(
        address admin,
        address executor,
        uint256 rebalanceThreshold,
        uint256 slippageTolerance
    ) internal view {
        console2.log("\n=================================================");
        console2.log("  DEPLOYMENT COMPLETE");
        console2.log("=================================================");
        console2.log("YieldRouter    :", address(yieldRouter));
        console2.log("Block          :", block.number);
        console2.log("Timestamp      :", block.timestamp);
        console2.log("Admin          :", admin);
        console2.log("Executor       :", executor);
        console2.log("Rebalance Thresh:", rebalanceThreshold, "bps (", rebalanceThreshold / 100, ".", rebalanceThreshold % 100, "%)");
        console2.log("Slippage Toler :", slippageTolerance, "bps (", slippageTolerance / 100, ".", slippageTolerance % 100, "%)");
        console2.log("=================================================");
        console2.log("\nNext steps:");
        console2.log("  1. Verify contract on Basescan");
        console2.log("  2. Configure oracle keeper for APY updates");
        console2.log("  3. Trust additional vaults as needed");
        console2.log("  4. Test emergency exit procedure");
        console2.log("  5. Monitor rebalance events");
        console2.log("=================================================\n");
    }
}
