/**
 * @file yieldRebalance.ts
 * @description SentinelOS ACP Execution Service - Yield Rebalance
 *
 * This service scans yield pools on Base, calculates optimal allocation across
 * Virtuals Protocol vaults, and executes rebalancing transactions via the
 * YieldRouter smart contract.
 *
 * ## Pricing Rationale
 * - Base Fee: $5.00 USDC
 * - Pricing Model: Fixed fee per execution
 * - Why $5: Covers gas costs (~$0.50-2.00 on Base) + computation overhead +
 *   profit margin. Rebalancing is relatively low-risk and automated, so a
 *   modest fixed fee aligns incentives. Higher-frequency rebalancers can
 *   subscribe to batch plans.
 *
 * ## Architecture
 * 1. Input validation via Zod schema
 * 2. Environment variable validation
 * 3. Viem client setup (Base mainnet)
 * 4. Scan available yield pools via Virtuals Protocol
 * 5. Calculate optimal allocation (maximize APY within slippage bounds)
 * 6. Simulate transaction via YieldRouter
 * 7. Execute with retry logic (3 attempts with exponential backoff)
 * 8. Return transaction receipt with APY before/after metrics
 *
 * @module @sentinelos/acp-services/yieldRebalance
 * @version 1.0.0
 * @license MIT
 */

import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  formatUnits,
  type Hash,
  type TransactionReceipt,
  type PublicClient,
  type WalletClient,
  type Chain,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { z } from "zod";

// ============================================================================
// CONSTANTS & CONFIGURATION
// ============================================================================

/** Service configuration constants */
const CONFIG = {
  /** Maximum retries for failed transactions */
  MAX_RETRIES: 3,
  /** Initial backoff delay in ms (doubles each retry) */
  BACKOFF_MS: 1000,
  /** USDC token address on Base mainnet */
  USDC_ADDRESS: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const,
  /** Service fee in USDC (5.00) */
  SERVICE_FEE_USD: 5.0,
  /** Blocks to wait for confirmation */
  CONFIRMATION_BLOCKS: 3,
} as const;

/** Required environment variables for this service */
const REQUIRED_ENV_VARS = [
  "BASE_RPC_URL",
  "YIELD_ROUTER_ADDRESS",
  "EXECUTOR_PRIVATE_KEY",
] as const;

// ============================================================================
// YIELD ROUTER ABI (minimal interface for rebalancing)
// ============================================================================

/**
 * YieldRouter contract ABI - minimal interface for rebalancing operations.
 * The full ABI should be imported from @sentinelos/contracts in production.
 */
const YIELD_ROUTER_ABI = parseAbi([
  "function rebalance(address token, uint256 minApyThresholdBps, uint256 maxSlippageBps, address userVault) external returns (bool)",
  "function getOptimalPool(address token, uint256 minApyThresholdBps) external view returns (address pool, uint256 apyBps)",
  "function getCurrentApy(address userVault) external view returns (uint256 apyBps)",
  "function quoteRebalance(address token, address fromPool, address toPool, uint256 amount) external view returns (uint256 outputAmount, uint256 slippageBps)",
  "event RebalanceExecuted(address indexed user, address indexed token, address indexed newPool, uint256 apyBefore, uint256 apyAfter, uint256 gasUsed)",
  "error SlippageExceeded(uint256 expected, uint256 actual)",
  "error NoBetterPoolFound(address token, uint256 currentApy)",
  "error VaultNotAuthorized(address vault)",
]);

// ============================================================================
// ZOD INPUT VALIDATION SCHEMA
// ============================================================================

/**
 * Zod schema for yieldRebalance input validation.
 * All addresses are validated as proper Ethereum addresses.
 * Numeric values are bounded to prevent extreme inputs.
 */
const YieldRebalanceInputSchema = z.object({
  tokenAddress: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/, "Invalid Ethereum address format")
    .describe("The token address to optimize yield for"),

  minApyThreshold: z
    .number()
    .int()
    .min(0, "APY threshold cannot be negative")
    .max(10000, "APY threshold cannot exceed 100% (10000 bps)")
    .describe("Minimum APY delta in basis points to trigger rebalance"),

  maxSlippage: z
    .number()
    .int()
    .min(1, "Slippage must be at least 1 bps (0.01%)")
    .max(1000, "Slippage cannot exceed 10% (1000 bps)")
    .describe("Maximum acceptable slippage in basis points"),

  userVaultAddress: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/, "Invalid Ethereum address format")
    .describe("The user's vault/position address to rebalance"),
});

/** Type inference from Zod schema for TypeScript type safety */
type YieldRebalanceInput = z.infer<typeof YieldRebalanceInputSchema>;

// ============================================================================
// OUTPUT TYPE DEFINITIONS
// ============================================================================

/**
 * Result type for the yield rebalance service execution.
 */
export interface YieldRebalanceResult {
  /** Transaction hash of the rebalance execution */
  txHash: Hash;
  /** Whether the rebalance was successfully executed */
  success: boolean;
  /** APY of the position before rebalancing (in bps) */
  apyBefore: number;
  /** APY of the position after rebalancing (in bps) */
  apyAfter: number;
  /** Total gas cost in wei spent on the transaction */
  gasCost: string;
  /** Timestamp of execution */
  executedAt: string;
  /** Number of retry attempts made */
  attempts: number;
}

/**
 * Pool information from Virtuals Protocol scan.
 */
interface YieldPool {
  address: string;
  name: string;
  apyBps: number;
  tvl: bigint;
  slippageBps: number;
}

// ============================================================================
// ENVIRONMENT VALIDATION
// ============================================================================

/**
 * Validates that all required environment variables are present.
 * Throws a detailed error if any are missing.
 */
function validateEnvironment(): Record<string, string> {
  const env: Record<string, string> = {};
  const missing: string[] = [];

  for (const key of REQUIRED_ENV_VARS) {
    const value = process.env[key];
    if (!value) {
      missing.push(key);
    } else {
      env[key] = value;
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `[yieldRebalance] Missing required environment variables: ${missing.join(", ")}. ` +
        `Please set all required vars: ${REQUIRED_ENV_VARS.join(", ")}`
    );
  }

  // Validate private key format
  const pk = env.EXECUTOR_PRIVATE_KEY;
  if (!pk.startsWith("0x") || pk.length !== 66) {
    throw new Error(
      `[yieldRebalance] EXECUTOR_PRIVATE_KEY must be a valid 32-byte hex private key (0x + 64 hex chars)`
    );
  }

  // Validate contract address
  if (!/^0x[a-fA-F0-9]{40}$/.test(env.YIELD_ROUTER_ADDRESS)) {
    throw new Error(
      `[yieldRebalance] YIELD_ROUTER_ADDRESS must be a valid Ethereum address`
    );
  }

  return env;
}

// ============================================================================
// RETRY UTILITIES
// ============================================================================

/**
 * Executes an async function with exponential backoff retry logic.
 *
 * @template T Return type of the operation
 * @param operation Async function to execute
 * @param operationName Human-readable name for logging
 * @param maxRetries Maximum number of retry attempts
 * @returns Result of the operation
 * @throws Last error encountered after all retries exhausted
 */
async function withRetry<T>(
  operation: () => Promise<T>,
  operationName: string,
  maxRetries: number = CONFIG.MAX_RETRIES
): Promise<T> {
  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(
        `[yieldRebalance] ${operationName} - attempt ${attempt}/${maxRetries}`
      );
      const result = await operation();
      console.log(
        `[yieldRebalance] ${operationName} - succeeded on attempt ${attempt}`
      );
      return result;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      console.error(
        `[yieldRebalance] ${operationName} - attempt ${attempt} failed: ${lastError.message}`
      );

      if (attempt < maxRetries) {
        const delay = CONFIG.BACKOFF_MS * Math.pow(2, attempt - 1);
        console.log(`[yieldRebalance] Retrying in ${delay}ms...`);
        await sleep(delay);
      }
    }
  }

  throw new Error(
    `[yieldRebalance] ${operationName} - all ${maxRetries} attempts exhausted. Last error: ${lastError?.message}`
  );
}

/** Promise-based sleep utility */
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// ============================================================================
// VIEM CLIENT SETUP
// ============================================================================

/**
 * Creates Viem public and wallet clients for Base mainnet.
 *
 * @param env Validated environment variables
 * @returns Tuple of [publicClient, walletClient]
 */
function createClients(env: Record<string, string>): {
  publicClient: PublicClient;
  walletClient: WalletClient;
} {
  const account = privateKeyToAccount(env.EXECUTOR_PRIVATE_KEY as `0x${string}`);

  const publicClient = createPublicClient({
    chain: base as Chain,
    transport: http(env.BASE_RPC_URL, {
      retryCount: 2,
      retryDelay: 500,
    }),
  }) as PublicClient;

  const walletClient = createWalletClient({
    chain: base as Chain,
    transport: http(env.BASE_RPC_URL),
    account,
  });

  console.log(
    `[yieldRebalance] Connected to Base mainnet with executor: ${account.address}`
  );

  return { publicClient, walletClient };
}

// ============================================================================
// YIELD POOL SCANNING
// ============================================================================

/**
 * Scans Virtuals Protocol yield pools on Base for the given token.
 * Returns pools sorted by APY (descending).
 *
 * In production, this would query the Virtuals Protocol subgraph or
 * multicall to get live pool data. Here we define the interface.
 *
 * @param publicClient Viem public client
 * @param tokenAddress Token to find yield pools for
 * @returns Array of yield pools sorted by APY descending
 */
async function scanYieldPools(
  publicClient: PublicClient,
  tokenAddress: string
): Promise<YieldPool[]> {
  console.log(
    `[yieldRebalance] Scanning yield pools for token: ${tokenAddress}`
  );

  // In production: query Virtuals Protocol API / subgraph
  // const pools = await queryVirtualsSubgraph(tokenAddress);
  // For now, we simulate the scan with a router call

  const routerAddress = process.env.YIELD_ROUTER_ADDRESS as `0x${string}`;

  // Get the optimal pool recommended by the router
  const [optimalPool, apyBps] = await withRetry(
    () =>
      publicClient.readContract({
        address: routerAddress,
        abi: YIELD_ROUTER_ABI,
        functionName: "getOptimalPool",
        args: [tokenAddress as `0x${string}`, 0n],
      }) as Promise<[string, bigint]>,
    "getOptimalPool"
  );

  console.log(
    `[yieldRebalance] Optimal pool found: ${optimalPool} with APY: ${apyBps} bps`
  );

  // Return a single pool result (extendable for multi-pool comparison)
  return [
    {
      address: optimalPool,
      name: `Virtuals Pool ${optimalPool.slice(0, 6)}...`,
      apyBps: Number(apyBps),
      tvl: 0n, // Would be populated from subgraph
      slippageBps: 0, // Would be calculated from DEX quote
    },
  ];
}

// ============================================================================
// REBALANCE CALCULATION
// ============================================================================

/**
 * Calculates the optimal rebalance target and validates conditions.
 *
 * @param publicClient Viem public client
 * @param input Validated user input
 * @param pools Available yield pools
 * @returns Rebalance decision with target pool and expected APY
 */
async function calculateOptimalRebalance(
  publicClient: PublicClient,
  input: YieldRebalanceInput,
  pools: YieldPool[]
): Promise<{
  shouldRebalance: boolean;
  targetPool: string;
  apyBefore: number;
  apyAfter: number;
  reason?: string;
}> {
  console.log(`[yieldRebalance] Calculating optimal rebalance...`);

  const routerAddress = process.env.YIELD_ROUTER_ADDRESS as `0x${string}`;

  // Get current APY from user's vault
  const currentApy = await withRetry(
    () =>
      publicClient.readContract({
        address: routerAddress,
        abi: YIELD_ROUTER_ABI,
        functionName: "getCurrentApy",
        args: [input.userVaultAddress as `0x${string}`],
      }) as Promise<bigint>,
    "getCurrentApy"
  );

  const apyBefore = Number(currentApy);
  console.log(`[yieldRebalance] Current APY: ${apyBefore} bps (${apyBefore / 100}%)`);

  // Find best pool meeting threshold
  const bestPool = pools
    .filter((p) => p.apyBps - apyBefore >= input.minApyThreshold)
    .sort((a, b) => b.apyBps - a.apyBps)[0];

  if (!bestPool) {
    return {
      shouldRebalance: false,
      targetPool: input.userVaultAddress,
      apyBefore,
      apyAfter: apyBefore,
      reason: `No pool found with APY improvement >= ${input.minApyThreshold} bps`,
    };
  }

  console.log(
    `[yieldRebalance] Best pool: ${bestPool.address} at ${bestPool.apyBps} bps`
  );

  // Check slippage is within bounds
  if (bestPool.slippageBps > input.maxSlippage) {
    return {
      shouldRebalance: false,
      targetPool: bestPool.address,
      apyBefore,
      apyAfter: bestPool.apyBps,
      reason: `Slippage ${bestPool.slippageBps} bps exceeds max ${input.maxSlippage} bps`,
    };
  }

  return {
    shouldRebalance: true,
    targetPool: bestPool.address,
    apyBefore,
    apyAfter: bestPool.apyBps,
  };
}

// ============================================================================
// TRANSACTION EXECUTION
// ============================================================================

/**
 * Executes the rebalance transaction via the YieldRouter contract.
 *
 * @param publicClient Viem public client
 * @param walletClient Viem wallet client
 * @param input Validated user input
 * @returns Transaction receipt
 */
async function executeRebalance(
  publicClient: PublicClient,
  walletClient: WalletClient,
  input: YieldRebalanceInput
): Promise<TransactionReceipt> {
  const routerAddress = process.env.YIELD_ROUTER_ADDRESS as `0x${string}`;

  console.log(`[yieldRebalance] Executing rebalance transaction...`);
  console.log(`  Token: ${input.tokenAddress}`);
  console.log(`  Min APY Threshold: ${input.minApyThreshold} bps`);
  console.log(`  Max Slippage: ${input.maxSlippage} bps`);
  console.log(`  User Vault: ${input.userVaultAddress}`);

  // Simulate the transaction first
  const { request } = await publicClient.simulateContract({
    address: routerAddress,
    abi: YIELD_ROUTER_ABI,
    functionName: "rebalance",
    args: [
      input.tokenAddress as `0x${string}`,
      BigInt(input.minApyThreshold),
      BigInt(input.maxSlippage),
      input.userVaultAddress as `0x${string}`,
    ],
    account: walletClient.account,
  });

  console.log(`[yieldRebalance] Simulation successful, sending transaction...`);

  // Execute the transaction
  const txHash = await walletClient.writeContract(request);
  console.log(`[yieldRebalance] Transaction sent: ${txHash}`);

  // Wait for confirmation
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    confirmations: CONFIG.CONFIRMATION_BLOCKS,
  });

  console.log(
    `[yieldRebalance] Transaction confirmed in block ${receipt.blockNumber}`
  );

  return receipt;
}

// ============================================================================
// MAIN SERVICE FUNCTION
// ============================================================================

/**
 * Executes the yield rebalancing service.
 *
 * This is the main entry point for the ACP yieldRebalance service. It:
 * 1. Validates environment and inputs
 * 2. Scans available yield pools
 * 3. Calculates optimal allocation
 * 4. Executes the rebalance transaction
 * 5. Returns detailed results with APY metrics
 *
 * ## Example Input/Output
 *
 * ### Example 1: Basic Rebalance
 * ```typescript
 * const input = {
 *   tokenAddress: "0x4200000000000000000000000000000000000006", // WETH on Base
 *   minApyThreshold: 50,   // 0.5% minimum improvement
 *   maxSlippage: 30,       // 0.3% max slippage
 *   userVaultAddress: "0x1234...abcd",
 * };
 * // Output:
 * // {
 * //   txHash: "0xabc123...",
 * //   success: true,
 * //   apyBefore: 350,   // 3.50% APY
 * //   apyAfter: 450,    // 4.50% APY (+1%)
 * //   gasCost: "125000000000000",
 * //   executedAt: "2024-01-15T10:30:00Z",
 * //   attempts: 1,
 * // }
 * ```
 *
 * ### Example 2: No Rebalance Needed (APY already optimal)
 * ```typescript
 * const input = {
 *   tokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", // USDC
 *   minApyThreshold: 100,  // 1% minimum improvement
 *   maxSlippage: 50,
 *   userVaultAddress: "0x5678...efgh",
 * };
 * // Output:
 * // {
 * //   txHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
 * //   success: false,
 * //   apyBefore: 520,   // 5.20% APY (already best)
 * //   apyAfter: 520,
 * //   gasCost: "0",
 * //   executedAt: "2024-01-15T10:35:00Z",
 * //   attempts: 1,
 * // }
 * ```
 *
 * ### Example 3: Retry Success After Initial Failure
 * ```typescript
 * const input = {
 *   tokenAddress: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", // DAI on Base
 *   minApyThreshold: 25,   // 0.25% minimum improvement
 *   maxSlippage: 100,      // 1% max slippage
 *   userVaultAddress: "0x9abc...1234",
 * };
 * // Output:
 * // {
 * //   txHash: "0xdef456...",
 * //   success: true,
 * //   apyBefore: 180,   // 1.80% APY
 * //   apyAfter: 310,    // 3.10% APY (+1.3%)
 * //   gasCost: "148000000000000",
 * //   executedAt: "2024-01-15T10:42:00Z",
 * //   attempts: 2,      // Succeeded on retry
 * // }
 * ```
 *
 * @param rawInput Unvalidated input object from the ACP request
 * @returns YieldRebalanceResult with transaction details
 * @throws ServiceError if execution fails after all retries
 */
export async function executeYieldRebalance(
  rawInput: unknown
): Promise<YieldRebalanceResult> {
  const startTime = Date.now();
  let attempts = 0;

  try {
    // Step 1: Validate environment
    const env = validateEnvironment();

    // Step 2: Validate input with Zod
    const input = YieldRebalanceInputSchema.parse(rawInput);
    console.log(`[yieldRebalance] Input validated successfully`);
    console.log(`  Token: ${input.tokenAddress}`);
    console.log(`  Min APY Threshold: ${input.minApyThreshold} bps`);
    console.log(`  Max Slippage: ${input.maxSlippage} bps`);
    console.log(`  User Vault: ${input.userVaultAddress}`);

    // Step 3: Setup Viem clients
    const { publicClient, walletClient } = createClients(env);

    // Step 4: Scan yield pools
    const pools = await withRetry(
      () => scanYieldPools(publicClient, input.tokenAddress),
      "scanYieldPools"
    );

    if (pools.length === 0) {
      return {
        txHash: "0x0000000000000000000000000000000000000000000000000000000000000000" as Hash,
        success: false,
        apyBefore: 0,
        apyAfter: 0,
        gasCost: "0",
        executedAt: new Date().toISOString(),
        attempts: 1,
      };
    }

    // Step 5: Calculate optimal rebalance
    const decision = await calculateOptimalRebalance(
      publicClient,
      input,
      pools
    );

    if (!decision.shouldRebalance) {
      console.log(
        `[yieldRebalance] Skipping rebalance: ${decision.reason}`
      );
      return {
        txHash: "0x0000000000000000000000000000000000000000000000000000000000000000" as Hash,
        success: false,
        apyBefore: decision.apyBefore,
        apyAfter: decision.apyAfter,
        gasCost: "0",
        executedAt: new Date().toISOString(),
        attempts: 1,
      };
    }

    // Step 6: Execute rebalance with retry
    const receipt = await withRetry(
      () => executeRebalance(publicClient, walletClient, input),
      "executeRebalance"
    );

    // Step 7: Get new APY after rebalance
    const routerAddress = env.YIELD_ROUTER_ADDRESS as `0x${string}`;
    const newApy = await withRetry(
      () =>
        publicClient.readContract({
          address: routerAddress,
          abi: YIELD_ROUTER_ABI,
          functionName: "getCurrentApy",
          args: [input.userVaultAddress as `0x${string}`],
        }) as Promise<bigint>,
      "getCurrentApy-post"
    );

    const gasCost = (receipt.gasUsed * receipt.effectiveGasPrice).toString();
    const duration = Date.now() - startTime;

    console.log(`[yieldRebalance] Rebalance completed in ${duration}ms`);
    console.log(`  APY: ${decision.apyBefore} bps -> ${Number(newApy)} bps`);
    console.log(`  Gas cost: ${gasCost} wei`);

    return {
      txHash: receipt.transactionHash,
      success: receipt.status === "success",
      apyBefore: decision.apyBefore,
      apyAfter: Number(newApy),
      gasCost,
      executedAt: new Date().toISOString(),
      attempts,
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : String(error);

    console.error(`[yieldRebalance] Service failed: ${errorMessage}`);

    // Re-throw structured error for upstream handling
    throw new YieldRebalanceError(
      `Yield rebalance failed: ${errorMessage}`,
      error instanceof z.ZodError ? "VALIDATION_ERROR" : "EXECUTION_ERROR",
      error
    );
  }
}

// ============================================================================
// CUSTOM ERROR CLASS
// ============================================================================

/**
 * Custom error class for yield rebalance service failures.
 * Includes error categorization for upstream handling.
 */
export class YieldRebalanceError extends Error {
  /** Error category for programmatic handling */
  public readonly code: string;
  /** Original error that caused this failure */
  public readonly cause: unknown;

  constructor(message: string, code: string, cause?: unknown) {
    super(message);
    this.name = "YieldRebalanceError";
    this.code = code;
    this.cause = cause;

    // Maintain proper stack trace
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, YieldRebalanceError);
    }
  }
}

// ============================================================================
// HEALTH CHECK / STATUS
// ============================================================================

/**
 * Performs a health check on the yield rebalance service.
 * Verifies RPC connectivity and contract accessibility.
 *
 * @returns Health status object
 */
export async function healthCheck(): Promise<{
  status: "healthy" | "unhealthy";
  rpcConnected: boolean;
  contractAccessible: boolean;
  blockNumber?: bigint;
  error?: string;
}> {
  try {
    const env = validateEnvironment();
    const { publicClient } = createClients(env);

    const blockNumber = await publicClient.getBlockNumber();
    const routerAddress = env.YIELD_ROUTER_ADDRESS as `0x${string}`;

    // Verify contract is accessible by calling a view function
    await publicClient.readContract({
      address: routerAddress,
      abi: YIELD_ROUTER_ABI,
      functionName: "getOptimalPool",
      args: [CONFIG.USDC_ADDRESS, 0n],
    });

    return {
      status: "healthy",
      rpcConnected: true,
      contractAccessible: true,
      blockNumber,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: "unhealthy",
      rpcConnected: false,
      contractAccessible: false,
      error: message,
    };
  }
}

// ============================================================================
// MODULE EXPORTS
// ============================================================================

export {
  CONFIG,
  REQUIRED_ENV_VARS,
  YIELD_ROUTER_ABI,
  YieldRebalanceInputSchema,
};

export type { YieldRebalanceInput, YieldPool };
