# SentinelOS — Build Plan

## Overview
Build an autonomous AI execution agent on Base blockchain using Virtuals Protocol and Agent Commerce Protocol (ACP). The agent autonomously executes on-chain actions (trades, rebalancing, protection) — not just data reporting.

## Architecture Stack
| Layer | Technology |
|-------|------------|
| Agent Platform | Virtuals Protocol |
| Blockchain | Base (Coinbase L2) |
| Commerce Layer | ACP (Agent Commerce Protocol) |
| Token | $SENTINEL (ERC-20 on Base) |
| Contracts | Solidity + Foundry |
| Frontend | Next.js 14 + Tailwind + shadcn/ui |
| Web3 | Wagmi + Viem |
| Charts | Recharts |

## Build Stages

### Stage 1: Project Foundation & Research
- Create monorepo structure (foundry + nextjs)
- Research: Virtuals Protocol, ACP CLI, Base DeFi ecosystem
- Map protocol addresses and integration points

### Stage 2: Smart Contracts (5 contracts in parallel)
1. SentinelOSToken.sol — ERC-20 token, 1B supply, fee delegation
2. AgentVault.sol — user funds management, role-based access
3. YieldRouter.sol — yield optimization engine
4. ArbitrageExecutor.sol — MEV-protected arbitrage
5. SentinelRegistry.sol — agent identity & reputation

### Stage 3: ACP Service Definitions (10 services)
- yieldRebalance, arbExecution, mempoolGuard, liquidityOptimize
- exitStrategy, grantAutoApply, marketDataPull, dexLiquidityCheck
- portfolioAudit, alphaSignal
- Each: ACP JSON schema + TypeScript implementation

### Stage 4: Frontend Dashboard (6 pages)
- Dashboard main, Agent Profile, Proof of Alpha
- User Vault, Settings, Landing/Marketing

### Stage 5: Documentation & Launch Materials
- README, Whitepaper, Twitter thread, Pitch deck
- Technical architecture document

## Deliverables
- Complete codebase in /mnt/agents/output/sentinelos/
- Foundry project with 5 contracts + tests
- Next.js 14 frontend with all pages
- ACP service schemas and implementations
- Full documentation suite
