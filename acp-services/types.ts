/**
 * @file types.ts
 * @description Shared TypeScript types for SentinelOS ACP (Agent Communication Protocol) services.
 * Contains all domain models, configuration interfaces, and environment variable types
 * used across the ACP service ecosystem.
 *
 * @module sentinelos/acp-services/types
 * @version 1.0.0
 */

import { type Address, type Hash, type Hex } from "viem";
import { type z } from "zod";

// ───────────────────────────────────────────────────────────────────────────────
// JSON Schema Types for Service Input/Output Validation
// ───────────────────────────────────────────────────────────────────────────────

/** Primitive JSON schema property types supported for service I/O validation. */
export type JSONSchemaType =
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "array"
  | "object";

/** A single property definition within a JSON schema. */
export interface JSONSchemaProperty {
  /** The primitive type of this property. */
  type: JSONSchemaType;
  /** Human-readable description of the property. */
  description?: string;
  /** Whether this property must be provided. */
  required?: boolean;
  /** For array types, the schema of individual items. */
  items?: JSONSchemaProperty;
  /** For object types, nested property definitions. */
  properties?: Record<string, JSONSchemaProperty>;
  /** Enumerated allowed values. */
  enum?: (string | number | boolean)[];
  /** Minimum value for numeric types. */
  minimum?: number;
  /** Maximum value for numeric types. */
  maximum?: number;
  /** Minimum string length. */
  minLength?: number;
  /** Maximum string length. */
  maxLength?: number;
  /** Regular expression pattern for string validation. */
  pattern?: string;
  /** Default value when not provided. */
  default?: unknown;
}

/**
 * JSON Schema definition for validating service inputs or outputs.
 * Used to dynamically generate Zod schemas and OpenAPI documentation.
 */
export interface JSONSchemaDefinition {
  /** Schema dialect identifier. */
  $schema?: string;
  /** The root type of the schema. */
  type: "object";
  /** Human-readable title. */
  title?: string;
  /** Detailed description of what this schema validates. */
  description?: string;
  /** Property definitions for the object. */
  properties: Record<string, JSONSchemaProperty>;
  /** List of required property names. */
  required?: string[];
  /** Additional properties not defined in `properties` are allowed. */
  additionalProperties?: boolean;
}

// ───────────────────────────────────────────────────────────────────────────────
// Core ACP Service Types
// ───────────────────────────────────────────────────────────────────────────────

/** Supported service categories for organizing and discovering ACP services. */
export type ServiceCategory =
  | "defi"
  | "analytics"
  | "trading"
  | "social"
  | "governance"
  | "bridge"
  | "identity"
  | "storage"
  | "compute"
  | "custom";

/** Lifecycle status of an ACP service. */
export type ServiceStatus =
  | "active"      // Service is online and accepting requests
  | "inactive"    // Service is registered but not accepting requests
  | "deprecated"  // Service is being phased out
  | "suspended";  // Service temporarily unavailable

/**
 * Represents a registered ACP service that agents can discover and invoke.
 * Each service defines its input/output schemas and pricing for deterministic execution.
 */
export interface ACPService {
  /** Unique service identifier (kebab-case slug). */
  readonly id: string;
  /** Human-readable service name. */
  readonly name: string;
  /** Detailed description of what the service does. */
  readonly description: string;
  /** Categorization for service discovery. */
  readonly category: ServiceCategory;
  /** Current operational status. */
  readonly status: ServiceStatus;
  /** Semantic version of the service (e.g., "1.2.3"). */
  readonly version: string;
  /**
   * Price in wei to invoke this service.
   * @example 1000000000000000n // 0.001 ETH
   */
  readonly price: bigint;
  /**
   * Price in human-readable format (for display purposes).
   * @example "0.001"
   */
  readonly priceEth: string;
  /** JSON schema defining expected input parameters. */
  readonly inputSchema: JSONSchemaDefinition;
  /** JSON schema defining the structure of successful outputs. */
  readonly outputSchema: JSONSchemaDefinition;
  /** EVM address of the service provider (receives payment). */
  readonly providerAddress: Address;
  /** On-chain registry address where this service is registered. */
  readonly registryAddress?: Address;
  /** Block timestamp when the service was registered. */
  readonly createdAt?: number;
  /** Block timestamp of the last service update. */
  readonly updatedAt?: number;
  /** Tags for enhanced service discovery. */
  readonly tags?: string[];
}

// ───────────────────────────────────────────────────────────────────────────────
// Request / Response Types
// ───────────────────────────────────────────────────────────────────────────────

/** The current state of an ACP request through its lifecycle. */
export type RequestStatus =
  | "pending"     // Awaiting blockchain confirmation
  | "confirmed"   // On-chain, awaiting execution
  | "executing"   // Service is processing
  | "completed"   // Execution finished successfully
  | "failed"      // Execution failed (see error)
  | "refunded";   // Payment refunded due to failure

/**
 * An incoming ACP service request submitted by an agent or external caller.
 * Immutable once recorded on-chain.
 */
export interface ACPRequest {
  /** Unique request identifier (UUID v4 or on-chain nonce-based). */
  readonly requestId: string;
  /** The service being invoked. */
  readonly serviceId: string;
  /** Input parameters validated against the service's inputSchema. */
  readonly inputs: Record<string, unknown>;
  /** EVM address of the requesting agent/wallet. */
  readonly requesterAddress: Address;
  /** Unix timestamp (seconds) when the request was created. */
  readonly timestamp: number;
  /** Transaction hash of the on-chain request. */
  readonly txHash?: Hash;
  /** Current lifecycle status. */
  readonly status: RequestStatus;
  /** Effective gas price at time of request (wei). */
  readonly gasPrice?: bigint;
  /** Maximum gas the requester is willing to spend. */
  readonly gasLimit?: bigint;
}

/**
 * The result of executing an ACP service request.
 * Contains either successful outputs or a structured error.
 */
export interface ACPResponse {
  /** Matches the requestId of the corresponding ACPRequest. */
  readonly requestId: string;
  /** Whether the service execution completed successfully. */
  readonly success: boolean;
  /** Service output data (populated when success === true). */
  readonly outputs?: Record<string, unknown>;
  /** Structured error information (populated when success === false). */
  readonly error?: ACPErrorDetails;
  /** On-chain transaction hash of the response settlement. */
  readonly txHash?: Hash;
  /** Actual gas consumed for execution (wei). */
  readonly gasCost?: bigint;
  /** Block timestamp when the response was recorded. */
  readonly completedAt?: number;
}

/** Structured error details for failed ACP service executions. */
export interface ACPErrorDetails {
  /** Machine-readable error code. */
  readonly code: string;
  /** Human-readable error message. */
  readonly message: string;
  /** Original error that caused the failure (for debugging). */
  readonly cause?: string;
  /** Stack trace captured at error origin (development only). */
  readonly stack?: string;
  /** Whether the caller's payment was refunded. */
  readonly refunded: boolean;
  /** Partial outputs that were available before failure. */
  readonly partialOutputs?: Record<string, unknown>;
}

// ───────────────────────────────────────────────────────────────────────────────
// Generic Result Type
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Discriminated union representing the result of an operation that may fail.
 * Preferred over throwing exceptions for business-logic flows.
 *
 * @template T - The type of the successful payload.
 *
 * @example
 * ```typescript
 * const result: ServiceResult<string> = await someOperation();
 * if (result.ok) {
 *   console.log(result.value);
 * } else {
 *   console.error(result.error.code, result.error.message);
 * }
 * ```
 */
export type ServiceResult<T> =
  | { readonly ok: true; readonly value: T; readonly metadata?: ResultMetadata }
  | { readonly ok: false; readonly error: ServiceError; readonly metadata?: ResultMetadata };

/** Additional metadata attached to a service result. */
export interface ResultMetadata {
  /** Duration of the operation in milliseconds. */
  readonly durationMs: number;
  /** Number of retry attempts before success/failure. */
  readonly retryCount?: number;
  /** Request ID for distributed tracing. */
  readonly requestId?: string;
  /** Block number at time of execution. */
  readonly blockNumber?: bigint;
}

/** Standardized error shape for all service failures. */
export interface ServiceError {
  /** Machine-readable error code (e.g., "INSUFFICIENT_FUNDS"). */
  readonly code: string;
  /** Human-readable description. */
  readonly message: string;
  /** HTTP status code equivalent (for API responses). */
  readonly statusCode?: number;
  /** Whether the operation can be retried. */
  readonly retryable: boolean;
  /** Original error cause for debugging. */
  readonly cause?: unknown;
}

// ───────────────────────────────────────────────────────────────────────────────
// Configuration Types
// ───────────────────────────────────────────────────────────────────────────────

/**
 * On-chain contract addresses required for ACP service operation.
 * Addresses are network-specific and loaded per-chain.
 */
export interface ContractAddresses {
  /** ACP Registry — service discovery and registration. */
  readonly acpRegistry: Address;
  /** ACP Router — request routing and payment handling. */
  readonly acpRouter: Address;
  /** SentinelOS Agent Registry — agent identity and reputation. */
  readonly agentRegistry: Address;
  /** SentinelOS Task Manager — task scheduling and execution. */
  readonly taskManager: Address;
  /** SentinelOS Reputation Engine — scoring and slashing. */
  readonly reputationEngine: Address;
  /** SentinelOS Treasury — fee collection and distribution. */
  readonly treasury: Address;
  /** Price oracle for ETH/USD conversions (Chainlink or similar). */
  readonly priceOracle: Address;
  /** Wrapped ETH for native token operations. */
  readonly weth: Address;
}

/** Pricing tiers for service subscription and rate limiting. */
export interface PriceTier {
  /** Tier identifier. */
  readonly tier: "free" | "basic" | "pro" | "enterprise" | "custom";
  /** Price per request in wei. */
  readonly price: bigint;
  /** Price in ETH for display. */
  readonly priceEth: string;
  /** Maximum requests per hour. */
  readonly requestsPerHour: number;
  /** Maximum requests per day. */
  readonly requestsPerDay: number;
  /** Maximum gas per request (wei). */
  readonly maxGasPerRequest: bigint;
  /** Whether priority execution is included. */
  readonly priorityExecution: boolean;
  /** Custom rate limit overrides (requests per window). */
  readonly customLimits?: Record<string, number>;
}

/**
 * Base configuration for all ACP services.
 * Loaded from environment variables and validated at startup.
 */
export interface BaseConfig {
  /** RPC endpoint URL (supports HTTP and WebSocket). */
  readonly rpcUrl: string;
  /** Chain ID of the target network. */
  readonly chainId: number;
  /** Human-readable chain name. */
  readonly chainName: string;
  /** EVM private key for the service wallet (0x-prefixed hex). */
  readonly privateKey: Hex;
  /** Service wallet address derived from privateKey. */
  readonly serviceAddress: Address;
  /** On-chain contract addresses for the configured chain. */
  readonly contractAddresses: ContractAddresses;
  /** Pricing configuration for this service. */
  readonly priceTiers: PriceTier[];
  /** Redis connection URL for caching and rate limiting. */
  readonly redisUrl?: string;
  /** Maximum gas limit for any single transaction. */
  readonly maxGasLimit: bigint;
  /** Target confirmation blocks (1 for instant, 12 for finality). */
  readonly confirmationBlocks: number;
  /** Whether to enable debug logging. */
  readonly debug: boolean;
  /** Service name for logging and metrics. */
  readonly serviceName: string;
  /** Service version (semver). */
  readonly serviceVersion: string;
}

// ───────────────────────────────────────────────────────────────────────────────
// Retry & Circuit Breaker Types
// ───────────────────────────────────────────────────────────────────────────────

/** Configuration for the retry utility. */
export interface RetryConfig {
  /** Maximum number of retry attempts before giving up. @default 3 */
  readonly maxRetries: number;
  /** Initial delay between retries in milliseconds. @default 1000 */
  readonly baseDelayMs: number;
  /** Maximum delay cap in milliseconds. @default 30000 */
  readonly maxDelayMs: number;
  /** Exponential backoff multiplier. @default 2 */
  readonly backoffMultiplier: number;
  /** Add random jitter to prevent thundering herd. @default true */
  readonly jitter: boolean;
  /** Only retry errors matching these predicates. @default [] (retry all) */
  readonly retryIf?: Array<(error: unknown) => boolean>;
  /** Callback invoked on each retry attempt. */
  readonly onRetry?: (attempt: number, error: unknown, delayMs: number) => void;
}

/** Configuration for circuit breaker pattern. */
export interface CircuitBreakerConfig {
  /** Number of failures before opening the circuit. @default 5 */
  readonly failureThreshold: number;
  /** Time in ms before attempting to close the circuit. @default 30000 */
  readonly resetTimeoutMs: number;
  /** Half-open probe attempts. @default 1 */
  readonly halfOpenMaxCalls: number;
}

/** Current state of a circuit breaker. */
export type CircuitState = "closed" | "open" | "half-open";

// ───────────────────────────────────────────────────────────────────────────────
// Rate Limiting Types
// ───────────────────────────────────────────────────────────────────────────────

/** Rate limit configuration per requester or globally. */
export interface RateLimitConfig {
  /** Maximum requests allowed in the window. */
  readonly maxRequests: number;
  /** Time window in seconds. */
  readonly windowSeconds: number;
  /** Key function to identify the rate limit bucket. */
  readonly keyPrefix?: string;
}

/** Result of a rate limit check. */
export interface RateLimitResult {
  /** Whether the request is allowed. */
  readonly allowed: boolean;
  /** Remaining requests in the current window. */
  readonly remaining: number;
  /** Unix timestamp when the window resets. */
  readonly resetAt: number;
  /** Total limit for the window. */
  readonly limit: number;
}

// ───────────────────────────────────────────────────────────────────────────────
// Environment Variable Types
// ───────────────────────────────────────────────────────────────────────────────

/**
 * All environment variables consumed by ACP services.
 * Define these in a `.env` file or inject via your deployment platform.
 */
export interface ACPServiceEnvVars {
  // ── Required ──
  /** RPC endpoint for blockchain connectivity. */
  readonly RPC_URL: string;
  /** Chain ID — 8453 for Base Mainnet, 84532 for Base Sepolia. */
  readonly CHAIN_ID: string;
  /** EVM private key for the service wallet (0x-prefixed, 64 hex chars). */
  readonly PRIVATE_KEY: string;
  /** Human-readable service identifier for logs and metrics. */
  readonly SERVICE_NAME: string;
  /** Semantic version of the running service. */
  readonly SERVICE_VERSION: string;

  // ── Optional ──
  /** Enable verbose debug logging. @default "false" */
  readonly DEBUG?: string;
  /** Redis URL for distributed caching and rate limiting. */
  readonly REDIS_URL?: string;
  /** Maximum gas per transaction in wei. @default "500000" */
  readonly MAX_GAS_LIMIT?: string;
  /** Block confirmations to wait for. @default "1" */
  readonly CONFIRMATION_BLOCKS?: string;
  /** Custom ACP Registry address (overrides defaults). */
  readonly ACP_REGISTRY_ADDRESS?: string;
  /** Custom ACP Router address (overrides defaults). */
  readonly ACP_ROUTER_ADDRESS?: string;
  /** Custom Agent Registry address (overrides defaults). */
  readonly AGENT_REGISTRY_ADDRESS?: string;
  /** OpenAI API key for AI-powered services. */
  readonly OPENAI_API_KEY?: string;
  /** Telegram bot token for notification services. */
  readonly TELEGRAM_BOT_TOKEN?: string;
  /** Etherscan-compatible API key for contract verification. */
  readonly ETHERSCAN_API_KEY?: string;
  /** Datadog API key for metrics shipping. */
  readonly DATADOG_API_KEY?: string;
  /** Port for the HTTP service. @default "3000" */
  readonly PORT?: string;
  /** Node environment. @default "production" */
  readonly NODE_ENV?: string;
  /** Log format: "json" or "pretty". @default "json" */
  readonly LOG_FORMAT?: string;
}

// ───────────────────────────────────────────────────────────────────────────────
// Provider / Client Types
// ───────────────────────────────────────────────────────────────────────────────

/** Supported Viem transport types. */
export type TransportType = "http" | "webSocket" | "fallback" | "custom";

/** Configuration for creating a Viem public client. */
export interface ProviderConfig {
  /** RPC endpoint URL. */
  readonly url: string;
  /** Request timeout in milliseconds. @default 30000 */
  readonly timeout?: number;
  /** Number of retry attempts for RPC calls. @default 3 */
  readonly retryCount?: number;
  /** Polling interval for event watchers in milliseconds. @default 4000 */
  readonly pollingInterval?: number;
  /** Custom HTTP headers. */
  readonly headers?: Record<string, string>;
  /** Transport type preference. */
  readonly transportType?: TransportType;
}

// ───────────────────────────────────────────────────────────────────────────────
// Event / Webhook Types
// ───────────────────────────────────────────────────────────────────────────────

/** Events emitted by ACP services for external subscribers. */
export type ACPEventType =
  | "service.registered"
  | "service.updated"
  | "service.deregistered"
  | "request.created"
  | "request.executing"
  | "request.completed"
  | "request.failed"
  | "request.refunded"
  | "payment.received"
  | "payment.released"
  | "payment.refunded";

/** An ACP event payload for webhook delivery or internal pub/sub. */
export interface ACPEvent {
  readonly type: ACPEventType;
  readonly timestamp: number;
  readonly requestId?: string;
  readonly serviceId?: string;
  readonly data: Record<string, unknown>;
  readonly blockNumber?: bigint;
  readonly txHash?: Hash;
}

/** Webhook subscription configuration. */
export interface WebhookConfig {
  readonly url: string;
  readonly events: ACPEventType[];
  readonly secret?: string;
  readonly headers?: Record<string, string>;
  readonly retryAttempts?: number;
}

// ───────────────────────────────────────────────────────────────────────────────
// SentinelOS-Specific Types
// ───────────────────────────────────────────────────────────────────────────────

/** Represents a registered agent in the SentinelOS ecosystem. */
export interface Agent {
  readonly id: string;
  readonly name: string;
  readonly ownerAddress: Address;
  readonly publicKey: Hex;
  readonly reputationScore: number;
  readonly totalTasksCompleted: number;
  readonly totalTasksFailed: number;
  readonly registeredAt: number;
  readonly metadataURI?: string;
  readonly status: "active" | "inactive" | "banned";
}

/** A task scheduled through the SentinelOS Task Manager. */
export interface Task {
  readonly id: string;
  readonly agentId: string;
  readonly serviceId: string;
  readonly inputs: Record<string, unknown>;
  readonly status: "pending" | "assigned" | "executing" | "completed" | "failed" | "cancelled";
  readonly priority: number;
  readonly createdAt: number;
  readonly deadline?: number;
  readonly result?: ACPResponse;
}

// ───────────────────────────────────────────────────────────────────────────────
// Utility Types
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Infer the Zod schema type from a JSON schema definition.
 * Used to bridge runtime validation with static types.
 */
export type InferredZodType<T extends JSONSchemaDefinition> = z.ZodObject<
  Record<string, z.ZodTypeAny>
>;

/** Pagination parameters for list queries. */
export interface PaginationParams {
  readonly page: number;
  readonly limit: number;
  readonly sortBy?: string;
  readonly sortOrder?: "asc" | "desc";
}

/** Paginated response wrapper. */
export interface PaginatedResult<T> {
  readonly items: readonly T[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly totalPages: number;
  readonly hasNext: boolean;
  readonly hasPrev: boolean;
}

/** Health check response for service monitoring. */
export interface HealthCheckResult {
  readonly status: "healthy" | "degraded" | "unhealthy";
  readonly service: string;
  readonly version: string;
  readonly uptime: number;
  readonly timestamp: number;
  readonly checks: Record<string, { readonly status: "pass" | "fail" | "warn"; readonly responseMs: number; readonly message?: string }>;
}
