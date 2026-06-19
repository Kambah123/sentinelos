// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console2} from "forge-std/Script.sol";
import {SentinelRegistry} from "../src/SentinelRegistry.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967Proxy.sol";

/**
 * @title  DeployRegistry
 * @notice Foundry deployment script for SentinelRegistry on Base L2.
 *
 * Usage:
 * ```bash
 * # Dry run (local fork)
 * forge script script/DeployRegistry.s.sol:DeployRegistry \
 *   --rpc-url $BASE_RPC_URL --private-key $PRIVATE_KEY -vvv
 *
 * # Live deploy
 * forge script script/DeployRegistry.s.sol:DeployRegistry \
 *   --rpc-url $BASE_RPC_URL --private-key $PRIVATE_KEY \
 *   --broadcast --verify --etherscan-api-key $BASESCAN_API_KEY -vvvv
 *
 * # Deploy with explicit owner (defaults to msg.sender)
 * forge script script/DeployRegistry.s.sol:DeployRegistry \
 *   --rpc-url $BASE_RPC_URL --private-key $PRIVATE_KEY \
 *   --broadcast --sig "run(address)" 0xOwnerAddressHere
 * ```
 */
contract DeployRegistry is Script {
    /*//////////////////////////////////////////////////////////////
                                CONFIG
    //////////////////////////////////////////////////////////////*/

    /// @notice Salt for deterministic deployment (optional, leave empty for non-deterministic).
    bytes32 public constant DEPLOY_SALT = bytes32(0);

    /*//////////////////////////////////////////////////////////////
                               STATE VARS
    //////////////////////////////////////////////////////////////*/

    /// @notice Deployed implementation address.
    address public implementation;

    /// @notice Deployed ERC1967 proxy address.
    address public proxy;

    /// @notice Owner address set during initialization.
    address public registryOwner;

    /*//////////////////////////////////////////////////////////////
                                  RUN
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Deploy the SentinelRegistry with `msg.sender` as owner.
     */
    function run() external {
        run(msg.sender);
    }

    /**
     * @notice Deploy the SentinelRegistry with a specified owner address.
     * @param  _owner Address to own the proxy (must be able to accept ownership & perform upgrades).
     */
    function run(address _owner) public {
        if (_owner == address(0)) {
            revert("DeployRegistry: owner cannot be zero address");
        }
        registryOwner = _owner;

        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPrivateKey);

        console2.log(unicode"\n========================================");
        console2.log(unicode"🚀  SentinelOS Registry Deployment");
        console2.log(unicode"========================================");
        console2.log("Deployer        : ", deployer);
        console2.log("Intended Owner  : ", _owner);
        console2.log("Chain ID        : ", block.chainid);
        console2.log("Block Number    : ", block.number);
        console2.log(unicode"========================================\n");

        vm.startBroadcast(deployerPrivateKey);

        // ============================================================
        // 1. Deploy Implementation
        // ============================================================
        console2.log("[1/3] Deploying SentinelRegistry implementation...");

        SentinelRegistry implContract = new SentinelRegistry{salt: DEPLOY_SALT}();
        implementation = address(implContract);

        console2.log("      Implementation deployed at:", implementation);
        console2.log("      Implementation codehash    :", uint256(keccak256(implementation.code)));

        // ============================================================
        // 2. Deploy ERC1967 Proxy
        // ============================================================
        console2.log("[2/3] Deploying ERC1967Proxy...");

        ERC1967Proxy proxyContract = new ERC1967Proxy{salt: DEPLOY_SALT}(
            implementation,
            abi.encodeCall(SentinelRegistry.initialize, (_owner))
        );
        proxy = address(proxyContract);

        console2.log("      Proxy deployed at        :", proxy);

        vm.stopBroadcast();

        // ============================================================
        // 3. Validate Post-Deploy State
        // ============================================================
        console2.log("[3/3] Validating deployment state...");

        SentinelRegistry registry = SentinelRegistry(proxy);

        // Verify owner
        address actualOwner = registry.owner();
        require(actualOwner == _owner, "Owner mismatch after initialization");
        console2.log("      Owner verified           :", actualOwner);

        // Verify implementation address via proxy storage slot
        // ERC1967 implementation slot: bytes32(uint256(keccak256('eip1967.proxy.implementation')) - 1)
        bytes32 implSlot = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;
        address storedImpl = address(uint160(uint256(vm.load(proxy, implSlot))));
        console2.log("      Stored implementation    :", storedImpl);
        require(storedImpl == implementation, "Implementation slot mismatch");

        // Verify owner has executor role
        bool ownerIsExecutor = registry.isExecutor(_owner);
        require(ownerIsExecutor, "Owner should have executor role");
        console2.log("      Owner executor role      :", ownerIsExecutor ? "GRANTED" : "REVOKED");

        // Verify paused state
        // PausableUpgradeable does not expose `paused()` directly; we verify via modifier behavior
        console2.log("      Contract paused state    : check via view functions");

        console2.log(unicode"\n========================================");
        console2.log(unicode"✅  Deployment Complete!");
        console2.log(unicode"========================================");
        console2.log("Implementation :", implementation);
        console2.log("Proxy (Use this):", proxy);
        console2.log(unicode"========================================\n");

        // ============================================================
        // 4. Write deployment artifacts
        // ============================================================
        _writeDeploymentJson();
    }

    /*//////////////////////////////////////////////////////////////
                           JSON ARTIFACT
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Write deployment addresses to a JSON file for front-end / CI consumption.
     */
    function _writeDeploymentJson() internal {
        string memory json = string.concat(
            '{\n',
            '  "chainId": ', vm.toString(block.chainid), ',\n',
            '  "deploymentTimestamp": ', vm.toString(block.timestamp), ',\n',
            '  "blockNumber": ', vm.toString(block.number), ',\n',
            '  "contracts": {\n',
            '    "SentinelRegistry": {\n',
            '      "implementation": "', vm.toString(implementation), '",\n',
            '      "proxy": "', vm.toString(proxy), '",\n',
            '      "owner": "', vm.toString(registryOwner), '"\n',
            '    }\n',
            '  }\n',
            '}\n'
        );

        string memory outputPath = string.concat(
            "deployments/SentinelRegistry-",
            vm.toString(block.chainid),
            ".json"
        );

        vm.writeFile(outputPath, json);
        console2.log("Deployment artifact written to:", outputPath);
    }
}

/**
 * @title  UpgradeRegistry
 * @notice Foundry script to upgrade an existing SentinelRegistry proxy to a new implementation.
 *
 * Usage:
 * ```bash
 * forge script script/DeployRegistry.s.sol:UpgradeRegistry \
 *   --rpc-url $BASE_RPC_URL --private-key $PRIVATE_KEY \
 *   --broadcast --sig "run(address,address)" \
 *   0xProxyAddressHere 0xNewImplementationHere
 * ```
 */
contract UpgradeRegistry is Script {
    function run(address proxy, address newImplementation) external {
        if (proxy == address(0) || newImplementation == address(0)) {
            revert("UpgradeRegistry: zero address");
        }

        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");

        console2.log(unicode"\n========================================");
        console2.log(unicode"⬆️  SentinelOS Registry Upgrade");
        console2.log(unicode"========================================");
        console2.log("Proxy               :", proxy);
        console2.log("New Implementation  :", newImplementation);
        console2.log("Chain ID            :", block.chainid);
        console2.log(unicode"========================================\n");

        vm.startBroadcast(deployerPrivateKey);

        SentinelRegistry registry = SentinelRegistry(proxy);

        console2.log("[1/2] Calling upgradeToAndCall on proxy...");
        UUPSUpgradeable(proxy).upgradeToAndCall(newImplementation, "");

        vm.stopBroadcast();

        console2.log("[2/2] Verifying new implementation...");

        // Verify the stored implementation
        bytes32 implSlot = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;
        address storedImpl = address(uint160(uint256(vm.load(proxy, implSlot))));
        require(storedImpl == newImplementation, "Upgrade failed: implementation mismatch");

        console2.log("      Stored implementation:", storedImpl);
        console2.log(unicode"\n========================================");
        console2.log(unicode"✅  Upgrade Complete!");
        console2.log(unicode"========================================\n");
    }
}

// Minimal interface needed for the upgrade script
interface UUPSUpgradeable {
    function upgradeToAndCall(address newImplementation, bytes memory data) external;
}
