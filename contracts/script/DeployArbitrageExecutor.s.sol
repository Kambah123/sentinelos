// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// ═══════════════════════════════════════════════════════════════════════════════
//  SentinelOS — DeployArbitrageExecutor.s.sol
//  Foundry Deployment Script for ArbitrageExecutor on Base Mainnet
// ═══════════════════════════════════════════════════════════════════════════════
//
//  Usage:
//    # Dry run (simulation)
//    forge script script/DeployArbitrageExecutor.s.sol \
//      --rpc-url $BASE_RPC_URL --fork-url $BASE_RPC_URL -vv
//
//    # Live deployment (requires PRIVATE_KEY env var)
//    forge script script/DeployArbitrageExecutor.s.sol \
//      --rpc-url $BASE_RPC_URL --broadcast --verify -vv
//
//    # With Ledger hardware wallet
//    forge script script/DeployArbitrageExecutor.s.sol \
//      --rpc-url $BASE_RPC_URL --broadcast --ledger \
//      --sender $DEPLOYER_ADDRESS -vv
//
//    # Specific chain (Base mainnet chain ID: 8453)
//    forge script script/DeployArbitrageExecutor.s.sol \
//      --rpc-url https://mainnet.base.org \
//      --chain-id 8453 --broadcast -vv
//
// ═══════════════════════════════════════════════════════════════════════════════

import {Script, console} from "forge-std/Script.sol";
import {ArbitrageExecutor} from "../src/ArbitrageExecutor.sol";

/**
 * @title DeployArbitrageExecutor
 * @notice Foundry deployment script for ArbitrageExecutor contract
 * @dev Handles deployment configuration, pre-flight checks, and post-deployment
 *      verification on Base mainnet.
 *
 *      Environment Variables:
 *        - PRIVATE_KEY: Deployer private key (for non-ledger deployments)
 *        - AGENT_WALLET: Address for agent profit share (required)
 *        - FLASHBOTS_RELAY: Flashbots Protect relay address (required)
 *        - EXECUTOR_ADDRESS: Initial executor role address (defaults to deployer)
 *        - ADMIN_ADDRESS: Admin role address (defaults to deployer)
 */
contract DeployArbitrageExecutor is Script {
    // ═══════════════════════════════════════════════════════════════════════════
    //  Base Mainnet Configuration
    // ═══════════════════════════════════════════════════════════════════════════

    /// @notice Base mainnet chain ID
    uint256 public constant BASE_CHAIN_ID = 8453;

    /// @notice WETH on Base
    address public constant WETH =
        0x4200000000000000000000000000000000000006;

    /// @notice USDC on Base
    address public constant USDC =
        0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    /// @notice USDbC on Base
    address public constant USDBC =
        0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA;

    /// @notice cbETH on Base
    address public constant CBETH =
        0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22;

    /// @notice Aave V3 Pool on Base
    address public constant AAVE_V3_POOL =
        0xA238Dd80C259a9e8C323D1d4e70cfA80B3a39A57;

    /// @notice Uniswap V3 Factory on Base
    address public constant UNISWAP_V3_FACTORY =
        0x33128a8fC17869897dcE68Ed026d694621f6FDfD;

    /// @notice Uniswap V3 Router on Base
    address public constant UNISWAP_V3_ROUTER =
        0x2626664c2603336E57B271c5C0b26F421741e481;

    /// @notice Aerodrome Router on Base
    address public constant AERODROME_ROUTER =
        0xcF77a3Ba9aDBCA6bE756074B5E8A5C91eAc8566D;

    /// @notice Balancer V2 Vault on Base
    address public constant BALANCER_V2_VAULT =
        0xBA12222222228d8Ba445958a75a0704d566BF2C8;

    /// @notice Flashbots Protect Relay on Base (see: https://docs.flashbots.net/flashbots-protect/overview)
    address public constant FLASHBOTS_PROTECT_RELAY_BASE =
        0xA6150ec26435d12EA7C61B1db80BaaF373b8d1e3;

    // ═══════════════════════════════════════════════════════════════════════════
    //  Deployment State
    // ═══════════════════════════════════════════════════════════════════════════

    /// @notice Deployed ArbitrageExecutor instance
    ArbitrageExecutor public executor;

    /// @notice Deployment configuration
    struct DeploymentConfig {
        address admin;
        address executorRole;
        address agentWallet;
        address flashbotsRelay;
        uint256 minProfitThreshold;
        uint256 maxFlashAmount;
        uint256 userSplit;
        uint256 agentSplit;
        uint256 burnSplit;
    }

    DeploymentConfig public config;

    // ═══════════════════════════════════════════════════════════════════════════
    //  Events
    // ═══════════════════════════════════════════════════════════════════════════

    event DeploymentCompleted(
        address indexed executor,
        address indexed admin,
        address indexed agentWallet,
        uint256 timestamp
    );

    // ═══════════════════════════════════════════════════════════════════════════
    //  Script Execution
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Main entry point for Foundry script execution
     * @dev Reads environment variables, validates configuration, deploys contract,
     *      and performs post-deployment verification.
     */
    function run() external {
        console.log(
            unicode"═══════════════════════════════════════════════════════════"
        );
        console.log(unicode"  SentinelOS — ArbitrageExecutor Deployment");
        console.log(unicode"  Target: Base Mainnet (chainId: %s)", BASE_CHAIN_ID);
        console.log(
            unicode"═══════════════════════════════════════════════════════════"
        );

        // ─── Validate chain ───────────────────────────────────────────────
        _validateChain();

        // ─── Load configuration from environment ──────────────────────────
        _loadConfig();

        // ─── Pre-flight checks ────────────────────────────────────────────
        _preFlightChecks();

        // ─── Deploy contract ──────────────────────────────────────────────
        _deploy();

        // ─── Post-deployment verification ─────────────────────────────────
        _verifyDeployment();

        // ─── Log deployment summary ───────────────────────────────────────
        _logDeploymentSummary();

        emit DeploymentCompleted(
            address(executor),
            config.admin,
            config.agentWallet,
            block.timestamp
        );
    }

    // ═══════════════════════════════════════════════════════════════════════════
    //  Internal Functions
    // ═══════════════════════════════════════════════════════════════════════════

    /**
     * @notice Validates that we're on the correct chain
     */
    function _validateChain() internal view {
        uint256 chainId = block.chainid;

        if (chainId == 31337 || chainId == 84532) {
            console.log("  [WARN] Running on test network (chainId: %s)", chainId);
        } else if (chainId == BASE_CHAIN_ID) {
            console.log("  [OK]   Target: Base Mainnet");
        } else {
            console.log("  [WARN] Running on unexpected chain (chainId: %s)", chainId);
        }

        console.log("  [OK]   Chain validation complete");
    }

    /**
     * @notice Loads deployment configuration from environment variables
     */
    function _loadConfig() internal {
        console.log("\n  --- Configuration ---");

        // Admin address (defaults to deployer)
        config.admin = vm.envOr("ADMIN_ADDRESS", msg.sender);
        console.log("  Admin:       %s", config.admin);

        // Executor role address (defaults to admin)
        config.executorRole = vm.envOr("EXECUTOR_ADDRESS", config.admin);
        console.log("  Executor:    %s", config.executorRole);

        // Agent wallet (required)
        config.agentWallet = vm.envOr("AGENT_WALLET", address(0));
        if (config.agentWallet == address(0)) {
            console.log("  [WARN] AGENT_WALLET not set, using admin address");
            config.agentWallet = config.admin;
        }
        console.log("  AgentWallet: %s", config.agentWallet);

        // Flashbots relay (optional, uses default if not set)
        config.flashbotsRelay = vm.envOr(
            "FLASHBOTS_RELAY",
            FLASHBOTS_PROTECT_RELAY_BASE
        );
        console.log("  Flashbots:   %s", config.flashbotsRelay);

        // Profit split configuration
        config.userSplit = vm.envOr("USER_SPLIT_BPS", uint256(8000));
        config.agentSplit = vm.envOr("AGENT_SPLIT_BPS", uint256(1500));
        config.burnSplit = vm.envOr("BURN_SPLIT_BPS", uint256(500));

        require(
            config.userSplit + config.agentSplit + config.burnSplit == 10000,
            "Invalid profit split: must sum to 10000"
        );
        console.log(
            "  ProfitSplit: %s/%s/%s (user/agent/burn)",
            config.userSplit,
            config.agentSplit,
            config.burnSplit
        );

        // Thresholds
        config.minProfitThreshold = vm.envOr(
            "MIN_PROFIT_THRESHOLD",
            uint256(10 * 1e6) // $10 USDC
        );
        config.maxFlashAmount = vm.envOr(
            "MAX_FLASH_AMOUNT",
            uint256(1000 ether)
        );
        console.log(
            "  MinProfit:   %s USDC",
            config.minProfitThreshold / 1e6
        );
        console.log(
            "  MaxFlash:    %s WETH",
            config.maxFlashAmount / 1e18
        );
    }

    /**
     * @notice Performs pre-deployment validation checks
     */
    function _preFlightChecks() internal view {
        console.log("\n  --- Pre-Flight Checks ---");

        // Check that critical addresses are not zero
        require(config.admin != address(0), "Admin cannot be zero address");
        require(
            config.agentWallet != address(0),
            "Agent wallet cannot be zero address"
        );

        // Check that admin has code (EOA or contract) - only on live chains
        if (block.chainid == BASE_CHAIN_ID) {
            require(
                config.admin.balance > 0 || config.admin.code.length > 0,
                "Admin address appears invalid"
            );
        }

        // Validate profit split
        assert(config.userSplit + config.agentSplit + config.burnSplit == 10000);

        console.log("  [OK]   Admin address valid");
        console.log("  [OK]   Agent wallet valid");
        console.log("  [OK]   Profit split valid (%s bps)",
            config.userSplit + config.agentSplit + config.burnSplit);
        console.log("  [OK]   All pre-flight checks passed");
    }

    /**
     * @notice Deploys the ArbitrageExecutor contract
     */
    function _deploy() internal {
        console.log("\n  --- Deployment ---");

        // Start broadcasting transactions
        vm.startBroadcast();

        // Deploy ArbitrageExecutor
        console.log("  Deploying ArbitrageExecutor...");

        executor = new ArbitrageExecutor(
            config.agentWallet,
            config.flashbotsRelay,
            config.admin,
            config.executorRole
        );

        vm.stopBroadcast();

        console.log("  [OK]   ArbitrageExecutor deployed");
        console.log("  Addr:   %s", address(executor));
    }

    /**
     * @notice Verifies the deployment by checking contract state
     */
    function _verifyDeployment() internal view {
        console.log("\n  --- Post-Deployment Verification ---");

        // Verify contract is deployed (has code)
        require(
            address(executor).code.length > 0,
            "Contract deployment failed - no code at address"
        );
        console.log("  [OK]   Contract code deployed");

        // Verify role assignments
        bytes32 adminRole = executor.DEFAULT_ADMIN_ROLE();
        bytes32 executorRole = executor.EXECUTOR_ROLE();

        require(
            executor.hasRole(adminRole, config.admin),
            "Admin role not assigned correctly"
        );
        console.log("  [OK]   Admin role assigned");

        require(
            executor.hasRole(executorRole, config.executorRole),
            "Executor role not assigned correctly"
        );
        console.log("  [OK]   Executor role assigned");

        // Verify configuration
        require(
            executor.agentWallet() == config.agentWallet,
            "Agent wallet mismatch"
        );
        console.log("  [OK]   Agent wallet set");

        require(
            executor.flashbotsRelay() == config.flashbotsRelay,
            "Flashbots relay mismatch"
        );
        console.log("  [OK]   Flashbots relay set");

        // Verify default DEXes are registered
        require(executor.dexCount() >= 3, "Default DEXes not registered");
        console.log(
            "  [OK]   %s DEXes registered",
            executor.dexCount()
        );

        // Verify constants
        require(
            executor.WETH() == WETH,
            "WETH constant mismatch"
        );
        require(
            executor.USDC() == USDC,
            "USDC constant mismatch"
        );
        require(
            executor.AAVE_V3_POOL() == AAVE_V3_POOL,
            "Aave pool constant mismatch"
        );
        console.log("  [OK]   All constants verified");

        // Verify initial counters
        require(
            executor.totalArbitrages() == 0,
            "Total arbitrages should be 0"
        );
        require(
            executor.totalProfitDistributed() == 0,
            "Total profit should be 0"
        );
        console.log("  [OK]   Initial counters are zero");

        console.log("  [OK]   All verifications passed");
    }

    /**
     * @notice Logs deployment summary to console
     */
    function _logDeploymentSummary() internal view {
        console.log(
            unicode"\n═══════════════════════════════════════════════════════════"
        );
        console.log(unicode"  DEPLOYMENT SUMMARY");
        console.log(
            unicode"═══════════════════════════════════════════════════════════"
        );
        console.log("  Contract:       ArbitrageExecutor");
        console.log("  Address:        %s", address(executor));
        console.log("  Network:        Base (chainId: %s)", block.chainid);
        console.log("  Block:          %s", block.number);
        console.log("  Timestamp:      %s", block.timestamp);
        console.log("");
        console.log("  --- Roles ---");
        console.log("  Admin:          %s", config.admin);
        console.log("  Executor:       %s", config.executorRole);
        console.log("  Agent Wallet:   %s", config.agentWallet);
        console.log("");
        console.log("  --- Configuration ---");
        console.log("  Flashbots:      %s", config.flashbotsRelay);
        console.log(
            "  Min Profit:     $%s USDC",
            config.minProfitThreshold / 1e6
        );
        console.log(
            "  Max Flash:      %s WETH",
            config.maxFlashAmount / 1e18
        );
        console.log(
            "  Profit Split:   %s%% / %s%% / %s%% (user/agent/burn)",
            config.userSplit / 100,
            config.agentSplit / 100,
            config.burnSplit / 100
        );
        console.log("");
        console.log("  --- Registered DEXes ---");

        address[] memory dexes = executor.getRegisteredDEXes();
        for (uint256 i = 0; i < dexes.length; i++) {
            console.log(
                "  [%s] %s: %s",
                i,
                executor.dexNames(dexes[i]),
                dexes[i]
            );
        }

        console.log(
            unicode"\n═══════════════════════════════════════════════════════════"
        );
        console.log(unicode"  Deployment Complete!");
        console.log(
            unicode"═══════════════════════════════════════════════════════════"
        );
    }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  Upgrade / Configuration Script
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * @title ConfigureArbitrageExecutor
 * @notice Post-deployment configuration script for ArbitrageExecutor
 * @dev Use this to update settings on an already-deployed contract.
 *
 *  Usage:
 *    ARBITRAGE_EXECUTOR=0x... \
 *    NEW_AGENT_WALLET=0x... \
 *    forge script script/DeployArbitrageExecutor.s.sol:ConfigureArbitrageExecutor \
 *      --rpc-url $BASE_RPC_URL --broadcast -vv
 */
contract ConfigureArbitrageExecutor is Script {
    /// @notice Target ArbitrageExecutor contract
    ArbitrageExecutor public executor;

    function run() external {
        address executorAddress = vm.envAddress("ARBITRAGE_EXECUTOR");
        executor = ArbitrageExecutor(executorAddress);

        console.log("Configuring ArbitrageExecutor at %s", executorAddress);

        vm.startBroadcast();

        // Update agent wallet if provided
        address newAgentWallet = vm.envOr("NEW_AGENT_WALLET", address(0));
        if (newAgentWallet != address(0)) {
            executor.setAgentWallet(newAgentWallet);
            console.log("Updated agent wallet to %s", newAgentWallet);
        }

        // Update min profit threshold if provided
        uint256 newMinProfit = vm.envOr("NEW_MIN_PROFIT", uint256(0));
        if (newMinProfit > 0) {
            executor.setMinProfitThreshold(newMinProfit);
            console.log("Updated min profit threshold to %s", newMinProfit);
        }

        // Update max flash amount if provided
        uint256 newMaxFlash = vm.envOr("NEW_MAX_FLASH", uint256(0));
        if (newMaxFlash > 0) {
            executor.setMaxFlashAmount(newMaxFlash);
            console.log("Updated max flash amount to %s", newMaxFlash);
        }

        // Update profit split if all parts provided
        uint256 newUserSplit = vm.envOr("NEW_USER_SPLIT", uint256(0));
        uint256 newAgentSplit = vm.envOr("NEW_AGENT_SPLIT", uint256(0));
        uint256 newBurnSplit = vm.envOr("NEW_BURN_SPLIT", uint256(0));
        if (newUserSplit > 0 && newAgentSplit > 0) {
            if (newBurnSplit == 0) newBurnSplit = 10000 - newUserSplit - newAgentSplit;
            executor.setProfitSplit(newUserSplit, newAgentSplit, newBurnSplit);
            console.log(
                "Updated profit split to %s/%s/%s",
                newUserSplit,
                newAgentSplit,
                newBurnSplit
            );
        }

        // Update flashbots relay if provided
        address newRelay = vm.envOr("NEW_FLASHBOTS_RELAY", address(0));
        if (newRelay != address(0)) {
            executor.setFlashbotsRelay(newRelay);
            console.log("Updated flashbots relay to %s", newRelay);
        }

        // Pause if PAUSE=true
        bool shouldPause = vm.envOr("PAUSE", false);
        if (shouldPause) {
            executor.pause();
            console.log("Contract paused");
        }

        // Unpause if UNPAUSE=true
        bool shouldUnpause = vm.envOr("UNPAUSE", false);
        if (shouldUnpause) {
            executor.unpause();
            console.log("Contract unpaused");
        }

        vm.stopBroadcast();

        console.log("Configuration complete");
    }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  Emergency Script
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * @title EmergencyArbitrageExecutor
 * @notice Emergency operations script for ArbitrageExecutor
 * @dev Use this for emergency withdrawal or pausing.
 *
 *  Usage:
 *    ARBITRAGE_EXECUTOR=0x... \
 *    EMERGENCY_TOKEN=0x... \
 *    forge script script/DeployArbitrageExecutor.s.sol:EmergencyArbitrageExecutor \
 *      --rpc-url $BASE_RPC_URL --broadcast -vv
 */
contract EmergencyArbitrageExecutor is Script {
    function run() external {
        address executorAddress = vm.envAddress("ARBITRAGE_EXECUTOR");
        ArbitrageExecutor executor = ArbitrageExecutor(executorAddress);

        console.log("Emergency operations on ArbitrageExecutor at %s", executorAddress);

        vm.startBroadcast();

        // Emergency pause
        bool emergencyPause = vm.envOr("EMERGENCY_PAUSE", false);
        if (emergencyPause) {
            executor.pause();
            console.log("EMERGENCY: Contract paused");
        }

        // Emergency withdrawal
        address withdrawToken = vm.envOr("EMERGENCY_TOKEN", address(0));
        if (withdrawToken != address(0)) {
            executor.emergencyWithdraw(withdrawToken);
            console.log("EMERGENCY: Withdrew tokens from %s", withdrawToken);
        }

        vm.stopBroadcast();

        console.log("Emergency operations complete");
    }
}
