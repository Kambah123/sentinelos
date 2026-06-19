// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import {Ownable2StepUpgradeable} from "@openzeppelin/contracts-upgradeable/access/Ownable2StepUpgradeable.sol";
import {PausableUpgradeable} from "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import {ReentrancyGuardUpgradeable} from "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";
import {EnumerableSet} from "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";

/**
 * @title  SentinelRegistry
 * @notice Agent identity and reputation registry for SentinelOS on Base.
 * @dev    UUPS-upgradeable, pausable, with role-based access control.
 *
 *         This contract registers SentinelOS agents on-chain (with Virtuals Protocol
 *         integration hooks), stores mutable off-chain metadata pointers, manages
 *         per-agent service catalogues, and tracks a simple on-chain reputation
 *         score used by the broader SentinelOS coordinator.
 */
contract SentinelRegistry is
    Initializable,
    UUPSUpgradeable,
    Ownable2StepUpgradeable,
    PausableUpgradeable,
    ReentrancyGuardUpgradeable
{
    using EnumerableSet for EnumerableSet.AddressSet;

    /*//////////////////////////////////////////////////////////////
                               CONSTANTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Reputation awarded for a successful action.
    uint256 public constant REP_SUCCESS = 10;

    /// @notice Reputation deducted for a failed action.
    uint256 public constant REP_FAILURE = 25;

    /// @notice Role allowed to mutate agent reputation scores.
    bytes32 public constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");

    /*//////////////////////////////////////////////////////////////
                                 STRUCTS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice On-chain record for a registered SentinelOS agent.
     * @param  name         Human-readable agent name.
     * @param  description  Short description of the agent's purpose.
     * @param  endpoint     ACP (Agent Communication Protocol) service endpoint URI.
     * @param  token        ERC-20 token address representing the agent (Virtuals Protocol).
     * @param  vault        Vault / treasury address for the agent.
     * @param  owner        Agent owner (can update metadata & services).
     * @param  reputation   Cumulative reputation score (default 100 at registration).
     * @param  registeredAt Block timestamp of registration.
     * @param  isActive     Whether the agent is currently active.
     * @param  services     List of service IDs offered by this agent.
     */
    struct Agent {
        string name;
        string description;
        string endpoint;
        address token;
        address vault;
        address owner;
        uint256 reputation;
        uint256 registeredAt;
        bool isActive;
        string[] services;
    }

    /**
     * @notice Definition of a service offered by an agent.
     * @param  id          Unique service identifier (e.g., "service-001").
     * @param  name        Human-readable service name.
     * @param  description Service description.
     * @param  price       Price in wei (or token units) for the service.
     * @param  isActive    Whether the service is currently offered.
     */
    struct Service {
        string id;
        string name;
        string description;
        uint256 price;
        bool isActive;
    }

    /*//////////////////////////////////////////////////////////////
                                 STORAGE
    //////////////////////////////////////////////////////////////*/

    /// @notice Registered agents keyed by their on-chain address.
    mapping(address => Agent) private _agents;

    /// @notice Service definitions keyed by composite key: agent => serviceId.
    mapping(address => mapping(string => Service)) private _services;

    /// @notice O(1) set of all registered agent addresses.
    EnumerableSet.AddressSet private _agentSet;

    /// @notice Executor role holders: address => hasRole.
    mapping(address => bool) private _executors;

    /*//////////////////////////////////////////////////////////////
                                 EVENTS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Emitted when a new agent is registered.
     * @param  agentAddress Address of the registered agent.
     * @param  name         Agent name.
     * @param  token        Associated token address.
     * @param  timestamp    Registration block timestamp.
     */
    event AgentRegistered(
        address indexed agentAddress,
        string name,
        address token,
        uint256 timestamp
    );

    /**
     * @notice Emitted when an agent's metadata field is updated.
     * @param  agentAddress Address of the agent.
     * @param  field        Name of the updated field (e.g., "name", "endpoint").
     * @param  value        New value for the field.
     */
    event MetadataUpdated(
        address indexed agentAddress,
        string field,
        string value
    );

    /**
     * @notice Emitted when an agent's reputation changes.
     * @param  agentAddress Address of the agent.
     * @param  delta        Change applied (positive or negative).
     * @param  newScore     Updated reputation score.
     */
    event ReputationChanged(
        address indexed agentAddress,
        int256 delta,
        uint256 newScore
    );

    /**
     * @notice Emitted when a service is added to an agent.
     * @param  agentAddress Address of the agent.
     * @param  serviceId    Unique identifier of the service.
     * @param  serviceName  Human-readable service name.
     */
    event ServiceAdded(
        address indexed agentAddress,
        string serviceId,
        string serviceName
    );

    /**
     * @notice Emitted when a service is removed from an agent.
     * @param  agentAddress Address of the agent.
     * @param  serviceId    Unique identifier of the removed service.
     */
    event ServiceRemoved(
        address indexed agentAddress,
        string serviceId
    );

    /**
     * @notice Emitted when the proxy implementation is upgraded.
     * @param  proxy                Proxy contract address.
     * @param  newImplementation    New implementation address.
     */
    event AgentUpgraded(
        address indexed proxy,
        address indexed newImplementation
    );

    /*//////////////////////////////////////////////////////////////
                                 ERRORS
    //////////////////////////////////////////////////////////////*/

    error SentinelRegistry__AgentAlreadyRegistered(address agent);
    error SentinelRegistry__AgentNotRegistered(address agent);
    error SentinelRegistry__NotAgentOwner(address caller);
    error SentinelRegistry__NotExecutor(address caller);
    error SentinelRegistry__ZeroAddress();
    error SentinelRegistry__EmptyString(string field);
    error SentinelRegistry__ServiceAlreadyExists(string serviceId);
    error SentinelRegistry__ServiceNotFound(string serviceId);
    error SentinelRegistry__InvalidPagination(uint256 offset, uint256 limit);
    error SentinelRegistry__AgentInactive(address agent);
    error SentinelRegistry__AlreadyExecutor(address account);
    error SentinelRegistry__NotAnExecutor(address account);
    error SentinelRegistry__CannotRenounceOwnership();

    /*//////////////////////////////////////////////////////////////
                               MODIFIERS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Restricts function access to the owner of a registered agent.
     */
    modifier onlyAgentOwner(address agentAddress) {
        if (!_agentSet.contains(agentAddress)) {
            revert SentinelRegistry__AgentNotRegistered(agentAddress);
        }
        if (_agents[agentAddress].owner != msg.sender) {
            revert SentinelRegistry__NotAgentOwner(msg.sender);
        }
        _;
    }

    /**
     * @notice Restricts function access to addresses with EXECUTOR_ROLE.
     */
    modifier onlyExecutor() {
        if (!_executors[msg.sender]) {
            revert SentinelRegistry__NotExecutor(msg.sender);
        }
        _;
    }

    /*//////////////////////////////////////////////////////////////
                              CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /*//////////////////////////////////////////////////////////////
                              INITIALIZER
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Initializes the proxy instance.
     * @param  initialOwner Address to set as the contract owner.
     */
    function initialize(address initialOwner) external initializer {
        if (initialOwner == address(0)) revert SentinelRegistry__ZeroAddress();

        __Ownable2Step_init();
        __UUPSUpgradeable_init();
        __Pausable_init();
        __ReentrancyGuard_init();

        _transferOwnership(initialOwner);

        // Grant executor role to owner by default (can be revoked later).
        _executors[initialOwner] = true;
    }

    /*//////////////////////////////////////////////////////////////
                           AGENT REGISTRATION
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Register a new SentinelOS agent.
     * @param  _name        Human-readable agent name.
     * @param  _description Short description of the agent.
     * @param  _endpoint    ACP service endpoint URI.
     * @param  _token       ERC-20 token address (Virtuals Protocol integration).
     * @param  _vault       Vault / treasury address.
     */
    function registerAgent(
        string calldata _name,
        string calldata _description,
        string calldata _endpoint,
        address _token,
        address _vault
    ) external whenNotPaused nonReentrant {
        address agentAddress = msg.sender;

        if (_agentSet.contains(agentAddress)) {
            revert SentinelRegistry__AgentAlreadyRegistered(agentAddress);
        }
        if (bytes(_name).length == 0) revert SentinelRegistry__EmptyString("name");
        if (bytes(_endpoint).length == 0) revert SentinelRegistry__EmptyString("endpoint");
        if (_token == address(0) || _vault == address(0)) {
            revert SentinelRegistry__ZeroAddress();
        }

        Agent storage agent = _agents[agentAddress];
        agent.name = _name;
        agent.description = _description;
        agent.endpoint = _endpoint;
        agent.token = _token;
        agent.vault = _vault;
        agent.owner = agentAddress;
        agent.reputation = 100; // default starting reputation
        agent.registeredAt = block.timestamp;
        agent.isActive = true;

        _agentSet.add(agentAddress);

        emit AgentRegistered(agentAddress, _name, _token, block.timestamp);
    }

    /*//////////////////////////////////////////////////////////////
                           METADATA MANAGEMENT
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Update a single metadata field for the calling agent.
     * @param  field Name of the field to update ("name", "description", "endpoint", "token", "vault").
     * @param  value New value for the field (address fields encoded as hex string).
     */
    function updateMetadata(
        string calldata field,
        string calldata value
    ) external onlyAgentOwner(msg.sender) whenNotPaused {
        Agent storage agent = _agents[msg.sender];

        if (keccak256(bytes(field)) == keccak256(bytes("name"))) {
            if (bytes(value).length == 0) revert SentinelRegistry__EmptyString("name");
            agent.name = value;
        } else if (keccak256(bytes(field)) == keccak256(bytes("description"))) {
            agent.description = value;
        } else if (keccak256(bytes(field)) == keccak256(bytes("endpoint"))) {
            if (bytes(value).length == 0) revert SentinelRegistry__EmptyString("endpoint");
            agent.endpoint = value;
        } else {
            revert SentinelRegistry__EmptyString(field);
        }

        emit MetadataUpdated(msg.sender, field, value);
    }

    /**
     * @notice Update the token address for the calling agent.
     * @param  newToken New ERC-20 token address.
     */
    function updateToken(address newToken) external onlyAgentOwner(msg.sender) whenNotPaused {
        if (newToken == address(0)) revert SentinelRegistry__ZeroAddress();
        _agents[msg.sender].token = newToken;
        emit MetadataUpdated(msg.sender, "token", _toAsciiString(newToken));
    }

    /**
     * @notice Update the vault address for the calling agent.
     * @param  newVault New vault / treasury address.
     */
    function updateVault(address newVault) external onlyAgentOwner(msg.sender) whenNotPaused {
        if (newVault == address(0)) revert SentinelRegistry__ZeroAddress();
        _agents[msg.sender].vault = newVault;
        emit MetadataUpdated(msg.sender, "vault", _toAsciiString(newVault));
    }

    /*//////////////////////////////////////////////////////////////
                           SERVICE MANAGEMENT
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Add a new service to the calling agent's catalogue.
     * @param  serviceId   Unique identifier for the service.
     * @param  serviceName Human-readable service name.
     * @param  _description Service description.
     * @param  price       Price in wei (or token units).
     */
    function addService(
        string calldata serviceId,
        string calldata serviceName,
        string calldata _description,
        uint256 price
    ) external onlyAgentOwner(msg.sender) whenNotPaused {
        Agent storage agent = _agents[msg.sender];
        if (!agent.isActive) revert SentinelRegistry__AgentInactive(msg.sender);
        if (bytes(serviceId).length == 0) revert SentinelRegistry__EmptyString("serviceId");
        if (bytes(serviceName).length == 0) revert SentinelRegistry__EmptyString("serviceName");
        if (_services[msg.sender][serviceId].isActive) {
            revert SentinelRegistry__ServiceAlreadyExists(serviceId);
        }

        _services[msg.sender][serviceId] = Service({
            id: serviceId,
            name: serviceName,
            description: _description,
            price: price,
            isActive: true
        });

        agent.services.push(serviceId);

        emit ServiceAdded(msg.sender, serviceId, serviceName);
    }

    /**
     * @notice Remove a service from the calling agent's catalogue.
     * @param  serviceId Unique identifier of the service to remove.
     */
    function removeService(
        string calldata serviceId
    ) external onlyAgentOwner(msg.sender) whenNotPaused {
        if (!_services[msg.sender][serviceId].isActive) {
            revert SentinelRegistry__ServiceNotFound(serviceId);
        }

        _services[msg.sender][serviceId].isActive = false;

        // Remove from the array (swap-and-pop for gas efficiency).
        Agent storage agent = _agents[msg.sender];
        string[] storage svcList = agent.services;
        uint256 len = svcList.length;
        for (uint256 i; i < len; ) {
            if (keccak256(bytes(svcList[i])) == keccak256(bytes(serviceId))) {
                svcList[i] = svcList[len - 1];
                svcList.pop();
                break;
            }
            unchecked { ++i; }
        }

        emit ServiceRemoved(msg.sender, serviceId);
    }

    /*//////////////////////////////////////////////////////////////
                           REPUTATION LOGIC
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Update an agent's reputation score.
     * @dev    Callable only by the EXECUTOR_ROLE.
     * @param  agent Address of the agent whose reputation is being updated.
     * @param  delta Change in reputation (positive = increase, negative = decrease).
     */
    function updateReputation(
        address agent,
        int256 delta
    ) external onlyExecutor whenNotPaused {
        if (!_agentSet.contains(agent)) {
            revert SentinelRegistry__AgentNotRegistered(agent);
        }

        Agent storage a = _agents[agent];

        if (delta > 0) {
            a.reputation += uint256(delta);
        } else if (delta < 0) {
            uint256 deduction = uint256(-delta);
            a.reputation = a.reputation > deduction ? a.reputation - deduction : 0;
        }

        emit ReputationChanged(agent, delta, a.reputation);
    }

    /**
     * @notice Record a successful action for an agent (increases reputation by +10).
     * @dev    Convenience wrapper callable only by EXECUTOR_ROLE.
     * @param  agent Address of the agent.
     */
    function recordSuccess(address agent) external onlyExecutor whenNotPaused {
        if (!_agentSet.contains(agent)) revert SentinelRegistry__AgentNotRegistered(agent);

        Agent storage a = _agents[agent];
        a.reputation += REP_SUCCESS;

        emit ReputationChanged(agent, int256(REP_SUCCESS), a.reputation);
    }

    /**
     * @notice Record a failed action for an agent (decreases reputation by -25).
     * @dev    Convenience wrapper callable only by EXECUTOR_ROLE.
     * @param  agent Address of the agent.
     */
    function recordFailure(address agent) external onlyExecutor whenNotPaused {
        if (!_agentSet.contains(agent)) revert SentinelRegistry__AgentNotRegistered(agent);

        Agent storage a = _agents[agent];
        a.reputation = a.reputation > REP_FAILURE ? a.reputation - REP_FAILURE : 0;

        emit ReputationChanged(agent, -int256(REP_FAILURE), a.reputation);
    }

    /*//////////////////////////////////////////////////////////////
                         AGENT STATE MANAGEMENT
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Deactivate the calling agent (owner only).
     * @dev    Deactivated agents cannot offer services.
     */
    function deactivateAgent() external onlyAgentOwner(msg.sender) whenNotPaused {
        _agents[msg.sender].isActive = false;
    }

    /**
     * @notice Reactivate the calling agent (owner only).
     */
    function reactivateAgent() external onlyAgentOwner(msg.sender) whenNotPaused {
        _agents[msg.sender].isActive = true;
    }

    /*//////////////////////////////////////////////////////////////
                            VIEW FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Retrieve full Agent data for a given address.
     * @param  agent Address of the registered agent.
     * @return       Agent struct.
     */
    function getAgent(address agent) external view returns (Agent memory) {
        if (!_agentSet.contains(agent)) revert SentinelRegistry__AgentNotRegistered(agent);
        return _agents[agent];
    }

    /**
     * @notice Retrieve service details for a specific agent service.
     * @param  agent     Address of the agent.
     * @param  serviceId Unique identifier of the service.
     * @return           Service struct.
     */
    function getService(address agent, string calldata serviceId) external view returns (Service memory) {
        if (!_agentSet.contains(agent)) revert SentinelRegistry__AgentNotRegistered(agent);
        return _services[agent][serviceId];
    }

    /**
     * @notice Get the total number of registered agents.
     * @return Total count.
     */
    function getAgentCount() external view returns (uint256) {
        return _agentSet.length();
    }

    /**
     * @notice Paginated list of all registered agent addresses.
     * @param  offset Starting index in the set.
     * @param  limit  Maximum number of items to return.
     * @return        Array of agent addresses.
     */
    function getAllAgents(uint256 offset, uint256 limit) external view returns (address[] memory) {
        uint256 total = _agentSet.length();
        if (offset >= total && total > 0) revert SentinelRegistry__InvalidPagination(offset, limit);

        uint256 end = offset + limit;
        if (end > total || limit == 0) end = total;

        uint256 count = end - offset;
        address[] memory result = new address[](count);

        for (uint256 i; i < count; ) {
            result[i] = _agentSet.at(offset + i);
            unchecked { ++i; }
        }
        return result;
    }

    /**
     * @notice Get the list of service IDs offered by an agent.
     * @param  agent Address of the agent.
     * @return       Array of service ID strings.
     */
    function getAgentServices(address agent) external view returns (string[] memory) {
        if (!_agentSet.contains(agent)) revert SentinelRegistry__AgentNotRegistered(agent);
        return _agents[agent].services;
    }

    /**
     * @notice Check whether an address is a registered agent.
     * @param  agent Address to check.
     * @return       True if registered.
     */
    function isRegistered(address agent) external view returns (bool) {
        return _agentSet.contains(agent);
    }

    /**
     * @notice Get the reputation score of an agent.
     * @param  agent Address of the agent.
     * @return       Reputation score.
     */
    function getReputation(address agent) external view returns (uint256) {
        if (!_agentSet.contains(agent)) revert SentinelRegistry__AgentNotRegistered(agent);
        return _agents[agent].reputation;
    }

    /**
     * @notice Check if an address holds the EXECUTOR_ROLE.
     * @param  account Address to query.
     * @return         True if executor.
     */
    function isExecutor(address account) external view returns (bool) {
        return _executors[account];
    }

    /*//////////////////////////////////////////////////////////////
                         ACCESS CONTROL (OWNER)
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Grant EXECUTOR_ROLE to an address.
     * @param  account Address to grant the role to.
     */
    function grantExecutorRole(address account) external onlyOwner {
        if (account == address(0)) revert SentinelRegistry__ZeroAddress();
        if (_executors[account]) revert SentinelRegistry__AlreadyExecutor(account);
        _executors[account] = true;
    }

    /**
     * @notice Revoke EXECUTOR_ROLE from an address.
     * @param  account Address to revoke the role from.
     */
    function revokeExecutorRole(address account) external onlyOwner {
        if (!_executors[account]) revert SentinelRegistry__NotAnExecutor(account);
        _executors[account] = false;
    }

    /*//////////////////////////////////////////////////////////////
                               PAUSABILITY
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Pause the contract (owner only).
     * @dev    Prevents state-mutating operations while paused.
     */
    function pause() external onlyOwner {
        _pause();
    }

    /**
     * @notice Unpause the contract (owner only).
     */
    function unpause() external onlyOwner {
        _unpause();
    }

    /*//////////////////////////////////////////////////////////////
                            UUPS AUTHORIZATION
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Authorize an upgrade to a new implementation.
     * @dev    Required by UUPSUpgradeable; restricted to owner.
     * @param  newImplementation Address of the new implementation contract.
     */
    function _authorizeUpgrade(address newImplementation) internal override onlyOwner {
        emit AgentUpgraded(address(this), newImplementation);
    }

    /*//////////////////////////////////////////////////////////////
                           OWNER OVERRIDE
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Override renounceOwnership to prevent accidental renouncement.
     * @dev    SentinelRegistry requires an owner for upgrades and executor management.
     */
    function renounceOwnership() public view override onlyOwner {
        revert SentinelRegistry__CannotRenounceOwnership();
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL HELPERS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Convert an address to its ASCII hex string representation.
     * @param  x Address to convert.
     * @return   Hex string with 0x prefix.
     */
    function _toAsciiString(address x) internal pure returns (string memory) {
        bytes memory s = new bytes(42);
        s[0] = "0";
        s[1] = "x";
        for (uint256 i; i < 20; ) {
            bytes1 b = bytes1(uint8(uint256(uint160(x)) >> (8 * (19 - i))));
            bytes1 hi = bytes1(uint8(b) >> 4);
            bytes1 lo = bytes1(uint8(b) & 0x0f);
            s[2 + i * 2] = _char(hi);
            s[3 + i * 2] = _char(lo);
            unchecked { ++i; }
        }
        return string(s);
    }

    function _char(bytes1 b) internal pure returns (bytes1 c) {
        if (uint8(b) < 10) return bytes1(uint8(b) + 0x30);
        else return bytes1(uint8(b) + 0x57);
    }
}
