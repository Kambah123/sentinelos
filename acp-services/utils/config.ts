/**
 * @file utils/config.ts
 * @description Configuration loader and Viem client factory for SentinelOS ACP services.
 * Handles environment variable validation, network configuration, and blockchain client setup.
 *
 * @module sentinelos/acp-services/utils/config
 * @version 1.0.0
 */

import {
  createPublicClient,
  createWalletClient,
  http,
  webSocket,
  fallback,
  custom,
  type PublicClient,
  type WalletClient,
  type Transport,
  type Chain,
  type Hex,
  type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { z } from "zod";
import { config as dotenvConfig } from "dotenv";
import { resolve } from "path";

import type {
  BaseConfig,
  ContractAddresses,
  ProviderConfig,
  ACPServiceEnvVars,
  TransportType,
} from "../types";

// ───────────────────────────────────────────────────────────────────────────────
// Load .env at module initialization
// ───────────────────────────────────────────────────────────────────────────────

dotenvConfig({ path: resolve(process.cwd(), ".env") });

// ───────────────────────────────────────────────────────────────────────────────
// Network Definitions
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Base Mainnet chain configuration.
 * @see https://docs.base.org/docs/network-information
 */
export const baseMainnet: Chain = {
  id: 8453,
  name: "Base Mainnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://mainnet.base.org"] },
    public: { http: ["https://mainnet.base.org"] },
    infura: { http: ["https://base-mainnet.infura.io/v3"] },
    alchemy: { http: ["https://base-mainnet.g.alchemy.com/v2"] },
  },
  blockExplorers: {
    default: { name: "Basescan", url: "https://basescan.org" },
  },
  contracts: {
    multicall3: {
      address: "0xcA11bde05977b3631167028862bE2a173976CA11",
      blockCreated: 5022,
    },
  },
} as const satisfies Chain;

/**
 * Base Sepolia testnet chain configuration.
 * @see https://docs.base.org/docs/network-information
 */
export const baseSepolia: Chain = {
  id: 84532,
  name: "Base Sepolia",
  nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://sepolia.base.org"] },
    public: { http: ["https://sepolia.base.org"] },
    infura: { http: ["https://base-sepolia.infura.io/v3"] },
    alchemy: { http: ["https://base-sepolia.g.alchemy.com/v2"] },
  },
  blockExplorers: {
    default: { name: "Sepolia Basescan", url: "https://sepolia.basescan.org" },
  },
  contracts: {
    multicall3: {
      address: "0xcA11bde05977b3631167028862bE2a173976CA11",
      blockCreated: 1059647,
    },
  },
  testnet: true,
} as const satisfies Chain;

/** Map of supported chain IDs to their Viem chain definitions. */
export const supportedChains: Record<number, Chain> = {
  [baseMainnet.id]: baseMainnet,
  [baseSepolia.id]: baseSepolia,
};

// ───────────────────────────────────────────────────────────────────────────────
// Contract Address Registries
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Production contract addresses on Base Mainnet.
 * These are the canonical deployments of SentinelOS ACP contracts.
 *
 * ⚠️  Update these addresses after each contract redeployment.
 */
export const BASE_MAINNET_ADDRESSES: ContractAddresses = {
  acpRegistry: "0x0000000000000000000000000000000000000000" as Address,      // TODO: Deploy
  acpRouter: "0x0000000000000000000000000000000000000000" as Address,        // TODO: Deploy
  agentRegistry: "0x0000000000000000000000000000000000000000" as Address,   // TODO: Deploy
  taskManager: "0x0000000000000000000000000000000000000000" as Address,     // TODO: Deploy
  reputationEngine: "0x0000000000000000000000000000000000000000" as Address,// TODO: Deploy
  treasury: "0x0000000000000000000000000000000000000000" as Address,        // TODO: Deploy
  priceOracle: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70" as Address,     // ETH/USD Chainlink on Base
  weth: "0x4200000000000000000000000000000000000006" as Address,           // WETH on Base
};

/**
 * Testnet contract addresses on Base Sepolia.
 * Used for development, CI/CD testing, and staging environments.
 */
export const BASE_SEPOLIA_ADDRESSES: ContractAddresses = {
  acpRegistry: "0x0000000000000000000000000000000000000000" as Address,      // TODO: Deploy
  acpRouter: "0x0000000000000000000000000000000000000000" as Address,        // TODO: Deploy
  agentRegistry: "0x0000000000000000000000000000000000000000" as Address,   // TODO: Deploy
  taskManager: "0x0000000000000000000000000000000000000000" as Address,     // TODO: Deploy
  reputationEngine: "0x0000000000000000000000000000000000000000" as Address,// TODO: Deploy
  treasury: "0x0000000000000000000000000000000000000000" as Address,        // TODO: Deploy
  priceOracle: "0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1" as Address,     // ETH/USD Chainlink on Base Sepolia
  weth: "0x4200000000000000000000000000000000000006" as Address,           // WETH on Base Sepolia
};

/** Map of chain IDs to their contract address registries. */
export const contractRegistry: Record<number, ContractAddresses> = {
  [baseMainnet.id]: BASE_MAINNET_ADDRESSES,
  [baseSepolia.id]: BASE_SEPOLIA_ADDRESSES,
};

// ───────────────────────────────────────────────────────────────────────────────
// Minimal Contract ABIs
// ───────────────────────────────────────────────────────────────────────────────

/** Minimal ABI for the ACP Registry contract — service registration and discovery. */
export const ACP_REGISTRY_ABI = [
  {
    name: "registerService",
    type: "function",
    stateMutability: "payable",
    inputs: [
      { name: "id", type: "string" },
      { name: "name", type: "string" },
      { name: "description", type: "string" },
      { name: "category", type: "string" },
      { name: "inputSchema", type: "string" },
      { name: "outputSchema", type: "string" },
      { name: "price", type: "uint256" },
      { name: "tags", type: "string[]" },
    ],
    outputs: [],
  },
  {
    name: "getService",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "serviceId", type: "string" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "id", type: "string" },
          { name: "name", type: "string" },
          { name: "description", type: "string" },
          { name: "provider", type: "address" },
          { name: "price", type: "uint256" },
          { name: "status", type: "uint8" },
          { name: "category", type: "string" },
          { name: "inputSchema", type: "string" },
          { name: "outputSchema", type: "string" },
          { name: "createdAt", type: "uint256" },
          { name: "updatedAt", type: "uint256" },
        ],
      },
    ],
  },
  {
    name: "listServices",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "category", type: "string" }],
    outputs: [{ name: "", type: "string[]" }],
  },
  {
    name: "ServiceRegistered",
    type: "event",
    inputs: [
      { name: "serviceId", type: "string", indexed: true },
      { name: "provider", type: "address", indexed: true },
      { name: "price", type: "uint256", indexed: false },
    ],
  },
] as const;

/** Minimal ABI for the ACP Router contract — payment and request routing. */
export const ACP_ROUTER_ABI = [
  {
    name: "submitRequest",
    type: "function",
    stateMutability: "payable",
    inputs: [
      { name: "serviceId", type: "string" },
      { name: "inputsHash", type: "bytes32" },
    ],
    outputs: [{ name: "requestId", type: "bytes32" }],
  },
  {
    name: "submitResponse",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "requestId", type: "bytes32" },
      { name: "success", type: "bool" },
      { name: "outputsHash", type: "bytes32" },
      { name: "gasUsed", type: "uint256" },
    ],
    outputs: [],
  },
  {
    name: "getRequest",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "requestId", type: "bytes32" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "requestId", type: "bytes32" },
          { name: "serviceId", type: "string" },
          { name: "requester", type: "address" },
          { name: "inputsHash", type: "bytes32" },
          { name: "status", type: "uint8" },
          { name: "timestamp", type: "uint256" },
          { name: "payment", type: "uint256" },
        ],
      },
    ],
  },
  {
    name: "RequestSubmitted",
    type: "event",
    inputs: [
      { name: "requestId", type: "bytes32", indexed: true },
      { name: "serviceId", type: "string", indexed: true },
      { name: "requester", type: "address", indexed: true },
      { name: "payment", type: "uint256", indexed: false },
    ],
  },
] as const;

/** Minimal ABI for the Agent Registry — agent identity and reputation. */
export const AGENT_REGISTRY_ABI = [
  {
    name: "registerAgent",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "name", type: "string" },
      { name: "publicKey", type: "bytes" },
      { name: "metadataURI", type: "string" },
    ],
    outputs: [{ name: "agentId", type: "bytes32" }],
  },
  {
    name: "getAgent",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "agentId", type: "bytes32" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "id", type: "bytes32" },
          { name: "name", type: "string" },
          { name: "owner", type: "address" },
          { name: "publicKey", type: "bytes" },
          { name: "reputationScore", type: "uint256" },
          { name: "status", type: "uint8" },
          { name: "registeredAt", type: "uint256" },
          { name: "metadataURI", type: "string" },
        ],
      },
    ],
  },
] as const;

/** Minimal ABI for the Task Manager — task scheduling and execution tracking. */
export const TASK_MANAGER_ABI = [
  {
    name: "createTask",
    type: "function",
    stateMutability: "payable",
    inputs: [
      { name: "serviceId", type: "string" },
      { name: "inputs", type: "bytes" },
      { name: "priority", type: "uint8" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "taskId", type: "bytes32" }],
  },
  {
    name: "getTask",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "taskId", type: "bytes32" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "id", type: "bytes32" },
          { name: "agentId", type: "bytes32" },
          { name: "serviceId", type: "string" },
          { name: "inputs", type: "bytes" },
          { name: "status", type: "uint8" },
          { name: "priority", type: "uint8" },
          { name: "createdAt", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
    ],
  },
] as const;

/** Minimal ABI for ERC20 token interactions (WETH, etc.). */
export const ERC20_ABI = [
  {
    name: "balanceOf",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    name: "approve",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    name: "transfer",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    name: "decimals",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    name: "symbol",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
] as const;

// ───────────────────────────────────────────────────────────────────────────────
// Zod Environment Variable Schema
// ───────────────────────────────────────────────────────────────────────────────

const hexPrivateKeyRegex = /^0x[0-9a-fA-F]{64}$/;
const urlRegex = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;
const wsUrlRegex = /^wss?:\/\/[^\s/$.?#].[^\s]*$/i;

/**
 * Zod schema for validating all ACP service environment variables.
 * Provides detailed error messages for missing or malformed values.
 */
export const envSchema = z.object({
  // ── Required ──
  RPC_URL: z
    .string()
    .min(1, "RPC_URL is required — provide an HTTP or WebSocket endpoint")
    .refine(
      (val) => urlRegex.test(val) || wsUrlRegex.test(val),
      "RPC_URL must be a valid HTTP or WebSocket URL"
    ),
  CHAIN_ID: z
    .string()
    .min(1, "CHAIN_ID is required")
    .refine(
      (val) => Object.keys(supportedChains).includes(val),
      `CHAIN_ID must be one of: ${Object.keys(supportedChains).join(", ")}`
    ),
  PRIVATE_KEY: z
    .string()
    .min(1, "PRIVATE_KEY is required")
    .regex(
      hexPrivateKeyRegex,
      "PRIVATE_KEY must be a 0x-prefixed 64-character hex string (66 chars total)"
    ),
  SERVICE_NAME: z
    .string()
    .min(1, "SERVICE_NAME is required — used for logging and metrics")
    .max(64, "SERVICE_NAME must be 64 characters or fewer"),
  SERVICE_VERSION: z
    .string()
    .min(1, "SERVICE_VERSION is required")
    .regex(
      /^\d+\.\d+\.\d+/,
      "SERVICE_VERSION must follow semantic versioning (e.g., 1.0.0)"
    ),

  // ── Optional with defaults ──
  DEBUG: z
    .string()
    .transform((v) => v === "true")
    .default("false"),
  REDIS_URL: z.string().url("REDIS_URL must be a valid URL").optional(),
  MAX_GAS_LIMIT: z
    .string()
    .transform((v) => BigInt(v))
    .default("500000"),
  CONFIRMATION_BLOCKS: z
    .string()
    .transform((v) => parseInt(v, 10))
    .refine((v) => v >= 0, "CONFIRMATION_BLOCKS must be >= 0")
    .default("1"),
  PORT: z
    .string()
    .transform((v) => parseInt(v, 10))
    .refine((v) => v >= 1 && v <= 65535, "PORT must be 1-65535")
    .default("3000"),
  NODE_ENV: z
    .enum(["development", "production", "test", "staging"])
    .default("production"),
  LOG_FORMAT: z.enum(["json", "pretty"]).default("json"),

  // ── Optional overrides ──
  ACP_REGISTRY_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
  ACP_ROUTER_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
  AGENT_REGISTRY_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
  TASK_MANAGER_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
  REPUTATION_ENGINE_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
  TREASURY_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
  PRICE_ORACLE_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),

  // ── External API keys ──
  OPENAI_API_KEY: z.string().min(1).optional(),
  TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
  ETHERSCAN_API_KEY: z.string().min(1).optional(),
  DATADOG_API_KEY: z.string().min(1).optional(),
});

/** Inferred TypeScript type from the Zod environment schema. */
export type ValidatedEnv = z.infer<typeof envSchema>;

// ───────────────────────────────────────────────────────────────────────────────
// Validation & Config Loading
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Validates all required and optional environment variables.
 * Throws a detailed error if any required variable is missing or malformed.
 *
 * @returns Validated environment variables with proper types
 * @throws {Error} If validation fails — includes all error messages
 *
 * @example
 * ```typescript
 * const env = validateEnv();
 * console.log(env.CHAIN_ID); // 8453 (as string, will be parsed by loadConfig)
 * ```
 */
export function validateEnv(): ValidatedEnv {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const issues = result.error.issues.map(
      (issue) => `  • ${issue.path.join(".")}: ${issue.message}`
    );
    const errorMessage = [
      "Environment variable validation failed:",
      ...issues,
      "",
      "Ensure all required variables are set in your .env file.",
      "Required: RPC_URL, CHAIN_ID, PRIVATE_KEY, SERVICE_NAME, SERVICE_VERSION",
    ].join("\n");

    throw new Error(errorMessage);
  }

  return result.data;
}

/**
 * Loads the complete service configuration from validated environment variables.
 * Includes contract address resolution, chain configuration, and price tiers.
 *
 * @returns Fully populated BaseConfig ready for service operation
 * @throws {Error} If the chain is unsupported or addresses are missing
 *
 * @example
 * ```typescript
 * const config = loadConfig();
 * const client = getProvider(config);
 * const wallet = getWallet(config);
 * ```
 */
export function loadConfig(): BaseConfig {
  const env = validateEnv();
  const chainId = parseInt(env.CHAIN_ID, 10);
  const chain = supportedChains[chainId];

  if (!chain) {
    throw new Error(
      `Unsupported chain ID: ${chainId}. ` +
        `Supported: ${Object.keys(supportedChains).join(", ")}`
    );
  }

  // Resolve contract addresses with optional env overrides
  const defaults = contractRegistry[chainId];
  if (!defaults) {
    throw new Error(`No contract registry found for chain ${chainId}`);
  }

  const addresses: ContractAddresses = {
    acpRegistry: (env.ACP_REGISTRY_ADDRESS ?? defaults.acpRegistry) as Address,
    acpRouter: (env.ACP_ROUTER_ADDRESS ?? defaults.acpRouter) as Address,
    agentRegistry: (env.AGENT_REGISTRY_ADDRESS ??
      defaults.agentRegistry) as Address,
    taskManager: (env.TASK_MANAGER_ADDRESS ?? defaults.taskManager) as Address,
    reputationEngine: (env.REPUTATION_ENGINE_ADDRESS ??
      defaults.reputationEngine) as Address,
    treasury: (env.TREASURY_ADDRESS ?? defaults.treasury) as Address,
    priceOracle: (env.PRICE_ORACLE_ADDRESS ?? defaults.priceOracle) as Address,
    weth: defaults.weth,
  };

  // Validate that no critical addresses are zero
  const zeroAddress = "0x0000000000000000000000000000000000000000" as Address;
  const criticalAddresses: Array<[keyof ContractAddresses, Address]> = [
    ["acpRegistry", addresses.acpRegistry],
    ["acpRouter", addresses.acpRouter],
  ];
  const missingContracts = criticalAddresses
    .filter(([, addr]) => addr === zeroAddress)
    .map(([name]) => name);

  if (missingContracts.length > 0) {
    console.warn(
      `[config] Warning: The following contracts have zero addresses — ` +
        `set them via environment variables or update the registry: ` +
        missingContracts.join(", ")
    );
  }

  // Derive service wallet address from private key
  const account = privateKeyToAccount(env.PRIVATE_KEY as Hex);

  return {
    rpcUrl: env.RPC_URL,
    chainId,
    chainName: chain.name,
    privateKey: env.PRIVATE_KEY as Hex,
    serviceAddress: account.address,
    contractAddresses: addresses,
    priceTiers: buildDefaultPriceTiers(),
    redisUrl: env.REDIS_URL,
    maxGasLimit: env.MAX_GAS_LIMIT,
    confirmationBlocks: env.CONFIRMATION_BLOCKS,
    debug: env.DEBUG,
    serviceName: env.SERVICE_NAME,
    serviceVersion: env.SERVICE_VERSION,
  };
}

/**
 * Builds default price tiers for the service.
 * Override this function to customize pricing for specific services.
 */
function buildDefaultPriceTiers() {
  return [
    {
      tier: "free" as const,
      price: 0n,
      priceEth: "0",
      requestsPerHour: 10,
      requestsPerDay: 50,
      maxGasPerRequest: 100000n,
      priorityExecution: false,
    },
    {
      tier: "basic" as const,
      price: 1000000000000000n, // 0.001 ETH
      priceEth: "0.001",
      requestsPerHour: 100,
      requestsPerDay: 1000,
      maxGasPerRequest: 300000n,
      priorityExecution: false,
    },
    {
      tier: "pro" as const,
      price: 5000000000000000n, // 0.005 ETH
      priceEth: "0.005",
      requestsPerHour: 1000,
      requestsPerDay: 10000,
      maxGasPerRequest: 500000n,
      priorityExecution: true,
    },
    {
      tier: "enterprise" as const,
      price: 50000000000000000n, // 0.05 ETH
      priceEth: "0.05",
      requestsPerHour: 10000,
      requestsPerDay: 100000,
      maxGasPerRequest: 2000000n,
      priorityExecution: true,
    },
  ];
}

// ───────────────────────────────────────────────────────────────────────────────
// Viem Client Factories
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Creates a Viem public client for reading from the blockchain.
 * Supports HTTP, WebSocket, and fallback transports.
 *
 * @param config — Service configuration with RPC URL and chain settings
 * @param providerConfig — Optional transport-level configuration overrides
 * @returns Configured PublicClient instance
 *
 * @example
 * ```typescript
 * const config = loadConfig();
 * const client = getProvider(config);
 * const blockNumber = await client.getBlockNumber();
 * ```
 */
export function getProvider(
  config: BaseConfig,
  providerConfig?: ProviderConfig
): PublicClient {
  const chain = supportedChains[config.chainId];
  if (!chain) {
    throw new Error(`No chain definition for chainId ${config.chainId}`);
  }

  const transport = buildTransport(config.rpcUrl, providerConfig);

  return createPublicClient({
    chain,
    transport,
    batch: {
      multicall: {
        wait: 100,
        batchSize: 1024,
      },
    },
    pollingInterval: providerConfig?.pollingInterval ?? 4000,
  }) as PublicClient;
}

/**
 * Creates a Viem wallet client for signing and sending transactions.
 * The account is derived from the configured private key.
 *
 * @param config — Service configuration with private key and chain settings
 * @param providerConfig — Optional transport-level configuration overrides
 * @returns Configured WalletClient instance with account attached
 *
 * @example
 * ```typescript
 * const config = loadConfig();
 * const wallet = getWallet(config);
 * const hash = await wallet.sendTransaction({
 *   to: "0x...",
 *   value: parseEther("0.01"),
 * });
 * ```
 */
export function getWallet(
  config: BaseConfig,
  providerConfig?: ProviderConfig
): WalletClient {
  const chain = supportedChains[config.chainId];
  if (!chain) {
    throw new Error(`No chain definition for chainId ${config.chainId}`);
  }

  const account = privateKeyToAccount(config.privateKey);
  const transport = buildTransport(config.rpcUrl, providerConfig);

  return createWalletClient({
    account,
    chain,
    transport,
  }) as WalletClient;
}

/**
 * Builds the appropriate Viem transport from configuration.
 * Auto-detects HTTP vs WebSocket from the URL scheme.
 *
 * @param url — RPC endpoint URL
 * @param config — Optional transport configuration
 * @returns Viem Transport instance
 */
function buildTransport(
  url: string,
  config?: ProviderConfig
): Transport {
  const transportType: TransportType =
    config?.transportType ??
    (url.startsWith("wss://") || url.startsWith("ws://")
      ? "webSocket"
      : "http");

  const transportConfig = {
    timeout: config?.timeout ?? 30000,
    retryCount: config?.retryCount ?? 3,
    ...(config?.headers ? { headers: config.headers } : {}),
  };

  switch (transportType) {
    case "webSocket":
      return webSocket(url, transportConfig);
    case "fallback":
      // For fallback, parse comma-separated URLs
      return fallback(
        url.split(",").map((u) => http(u.trim(), transportConfig)),
        { rank: true, retryCount: transportConfig.retryCount }
      );
    case "custom":
      return custom(window.ethereum!); // Browser environment
    case "http":
    default:
      return http(url, transportConfig);
  }
}

// ───────────────────────────────────────────────────────────────────────────────
// Singleton Config Cache
// ───────────────────────────────────────────────────────────────────────────────

let _cachedConfig: BaseConfig | null = null;

/**
 * Returns a cached configuration instance.
 * On first call, loads and validates from environment variables.
 * Subsequent calls return the cached instance.
 *
 * @returns Cached BaseConfig instance
 */
export function getConfig(): BaseConfig {
  if (!_cachedConfig) {
    _cachedConfig = loadConfig();
  }
  return _cachedConfig;
}

/**
 * Resets the cached configuration.
 * Useful for testing or when environment variables change at runtime.
 */
export function resetConfigCache(): void {
  _cachedConfig = null;
}

// ───────────────────────────────────────────────────────────────────────────────
// Helper: Get chain by ID
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Resolves a chain definition by its numeric chain ID.
 *
 * @param chainId — Numeric chain identifier
 * @returns Viem Chain configuration
 * @throws {Error} If the chain ID is not supported
 */
export function getChainById(chainId: number): Chain {
  const chain = supportedChains[chainId];
  if (!chain) {
    throw new Error(
      `Unsupported chain ID: ${chainId}. ` +
        `Supported: ${Object.keys(supportedChains).join(", ")}`
    );
  }
  return chain;
}

/**
 * Checks whether a given chain ID is supported by the ACP service framework.
 *
 * @param chainId — Numeric chain identifier to check
 * @returns True if the chain is supported
 */
export function isChainSupported(chainId: number): boolean {
  return chainId in supportedChains;
}
