// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {SentinelOSToken} from "../src/SentinelOSToken.sol";

/**
 * @title  DeployToken
 * @notice Foundry deployment script for SentinelOSToken on Base.
 * @dev    Usage:
 *         ── Base Sepolia (testnet) ──
 *         forge script script/DeployToken.s.sol:DeployToken \
 *           --rpc-url $BASE_SEPOLIA_RPC \
 *           --private-key $PRIVATE_KEY \
 *           --broadcast \
 *           --verify \
 *           --verifier-url https://api-sepolia.basescan.org/api \
 *           --etherscan-api-key $BASESCAN_API_KEY \
 *           -vvvv
 *
 *         ── Base Mainnet ──
 *         forge script script/DeployToken.s.sol:DeployToken \
 *           --rpc-url $BASE_MAINNET_RPC \
 *           --private-key $PRIVATE_KEY \
 *           --broadcast \
 *           --verify \
 *           --verifier-url https://api.basescan.org/api \
 *           --etherscan-api-key $BASESCAN_API_KEY \
 *           -vvvv
 *
 *         ── Local Anvil (dry-run) ──
 *         forge script script/DeployToken.s.sol:DeployToken \
 *           --rpc-url http://localhost:8545 \
 *           --private-key $ANVIL_PRIVATE_KEY \
 *           -vvvv
 */
contract DeployToken is Script {
    /*//////////////////////////////////////////////////////////////
                           CONFIGURATION
    //////////////////////////////////////////////////////////////*/

    /// @notice Name of the token.
    string public constant TOKEN_NAME = "SentinelOS";

    /// @notice Symbol of the token.
    string public constant TOKEN_SYMBOL = "SENTINEL";

    /// @notice Total supply: 1 000 000 000 tokens with 18 decimals.
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 * 10 ** 18;

    /*//////////////////////////////////////////////////////////////
                                STATE
    //////////////////////////////////////////////////////////////*/

    /// @notice Deployed token contract reference.
    SentinelOSToken public token;

    /*//////////////////////////////////////////////////////////////
                                ERRORS
    //////////////////////////////////////////////////////////////*/

    /// @dev Thrown when required environment variable is not set.
    error DeployToken__MissingEnv(string varName);

    /// @dev Thrown when deployment returns zero address.
    error DeployToken__DeploymentFailed();

    /*//////////////////////////////////////////////////////////////
                                SCRIPT
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Execute the deployment sequence.
     * @dev    Steps:
     *         1. Read configuration from environment.
     *         2. Deploy SentinelOSToken with deployer + initial agent wallet.
     *         3. Optionally update agent wallet from env.
     *         4. Verify deployment state.
     *         5. Log all deployed addresses and parameters.
     */
    function run() external {
        // -----------------------------------------------------------------
        // Read environment configuration
        // -----------------------------------------------------------------

        // DEPLOYER is the tx.origin / msg.sender with the private key.
        // This address receives 100 % of the initial supply AND ownership.
        address deployer = msg.sender;

        // AGENT_WALLET: the address that receives 0.5 % trading fees.
        // This funds AI compute credits on Virtuals Protocol.
        // Set via environment variable, or defaults to deployer.
        address agentWallet = _envOrDefaultAddress("AGENT_WALLET", deployer);

        // Optionally set a different agent wallet post-deployment.
        address agentWalletPostDeploy = vm.envOr("AGENT_WALLET_POST_DEPLOY", address(0));

        // Verify we have a valid agent wallet.
        if (agentWallet == address(0)) {
            revert DeployToken__MissingEnv("AGENT_WALLET");
        }

        // -----------------------------------------------------------------
        // Pre-deployment logging
        // -----------------------------------------------------------------
        console2.log(unicode"╔══════════════════════════════════════════════════════════════╗");
        console2.log(unicode"║       🛡️  SENTINEL OS TOKEN DEPLOYMENT                       ║");
        console2.log(unicode"╠══════════════════════════════════════════════════════════════╣");
        console2.log("  Network  : ", _getChainName());
        console2.log("  Chain ID : ", block.chainid);
        console2.log("  Deployer : ", deployer);
        console2.log("  Agent    : ", agentWallet);
        console2.log("  Supply   : ", TOTAL_SUPPLY / 1e18, " SENTINEL");
        console2.log(unicode"╚══════════════════════════════════════════════════════════════╝");

        // -----------------------------------------------------------------
        // Start broadcasting
        // -----------------------------------------------------------------
        vm.startBroadcast();

        // -----------------------------------------------------------------
        // Step 1: Deploy SentinelOSToken
        // -----------------------------------------------------------------
        console2.log("");
        console2.log("[1/3] Deploying SentinelOSToken...");

        token = new SentinelOSToken(deployer, agentWallet);

        if (address(token) == address(0)) {
            revert DeployToken__DeploymentFailed();
        }

        console2.log("  ✓ Token deployed at    : ", address(token));
        console2.log("  ✓ Owner                : ", token.owner());
        console2.log("  ✓ Agent Wallet         : ", token.agentWallet());
        console2.log("  ✓ Fee Enabled          : ", token.feeEnabled());
        console2.log("  ✓ Total Supply         : ", token.totalSupply() / 1e18, " SENTINEL");
        console2.log("  ✓ Deployer Balance     : ", token.balanceOf(deployer) / 1e18, " SENTINEL");

        // -----------------------------------------------------------------
        // Step 2: Optionally update agent wallet post-deployment
        // -----------------------------------------------------------------
        if (agentWalletPostDeploy != address(0) && agentWalletPostDeploy != agentWallet) {
            console2.log("");
            console2.log("[2/3] Updating agent wallet post-deployment...");
            token.setAgentWallet(agentWalletPostDeploy);
            console2.log("  ✓ New Agent Wallet     : ", token.agentWallet());
        } else {
            console2.log("");
            console2.log("[2/3] Skipping agent wallet update (not configured or same)");
        }

        // -----------------------------------------------------------------
        // Step 3: Verify deployment state
        // -----------------------------------------------------------------
        console2.log("");
        console2.log("[3/3] Verifying deployment state...");

        // Verify total supply
        require(token.totalSupply() == TOTAL_SUPPLY, "Total supply mismatch");
        console2.log("  ✓ Total supply verified: ", token.totalSupply());

        // Verify deployer balance == total supply
        require(token.balanceOf(deployer) == TOTAL_SUPPLY, "Deployer balance mismatch");
        console2.log("  ✓ Deployer balance verified");

        // Verify ownership
        require(token.owner() == deployer, "Owner mismatch");
        console2.log("  ✓ Ownership verified");

        // Verify agent wallet
        require(token.agentWallet() == agentWalletPostDeploy != address(0) ? agentWalletPostDeploy : agentWallet, "Agent wallet mismatch");
        console2.log("  ✓ Agent wallet verified");

        // Verify fees enabled
        require(token.feeEnabled(), "Fees not enabled");
        console2.log("  ✓ Fees enabled");

        // Verify name and symbol
        require(keccak256(bytes(token.name())) == keccak256(bytes(TOKEN_NAME)), "Name mismatch");
        require(keccak256(bytes(token.symbol())) == keccak256(bytes(TOKEN_SYMBOL)), "Symbol mismatch");
        console2.log("  ✓ Token metadata verified");

        // Verify deployer is fee exempt
        require(token.isFeeExempt(deployer), "Deployer not exempt");
        console2.log("  ✓ Deployer fee exemption verified");

        // Verify contract is fee exempt
        require(token.isFeeExempt(address(token)), "Contract not exempt");
        console2.log("  ✓ Contract fee exemption verified");

        vm.stopBroadcast();

        // -----------------------------------------------------------------
        // Post-deployment summary
        // -----------------------------------------------------------------
        console2.log("");
        console2.log(unicode"╔══════════════════════════════════════════════════════════════╗");
        console2.log(unicode"║                 DEPLOYMENT COMPLETE ✅                        ║");
        console2.log(unicode"╠══════════════════════════════════════════════════════════════╣");
        console2.log("  Token Contract    : ", address(token));
        console2.log("  Name              : ", token.name());
        console2.log("  Symbol            : ", token.symbol());
        console2.log("  Decimals          : ", token.decimals());
        console2.log("  Total Supply      : ", token.totalSupply());
        console2.log("  Owner             : ", token.owner());
        console2.log("  Agent Wallet      : ", token.agentWallet());
        console2.log("  Fee Enabled       : ", token.feeEnabled());
        console2.log("  Deployer Balance  : ", token.balanceOf(deployer));
        console2.log(unicode"╠══════════════════════════════════════════════════════════════╣");
        console2.log("  Explorer URL      : ", _getExplorerUrl(address(token)));
        console2.log(unicode"╚══════════════════════════════════════════════════════════════╝");

        // -----------------------------------------------------------------
        // Write deployment artifact
        // -----------------------------------------------------------------
        _writeDeploymentArtifact(
            deployer,
            agentWalletPostDeploy != address(0) ? agentWalletPostDeploy : agentWallet,
            address(token)
        );
    }

    /*//////////////////////////////////////////////////////////////
                           HELPER FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Read an environment variable as an address, or return default.
     * @param  envVar       Name of the environment variable.
     * @param  defaultAddr  Fallback address if env var not set.
     * @return addr         Resolved address.
     */
    function _envOrDefaultAddress(
        string memory envVar,
        address defaultAddr
    ) internal view returns (address addr) {
        try vm.envAddress(envVar) returns (address a) {
            addr = a;
        } catch {
            addr = defaultAddr;
        }
    }

    /**
     * @notice Get the human-readable chain name.
     * @return name Chain name string.
     */
    function _getChainName() internal view returns (string memory name) {
        uint256 chainId = block.chainid;
        if (chainId == 8453) return "Base Mainnet";
        if (chainId == 84532) return "Base Sepolia";
        if (chainId == 31337) return "Anvil Local";
        if (chainId == 1) return "Ethereum Mainnet";
        if (chainId == 11155111) return "Ethereum Sepolia";
        return "Unknown";
    }

    /**
     * @notice Get the block explorer URL for the deployed contract.
     * @param  tokenAddr  The deployed token address.
     * @return url        Explorer URL string.
     */
    function _getExplorerUrl(address tokenAddr) internal view returns (string memory url) {
        uint256 chainId = block.chainid;
        if (chainId == 8453) {
            return string.concat("https://basescan.org/address/", vm.toString(tokenAddr));
        }
        if (chainId == 84532) {
            return string.concat("https://sepolia.basescan.org/address/", vm.toString(tokenAddr));
        }
        if (chainId == 1) {
            return string.concat("https://etherscan.io/address/", vm.toString(tokenAddr));
        }
        if (chainId == 11155111) {
            return string.concat("https://sepolia.etherscan.io/address/", vm.toString(tokenAddr));
        }
        return "N/A (local or unknown network)";
    }

    /**
     * @notice Write a JSON deployment artifact for frontend/tooling consumption.
     * @param  deployer     The deployer address.
     * @param  agentWallet  The configured agent wallet.
     * @param  tokenAddr    The deployed token address.
     */
    function _writeDeploymentArtifact(
        address deployer,
        address agentWallet,
        address tokenAddr
    ) internal {
        string memory artifact = string.concat(
            '{\n',
            '  "chainId": ', vm.toString(block.chainid), ',\n',
            '  "chainName": "', _getChainName(), '",\n',
            '  "timestamp": ', vm.toString(block.timestamp), ',\n',
            '  "deployer": "', vm.toString(deployer), '",\n',
            '  "agentWallet": "', vm.toString(agentWallet), '",\n',
            '  "token": {\n',
            '    "address": "', vm.toString(tokenAddr), '",\n',
            '    "name": "', token.name(), '",\n',
            '    "symbol": "', token.symbol(), '",\n',
            '    "decimals": ', vm.toString(token.decimals()), ',\n',
            '    "totalSupply": "', vm.toString(token.totalSupply()), '"\n',
            '  }\n',
            '}'
        );

        // Write to broadcast directory
        string memory filename = string.concat(
            "./broadcast/SentinelOS_",
            _getChainName(),
            "_",
            vm.toString(block.timestamp),
            ".json"
        );

        vm.writeFile(filename, artifact);
        console2.log("");
        console2.log("  Deployment artifact written to: ", filename);
    }
}
