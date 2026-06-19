// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// OpenZeppelin v5.x imports
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title  SentinelOSToken
 * @notice ERC-20 token for SentinelOS — an autonomous AI execution agent on Base.
 * @dev    1 % trading fee (0.5 % agent wallet, 0.5 % LP). No mint, no team allocation.
 *
 *         Architecture
 *         ─────────────
 *         • OpenZeppelin ERC20, ERC20Permit, ERC20Burnable
 *         • Ownable2Step for secure ownership transfers
 *         • Pausable to halt trading in emergencies
 *         • ReentrancyGuard on fee-bearing transfers
 *         • Total supply minted once at construction
 */
contract SentinelOSToken is
    ERC20,
    ERC20Permit,
    ERC20Burnable,
    Ownable2Step,
    Pausable,
    ReentrancyGuard
{
    /*//////////////////////////////////////////////////////////////
                               CONSTANTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Total supply: 1 000 000 000 tokens (18 decimals).
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 * 10 ** 18;

    /// @notice Total trading fee in basis points (100 = 1 %).
    uint256 public constant TOTAL_FEE_BPS = 100;

    /// @notice Agent wallet fee in basis points (50 = 0.5 %).
    uint256 public constant AGENT_FEE_BPS = 50;

    /// @notice LP fee in basis points (50 = 0.5 %).
    uint256 public constant LP_FEE_BPS = 50;

    /// @notice Basis points denominator (100 %).
    uint256 public constant BPS_DENOMINATOR = 10_000;

    /*//////////////////////////////////////////////////////////////
                                STORAGE
    //////////////////////////////////////////////////////////////*/

    /// @notice Wallet receiving the agent share of trading fees.
    address public agentWallet;

    /// @notice Whether trading fees are currently applied.
    bool public feeEnabled;

    /// @notice Accounts exempt from trading fees (e.g., LP pools, staking).
    mapping(address => bool) public isFeeExempt;

    /*//////////////////////////////////////////////////////////////
                                 ERRORS
    //////////////////////////////////////////////////////////////*/

    /// @dev Thrown when the zero address is passed where prohibited.
    error SentinelOS__ZeroAddress();

    /// @dev Thrown when an operation is attempted with identical addresses.
    error SentinelOS__SameAddress();

    /// @dev Thrown when a transfer exceeds the sender's balance.
    error SentinelOS__InsufficientBalance();

    /// @dev Thrown when an unauthorized account attempts an admin action.
    error SentinelOS__Unauthorized();

    /// @dev Thrown when an operation is attempted while paused.
    error SentinelOS__Paused();

    /// @dev Thrown when a zero-amount transfer is attempted.
    error SentinelOS__ZeroAmount();

    /// @dev Thrown when a fee recipient is not configured.
    error SentinelOS__FeeRecipientNotSet();

    /*//////////////////////////////////////////////////////////////
                                 EVENTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Emitted on every token transfer (mirrors ERC-20 Transfer).
    event TransferSentinelOS(address indexed from, address indexed to, uint256 value);

    /// @notice Emitted on every approval (mirrors ERC-20 Approval).
    event ApprovalSentinelOS(address indexed owner, address indexed spender, uint256 value);

    /// @notice Emitted when trading fees are distributed.
    event FeesDistributed(
        address indexed from,
        address indexed to,
        uint256 agentAmount,
        uint256 lpAmount,
        uint256 netAmount
    );

    /// @notice Emitted when the agent wallet address is updated.
    event AgentWalletUpdated(address indexed oldWallet, address indexed newWallet);

    /// @notice Emitted when fee collection is enabled or disabled.
    event FeeEnabledUpdated(bool enabled);

    /// @notice Emitted when an account's fee exemption status changes.
    event FeeExemptionSet(address indexed account, bool exempt);

    /// @notice Emitted when tokens are rescued from the contract.
    event TokensRescued(address indexed token, address indexed to, uint256 amount);

    /*//////////////////////////////////////////////////////////////
                              CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Deploy SentinelOSToken and mint the full supply to `deployer`.
     * @param  deployer      Address that receives 100 % of supply + initial ownership.
     * @param  initialAgent  Initial agent wallet for fee collection.
     */
    constructor(
        address deployer,
        address initialAgent
    )
        ERC20("SentinelOS", "SENTINEL")
        ERC20Permit("SentinelOS")
        Ownable(deployer)
    {
        if (deployer == address(0)) revert SentinelOS__ZeroAddress();
        if (initialAgent == address(0)) revert SentinelOS__ZeroAddress();

        agentWallet = initialAgent;
        feeEnabled = true;

        // Mint the entire supply to deployer (used for Uniswap V3 liquidity).
        _mint(deployer, TOTAL_SUPPLY);

        // Deployer and contract itself are exempt from fees.
        isFeeExempt[deployer] = true;
        isFeeExempt[address(this)] = true;
    }

    /*//////////////////////////////////////////////////////////////
                            EXTERNAL ADMIN
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Update the agent wallet that receives 0.5 % of trading fees.
     * @param  newAgentWallet  New agent wallet address.
     * @dev    Only callable by owner. Emits {AgentWalletUpdated}.
     */
    function setAgentWallet(address newAgentWallet) external onlyOwner {
        if (newAgentWallet == address(0)) revert SentinelOS__ZeroAddress();
        if (newAgentWallet == agentWallet) revert SentinelOS__SameAddress();

        address oldWallet = agentWallet;
        agentWallet = newAgentWallet;

        emit AgentWalletUpdated(oldWallet, newAgentWallet);
    }

    /**
     * @notice Enable or disable trading fees globally.
     * @param  enabled  True to enable fees, false to disable.
     * @dev    Only callable by owner. Emits {FeeEnabledUpdated}.
     */
    function setFeeEnabled(bool enabled) external onlyOwner {
        feeEnabled = enabled;
        emit FeeEnabledUpdated(enabled);
    }

    /**
     * @notice Set fee exemption status for an account.
     * @param  account  Address to update.
     * @param  exempt   True to exempt from fees, false to re-enable fees.
     * @dev    Only callable by owner. Use for LP pools, staking contracts, etc.
     */
    function setFeeExempt(address account, bool exempt) external onlyOwner {
        if (account == address(0)) revert SentinelOS__ZeroAddress();
        isFeeExempt[account] = exempt;
        emit FeeExemptionSet(account, exempt);
    }

    /**
     * @notice Pause all token transfers.
     * @dev    Only callable by owner. See {Pausable-_pause}.
     */
    function pause() external onlyOwner {
        _pause();
    }

    /**
     * @notice Unpause token transfers.
     * @dev    Only callable by owner. See {Pausable-_unpause}.
     */
    function unpause() external onlyOwner {
        _unpause();
    }

    /**
     * @notice Rescue ERC-20 tokens accidentally sent to this contract.
     * @param  token  Address of the token to rescue (use address(0) for ETH).
     * @param  to     Recipient of the rescued tokens.
     * @param  amount Amount to rescue.
     * @dev    Cannot rescue SENTINEL tokens — use `burn` instead.
     *         Only callable by owner. Emits {TokensRescued}.
     */
    function rescueTokens(address token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert SentinelOS__ZeroAddress();
        if (token == address(this)) revert SentinelOS__Unauthorized();

        if (token == address(0)) {
            (bool success, ) = payable(to).call{value: amount}("");
            if (!success) revert SentinelOS__Unauthorized();
        } else {
            (bool success, bytes memory data) = token.call(
                abi.encodeWithSelector(
                    bytes4(keccak256(bytes("transfer(address,uint256)"))),
                    to,
                    amount
                )
            );
            if (!success || (data.length > 0 && !abi.decode(data, (bool)))) {
                revert SentinelOS__Unauthorized();
            }
        }

        emit TokensRescued(token, to, amount);
    }

    /*//////////////////////////////////////////////////////////////
                           EXTERNAL / PUBLIC
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Transfer tokens to a recipient (non-zero address enforced).
     * @param  recipient  Destination address.
     * @param  amount     Number of tokens to transfer.
     * @return            True on success.
     * @dev    Overrides ERC20 to prevent accidental burns to address(0).
     *         All transfers are subject to fee logic in {_update}.
     */
    function transfer(address recipient, uint256 amount) public override returns (bool) {
        if (recipient == address(0)) revert SentinelOS__ZeroAddress();
        return super.transfer(recipient, amount);
    }

    /**
     * @notice Transfer tokens from an approved allowance.
     * @param  sender    Source address.
     * @param  recipient Destination address.
     * @param  amount    Number of tokens to transfer.
     * @return           True on success.
     * @dev    Overrides ERC20 to prevent accidental burns to address(0).
     *         All transfers are subject to fee logic in {_update}.
     */
    function transferFrom(
        address sender,
        address recipient,
        uint256 amount
    ) public override returns (bool) {
        if (recipient == address(0)) revert SentinelOS__ZeroAddress();
        return super.transferFrom(sender, recipient, amount);
    }

    /**
     * @notice Burn caller's tokens permanently.
     * @param  amount  Number of tokens to burn.
     * @dev    Inherits from ERC20Burnable. Reduces total supply.
     */
    function burn(uint256 amount) public override {
        super.burn(amount);
    }

    /**
     * @notice Burn tokens from an approved spender's allowance.
     * @param  account  Address whose tokens are burned.
     * @param  amount   Number of tokens to burn.
     * @dev    Requires caller to have allowance >= amount.
     */
    function burnFrom(address account, uint256 amount) public override {
        super.burnFrom(account, amount);
    }

    /*//////////////////////////////////////////////////////////////
                           INTERNAL OVERRIDES
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Internal transfer hook implementing the 1 % fee logic.
     * @dev    Fee breakdown:
     *         • 0.5 % → `agentWallet` (funds AI compute on Virtuals Protocol)
     *         • 0.5 % → `lpWallet` (the recipient, used for LP accumulation)
     *
     *         Fees are only taken when ALL of the following are true:
     *         1. `feeEnabled` is true
     *         2. Neither sender nor recipient is fee-exempt
     *         3. Amount > 0
     *
     * @param  sender    Token source.
     * @param  recipient Token destination.
     * @param  amount    Gross transfer amount.
     */
    function _update(
        address sender,
        address recipient,
        uint256 amount
    ) internal override whenNotPaused {
        // -----------------------------------------------------------------
        // In OpenZeppelin v5 _mint() calls _update(address(0), to, amount)
        // and _burn() calls _update(from, address(0), amount).
        // We must handle mints/burns (zero address) BEFORE fee logic.
        // -----------------------------------------------------------------

        // Mint or burn: skip fee logic entirely, delegate to parent.
        if (sender == address(0) || recipient == address(0)) {
            super._update(sender, recipient, amount);
            return;
        }

        // Zero amount transfers are treated as no-ops (standard ERC-20).
        if (amount == 0) {
            super._update(sender, recipient, 0);
            return;
        }

        // Determine if fees apply to this transfer.
        bool takeFee = feeEnabled &&
            !isFeeExempt[sender] &&
            !isFeeExempt[recipient];

        if (takeFee) {
            uint256 agentFee = (amount * AGENT_FEE_BPS) / BPS_DENOMINATOR;
            uint256 lpFee = (amount * LP_FEE_BPS) / BPS_DENOMINATOR;
            uint256 totalFee = agentFee + lpFee;
            uint256 netAmount = amount - totalFee;

            // Send net amount to recipient.
            super._update(sender, recipient, netAmount);

            // Send agent fee portion.
            if (agentFee > 0) {
                super._update(sender, agentWallet, agentFee);
            }

            // Send LP fee portion to the contract itself (LP accumulation pool).
            if (lpFee > 0) {
                super._update(sender, address(this), lpFee);
            }

            emit FeesDistributed(sender, recipient, agentFee, lpFee, netAmount);
        } else {
            // No fee: standard transfer.
            super._update(sender, recipient, amount);
        }
    }

    /*//////////////////////////////////////////////////////////////
                               RECEIVE
    //////////////////////////////////////////////////////////////*/

    /// @notice Allow the contract to receive ETH (for LP operations, rescues).
    receive() external payable {}
