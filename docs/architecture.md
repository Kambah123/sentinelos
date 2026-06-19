# SentinelOS Technical Architecture Document

**Version 1.0.0 | Classification: Public**

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Contract Interaction Flow](#2-contract-interaction-flow)
3. [ACP Job Lifecycle](#3-acp-job-lifecycle)
4. [Security Model and TEE Verification](#4-security-model-and-tee-verification)
5. [Gas Optimization Strategies](#5-gas-optimization-strategies)
6. [Monitoring and Alerting Architecture](#6-monitoring-and-alerting-architecture)
7. [Incident Response Procedures](#7-incident-response-procedures)
8. [UUPS Upgrade Strategy](#8-uups-upgrade-strategy)
9. [Database Schema](#9-database-schema)
10. [API Endpoints](#10-api-endpoints)
11. [Deployment Topology](#11-deployment-topology)

---

## 1. System Overview

### 1.1 Component Diagram

```mermaid
graph TB
    subgraph "User Interface Layer"
        WEB[Next.js Frontend]
        API[API Gateway
        Rate Limiting + Auth]
    end

    subgraph "Agent Orchestration Layer"
        ORCH[Agent Orchestrator
        Node.js + BullMQ]
        QUEUE[Job Queue
        Redis]
        SCHEDULER[Task Scheduler
        node-cron]
    end

    subgraph "TEE Execution Layer"
        PHALA_CLOUD[Phala Cloud
        TEE Workers]
        ENCLAVE[Secure Enclave
        Intel TDX]
        ATTEST[Attestation Service
        Quote Generation]
    end

    subgraph "Blockchain Layer"
        subgraph "SentinelOS Contracts"
            TOKEN[SentinelToken
            ERC-20]
            VAULT[SentinelVault
            ERC-4626]
            ROUTER[YieldRouter
            Strategy Engine]
            EXECUTOR[ArbitrageExecutor
            DEX Integration]
            REGISTRY[SentinelRegistry
            ACP Registry]
        end
        BASE[Base L2
        Settlement]
    end

    subgraph "External Services"
        CHAINLINK[Chainlink
        Price Feeds]
        UNISWAP[Uniswap V3
        DEX]
        AAVE[Aave V3
        Lending]
        VIRTUALS[Virtuals Protocol
        ACP Marketplace]
        FLASHBOTS[Flashbots Protect
        MEV Protection]
    end

    subgraph "Data Layer"
        POSTGRES[(PostgreSQL
        Events + Users)]
        REDIS[(Redis
        Cache + Sessions)]
        IPFS[(IPFS
        Strategy Storage)]
    end

    WEB -->|GraphQL| API
    API -->|REST| ORCH
    ORCH -->|Push Jobs| QUEUE
    ORCH -->|Schedule| SCHEDULER
    QUEUE -->|Pull| PHALA_CLOUD
    PHALA_CLOUD -->|Execute| ENCLAVE
    ENCLAVE -->|Generate| ATTEST
    ATTEST -->|Verify On-Chain| REGISTRY
    ENCLAVE -->|Submit TX| BASE

    VAULT -->|Interact| BASE
    ROUTER -->|Route| EXECUTOR
    EXECUTOR -->|Swap| UNISWAP
    EXECUTOR -->|Price| CHAINLINK
    EXECUTOR -->|Protect| FLASHBOTS
    ROUTER -->|Lend| AAVE
    REGISTRY -->|Register| VIRTUALS

    ORCH -->|Store| POSTGRES
    API -->|Cache| REDIS
    ENCLAVE -->|Load Strategy| IPFS

    style ENCLAVE fill:#03FF8D,color:#000
    style EXECUTOR fill:#F59E0B,color:#fff
    style VAULT fill:#10B981,color:#fff
```

### 1.2 Component Descriptions

| Component | Technology | Responsibility |
|-----------|-----------|----------------|
| **Next.js Frontend** | Next.js 14, Tailwind, Wagmi | User interface, wallet connection, data visualization |
| **API Gateway** | Express.js, Helmet, Rate-limiter-flexible | Request routing, authentication, rate limiting |
| **Agent Orchestrator** | Node.js, BullMQ | Job scheduling, agent lifecycle management |
| **Job Queue** | Redis, BullMQ | Reliable job queuing with retries and dead-letter |
| **TEE Workers** | Phala Cloud, Intel TDX | Confidential strategy execution |
| **Attestation Service** | Phala SDK, DCAP | Remote attestation quote generation and verification |
| **SentinelOS Contracts** | Solidity 0.8.25, Foundry | On-chain logic, capital custody, execution |
| **Base L2** | OP Stack | Settlement and execution layer |

### 1.3 Technology Stack Detail

```
┌─────────────────────────────────────────────────────────┐
│                    PRESENTATION                          │
│  Next.js 14  │  Tailwind CSS  │  shadcn/ui  │  Wagmi   │
├─────────────────────────────────────────────────────────┤
│                      API LAYER                           │
│  GraphQL Yoga │  tRPC Router │  Zod Validation          │
├─────────────────────────────────────────────────────────┤
│                   ORCHESTRATION                          │
│  Node.js  │  BullMQ  │  Redis  │  Express               │
├─────────────────────────────────────────────────────────┤
│              CONFIDENTIAL COMPUTING                      │
│  Phala Cloud SDK │  Intel TDX │  Gramine                │
├─────────────────────────────────────────────────────────┤
│                   BLOCKCHAIN                             │
│  Solidity 0.8.25 │  Foundry │  Base L2 (OP Stack)       │
├─────────────────────────────────────────────────────────┤
│                    STORAGE                               │
│  PostgreSQL  │  Redis  │  IPFS  │  The Graph             │
├─────────────────────────────────────────────────────────┤
│                   MONITORING                             │
│  Sentry │  Datadog │  PagerDuty │  Custom Alerts         │
└─────────────────────────────────────────────────────────┘
```

---

## 2. Contract Interaction Flow

### 2.1 Deposit Flow Sequence

```mermaid
sequenceDiagram
    actor User
    participant UI as Frontend
    participant VAULT as SentinelVault
    participant TOKEN as ERC-20 Token
    participant ROUTER as YieldRouter
    participant REGISTRY as SentinelRegistry
    participant EVENT as Event Emitter

    User->>UI: Approve token spend
    UI->>TOKEN: approve(vault, amount)
    TOKEN-->>UI: ApprovalConfirmed

    User->>UI: Deposit(amount)
    UI->>VAULT: deposit(amount, receiver)
    VAULT->>TOKEN: transferFrom(user, vault, amount)
    TOKEN-->>VAULT: TransferReceived
    VAULT->>VAULT: _mint(shares, receiver)
    VAULT->>ROUTER: allocateCapital(amount)
    ROUTER->>ROUTER: evaluateStrategies()
    ROUTER-->>VAULT: StrategyAllocated
    VAULT->>REGISTRY: logDeposit(user, amount, shares)
    REGISTRY->>EVENT: emit DepositLogged()
    VAULT-->>UI: sharesIssued
    UI-->>User: Display shares + projected APY
```

### 2.2 Arbitrage Execution Flow

```mermaid
sequenceDiagram
    participant ORACLE as Price Oracle
    participant AGENT as Arbitrage Agent
    participant TEE as TEE Enclave
    participant EXEC as ArbitrageExecutor
    participant REG as SentinelRegistry
    participant DEX_A as DEX A (Uniswap)
    participant DEX_B as DEX B (Curve)

    ORACLE->>AGENT: priceUpdate(tokenA, tokenB, dexPrices[12])
    AGENT->>AGENT: scanForArbitrage(dexPrices)
    AGENT->>TEE: submitOpportunity(opp, userProof)

    TEE->>TEE: verifyOpportunity(opp)
    TEE->>TEE: calculateOptimalPath()
    TEE->>TEE: estimateProfit()
    TEE->>TEE: generateCalldata()

    alt Profitable + Verified
        TEE->>EXEC: executeArbitrage(calldata, attestation)
        EXEC->>REG: verifyAttestation(attestation)
        REG-->>EXEC: Valid
        EXEC->>DEX_A: swap(tokenA -> tokenB)
        DEX_A-->>EXEC: tokensReceived
        EXEC->>DEX_B: swap(tokenB -> tokenA)
        DEX_B-->>EXEC: tokensReceived + profit
        EXEC->>EXEC: distributeFees(profit)
        EXEC->>REGISTRY: logExecution(result, proof)
        EXEC-->>TEE: ExecutionConfirmed
        TEE-->>AGENT: ArbitrageComplete(profit, txHash)
    else Not Profitable / Failed Verification
        TEE-->>AGENT: ExecutionSkipped(reason)
    end
```

### 2.3 Rebalance Flow

```mermaid
sequenceDiagram
    participant MONITOR as Yield Monitor
    participant ROUTER as YieldRouter
    participant VAULT as SentinelVault
    participant PROTOCOL_A as Protocol A
    participant PROTOCOL_B as Protocol B
    participant REG as SentinelRegistry

    MONITOR->>MONITOR: pollAPYs()
    MONITOR->>ROUTER: reportYieldDelta(strategyId, oldAPY, newAPY)

    alt Delta > 2% (threshold)
        ROUTER->>ROUTER: calculateOptimalAllocation()
        ROUTER->>VAULT: requestRebalance(allocations)
        VAULT->>VAULT: verifyRebalanceSafety(allocations)
        VAULT->>PROTOCOL_A: withdraw(amountA)
        PROTOCOL_A-->>VAULT: assetsReturned
        VAULT->>PROTOCOL_B: deposit(amountB)
        PROTOCOL_B-->>VAULT: positionOpened
        VAULT->>ROUTER: confirmRebalance(newAllocation)
        ROUTER->>REG: logRebalance(oldAPY, newAPY, txHash)
        ROUTER-->>MONITOR: RebalanceComplete
    else Delta <= 2%
        ROUTER-->>MONITOR: NoActionRequired
    end
```

---

## 3. ACP Job Lifecycle

The Agent Commerce Protocol defines a 5-stage lifecycle for every service execution:

```mermaid
stateDiagram-v2
    [*] --> Request: User Initiates
    Request --> Negotiation: Service Available
    Request --> Rejected: Service Unavailable
    Negotiation --> Execution: Terms Accepted
    Negotiation --> Rejected: Terms Declined
    Execution --> Settlement: Success
    Execution --> Failed: Error / Revert
    Failed --> Execution: Retry (max 3)
    Failed --> Rejected: Max Retries Exceeded
    Settlement --> Review: Fees Distributed
    Review --> [*]: Complete
    Rejected --> [*]: Refund if Paid
```

### 3.1 Stage Details

#### Stage 1: Request

```mermaid
sequenceDiagram
    participant USER as User
    participant MARKET as ACP Marketplace
    participant REG as SentinelRegistry

    USER->>MARKET: browseServices(filter)
    MARKET->>REG: queryServices(filters)
    REG-->>MARKET: serviceList[]
    MARKET-->>USER: displayServices

    USER->>MARKET: selectService(serviceId)
    MARKET->>REG: getServiceDetails(serviceId)
    REG-->>MARKET: {price, endpoint, TEE_status}
    MARKET-->>USER: showServiceDetails

    USER->>MARKET: submitRequest(params, payment)
    MARKET->>REG: createJob(serviceId, params, payment)
    REG->>REG: escrowPayment(payment)
    REG-->>MARKET: jobId + status
    MARKET-->>USER: jobCreated(jobId)
```

**Key Events**:
- `ServiceRequested(jobId, serviceId, user, payment)`
- `PaymentEscrowed(jobId, amount)`

#### Stage 2: Negotiation

```mermaid
sequenceDiagram
    participant REG as SentinelRegistry
    participant AGENT as Sentinel Agent
    participant TEE as TEE Enclave

    REG->>AGENT: jobAvailable(jobId, params)
    AGENT->>AGENT: evaluateJob(params)

    alt Agent Accepts
        AGENT->>TEE: prepareExecution(params)
        TEE->>TEE: validateParameters()
        TEE-->>AGENT: executionPlan + costEstimate
        AGENT->>REG: acceptJob(jobId, plan, cost)
        REG->>REG: updateStatus(jobId, NEGOTIATED)
    else Agent Rejects
        AGENT->>REG: rejectJob(jobId, reason)
        REG->>REG: releaseEscrow(jobId)
    end
```

**Key Events**:
- `JobAccepted(jobId, agent, plan)`
- `JobRejected(jobId, reason)`

#### Stage 3: Execution

```mermaid
sequenceDiagram
    participant TEE as TEE Enclave
    participant EXEC as Contract
    participant CHAIN as Base L2

    TEE->>TEE: loadStrategy(jobId)
    TEE->>TEE: executeInEnclave()

    alt Execution Successful
        TEE->>EXEC: submitResult(result, attestation)
        EXEC->>CHAIN: verifyAttestation(attestation)
        CHAIN-->>EXEC: attestationValid
        EXEC->>CHAIN: executeOnChain(result.calldata)
        CHAIN-->>EXEC: txReceipt
        EXEC->>EXEC: updateStatus(jobId, EXECUTED)
    else Execution Failed
        TEE->>EXEC: reportFailure(error, partialResult)
        EXEC->>EXEC: incrementRetry(jobId)
        EXEC->>EXEC: scheduleRetry(jobId, delay)
    end
```

**Key Events**:
- `ExecutionStarted(jobId, agent)`
- `ExecutionCompleted(jobId, result, txHash)`
- `ExecutionFailed(jobId, error, retryCount)`

#### Stage 4: Settlement

```mermaid
sequenceDiagram
    participant EXEC as SentinelRegistry
    participant USER as User
    participant TEE_PROVIDER as TEE Provider
    participant TREASURY as Treasury
    participant STAKERS as Staking Pool

    EXEC->>EXEC: calculateFees(jobResult)

    alt Successful Execution
        EXEC->>USER: deliverResult(jobId, output, proof)
        EXEC->>TEE_PROVIDER: payComputeFee(fee * 0.05)
        EXEC->>TREASURY: depositFee(fee * 0.15)
        EXEC->>STAKERS: distributeFee(fee * 0.80)
        EXEC->>EXEC: releaseEscrowToProvider(remaining)
    else Failed Execution
        EXEC->>USER: refundPayment(jobId, fullAmount)
        EXEC->>EXEC: logFailure(jobId, reason)
    end
```

**Fee Distribution**:
```
Total Fee Collected: $10.00
├── TEE Provider (5%):    $0.50  → Compute cost
├── Treasury (15%):       $1.50  → Development
└── Stakers (80%):        $8.00  → Yield distribution
```

**Key Events**:
- `SettlementCompleted(jobId, feesDistributed[])`
- `UserRefunded(jobId, amount)`

#### Stage 5: Review

```mermaid
sequenceDiagram
    participant USER as User
    participant REG as SentinelRegistry
    participant AGENT as Agent Score

    USER->>REG: submitReview(jobId, rating, comment)
    REG->>REG: validateJobOwnership(jobId, user)
    REG->>REG: updateAgentRating(agent, rating)
    REG->>AGENT: recalculateScore()
    AGENT-->>REG: newScore
    REG-->>USER: reviewRecorded
```

**Key Events**:
- `ReviewSubmitted(jobId, user, rating)`
- `AgentScoreUpdated(agent, newScore)`

### 3.2 Job State Machine

| State | Description | Transitions |
|-------|-------------|-------------|
| `REQUESTED` | Job created, payment escrowed | → `NEGOTIATED` or `REJECTED` |
| `NEGOTIATED` | Agent accepted, terms agreed | → `EXECUTING` or `REJECTED` |
| `EXECUTING` | TEE execution in progress | → `SETTLING` or `FAILED` |
| `FAILED` | Execution error, may retry | → `EXECUTING` (retry) or `REJECTED` (max retries) |
| `SETTLING` | Results delivered, fees calculated | → `COMPLETED` |
| `COMPLETED` | Job done, review available | → Final state |
| `REJECTED` | Job cancelled/refunded | → Final state |

---

## 4. Security Model and TEE Verification

### 4.1 Threat Model

```
┌─────────────────────────────────────────────────────────────┐
│                      THREAT ACTORS                           │
├───────────────┬─────────────────────────────────────────────┤
│ External      │ • MEV bots frontrunning trades              │
│               │ • Flash loan attackers                      │
│               │ • Oracle manipulation                       │
├───────────────┼─────────────────────────────────────────────┤
│ Internal      │ • Compromised agent code                    │
│               │ • Malicious TEE worker                      │
│               │ • Rogue developer                           │
├───────────────┼─────────────────────────────────────────────┤
│ Infrastructure│ • RPC failure / censorship                  │
│               │ • TEE hardware vulnerabilities              │
│               │ • Smart contract bugs                       │
└───────────────┴─────────────────────────────────────────────┘
```

### 4.2 TEE Verification Flow

```mermaid
graph TB
    subgraph "TEE Worker"
        CODE[Strategy WASM]
        KEYS[Encrypted Keys]
        EXEC[Gramine Runtime]
        QUOTE[DCAP Quote]
    end

    subgraph "Phala Network"
        PHALA_NODE[Phala Node]
        REGISTRY[Worker Registry]
        VERIFY[Quote Verifier]
        CC[Chainbridge CC]
    end

    subgraph "Base L2"
        SENTINEL[SentinelRegistry]
        VAULT[SentinelVault]
    end

    CODE -->|Loaded into| EXEC
    KEYS -->|Decrypted in| EXEC
    EXEC -->|Generates| QUOTE
    QUOTE -->|Submitted to| PHALA_NODE
    PHALA_NODE -->|Stores in| REGISTRY
    REGISTRY -->|Verifies via| VERIFY
    VERIFY -->|On-chain proof| CC
    CC -->|Verified event| SENTINEL
    SENTINEL -->|Authorizes| VAULT

    style QUOTE fill:#F59E0B,color:#fff
    style VERIFY fill:#10B981,color:#fff
```

### 4.3 Security Controls

| Layer | Control | Implementation |
|-------|---------|----------------|
| **Compute** | TEE Isolation | Intel TDX enclave, encrypted memory |
| **Attestation** | Remote Quote | DCAP attestation with on-chain verification |
| **Code** | Reproducible Builds | Docker-based build with hash verification |
| **Keys** | Enclave-Bound | Private keys never leave TEE, sealed storage |
| **Network** | TLS + mTLS | All agent-to-chain communication encrypted |
| **Contract** | Multi-Sig Admin | 3/5 multisig for critical operations |
| **Timelock** | 48-Hour Delay | All upgrades delayed with cancellation window |

### 4.4 TEE Quote Verification Contract

```solidity
/// @notice Verifies a TEE attestation quote from Phala Network
/// @param quote The DCAP attestation quote bytes
/// @param expectedMrenclave The expected measurement hash
/// @return valid Whether the attestation is valid
function verifyTEEQuote(
    bytes calldata quote,
    bytes32 expectedMrenclave
) external view returns (bool valid) {
    // 1. Verify quote signature (Intel DCAP)
    bool sigValid = DCAP.verifyQuoteSignature(quote);
    require(sigValid, "Invalid quote signature");

    // 2. Extract MRENCLAVE from quote
    bytes32 mrenclave = DCAP.extractMrenclave(quote);
    require(mrenclave == expectedMrenclave, "Unexpected enclave code");

    // 3. Check timestamp freshness (< 1 hour)
    uint256 quoteTime = DCAP.extractTimestamp(quote);
    require(block.timestamp - quoteTime < 1 hours, "Quote expired");

    // 4. Verify TCB level
    require(DCAP.tcbLevel(quote) >= TCB_MINIMUM, "TCB too low");

    return true;
}
```

---

## 5. Gas Optimization Strategies

### 5.1 Optimization Summary

| Strategy | Gas Saved | Implementation |
|----------|----------|----------------|
| **Packed Storage** | ~20,000 | Pack multiple uint128 in single slot |
| **Calldata vs Memory** | ~3,400 | Use calldata for read-only arrays |
| **Short Circuit** | ~2,100 | Order conditions by failure probability |
| **Unchecked Math** | ~1,500 | Use unchecked for safe arithmetic |
| **Event Packing** | ~1,200 | Indexed params for efficient filtering |
| **Batch Operations** | ~40% | Multi-call for bulk operations |
| **Cold/Warm Storage** | Variable | Cache frequently accessed values |

### 5.2 Storage Layout

```solidity
// Slot 0: Vault configuration (256 bits)
struct VaultConfig {
    uint64 depositCap;      // Max total deposits (18.4B with 6 decimals)
    uint64 withdrawalFee;   // Fee in basis points (max 655.35%)
    uint32 minDeposit;      // Minimum deposit amount
    uint32 cooldownPeriod;  // Withdrawal cooldown in blocks
    uint64 reserved;        // Reserved for future use
}

// Slot 1: Strategy allocation (packed)
struct StrategyAllocation {
    uint96 amount;          // Allocation amount
    uint16 apy;             // Current APY (basis points)
    uint16 riskScore;       // Risk rating (1-10000)
    uint8 strategyType;     // Strategy identifier
    uint32 lastRebalance;   // Last rebalance timestamp
    uint8 flags;            // Status flags
}
```

### 5.3 Batch Execution Pattern

```solidity
/// @notice Execute multiple arbitrage opportunities in a single transaction
/// @param trades Array of trade parameters
/// @return profits Array of profit amounts per trade
function executeBatchArbitrage(
    TradeParams[] calldata trades
) external onlyTEE returns (uint256[] memory profits) {
    profits = new uint256[](trades.length);

    for (uint256 i = 0; i < trades.length; ) {
        profits[i] = _executeSingleArbitrage(trades[i]);

        unchecked { ++i; } // Gas optimization
    }

    emit BatchExecuted(trades.length, _totalProfit(profits));
}
```

### 5.4 Gas Comparison

| Operation | Unoptimized | Optimized | Savings |
|-----------|------------|-----------|---------|
| Vault Deposit | 185,000 | 142,000 | 23% |
| Arbitrage (single) | 234,000 | 178,000 | 24% |
| Arbitrage (batch 5) | 1,170,000 | 685,000 | 41% |
| Yield Rebalance | 312,000 | 245,000 | 21% |
| Registry Register | 87,000 | 68,000 | 22% |

---

## 6. Monitoring and Alerting Architecture

### 6.1 Monitoring Stack

```mermaid
graph TB
    subgraph "Data Sources"
        CONTRACTS[Smart Contracts
        Event Logs]
        AGENTS[Agent Workers
        Metrics]
        CHAIN[Base L2
        Block Data]
        FRONTEND[Frontend
        User Metrics]
    end

    subgraph "Collection"
        THEGRAPH[The Graph
        Subgraphs]
        PROM[Prometheus
        Metrics]
        LOGS[Fluentd
        Log Aggregation]
    end

    subgraph "Storage"
        TSDB[TimescaleDB
        Time Series]
        PG[PostgreSQL
        Events]
        ELASTIC[Elasticsearch
        Logs]
    end

    subgraph "Visualization"
        GRAFANA[Grafana
        Dashboards]
        KIBANA[Kibana
        Log Search]
    end

    subgraph "Alerting"
        ALERTMANAGER[Alertmanager
        Routing]
        PAGERDUTY[PagerDuty
        On-Call]
        DISCORD[Discord
        Notifications]
        TWILIO[Twilio
        SMS]
    end

    CONTRACTS -->|Events| THEGRAPH
    AGENTS -->|Metrics| PROM
    CHAIN -->|Blocks| THEGRAPH
    FRONTEND -->|Analytics| PROM

    THEGRAPH -->|Indexed| PG
    PROM -->|Time Series| TSDB
    LOGS -->|Aggregated| ELASTIC

    TSDB -->|Queries| GRAFANA
    PG -->|Queries| GRAFANA
    ELASTIC -->|Search| KIBANA

    GRAFANA -->|Alerts| ALERTMANAGER
    ALERTMANAGER -->|Critical| PAGERDUTY
    ALERTMANAGER -->|Warnings| DISCORD
    ALERTMANAGER -->|Urgent| TWILIO
```

### 6.2 Key Metrics

| Category | Metric | Threshold | Alert |
|----------|--------|-----------|-------|
| **Health** | TEE Worker Uptime | < 99.5% | P1 |
| **Health** | Contract Balance | < 10% of max | P1 |
| **Performance** | Execution Latency | > 5 seconds | P2 |
| **Performance** | Failed Execution Rate | > 5% | P2 |
| **Security** | Failed Auth Attempts | > 10/min | P1 |
| **Security** | Unusual Withdrawal Pattern | > $100K/hour | P1 |
| **Business** | Active Jobs | Drop > 50% | P2 |
| **Business** | Revenue (hourly) | < 50% of average | P3 |

### 6.3 Grafana Dashboards

| Dashboard | Panels | Refresh |
|-----------|--------|---------|
| **System Overview** | TVL, active jobs, revenue, errors | 10s |
| **Contract Analytics** | Deposits, withdrawals, yield generated | 30s |
| **Agent Performance** | Execution time, success rate, profit | 5s |
| **Security Monitor** | Failed logins, unusual patterns, TEE status | 5s |
| **Gas Analytics** | Gas used, optimization stats, costs | 1m |

---

## 7. Incident Response Procedures

### 7.1 Severity Levels

| Level | Name | Criteria | Response Time |
|-------|------|----------|---------------|
| **P1** | Critical | Funds at risk, contract exploit, TEE compromise | 15 minutes |
| **P2** | High | Service degraded, elevated failures, security anomaly | 1 hour |
| **P3** | Medium | Performance issue, partial outage | 4 hours |
| **P4** | Low | Non-critical bug, cosmetic issue | 24 hours |

### 7.2 Response Playbooks

#### Smart Contract Exploit (P1)

```
T+0min   ALERT: Anomaly detected (unusual withdrawal pattern)
T+1min   PAGE: On-call engineer notified via PagerDuty
T+5min   ASSESS: Engineer reviews contract state, confirms exploit
T+8min   EXECUTE: Pause contract via PauseGuardian
T+10min  NOTIFY: Post in #incidents Discord, tweet from @SentinelOS
T+15min  INVESTIGATE: Begin forensic analysis, preserve evidence
T+30min  COMMUNICATE: Update community with initial findings
T+1hr    MITIGATE: Deploy emergency patch if available
T+4hrs   UPDATE: Detailed post-mortem shared
T+24hrs  RESOLVE: Contract unpaused or migration executed
T+7days  REPORT: Full incident report published
```

#### TEE Worker Failure (P1)

```
T+0min   ALERT: TEE worker heartbeat missed (> 2 minutes)
T+1min   PAGE: On-call engineer + TEE team
T+5min   FAILOVER: Promote standby worker, update Registry
T+10min  VERIFY: New worker attestation confirmed on-chain
T+15min  NOTIFY: Users informed of brief service interruption
T+30min  INVESTIGATE: Root cause analysis of failed worker
T+2hrs   RESTORE: Original worker restored or decommissioned
```

### 7.3 Emergency Contacts

| Role | Contact | Escalation |
|------|---------|------------|
| On-Call Engineer | PagerDuty rotation | Auto-escalates in 15min |
| Security Lead | security@sentinelos.io | Direct line |
| TEE Specialist | tee-ops@sentinelos.io | 24/7 |
| Contracts Lead | contracts@sentinelos.io | Business hours |

---

## 8. UUPS Upgrade Strategy

### 8.1 Upgrade Flow

```mermaid
sequenceDiagram
    participant MULTI as Multisig (3/5)
    participant TIME as Timelock (48h)
    participant PROXY as UUPS Proxy
    participant OLD as Old Implementation
    participant NEW as New Implementation

    MULTI->>MULTI: proposeUpgrade(newImpl, callData)
    MULTI->>TIME: schedule(operation, 48h delay)

    Note over TIME: 48-hour waiting period
    Note over TIME: Cancellation window open

    alt No Cancellation
        TIME->>PROXY: executeUpgradeTo(newImpl)
        PROXY->>PROXY: _authorizeUpgrade()
        PROXY->>NEW: delegatecall upgradeTo(newImpl)
        NEW->>PROXY: update implementation slot
        PROXY-->>TIME: UpgradeComplete
        TIME-->>MULTI: OperationExecuted
    else Cancellation Requested
        MULTI->>TIME: cancel(operation)
        TIME-->>MULTI: OperationCancelled
    end
```

### 8.2 Upgrade Safety

| Mechanism | Purpose | Implementation |
|-----------|---------|----------------|
| **48-Hour Timelock** | Community review window | OpenZeppelin TimelockController |
| **3/5 Multisig** | Distributed authority | Gnosis Safe |
| **Upgrade Authorization** | Role-based access | `_authorizeUpgrade` override |
| **Storage Gaps** | Future-proof storage | `uint256[50] __gap` |
| **Storage Layout Check** | Prevent collisions | `forge inspect --storage-layout` |
| **Dry Run** | Validate before execution | `forge script --dry-run` |

### 8.3 Storage Layout Preservation

```solidity
/// SentinelVault.sol — Storage layout
contract SentinelVault is ERC4626, UUPSUpgradeable {
    // Slot 0-9: ERC20 base (name, symbol, balances)
    // Slot 10-19: ERC4626 base (asset, totalAssets)

    // --- SentinelVault Storage ---
    uint256 public depositCap;          // Slot 20
    uint256 public withdrawalFee;       // Slot 21
    mapping(bytes32 => Strategy) strategies; // Slot 22
    address public yieldRouter;         // Slot 23
    bool public paused;                 // Slot 24

    // --- Gap for future upgrades ---
    uint256[45] private __gap;          // Slots 25-69 reserved
}
```

---

## 9. Database Schema

### 9.1 Entity Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ VAULT_POSITIONS : has
    USERS ||--o{ EXECUTIONS : initiates
    USERS ||--o{ REVIEWS : writes
    VAULT_POSITIONS ||--o{ REBALANCES : undergoes
    EXECUTIONS ||--|| REVIEWS : receives
    AGENTS ||--o{ EXECUTIONS : performs
    SERVICES ||--o{ EXECUTIONS : defines
    STRATEGIES ||--o{ REBALANCES : changes

    USERS {
        uuid id PK
        string wallet_address UK
        string ens_name
        timestamp created_at
        int reputation_score
        bool is_premium
    }

    VAULT_POSITIONS {
        uuid id PK
        uuid user_id FK
        string asset_address
        decimal shares
        decimal assets
        timestamp deposited_at
        timestamp last_claim
        decimal total_yield_earned
    }

    EXECUTIONS {
        uuid id PK
        uuid user_id FK
        uuid agent_id FK
        uuid service_id FK
        string status
        decimal payment_amount
        string payment_token
        json input_params
        json output_result
        string tx_hash
        string attestation_quote
        int gas_used
        timestamp created_at
        timestamp completed_at
    }

    AGENTS {
        uuid id PK
        string name
        string acp_id UK
        string tee_worker_address
        decimal reputation_score
        int total_executions
        int successful_executions
        bool is_active
        timestamp registered_at
    }

    SERVICES {
        uuid id PK
        string acp_id UK
        string name
        string description
        decimal base_price
        string currency
        string endpoint_url
        json schema
        bool is_active
    }

    REVIEWS {
        uuid id PK
        uuid execution_id FK
        uuid user_id FK
        int rating
        text comment
        timestamp created_at
    }

    STRATEGIES {
        uuid id PK
        string name
        string protocol
        string contract_address
        decimal current_apy
        decimal risk_score
        decimal tvl
        bool is_active
    }

    REBALANCES {
        uuid id PK
        uuid position_id FK
        uuid strategy_from FK
        uuid strategy_to FK
        decimal amount
        decimal yield_delta
        string tx_hash
        timestamp executed_at
    }
```

### 9.2 Key Queries

```sql
-- User portfolio overview
SELECT 
    vp.asset_address,
    vp.shares,
    vp.assets,
    vp.total_yield_earned,
    s.current_apy
FROM vault_positions vp
JOIN strategies s ON vp.strategy_id = s.id
WHERE vp.user_id = $1;

-- Agent performance leaderboard
SELECT 
    a.name,
    a.acp_id,
    (a.successful_executions::float / a.total_executions) as success_rate,
    COUNT(e.id) as monthly_executions,
    AVG(e.gas_used) as avg_gas
FROM agents a
LEFT JOIN executions e ON a.id = e.agent_id
WHERE e.created_at > NOW() - INTERVAL '30 days'
GROUP BY a.id
ORDER BY success_rate DESC;

-- Revenue analytics
SELECT 
    DATE_TRUNC('day', created_at) as day,
    SUM(payment_amount) as revenue,
    COUNT(*) as executions,
    AVG(gas_used * gas_price) as avg_gas_cost
FROM executions
WHERE status = 'completed'
GROUP BY DATE_TRUNC('day', created_at)
ORDER BY day DESC;
```

---

## 10. API Endpoints

### 10.1 REST API

#### Authentication

All endpoints require Bearer token authentication:

```
Authorization: Bearer <JWT_TOKEN>
```

#### Base URL

```
https://api.sentinelos.io/v1
```

### 10.2 Endpoint Reference

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| `GET` | `/health` | Health check | None |
| `GET` | `/services` | List all ACP services | None |
| `GET` | `/services/:id` | Get service details | None |
| `POST` | `/jobs` | Create execution job | Required |
| `GET` | `/jobs/:id` | Get job status | Required |
| `POST` | `/jobs/:id/cancel` | Cancel pending job | Required |
| `GET` | `/jobs/:id/result` | Get job result | Required |
| `GET` | `/vault/positions` | List vault positions | Required |
| `POST` | `/vault/deposit` | Deposit to vault | Required |
| `POST` | `/vault/withdraw` | Withdraw from vault | Required |
| `GET` | `/agents` | List active agents | None |
| `GET` | `/agents/:id/stats` | Agent performance | None |
| `GET` | `/analytics/tvl` | Total value locked | None |
| `GET` | `/analytics/revenue` | Protocol revenue | None |
| `GET` | `/price/:token` | Token price feed | None |
| `GET` | `/arbitrage/opportunities` | Live arb opportunities | None |

### 10.3 Example Requests

#### Create Job

```bash
curl -X POST https://api.sentinelos.io/v1/jobs \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "service_id": "sentinel-arb-002",
    "params": {
      "token_in": "0x4200000000000000000000000000000000000006",
      "token_out": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      "max_slippage": 0.005
    },
    "payment": {
      "token": "0xSENTINEL",
      "amount": "2500000000000000000"
    }
  }'
```

**Response:**
```json
{
  "job_id": "job_abc123",
  "status": "REQUESTED",
  "service": {
    "id": "sentinel-arb-002",
    "name": "Arbitrage Scanner",
    "price": 2.50
  },
  "payment": {
    "amount": "2.50",
    "currency": "USD",
    "escrowed": true
  },
  "created_at": "2026-04-15T10:30:00Z",
  "estimated_duration": "15s"
}
```

#### Get Job Result

```bash
curl https://api.sentinelos.io/v1/jobs/job_abc123/result \
  -H "Authorization: Bearer $TOKEN"
```

**Response:**
```json
{
  "job_id": "job_abc123",
  "status": "COMPLETED",
  "result": {
    "executed": true,
    "profit": "12.45",
    "currency": "USDC",
    "tx_hash": "0xabc...",
    "gas_used": 156000,
    "execution_time_ms": 3200
  },
  "attestation": {
    "quote_hash": "0xdef...",
    "verified": true,
    "tee_worker": "phala-worker-001"
  },
  "fees": {
    "service_fee": "2.50",
    "performance_fee": "0.25",
    "gas_cost": "1.20"
  },
  "completed_at": "2026-04-15T10:30:18Z"
}
```

#### Get Price Feed

```bash
curl https://api.sentinelos.io/v1/price/ETH
```

**Response:**
```json
{
  "token": "ETH",
  "address": "0x4200000000000000000000000000000000000006",
  "price_usd": "3452.18",
  "sources": [
    {"name": "Chainlink", "price": "3452.15", "confidence": 0.99},
    {"name": "Uniswap V3", "price": "3452.21", "confidence": 0.95},
    {"name": "Coinbase", "price": "3452.18", "confidence": 0.98}
  ],
  "updated_at": "2026-04-15T10:30:00Z"
}
```

### 10.4 WebSocket API

Real-time updates via WebSocket:

```javascript
const ws = new WebSocket('wss://api.sentinelos.io/v1/ws');

// Subscribe to price updates
ws.send(JSON.stringify({
  action: 'subscribe',
  channel: 'prices',
  tokens: ['ETH', 'USDC', 'cbETH']
}));

// Subscribe to job updates
ws.send(JSON.stringify({
  action: 'subscribe',
  channel: 'jobs',
  job_id: 'job_abc123'
}));

ws.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log('Update:', data);
};
```

### 10.5 Rate Limits

| Tier | Requests/Min | WebSocket Conns | Price |
|------|-------------|-----------------|-------|
| **Free** | 60 | 1 | $0 |
| **Developer** | 600 | 5 | $49/mo |
| **Pro** | 6,000 | 25 | $199/mo |
| **Enterprise** | Custom | Custom | Contact |

---

## 11. Deployment Topology

### 11.1 Infrastructure Diagram

```mermaid
graph TB
    subgraph "Edge Layer"
        CF[Cloudflare
        CDN + WAF + DDoS]
    end

    subgraph "Application Layer"
        subgraph "Region: US-East"
            WEB1[Next.js Frontend
            Vercel]
            API1[API Server
            Node.js + Express]
        end

        subgraph "Region: EU-West"
            WEB2[Next.js Frontend
            Vercel]
            API2[API Server
            Node.js + Express]
        end
    end

    subgraph "Worker Layer"
        ORCH1[Orchestrator Primary
        Node.js + BullMQ]
        ORCH2[Orchestrator Standby
        Node.js + BullMQ]
    end

    subgraph "TEE Layer"
        TEE1[Phala Worker 1
        Intel TDX]
        TEE2[Phala Worker 2
        Intel TDX]
        TEE3[Phala Worker 3
        Intel TDX]
    end

    subgraph "Data Layer"
        REDIS_HA[(Redis Sentinel
        HA Cache)]
        POSTGRES_HA[(PostgreSQL
        Primary + Replica)]
        IPFS_NODE[IPFS Node
        Strategy Storage]
    end

    subgraph "Monitoring"
        PROM_CLUSTER[Prometheus
        HA Pair]
        GRAFANA_UI[Grafana
        Dashboards]
        ALERT_MGR[Alertmanager
        HA]
    end

    CF -->|Route| WEB1
    CF -->|Route| WEB2
    WEB1 -->|API| API1
    WEB2 -->|API| API2
    API1 -->|Jobs| ORCH1
    API2 -->|Jobs| ORCH1
    ORCH1 -->|Queue| REDIS_HA
    ORCH1 -->|Execute| TEE1
    ORCH1 -->|Execute| TEE2
    ORCH2 -->|Failover| TEE3
    TEE1 -->|Store| POSTGRES_HA
    TEE1 -->|Load| IPFS_NODE
    ORCH1 -.->|Health Check| ORCH2

    API1 -->|Metrics| PROM_CLUSTER
    TEE1 -->|Metrics| PROM_CLUSTER
    PROM_CLUSTER -->|Visualize| GRAFANA_UI
    PROM_CLUSTER -->|Alert| ALERT_MGR
```

### 11.2 Hardware Specifications

| Component | Instance | CPU | RAM | Storage | Count |
|-----------|----------|-----|-----|---------|-------|
| API Server | c6i.xlarge | 4 vCPU | 8 GB | 50 GB SSD | 4 |
| Orchestrator | c6i.2xlarge | 8 vCPU | 16 GB | 100 GB SSD | 2 |
| Redis | r6g.large | 2 vCPU | 16 GB | — | 3 (HA) |
| PostgreSQL | r6i.xlarge | 4 vCPU | 32 GB | 500 GB SSD | 2 (Primary + Replica) |
| TEE Worker | Phala Cloud | Intel TDX | 16 GB | 100 GB | 3 |

### 11.3 High Availability

| Service | Availability | Failover | RPO | RTO |
|---------|-------------|----------|-----|-----|
| Frontend | 99.99% | Vercel Edge | N/A | 0s |
| API | 99.95% | Active-Active | N/A | 10s |
| Orchestrator | 99.9% | Hot Standby | 0 | 30s |
| TEE Workers | 99.9% | 3-of-3 consensus | 0 | 60s |
| Database | 99.99% | Streaming Replica | <1s | 60s |
| Redis | 99.95% | Sentinel HA | 0 | 10s |

### 11.4 Backup Strategy

| Data Type | Frequency | Retention | Storage |
|-----------|-----------|-----------|---------|
| PostgreSQL | Continuous (WAL) + Daily | 30 days | S3 + Cross-region |
| Redis | Hourly snapshots | 7 days | S3 |
| Event Logs | Real-time stream | 90 days | S3 + Elasticsearch |
| Contract State | On-chain (immutable) | Forever | Base L2 |

---

*This architecture document is a living document. Last updated: April 2026. For questions or updates, contact: engineering@sentinelos.io*
