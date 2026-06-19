// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// =============================================================================
//  DeployVault.s.sol — Foundry Deployment Script for AgentVault
// =============================================================================
//  Usage:
//    forge script script/DeployVault.s.sol --rpc-url $BASE_RPC \\
//        --broadcast --verify -vvvv
// =============================================================================

import {Script, console2} from "forge-std/Script.sol";
import {AgentVault} from "../src/AgentVault.sol";

contract DeployVault is Script {
    // -------------------------------------------------------------------------
    //  Configuration — Base Mainnet
    // -------------------------------------------------------------------------

    /// @notice Base mainnet chain ID
    uint256 public constant BASE_CHAIN_ID = 8453;

    /// @notice Base Sepolia chain ID (for testnet deployments)
    uint256 public constant BASE_SEPOLIA_CHAIN_ID = 84532;

    /// @notice Anvil local chain ID
    uint256 public constant ANVIL_CHAIN_ID = 31337;

    // -------------------------------------------------------------------------
    //  Deployment Parameters (set via env or hardcoded for testnet)
    // -------------------------------------------------------------------------

    /// @notice Executor agent wallet address — the AI agent that executes trades
    ///         Override with EXECUTOR_ADDRESS env var
    address public executor;

    /// @notice Guardian wallet address — security / pauser role
    ///         Override with GUARDIAN_ADDRESS env var
    address public guardian;

    // -------------------------------------------------------------------------
    //  Events
    // -------------------------------------------------------------------------

    event VaultDeployed(
        address indexed vault,
        address indexed executor,
        address indexed guardian,
        uint256 timestamp,
        uint256 chainId
    );

    event DeploymentConfig(
        string rpcUrl,
        address deployer,
        uint256 deployerBalance,
        uint256 gasPrice
    );

    // -------------------------------------------------------------------------
    //  Deployment
    // -------------------------------------------------------------------------

    /// @notice Main entrypoint — deploys AgentVault with configured roles
    function run() external returns (AgentVault vault) {
        // Read configuration from environment variables
        executor = _getAddressFromEnv("EXECUTOR_ADDRESS");
        guardian = _getAddressFromEnv("GUARDIAN_ADDRESS");

        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPrivateKey);

        // Log pre-deployment state
        console2.log("========================================");
        console2.log("  SentinelOS AgentVault Deployment");
        console2.log("========================================");
        console2.log("Chain ID:       ", block.chainid);
        console2.log("Deployer:       ", deployer);
        console2.log("Deployer balance:", deployer.balance);
        console2.log("Executor:       ", executor);
        console2.log("Guardian:       ", guardian);
        console2.log("Gas price:      ", tx.gasprice);
        console2.log("Block number:   ", block.number);
        console2.log("Timestamp:      ", block.timestamp);
        console2.log("========================================");

        // Validate chain
        _validateChain();

        // Validate addresses
        require(executor != address(0), "EXECUTOR_ADDRESS not set");
        require(guardian != address(0), "GUARDIAN_ADDRESS not set");
        require(executor != guardian, "Executor and guardian must be different");

        // Start broadcasting transactions
        vm.startBroadcast(deployerPrivateKey);

        // Deploy the vault
        vault = new AgentVault(executor, guardian);

        vm.stopBroadcast();

        // Log deployment results
        console2.log("========================================");
        console2.log("  AgentVault deployed successfully!");
        console2.log("========================================");
        console2.log("Vault address: ", address(vault));
        console2.log("Owner (deployer): ", deployer);
        console2.log("Executor:       ", executor);
        console2.log("Guardian:       ", guardian);
        console2.log("WETH:           ", vault.WETH());
        console2.log("USDC:           ", vault.USDC());
        console2.log("Aave V3 Pool:   ", vault.AAVE_V3_POOL());
        console2.log("========================================");

        // Log role verification
        console2.log("Role verification:");
        console2.log("  OWNER role granted to deployer:", vault.hasRole(vault.DEFAULT_ADMIN_ROLE(), deployer));
        console2.log("  EXECUTOR role granted:          ", vault.hasRole(vault.EXECUTOR_ROLE(), executor));
        console2.log("  GUARDIAN role granted:          ", vault.hasRole(vault.GUARDIAN_ROLE(), guardian));
        console2.log("========================================");

        // Emit deployment event (for off-chain indexing)
        emit VaultDeployed(
            address(vault),
            executor,
            guardian,
            block.timestamp,
            block.chainid
        );

        // Run post-deployment verification
        _verifyDeployment(vault);

        return vault;
    }

    // -------------------------------------------------------------------------
    //  Deployment with custom spending limits
    // -------------------------------------------------------------------------

    /// @notice Deploy and configure custom spending limits in one transaction
    /// @param limits Array of (actionTypeHash, limit) tuples
    function deployWithLimits(
        bytes32[] calldata actionTypes,
        uint256[] calldata limits
    ) external returns (AgentVault vault) {
        require(actionTypes.length == limits.length, "Length mismatch");

        // First deploy
        vault = this.run();

        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");

        // Then configure limits
        vm.startBroadcast(deployerPrivateKey);
        for (uint256 i = 0; i < actionTypes.length; i++) {
            vault.setSpendingLimit(actionTypes[i], limits[i]);
            console2.log("  Limit set:", vm.toString(actionTypes[i]), "=>", limits[i]);
        }
        vm.stopBroadcast();

        console2.log("Custom spending limits configured.");
        return vault;
    }

    // -------------------------------------------------------------------------
    //  Internal Helpers
    // -------------------------------------------------------------------------

    /// @notice Read an address from environment or use a default for testing
    function _getAddressFromEnv(string memory envVar) internal view returns (address) {
        try vm.envAddress(envVar) returns (addr) {
            return addr;
        } catch {
            // Fallback: return a known test address
            // This enables local/anvil testing without env vars
            if (keccak256(bytes(envVar)) == keccak256(bytes("EXECUTOR_ADDRESS"))) {
                return address(0x70997970C51812dc3A010C7d01b50e0d17dc79C8); // Anvil account #1
            }
            if (keccak256(bytes(envVar)) == keccak256(bytes("GUARDIAN_ADDRESS"))) {
                return address(0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC); // Anvil account #2
            }
            return address(0);
        }
    }

    /// @notice Validate we're on the expected chain
    function _validateChain() internal view {
        uint256 chainId = block.chainid;

        bool isBase = chainId == BASE_CHAIN_ID;
        bool isBaseSepolia = chainId == BASE_SEPOLIA_CHAIN_ID;
        bool isAnvil = chainId == ANVIL_CHAIN_ID;

        require(isBase || isBaseSepolia || isAnvil, "Unsupported chain");

        if (isBase) {
            console2.log("Target network: Base Mainnet");
        } else if (isBaseSepolia) {
            console2.log("Target network: Base Sepolia");
        } else if (isAnvil) {
            console2.log("Target network: Anvil (local)");
        }
    }

    /// @notice Post-deployment verification checks
    function _verifyDeployment(AgentVault vault) internal view {
        console2.log("Running post-deployment verification...");

        // Check roles
        address deployer = vm.addr(vm.envUint("PRIVATE_KEY"));
        require(
            vault.hasRole(vault.DEFAULT_ADMIN_ROLE(), deployer),
            "OWNER role not set correctly"
        );
        require(
            vault.hasRole(vault.EXECUTOR_ROLE(), executor),
            "EXECUTOR role not set correctly"
        );
        require(
            vault.hasRole(vault.GUARDIAN_ROLE(), guardian),
            "GUARDIAN role not set correctly"
        );

        // Check approved tokens
        require(vault.approvedTokens(vault.WETH()), "WETH not approved");
        require(vault.approvedTokens(vault.USDC()), "USDC not approved");

        // Check default spending limits
        require(
            vault.spendingLimits(keccak256("YIELD_REBALANCE")) == 100 ether,
            "YIELD_REBALANCE limit incorrect"
        );
        require(
            vault.spendingLimits(keccak256("ARBITRAGE")) == 50 ether,
            "ARBITRAGE limit incorrect"
        );

        console2.log("All verification checks passed!");
    }
}

// =============================================================================
//  Upgrade / Migration Helper Script
// =============================================================================

/// @title MigrateVault
/// @notice Helper to migrate user balances from an old vault to a new one.
///         This is a template — production migrations require careful planning.
contract MigrateVault is Script {
    function run(address oldVault, address newVault) external view {
        console2.log("Migration plan from", oldVault, "to", newVault);
        console2.log("TODO: Implement migration logic");
        console2.log("1. Pause old vault");
        console2.log("2. Read all user balances");
        console2.log("3. Deploy new vault");
        console2.log("4. Transfer aToken positions");
        console2.log("5. Unpause new vault");
    }
}
