# SentinelOS — ArbitrageExecutor

MEV-protected flash loan arbitrage contract on Base blockchain. Executes atomic
arbitrage between Uniswap V3, Aerodrome, and Balancer V2 using Aave V3 flash
loans with Flashbots Protect relay integration.

## Architecture

```
                    +-------------------+
    User/Agent ---> | ArbitrageExecutor |
                    +---------+---------+
                              |
              +---------------+---------------+
              |                               |
    Aave V3 Flash Loan              Flashbots Protect
              |                               |
    +---------+---------+                     |
    |                   |                     |
+---v---+   +---------v----+   +------------v---+
| UniV3 |   | Aerodrome    |   | Balancer V2    |
+-------+   +--------------+   +----------------+
```

## Profit Distribution

| Recipient | Share | Description |
|-----------|-------|-------------|
| User | 80% | Arbitrage executor |
| Agent | 15% | SentinelOS agent wallet |
| Burn | 5% | Sent to dead address |

## Features

- **Flash Loan Arbitrage**: Aave V3 flash loans with atomic swap execution
- **Multi-DEX Support**: Uniswap V3, Aerodrome, Balancer V2
- **MEV Protection**: Flashbots Protect relay integration
- **Access Control**: Role-based permissions (OpenZeppelin AccessControl)
- **Emergency Stop**: Pausable functionality for emergencies
- **Reentrancy Guard**: Protection against reentrant attacks
- **Profit Sharing**: Configurable split between user, agent, and burn
- **Comprehensive Events**: Full event emission for monitoring

## Contract Addresses (Base Mainnet)

| Contract | Address |
|----------|---------|
| WETH | `0x4200000000000000000000000000000000000006` |
| USDC | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| USDbC | `0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA` |
| cbETH | `0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22` |
| Aave V3 Pool | `0xA238Dd80C259a9e8C323D1d4e70cfA80B3a39A57` |
| Uniswap V3 Factory | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` |
| Uniswap V3 Router | `0x2626664c2603336E57B271c5C0b26F421741e481` |
| Aerodrome Router | `0xcF77a3Ba9aDBCA6bE756074B5E8A5C91eAc8566D` |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` |

## Installation

```bash
# Install Foundry
curl -L https://foundry.paradigm.xyz | bash
foundryup

# Clone and setup
git clone <repo>
cd sentinelos/contracts
forge install

# Install OpenZeppelin contracts
forge install OpenZeppelin/openzeppelin-contracts@v5.0.1
```

## Testing

```bash
# Run all tests
forge test -vv

# Run with gas report
forge test -vv --gas-report

# Run specific test contract
forge test --match-contract ArbitrageExecutorTest -vvv

# Run fork tests against Base mainnet
forge test --match-contract ArbitrageExecutorForkTest \
  --fork-url https://mainnet.base.org -vv

# Run with coverage
forge coverage
```

## Deployment

### Environment Setup

```bash
export PRIVATE_KEY="your_private_key"
export BASE_RPC_URL="https://mainnet.base.org"
export BASESCAN_API_KEY="your_basescan_api_key"
export AGENT_WALLET="0x..."
export FLASHBOTS_RELAY="0x..."
export EXECUTOR_ADDRESS="0x..."
export ADMIN_ADDRESS="0x..."
```

### Deploy

```bash
# Dry run (simulation)
forge script script/DeployArbitrageExecutor.s.sol \
  --rpc-url $BASE_RPC_URL -vv

# Live deployment with verification
forge script script/DeployArbitrageExecutor.s.sol \
  --rpc-url $BASE_RPC_URL \
  --broadcast --verify \
  --chain-id 8453 -vv
```

### Post-Deployment Configuration

```bash
# Update settings
ARBITRAGE_EXECUTOR=0x... \
NEW_MIN_PROFIT=20000000 \
forge script script/DeployArbitrageExecutor.s.sol:ConfigureArbitrageExecutor \
  --rpc-url $BASE_RPC_URL --broadcast -vv

# Emergency pause
ARBITRAGE_EXECUTOR=0x... \
EMERGENCY_PAUSE=true \
forge script script/DeployArbitrageExecutor.s.sol:EmergencyArbitrageExecutor \
  --rpc-url $BASE_RPC_URL --broadcast -vv
```

## Roles

| Role | Description | Default Holder |
|------|-------------|---------------|
| `DEFAULT_ADMIN_ROLE` | Full contract control | Deployer |
| `EXECUTOR_ROLE` | Can trigger arbitrage | Specified at deployment |

## Events

- `ArbitrageExecuted` — Successful arbitrage with profit breakdown
- `ArbitrageFailed` — Failed arbitrage with reason
- `ProfitDistributed` — Profit sharing distribution
- `FlashLoanReceived` — Flash loan from Aave V3
- `DEXAdded` / `DEXRemoved` — DEX registry changes

## Security

- ReentrancyGuard on all state-changing functions
- AccessControl for role-based permissions
- Pausable for emergency stops
- Input validation on all external functions
- Flash loan callback authorization checks
- Comprehensive error handling with custom errors
