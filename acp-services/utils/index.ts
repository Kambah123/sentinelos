/**
 * @file utils/index.ts
 * @description Barrel export for SentinelOS ACP service utilities.
 * Centralizes all utility modules for clean imports.
 *
 * @module sentinelos/acp-services/utils
 * @version 1.0.0
 */

// Configuration
export {
  loadConfig,
  getConfig,
  resetConfigCache,
  validateEnv,
  getProvider,
  getWallet,
  getChainById,
  isChainSupported,
  baseMainnet,
  baseSepolia,
  supportedChains,
  contractRegistry,
  BASE_MAINNET_ADDRESSES,
  BASE_SEPOLIA_ADDRESSES,
  ACP_REGISTRY_ABI,
  ACP_ROUTER_ABI,
  AGENT_REGISTRY_ABI,
  TASK_MANAGER_ABI,
  ERC20_ABI,
  envSchema,
} from "./config";
export type { ValidatedEnv } from "./config";

// Logger
export {
  Logger,
  getDefaultLogger,
  resetDefaultLogger,
  logDebug,
  logInfo,
  logWarn,
  logError,
} from "./logger";
export type { LogEntry, LogLevel, LoggerOptions } from "./logger";

// Retry
export {
  withRetry,
  retryable,
  CircuitBreaker,
  CircuitBreakerOpenError,
  DEFAULT_RETRY_CONFIG,
  DEFAULT_CIRCUIT_CONFIG,
  RPC_RETRY_CONFIG,
  TX_RETRY_CONFIG,
} from "./retry";

// Types (re-exported for convenience)
export type {
  ACPService,
  ACPRequest,
  ACPResponse,
  ACPErrorDetails,
  ServiceResult,
  ServiceError,
  BaseConfig,
  ContractAddresses,
  PriceTier,
  RetryConfig,
  CircuitBreakerConfig,
  CircuitState,
  RateLimitConfig,
  RateLimitResult,
  ACPServiceEnvVars,
  ProviderConfig,
  ACPEvent,
  ACPEventType,
  Agent,
  Task,
  HealthCheckResult,
  JSONSchemaDefinition,
  JSONSchemaProperty,
  PaginationParams,
  PaginatedResult,
} from "../types";
