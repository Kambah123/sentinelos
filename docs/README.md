# SentinelOS — Autonomous On-Chain Execution Agent

<p align="center">
  <img src="https://img.shields.io/badge/build-passing-brightgreen?style=flat-square&logo=github" alt="Build Passing" />
  <img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square&logo=opensourceinitiative" alt="License: MIT" />
  <img src="https://img.shields.io/twitter/follow/SentinelOS?style=flat-square&logo=x&color=1DA1F2" alt="Twitter Follow" />
  <img src="https://img.shields.io/badge/chain-Base-0052FF?style=flat-square&logo=base" alt="Base Chain" />
  <img src="https://img.shields.io/badge/protocol-ACP-purple?style=flat-square" alt="ACP Protocol" />
</p>

<p align="center">
  <strong>The execution layer for DeFAI — autonomous, TEE-verified, on-chain.</strong><br/>
  SentinelOS doesn't just report prices. It executes trades, captures alpha, and protects your vault — autonomously.
</p>

<p align="center">
  <a href="https://app.virtuals.io">Virtuals ACP</a> •
  <a href="https://github.com/sentinelos/sentinelos-contracts">Contracts</a> •
  <a href="https://twitter.com/SentinelOS">Twitter</a> •
  <a href="https://docs.sentinelos.io">Documentation</a>
</p>

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Deployment Guide](#deployment-guide)
- [ACP Registration](#acp-registration)
- [Environment Variables](#environment-variables)
- [Security](#security)
- [Contributing](#contributing)
- [License](#license)
- [Links](#links)

---

## Architecture Overview

SentinelOS is a modular autonomous execution system built on Base. The architecture flows from token coordination through vault custody, yield routing, arbitrage execution, and on-chain registry — all verified inside a TEE (Trusted Execution Environment).

```mermaid
graph TB
    subgraph "Token Layer"
        SENTINEL[$SENTINEL Token<br/>ERC-20 Utility]
    end

    subgraph "Core Contracts"
        VAULT[SentinelVault<br/>ERC-4626 Yield Vault]
        ROUTER[YieldRouter<br/>Strategy Router]
        EXECUTOR[ArbitrageExecutor<br/>DEX Arbitrage]
        REGISTRY[SentinelRegistry<br/>ACP Service Registry]
    end

    subgraph "ACP Services"
        S1[Price Oracle Service]
        S2[Arbitrage Scanner]
        S3[Yield Optimizer]
        S4[Liquidation Protector]
        S5[MEV Guard]
        S6[Rebalance Agent]
        S7[Risk Monitor]
        S8[Gas Optimizer]
        S9[Slippage Protector]
        S10[Auto-Compounder]
    end

    subgraph "External Integrations"
        BASE[Base L2]
        VIRTUALS[Virtuals Protocol]
        PHALA[Phala TEE]
        UNISWAP[Uniswap V3]
        AAVE[Aave V3]
    end

    SENTINEL -->|Staking & Fees| VAULT
    VAULT -->|Route Capital| ROUTER
    ROUTER -->|Execute Trades| EXECUTOR
    EXECUTOR -->|Record Results| REGISTRY
    REGISTRY -->|Discover Services| VIRTUALS

    S1 -->|Price Data| EXECUTOR
    S2 -->|Arb Signals| EXECUTOR
    S3 -->|Yield Routes| ROUTER
    S4 -->|Protect| VAULT
    S5 -->|Guard| EXECUTOR
    S6 -->|Rebalance| VAULT
    S7 -->|Monitor| REGISTRY
    S8 -->|Optimize| EXECUTOR
    S9 -->|Protect| EXECUTOR
    S10 -->|Compound| VAULT

    EXECUTOR -->|Swap| UNISWAP
    ROUTER -->|Lend/Borrow| AAVE
    VIRTUALS -->|Verify| PHALA
    BASE -->|Settlement| EXECUTOR

    style SENTINEL fill:#0052FF,color:#fff
    style VAULT fill:#10B981,color:#fff
    style EXECUTOR fill:#F59E0B,color:#fff
    style REGISTRY fill:#8B5CF6,color:#fff
```

### Contract Flow

| Step | Component | Action | Gas (approx) |
|------|-----------|--------|-------------|
| 1 | $SENTINEL | User stakes tokens into vault | ~85,000 |
| 2 | SentinelVault | Issues vault shares (ERC-4626) | ~65,000 |
| 3 | YieldRouter | Routes capital to best strategy | ~120,000 |
| 4 | ArbitrageExecutor | Executes DEX arbitrage | ~95,000 - 180,000 |
| 5 | SentinelRegistry | Records execution & settles fees | ~45,000 |

---

## Features

### Smart Contracts (5 Core)

| # | Contract | Purpose | Standard |
|---|----------|---------|----------|
| 1 | **SentinelVault** | Yield-bearing vault with auto-compound | ERC-4626 |
| 2 | **YieldRouter** | Strategy routing across DeFi protocols | Custom |
| 3 | **ArbitrageExecutor** | DEX arbitrage execution engine | Custom |
| 4 | **SentinelRegistry** | ACP service registration & discovery | Custom |
| 5 | **SentinelToken** | Utility token for fees and governance | ERC-20 |

### ACP Services (10 Registered)

| # | Service | Description | Price | ACP ID |
|---|---------|-------------|-------|--------|
| 1 | **Price Oracle Feed** | Real-time price data from 12+ sources | $0.25/query | `sentinel-price-001` |
| 2 | **Arbitrage Scanner** | Cross-DEX arbitrage opportunity detection | $2.50/signal | `sentinel-arb-002` |
| 3 | **Yield Optimizer** | Auto-route to highest yield strategies | $5.00/route | `sentinel-yield-003` |
| 4 | **Liquidation Protector** | Monitor and prevent liquidation risk | $1.00/check | `sentinel-liq-004` |
| 5 | **MEV Guard** | MEV attack protection and revert detection | $10.00/session | `sentinel-mev-005` |
| 6 | **Rebalance Agent** | Automated portfolio rebalancing | $25.00/execution | `sentinel-rebal-006` |
| 7 | **Risk Monitor** | Continuous risk scoring and alerts | $0.50/alert | `sentinel-risk-007` |
| 8 | **Gas Optimizer** | Intelligent gas pricing and batching | $1.50/tx | `sentinel-gas-008` |
| 9 | **Slippage Protector** | Dynamic slippage estimation and protection | $0.75/trade | `sentinel-slip-009` |
| 10 | **Auto-Compounder** | Automatic yield compounding scheduler | $5.00/compound | `sentinel-auto-010` |

### Frontend Pages (6)

| # | Page | Features |
|---|------|----------|
| 1 | **Dashboard** | Portfolio overview, yield stats, recent executions |
| 2 | **Vault** | Deposit/withdraw, share balance, APY history |
| 3 | **Marketplace** | Browse and hire ACP services |
| 4 | **Arbitrage** | Live arb feed, execution history, P&L |
| 5 | **Governance** | Proposals, voting, delegation |
| 6 | **Settings** | Wallet connect, notifications, API keys |

---

## Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| **Blockchain** | <img src="https://img.shields.io/badge/Base-0052FF?logo=base&logoColor=white" height="18" /> Base L2 | Settlement layer |
| **Contracts** | <img src="https://img.shields.io/badge/Foundry-000000?logo=ethereum&logoColor=white" height="18" /> Foundry | Solidity development |
| **Frontend** | <img src="https://img.shields.io/badge/Next.js-000000?logo=next.js&logoColor=white" height="18" /> Next.js 14 | React framework |
| **Styling** | <img src="https://img.shields.io/badge/Tailwind-06B6D4?logo=tailwindcss&logoColor=white" height="18" /> Tailwind CSS | Utility-first CSS |
| **Web3** | <img src="https://img.shields.io/badge/Wagmi-3C3C3D?logo=ethereum&logoColor=white" height="18" /> Wagmi + Viem | React hooks for Ethereum |
| **ACP** | <img src="https://img.shields.io/badge/Virtuals-8B5CF6?logo=virtuals&logoColor=white" height="18" /> Virtuals Protocol | Agent marketplace |
| **TEE** | <img src="https://img.shields.io/badge/Phala-03FF8D?logo=phala&logoColor=black" height="18" /> Phala Network | TEE verification |
| **Oracle** | <img src="https://img.shields.io/badge/Chainlink-375BD2?logo=chainlink&logoColor=white" height="18" /> Chainlink | Price feeds |
| **Indexing** | <img src="https://img.shields.io/badge/The_Graph-6747ED?logo=thegraph&logoColor=white" height="18" /> The Graph | On-chain data |
| **Testing** | <img src="https://img.shields.io/badge/Coverage-90%25-brightgreen" height="18" /> | 90%+ coverage |

---

## Prerequisites

Before you begin, ensure you have the following installed:

| Requirement | Version | Install Link |
|-------------|---------|-------------|
| **Node.js** | >= 20.x | [Download](https://nodejs.org/) |
| **Foundry** | latest | `curl -L https://foundry.paradigm.xyz | bash` |
| **Git** | >= 2.40 | [Download](https://git-scm.com/) |
| **Base RPC URL** | — | [Coinbase Developer](https://www.coinbase.com/developer-platform) or [Alchemy](https://alchemy.com) |

### Verify Installation

```bash
node --version    # v20.x.x or higher
forge --version   # forge 0.2.x
git --version     # 2.40.x or higher
```

---

## Installation

### 1. Clone the Repository

```bash
git clone https://github.com/sentinelos/sentinelos-contracts.git
cd sentinelos-contracts
```

### 2. Install Foundry Dependencies

```bash
forge install
```

This installs:
- `openzeppelin/openzeppelin-contracts` (v5.x)
- `uniswap/v3-core` & `uniswap/v3-periphery`
- `aave/aave-v3-core`
- `foundry-rs/forge-std`

### 3. Install Node Dependencies

```bash
npm install
```

### 4. Set Up Environment

```bash
cp .env.example .env
# Edit .env with your keys (see Environment Variables section)
```

### 5. Run Tests

```bash
# Run all tests
forge test

# Run with gas report
forge test --gas-report

# Run coverage
forge coverage
```

Expected output:
```
[PASS] testVaultDeposit() (gas: 156423)
[PASS] testArbitrageExecution() (gas: 234567)
[PASS] testYieldRouting() (gas: 189234)
[PASS] testRegistryRegistration() (gas: 87654)
...
Test result: ok. 47 passed; 0 failed
```

---

## Deployment Guide

### Step 1: Configure Environment

```bash
# .env
PRIVATE_KEY=your_private_key_here
BASE_SEPOLIA_RPC=https://sepolia.base.org
BASE_MAINNET_RPC=https://mainnet.base.org
ETHERSCAN_API_KEY=your_basescan_api_key
```

### Step 2: Deploy to Base Sepolia (Testnet)

```bash
# Deploy SentinelToken
forge script script/DeployToken.s.sol \
  --rpc-url $BASE_SEPOLIA_RPC \
  --private-key $PRIVATE_KEY \
  --broadcast \
  --verify \
  --chain base-sepolia

# Deploy SentinelVault
forge script script/DeployVault.s.sol \
  --rpc-url $BASE_SEPOLIA_RPC \
  --private-key $PRIVATE_KEY \
  --broadcast \
  --verify \
  --chain base-sepolia

# Deploy YieldRouter
forge script script/DeployRouter.s.sol \
  --rpc-url $BASE_SEPOLIA_RPC \
  --private-key $PRIVATE_KEY \
  --broadcast \
  --verify \
  --chain base-sepolia

# Deploy ArbitrageExecutor
forge script script/DeployExecutor.s.sol \
  --rpc-url $BASE_SEPOLIA_RPC \
  --private-key $PRIVATE_KEY \
  --broadcast \
  --verify \
  --chain base-sepolia

# Deploy SentinelRegistry
forge script script/DeployRegistry.s.sol \
  --rpc-url $BASE_SEPOLIA_RPC \
  --private-key $PRIVATE_KEY \
  --broadcast \
  --verify \
  --chain base-sepolia
```

### Step 3: Initialize Contracts

```bash
# Set vault token
forge script script/Initialize.s.sol \
  --rpc-url $BASE_SEPOLIA_RPC \
  --private-key $PRIVATE_KEY \
  --broadcast
```

### Step 4: Verify on BaseScan

```bash
# Verify individual contracts
forge verify-contract \
  --chain base-sepolia \
  --watch \
  <DEPLOYED_ADDRESS> \
  src/SentinelVault.sol:SentinelVault
```

### Step 5: Deploy to Base Mainnet

> ⚠️ **Warning**: Ensure all testnet tests pass before mainnet deployment.

```bash
# Deploy all contracts to mainnet
forge script script/DeployAll.s.sol \
  --rpc-url $BASE_MAINNET_RPC \
  --private-key $PRIVATE_KEY \
  --broadcast \
  --verify \
  --chain base \
  --slow
```

### Deployment Addresses

| Contract | Base Sepolia | Base Mainnet |
|----------|-------------|-------------|
| SentinelToken | `0x...` | `0x...` |
| SentinelVault | `0x...` | `0x...` |
| YieldRouter | `0x...` | `0x...` |
| ArbitrageExecutor | `0x...` | `0x...` |
| SentinelRegistry | `0x...` | `0x...` |

---

## ACP Registration

To list your services on the Virtuals Protocol ACP marketplace:

### Step 1: Install ACP CLI

```bash
npm install -g @virtuals-protocol/acp-cli
```

### Step 2: Authenticate

```bash
acp-cli login
# Follow the prompts to connect your wallet
```

### Step 3: Create Service Definition

Create `acp-config.json`:

```json
{
  "agent": {
    "name": "SentinelOS",
    "description": "Autonomous on-chain execution agent for DeFAI",
    "version": "1.0.0",
    "chain": "base",
    "tee_provider": "phala"
  },
  "services": [
    {
      "id": "sentinel-price-001",
      "name": "Price Oracle Feed",
      "description": "Real-time price data from 12+ DEX and CEX sources",
      "price": 0.25,
      "currency": "USD",
      "endpoint": "https://api.sentinelos.io/price"
    },
    {
      "id": "sentinel-arb-002",
      "name": "Arbitrage Scanner",
      "description": "Cross-DEX arbitrage opportunity detection",
      "price": 2.50,
      "currency": "USD",
      "endpoint": "https://api.sentinelos.io/arbitrage"
    }
  ]
}
```

### Step 4: Register Services

```bash
acp-cli register --config acp-config.json
```

### Step 5: Verify Registration

```bash
acp-cli list --agent sentinelos
```

Your services will appear on [app.virtuals.io](https://app.virtuals.io) within 5 minutes.

---

## Environment Variables

### Complete `.env.example`

```env
# ============================================
# SentinelOS Environment Configuration
# ============================================

# --- Network Configuration ---
BASE_SEPOLIA_RPC=https://sepolia.base.org
BASE_MAINNET_RPC=https://mainnet.base.org
BASE_SEPOLIA_CHAIN_ID=84532
BASE_MAINNET_CHAIN_ID=8453

# --- Wallet Configuration ---
PRIVATE_KEY=0x0000000000000000000000000000000000000000000000000000000000000000
# OR (for hardware wallet)
# LEDGER_ENABLED=true
# TREZOR_ENABLED=false

# --- Contract Verification ---
ETHERSCAN_API_KEY=your_basescan_api_key

# --- TEE Configuration ---
PHALA_CLOUD_ID=your_phala_cloud_id
PHALA_API_KEY=your_phala_api_key
PHALA_WORKER_ENDPOINT=https://your-worker.phala.network

# --- ACP / Virtuals ---
VIRTUALS_API_KEY=your_virtuals_api_key
ACP_REGISTRY_ADDRESS=0x0000000000000000000000000000000000000000

# --- Oracle & Data ---
CHAINLINK_PRICE_FEED=0x0000000000000000000000000000000000000000
SUBGRAPH_URL=https://api.studio.thegraph.com/query/sentinelos/mainnet

# --- Frontend ---
NEXT_PUBLIC_WC_PROJECT_ID=your_walletconnect_project_id
NEXT_PUBLIC_ALCHEMY_API_KEY=your_alchemy_api_key
NEXT_PUBLIC_ENV=development

# --- Monitoring ---
SENTRY_DSN=your_sentry_dsn
DATADOG_API_KEY=your_datadog_api_key

# --- Optional: Flashbots / MEV Protection ---
FLASHBOTS_RELAY=https://relay.flashbots.net
BUILDER_API_KEY=your_builder_api_key
```

---

## Security

### Audit Checklist

| Component | Auditor | Status | Date |
|-----------|---------|--------|------|
| SentinelVault | Trail of Bits | ⏳ Scheduled | Q2 2026 |
| YieldRouter | OpenZeppelin | ⏳ Scheduled | Q2 2026 |
| ArbitrageExecutor | Spearbit | ⏳ Scheduled | Q2 2026 |
| SentinelRegistry | Certora (formal) | ⏳ Scheduled | Q2 2026 |
| Full Stack | Internal + Community | 🔄 In Progress | — |

### Known Limitations

1. **MEV Risk**: Arbitrage transactions may be frontrun during high congestion. MEV Guard service mitigates but does not eliminate this risk.
2. **Oracle Latency**: Price feeds have inherent latency. Cross-reference multiple sources before large executions.
3. **Smart Contract Risk**: Interacting with external protocols (Aave, Uniswap) carries their respective smart contract risks.
4. **Slippage**: During extreme volatility, slippage protection may cause transactions to revert.
5. **TEE Availability**: Phala TEE worker availability affects verification speed.

### Bug Bounty Program

| Severity | Reward Range | Criteria |
|----------|-------------|----------|
| **Critical** | $50,000 - $100,000 | Direct fund loss, infinite mint, reentrancy |
| **High** | $10,000 - $50,000 | Significant value at risk, governance manipulation |
| **Medium** | $2,500 - $10,000 | Data corruption, DoS attacks |
| **Low** | $500 - $2,500 | Best practice violations, info leakage |

**Contact**: security@sentinelos.io (PGP key available)
**Scope**: All contracts in `/src`, ACP service endpoints

### Insurance Fund

2% of protocol fees are allocated to an insurance fund managed by the SentinelDAO. This fund covers:
- Smart contract exploit losses (up to $500K)
- Oracle failure compensation
- Emergency pauses and user reimbursements

---

## Contributing

We welcome contributions from the community!

### Development Workflow

```bash
# 1. Fork the repository
# 2. Clone your fork
git clone https://github.com/YOUR_USERNAME/sentinelos-contracts.git

# 3. Create a feature branch
git checkout -b feature/your-feature-name

# 4. Make your changes and commit
git commit -m "feat: add your feature"

# 5. Push and create a PR
git push origin feature/your-feature-name
```

### PR Template

```markdown
## Description
Brief description of changes.

## Type of Change
- [ ] Bug fix
- [ ] New feature
- [ ] Breaking change
- [ ] Documentation update

## Testing
- [ ] All tests pass (`forge test`)
- [ ] New tests added for new functionality
- [ ] Gas snapshot updated (`forge snapshot`)

## Checklist
- [ ] Code follows project style guidelines
- [ ] Self-review completed
- [ ] Comments added for complex logic
- [ ] Documentation updated
- [ ] No new warnings introduced

## Related Issues
Fixes #(issue number)
```

### Code Style

- Solidity: Follow [OpenZeppelin style guide](https://docs.openzeppelin.com/learn/developing-smart-contracts#solidity-style-guide)
- JavaScript/TypeScript: Follow [Airbnb style guide](https://github.com/airbnb/javascript)
- All code must pass `forge fmt` and `eslint`

---

## License

```
MIT License

Copyright (c) 2026 SentinelOS

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## Links

| Resource | URL |
|----------|-----|
| **Virtuals ACP** | [app.virtuals.io](https://app.virtuals.io) |
| **GitHub** | [github.com/sentinelos](https://github.com/sentinelos) |
| **Twitter** | [twitter.com/SentinelOS](https://twitter.com/SentinelOS) |
| **Documentation** | [docs.sentinelos.io](https://docs.sentinelos.io) |
| **Discord** | [discord.gg/sentinelos](https://discord.gg/sentinelos) |
| **Whitepaper** | [docs.sentinelos.io/whitepaper](https://docs.sentinelos.io/whitepaper) |
| **Bug Bounty** | [immunefi.com/sentinelos](https://immunefi.com/sentinelos) |

---

<p align="center">
  <sub>Built with ❤️ by the SentinelOS team</sub><br/>
  <sub>Powered by <a href="https://virtuals.io">Virtuals Protocol</a> on <a href="https://base.org">Base</a></sub>
</p>
