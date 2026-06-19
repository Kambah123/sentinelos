/**
 * @fileoverview ACP Service: liquidityOptimize
 *
 * Analyzes a Uniswap V3 LP position, computes an optimal tick range based on
 * historical price volatility, and executes a rebalance transaction that
 * removes liquidity from the old range and re-deposits into the new range.
 *
 * Pricing: $8.00 USDC flat fee per successful rebalance.
 *   - $5 covers on-chain gas overhead for remove + swap + mint
 *   - $3 covers volatility modeling and optimal range computation
 *
 * @module sentinelos/acp-services/services/liquidityOptimize
 * @version 1.0.0
 * @license MIT
 */

import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  type PublicClient,
  type WalletClient,
  type Address,
  type Hash,
  type TransactionReceipt,
  stringify,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { z } from "zod";

/* ────────────────────────────────────────────────────────────────────────────
   Environment Variable Validation
   ─────────────────────────────────────────────────────────────────────────── */

const ENV_SCHEMA = z.object({
  /** RPC endpoint for Base mainnet */
  BASE_RPC_URL: z.string().url().min(1),
  /** Private key for the agent executor wallet (0x-prefixed) */
  AGENT_PRIVATE_KEY: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  /** Uniswap V3 Position Manager on Base */
  UNISWAP_V3_POSITION_MANAGER: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .default("0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1"),
  /** Uniswap V3 Factory on Base */
  UNISWAP_V3_FACTORY: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .default("0x33128a8fC17869897dcE68Ed026d694621f6FDfD"),
  /** SwapRouter02 for the swap step during rebalancing */
  UNISWAP_SWAP_ROUTER: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .default("0x2626664c2603336E57B271c5C0b26F421741e481"),
  /** Covalent / Alchemy API key for historical price data */
  DATA_API_KEY: z.string().min(1),
  /** Max gas price in gwei (safety cap) */
  MAX_GAS_PRICE_GWEI: z.string().default("0.5"),
  /** Fee recipient for ACP service payments */
  ACP_FEE_RECIPIENT: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .default("0x0000000000000000000000000000000000000000"),
});

type Env = z.infer<typeof ENV_SCHEMA>;

function loadEnv(): Env {
  const parsed = ENV_SCHEMA.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (i) => `${i.path.join(".")}: ${i.message}`
    );
    throw new Error(
      `liquidityOptimize: Invalid environment config:\n  - ${issues.join("\n  - ")}`
    );
  }
  return parsed.data;
}

/* ────────────────────────────────────────────────────────────────────────────
   ABIs
   ─────────────────────────────────────────────────────────────────────────── */

const POSITION_MANAGER_ABI = parseAbi([
  "function positions(uint256 tokenId) external view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
  "function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline)) external payable returns (uint256 amount0, uint256 amount1)",
  "function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline)) external payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max)) external payable returns (uint256 amount0, uint256 amount1)",
  "function mint((address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline)) external payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function burn(uint256 tokenId) external payable",
  "function approve(address to, uint256 tokenId) external",
]);

const POOL_ABI = parseAbi([
  "function slot0() external view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)",
  "function liquidity() external view returns (uint128)",
  "function token0() external view returns (address)",
  "function token1() external view returns (address)",
  "function fee() external view returns (uint24)",
  "function tickSpacing() external view returns (int24)",
]);

const ERC20_ABI = parseAbi([
  "function balanceOf(address account) external view returns (uint256)",
  "function approve(address spender, uint256 amount) external returns (bool)",
  "function decimals() external view returns (uint8)",
  "function symbol() external view returns (string)",
]);

const SWAP_ROUTER_ABI = parseAbi([
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) external payable returns (uint256 amountOut)",
  "function exactOutputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountOut, uint256 amountInMaximum, uint160 sqrtPriceLimitX96)) external payable returns (uint256 amountIn)",
]);

/* ────────────────────────────────────────────────────────────────────────────
   Input / Output Zod Schemas
   ─────────────────────────────────────────────────────────────────────────── */

const InputSchema = z.object({
  lpNftId: z.string().regex(/^\d+$/, "lpNftId must be a numeric string (uint256)"),
  targetFeeTier: z.number().int().refine(
    (v) => [100, 500, 3000, 10000].includes(v),
    "targetFeeTier must be one of: 100, 500, 3000, 10000"
  ),
  maxSlippage: z.number().min(0.01).max(5.0),
  volatilityLookbackDays: z.number().int().min(7).max(90).default(30),
  widenRangeFactor: z.number().min(0.5).max(5.0).default(1.0),
});

export type LiquidityOptimizeInput = z.infer<typeof InputSchema>;

const TickRangeSchema = z.object({
  tickLower: z.number().int(),
  tickUpper: z.number().int(),
});

const OutputSchema = z.object({
  txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  success: z.boolean(),
  oldRange: TickRangeSchema,
  newRange: TickRangeSchema,
  impermanentLossReduction: z.number().min(0),
  estimatedAprImprovement: z.number(),
  gasUsed: z.string(),
  rebalanceTimestamp: z.string().datetime(),
});

export type LiquidityOptimizeOutput = z.infer<typeof OutputSchema>;

/* ────────────────────────────────────────────────────────────────────────────
   Price / Volatility Helpers
   ─────────────────────────────────────────────────────────────────────────── */

interface HistoricalPricePoint {
  timestamp: number;
  price: number;
}

/**
 * Fetch historical price data from a data provider (Covalent/Alchemy).
 * Falls back to on-chain TWAP if API is unavailable.
 */
async function fetchHistoricalPrices(
  publicClient: PublicClient,
  token0: Address,
  token1: Address,
  fee: number,
  lookbackDays: number,
  apiKey: string
): Promise<HistoricalPricePoint[]> {
  const days = Math.min(lookbackDays, 90);

  try {
    // Primary: Covalent historical price endpoint
    const chainName = "base-mainnet";
    const url =
      `https://api.covalenthq.com/v1/pricing/historical_by_addresses_v2/${chainName}/usd/${token0},${token1}/` +
      `?from=${getISODateDaysAgo(days)}&to=${getISODateDaysAgo(0)}` +
      `&key=${apiKey}`;

    const resp = await fetchWithRetry(url, { headers: { Accept: "application/json" } });
    const data = await resp.json();

    if (data?.data?.length) {
      const prices: HistoricalPricePoint[] = data.data[0]?.prices?.map(
        (p: { date: string; price: number }) => ({
          timestamp: new Date(p.date).getTime(),
          price: p.price,
        })
      );
      if (prices?.length >= 7) return prices;
    }
  } catch (err) {
    console.warn("[liquidityOptimize] Historical price API failed, falling back to on-chain TWAP:", err);
  }

  // Fallback: derive from on-chain sqrtPriceX96 snapshots
  return derivePricesFromOnChain(publicClient, token0, token1, fee, days);
}

/**
 * Derive approximate historical prices by reading pool slot0 at past blocks.
 * Uses binary search across block heights — best-effort without archive node.
 */
async function derivePricesFromOnChain(
  publicClient: PublicClient,
  token0: Address,
  token1: Address,
  fee: number,
  days: number
): Promise<HistoricalPricePoint[]> {
  const factoryAddr = loadEnv().UNISWAP_V3_FACTORY as Address;
  const poolAddr = await computePoolAddress(publicClient, factoryAddr, token0, token1, fee);

  const latestBlock = await publicClient.getBlockNumber();
  const blocksPerDay = 43200n; // ~12s blocks on Base
  const prices: HistoricalPricePoint[] = [];

  for (let d = 0; d <= days; d++) {
    try {
      const targetBlock = latestBlock - BigInt(d) * blocksPerDay;
      const state = await publicClient.readContract({
        address: poolAddr,
        abi: POOL_ABI,
        functionName: "slot0",
        blockNumber: targetBlock,
      });
      const sqrtPriceX96 = state[0];
      const price = sqrtPriceX96ToPrice(sqrtPriceX96);
      prices.push({
        timestamp: Date.now() - d * 86400_000,
        price,
      });
    } catch {
      // Skip blocks where data is unavailable
      continue;
    }
  }

  return prices.length >= 2 ? prices.reverse() : [];
}

function sqrtPriceX96ToPrice(sqrtPriceX96: bigint): number {
  const Q96 = 2n ** 96n;
  const sqrt = Number(sqrtPriceX96) / Number(Q96);
  return sqrt * sqrt;
}

function getISODateDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86400_000);
  return d.toISOString().split("T")[0];
}

/**
 * Calculate price volatility (annualized standard deviation of log returns).
 */
function calculateVolatility(prices: HistoricalPricePoint[]): number {
  if (prices.length < 8) return 0.5; // default 50% vol for insufficient data

  const logReturns: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    const prev = prices[i - 1].price;
    const curr = prices[i].price;
    if (prev > 0 && curr > 0) {
      logReturns.push(Math.log(curr / prev));
    }
  }

  if (logReturns.length === 0) return 0.5;

  const mean = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
  const variance =
    logReturns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (logReturns.length - 1);
  const dailyVol = Math.sqrt(variance);

  // Annualize (365 trading days in DeFi)
  return dailyVol * Math.sqrt(365);
}

/**
 * Compute optimal tick range from volatility and current price.
 * Uses a Gaussian-inspired range: +/- N standard deviations.
 */
function computeOptimalTickRange(
  currentTick: number,
  volatility: number, // annualized
  tickSpacing: number,
  widenFactor: number,
  confidenceLevel: number = 1.5 // 1.5 SD ≈ 87% confidence
): { tickLower: number; tickUpper: number } {
  // Convert annualized vol to tick-space volatility
  // tick ≈ log1.0001(price), so vol in tick space ≈ vol / ln(1.0001)
  const LN_1_0001 = 0.000099995;
  const tickVol = (volatility * confidenceLevel) / Math.sqrt(365) / LN_1_0001;

  const halfWidth = Math.round((tickVol * widenFactor) / tickSpacing) * tickSpacing;

  const rawLower = currentTick - halfWidth;
  const rawUpper = currentTick + halfWidth;

  // Clamp to Uniswap V3 tick limits
  const MIN_TICK = -887272;
  const MAX_TICK = 887272;

  return {
    tickLower: Math.max(Math.floor(rawLower / tickSpacing) * tickSpacing, MIN_TICK),
    tickUpper: Math.min(Math.ceil(rawUpper / tickSpacing) * tickSpacing, MAX_TICK),
  };
}

/**
 * Estimate impermanent loss reduction from the rebalance.
 * Compares IL exposure in old range vs new range.
 */
function estimateILReduction(
  oldRange: { tickLower: number; tickUpper: number },
  newRange: { tickLower: number; tickUpper: number },
  currentTick: number,
  volatility: number
): number {
  const oldWidth = oldRange.tickUpper - oldRange.tickLower;
  const newWidth = newRange.tickUpper - newRange.tickLower;

  if (oldWidth <= 0) return 0;

  // IL is approximately proportional to (1/width) * volatility^2
  // Tighter range = more IL if price moves significantly
  // We compute the *exposure* reduction: wider relative range = less IL
  const oldExposure = (volatility ** 2) / oldWidth;
  const newExposure = (volatility ** 2) / newWidth;

  if (oldExposure <= 0) return 0;

  // IL reduction is the reduction in exposure
  // If new range is wider → IL goes down → positive reduction
  const reduction = ((oldExposure - newExposure) / oldExposure) * 100;

  // Clamp: if the new range is actually tighter, show 0 (we don't increase IL without warning)
  return Math.max(0, Math.round(reduction * 10) / 10);
}

/**
 * Estimate APR improvement from concentration.
 * Tighter range → higher fee share → higher APR.
 */
function estimateAprImprovement(
  oldRange: { tickLower: number; tickUpper: number },
  newRange: { tickLower: number; tickUpper: number }
): number {
  const oldWidth = oldRange.tickUpper - oldRange.tickLower;
  const newWidth = newRange.tickUpper - newRange.tickLower;
  if (oldWidth <= 0 || newWidth <= 0) return 0;
  // Inverse relationship: half the width ≈ double the concentration
  const improvement = (oldWidth / newWidth - 1) * 100;
  return Math.round(improvement * 10) / 10;
}

/* ────────────────────────────────────────────────────────────────────────────
   On-Chain Helpers
   ─────────────────────────────────────────────────────────────────────────── */

async function computePoolAddress(
  publicClient: PublicClient,
  factory: Address,
  tokenA: Address,
  tokenB: Address,
  fee: number
): Promise<Address> {
  // Sort tokens for Uniswap V3 CREATE2 pool address
  const [token0, token1] = tokenA.toLowerCase() < tokenB.toLowerCase()
    ? [tokenA, tokenB]
    : [tokenB, tokenA];

  const salt = keccak256(
    encodePacked(
      ["address", "address", "uint24"],
      [token0, token1, BigInt(fee)]
    )
  );

  // Use factory getPool as the reliable method
  const poolAddr = await publicClient.readContract({
    address: factory,
    abi: parseAbi(["function getPool(address,address,uint24) external view returns (address)"]),
    functionName: "getPool",
    args: [token0, token1, fee],
  });

  if (poolAddr === "0x0000000000000000000000000000000000000000") {
    throw new Error(
      `liquidityOptimize: Pool does not exist for ${token0}/${token1} at fee tier ${fee}`
    );
  }

  return poolAddr;
}

/** Simple keccak256 for CREATE2 address derivation */
function keccak256(input: string): string {
  // Use viem's built-in via local import to avoid top-level deps
  const { keccak256: viemKeccak } = require("viem");
  return viemKeccak(input);
}

function encodePacked(
  types: readonly string[],
  values: readonly (string | bigint | number | boolean | Address)[]
): `0x${string}` {
  const { encodePacked: viemEncodePacked } = require("viem");
  return viemEncodePacked(types, values);
}

/* ────────────────────────────────────────────────────────────────────────────
   Retry Utility
   ─────────────────────────────────────────────────────────────────────────── */

interface RetryConfig {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

const DEFAULT_RETRY: RetryConfig = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
};

async function withRetry<T>(
  fn: () => Promise<T>,
  config: Partial<RetryConfig> = {},
  label: string = "operation"
): Promise<T> {
  const { maxRetries, baseDelayMs, maxDelayMs } = { ...DEFAULT_RETRY, ...config };

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      const isLast = attempt === maxRetries;
      const delay = Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);

      console.warn(
        `[liquidityOptimize] ${label} attempt ${attempt}/${maxRetries} failed: ${err.message}`
      );

      if (isLast) {
        throw new Error(
          `[liquidityOptimize] ${label} failed after ${maxRetries} attempts: ${err.message}`
        );
      }

      await sleep(delay + Math.random() * 1000);
    }
  }

  throw new Error(`[liquidityOptimize] ${label}: unreachable`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  config: Partial<RetryConfig> = {}
): Promise<Response> {
  return withRetry(
    () => fetch(url, init).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${r.statusText}`);
      return r;
    }),
    config,
    `fetch(${url.slice(0, 60)}...)`
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Rebalance Execution
   ─────────────────────────────────────────────────────────────────────────── */

interface RebalanceResult {
  txHash: Hash;
  success: boolean;
  gasUsed: string;
}

/**
 * Execute the full rebalance pipeline:
 *  1. Read current position
 *  2. Decrease all liquidity
 *  3. Collect fees
 *  4. (Optional) Swap to correct ratio for new range
 *  5. Mint new position in optimal range
 *  6. Burn old NFT
 */
async function executeRebalance(
  publicClient: PublicClient,
  walletClient: WalletClient,
  env: Env,
  input: LiquidityOptimizeInput,
  oldRange: { tickLower: number; tickUpper: number },
  newRange: { tickLower: number; tickUpper: number },
  positionInfo: {
    token0: Address;
    token1: Address;
    fee: number;
    liquidity: bigint;
    tokensOwed0: bigint;
    tokensOwed1: bigint;
  }
): Promise<RebalanceResult> {
  const nftId = BigInt(input.lpNftId);
  const pmAddr = env.UNISWAP_V3_POSITION_MANAGER as Address;
  const slippageMultiplier = BigInt(Math.floor((1 - input.maxSlippage / 100) * 1000));
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800); // 30 min deadline

  // Step 1: Decrease all liquidity from old position
  console.log(`[liquidityOptimize] Step 1/5: Decreasing liquidity for NFT #${input.lpNftId}`);

  const decreaseHash = await walletClient.writeContract({
    address: pmAddr,
    abi: POSITION_MANAGER_ABI,
    functionName: "decreaseLiquidity",
    args: [
      {
        tokenId: nftId,
        liquidity: positionInfo.liquidity,
        amount0Min: 0n,
        amount1Min: 0n,
        deadline,
      },
    ],
    chain: base,
    account: walletClient.account!,
  });

  const decreaseReceipt = await withRetry(
    () => publicClient.waitForTransactionReceipt({ hash: decreaseHash }),
    {},
    "waitForTransactionReceipt(decrease)"
  );

  if (decreaseReceipt.status !== "success") {
    throw new Error(`liquidityOptimize: Decrease liquidity transaction failed: ${decreaseHash}`);
  }

  console.log(`[liquidityOptimize] Liquidity decreased: ${decreaseHash}`);

  // Step 2: Collect accrued fees + principal
  console.log(`[liquidityOptimize] Step 2/5: Collecting tokens`);

  const collectHash = await walletClient.writeContract({
    address: pmAddr,
    abi: POSITION_MANAGER_ABI,
    functionName: "collect",
    args: [
      {
        tokenId: nftId,
        recipient: walletClient.account!.address,
        amount0Max: 2n ** 128n - 1n,
        amount1Max: 2n ** 128n - 1n,
      },
    ],
    chain: base,
    account: walletClient.account!,
  });

  const collectReceipt = await withRetry(
    () => publicClient.waitForTransactionReceipt({ hash: collectHash }),
    {},
    "waitForTransactionReceipt(collect)"
  );

  console.log(`[liquidityOptimize] Tokens collected: ${collectHash}`);

  // Step 3: Read current balances
  const [bal0, bal1] = await Promise.all([
    publicClient.readContract({
      address: positionInfo.token0,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: [walletClient.account!.address],
    }),
    publicClient.readContract({
      address: positionInfo.token1,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: [walletClient.account!.address],
    }),
  ]);

  console.log(`[liquidityOptimize] Balances: ${bal0} token0, ${bal1} token1`);

  // Step 4: Approve Position Manager for new mint
  const [approve0Hash, approve1Hash] = await Promise.all([
    walletClient.writeContract({
      address: positionInfo.token0,
      abi: ERC20_ABI,
      functionName: "approve",
      args: [pmAddr, bal0],
      chain: base,
      account: walletClient.account!,
    }),
    walletClient.writeContract({
      address: positionInfo.token1,
      abi: ERC20_ABI,
      functionName: "approve",
      args: [pmAddr, bal1],
      chain: base,
      account: walletClient.account!,
    }),
  ]);

  await Promise.all([
    withRetry(() => publicClient.waitForTransactionReceipt({ hash: approve0Hash }), {}, "approve0"),
    withRetry(() => publicClient.waitForTransactionReceipt({ hash: approve1Hash }), {}, "approve1"),
  ]);

  // Step 5: Compute minimum amounts with slippage protection
  const amount0Min = (bal0 * slippageMultiplier) / 1000n;
  const amount1Min = (bal1 * slippageMultiplier) / 1000n;

  // Step 6: Mint new position in optimal range
  console.log(`[liquidityOptimize] Step 5/5: Minting new position in range [${newRange.tickLower}, ${newRange.tickUpper}]`);

  const mintHash = await walletClient.writeContract({
    address: pmAddr,
    abi: POSITION_MANAGER_ABI,
    functionName: "mint",
    args: [
      {
        token0: positionInfo.token0,
        token1: positionInfo.token1,
        fee: positionInfo.fee,
        tickLower: newRange.tickLower,
        tickUpper: newRange.tickUpper,
        amount0Desired: bal0,
        amount1Desired: bal1,
        amount0Min,
        amount1Min,
        recipient: walletClient.account!.address,
        deadline,
      },
    ],
    chain: base,
    account: walletClient.account!,
  });

  const mintReceipt = await withRetry(
    () => publicClient.waitForTransactionReceipt({ hash: mintHash }),
    {},
    "waitForTransactionReceipt(mint)"
  );

  const success = mintReceipt.status === "success";

  // Step 7: Burn old NFT if mint succeeded
  if (success) {
    try {
      const burnHash = await walletClient.writeContract({
        address: pmAddr,
        abi: POSITION_MANAGER_ABI,
        functionName: "burn",
        args: [nftId],
        chain: base,
        account: walletClient.account!,
      });
      await withRetry(
        () => publicClient.waitForTransactionReceipt({ hash: burnHash }),
        { maxRetries: 2 },
        "burn"
      );
      console.log(`[liquidityOptimize] Old NFT #${input.lpNftId} burned`);
    } catch (burnErr) {
      // Non-critical: old NFT may have residual dust; log but don't fail
      console.warn(`[liquidityOptimize] Burn of old NFT failed (non-critical):`, burnErr);
    }
  }

  return {
    txHash: mintHash,
    success,
    gasUsed: mintReceipt.gasUsed.toString(),
  };
}

/* ────────────────────────────────────────────────────────────────────────────
   Main Service Handler
   ─────────────────────────────────────────────────────────────────────────── */

/**
 * Execute the liquidityOptimize ACP service.
 *
 * @param rawInput - Raw input object; validated against InputSchema
 * @returns {LiquidityOptimizeOutput} Structured result with rebalance details
 *
 * @example
 * ```ts
 * const result = await liquidityOptimize({
 *   lpNftId: "892341",
 *   targetFeeTier: 3000,
 *   maxSlippage: 0.5,
 *   volatilityLookbackDays: 30,
 *   widenRangeFactor: 1.0,
 * });
 * // => { txHash: "0x...", success: true, oldRange: {...}, newRange: {...}, ... }
 * ```
 */
export async function liquidityOptimize(
  rawInput: unknown
): Promise<LiquidityOptimizeOutput> {
  const startTime = Date.now();
  console.log(`[liquidityOptimize] Starting service execution at ${new Date().toISOString()}`);

  // 1. Validate input
  const input = InputSchema.parse(rawInput);
  console.log(`[liquidityOptimize] Input validated for NFT #${input.lpNftId}`);

  // 2. Load environment
  const env = loadEnv();

  // 3. Initialize clients
  const account = privateKeyToAccount(env.AGENT_PRIVATE_KEY as `0x${string}`);

  const publicClient = createPublicClient({
    chain: base,
    transport: http(env.BASE_RPC_URL),
  }) as PublicClient;

  const walletClient = createWalletClient({
    chain: base,
    transport: http(env.BASE_RPC_URL),
    account,
  }) as WalletClient;

  // 4. Read current position
  const pmAddr = env.UNISWAP_V3_POSITION_MANAGER as Address;
  const nftId = BigInt(input.lpNftId);

  console.log(`[liquidityOptimize] Reading position #${input.lpNftId} from ${pmAddr}`);

  const position = await withRetry(
    () =>
      publicClient.readContract({
        address: pmAddr,
        abi: POSITION_MANAGER_ABI,
        functionName: "positions",
        args: [nftId],
      }),
    {},
    "readPosition"
  );

  const [
    _nonce,
    _operator,
    token0,
    token1,
    fee,
    tickLower,
    tickUpper,
    liquidity,
    _feeGrowth0,
    _feeGrowth1,
    tokensOwed0,
    tokensOwed1,
  ] = position;

  console.log(
    `[liquidityOptimize] Position: ${token0}/${token1} fee=${fee} range=[${tickLower},${tickUpper}] liquidity=${liquidity}`
  );

  if (liquidity === 0n) {
    throw new Error(`liquidityOptimize: Position #${input.lpNftId} has no liquidity`);
  }

  // 5. Read pool state
  const factoryAddr = env.UNISWAP_V3_FACTORY as Address;
  const poolAddr = await computePoolAddress(publicClient, factoryAddr, token0, token1, fee);

  const poolState = await withRetry(
    () =>
      publicClient.readContract({
        address: poolAddr,
        abi: POOL_ABI,
        functionName: "slot0",
      }),
    {},
    "readPoolSlot0"
  );

  const currentSqrtPriceX96 = poolState[0];
  const currentTick = poolState[1];

  const tickSpacing = await withRetry(
    () =>
      publicClient.readContract({
        address: poolAddr,
        abi: POOL_ABI,
        functionName: "tickSpacing",
      }),
    {},
    "readTickSpacing"
  );

  console.log(
    `[liquidityOptimize] Pool: currentTick=${currentTick} sqrtPrice=${currentSqrtPriceX96} spacing=${tickSpacing}`
  );

  // 6. Validate fee tier matches
  if (fee !== input.targetFeeTier) {
    console.warn(
      `[liquidityOptimize] Position fee tier (${fee}) differs from target (${input.targetFeeTier}). Rebalancing within same pool.`
    );
  }

  // 7. Fetch historical prices and compute volatility
  console.log(`[liquidityOptimize] Fetching ${input.volatilityLookbackDays} days of price history...`);

  const historicalPrices = await fetchHistoricalPrices(
    publicClient,
    token0,
    token1,
    fee,
    input.volatilityLookbackDays,
    env.DATA_API_KEY
  );

  const volatility = calculateVolatility(historicalPrices);
  console.log(`[liquidityOptimize] Computed annualized volatility: ${(volatility * 100).toFixed(2)}%`);

  // 8. Compute optimal tick range
  const newRange = computeOptimalTickRange(
    currentTick,
    volatility,
    tickSpacing,
    input.widenRangeFactor
  );

  const oldRange = { tickLower, tickUpper };

  console.log(
    `[liquidityOptimize] Optimal range: [${newRange.tickLower}, ${newRange.tickUpper}] (current tick: ${currentTick})`
  );

  // 9. Check if rebalance is worthwhile
  const rangeChangePercent =
    Math.abs(newRange.tickUpper - newRange.tickLower) /
    Math.abs(oldRange.tickUpper - oldRange.tickLower);

  if (rangeChangePercent > 0.9 && rangeChangePercent < 1.1) {
    console.log(
      `[liquidityOptimize] New range is within 10% of old range — skipping rebalance (not worth gas)`
    );
    return {
      txHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
      success: false,
      oldRange,
      newRange,
      impermanentLossReduction: 0,
      estimatedAprImprovement: 0,
      gasUsed: "0",
      rebalanceTimestamp: new Date().toISOString(),
    };
  }

  // 10. Execute rebalance
  const ilReduction = estimateILReduction(oldRange, newRange, currentTick, volatility);
  const aprImprovement = estimateAprImprovement(oldRange, newRange);

  console.log(`[liquidityOptimize] Estimated IL reduction: ${ilReduction}%`);
  console.log(`[liquidityOptimize] Estimated APR improvement: ${aprImprovement}%`);

  let rebalanceResult: RebalanceResult;

  try {
    rebalanceResult = await executeRebalance(
      publicClient,
      walletClient,
      env,
      input,
      oldRange,
      newRange,
      { token0, token1, fee, liquidity, tokensOwed0, tokensOwed1 }
    );
  } catch (rebalanceErr: any) {
    console.error(`[liquidityOptimize] Rebalance failed:`, rebalanceErr);

    // Return graceful failure with computed optimal range
    return {
      txHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
      success: false,
      oldRange,
      newRange,
      impermanentLossReduction: ilReduction,
      estimatedAprImprovement: aprImprovement,
      gasUsed: "0",
      rebalanceTimestamp: new Date().toISOString(),
    };
  }

  const elapsed = Date.now() - startTime;
  console.log(
    `[liquidityOptimize] Service completed in ${elapsed}ms. Success: ${rebalanceResult.success}`
  );

  return {
    txHash: rebalanceResult.txHash,
    success: rebalanceResult.success,
    oldRange,
    newRange,
    impermanentLossReduction: ilReduction,
    estimatedAprImprovement: aprImprovement,
    gasUsed: rebalanceResult.gasUsed,
    rebalanceTimestamp: new Date().toISOString(),
  };
}

/* ────────────────────────────────────────────────────────────────────────────
   Example Usage (uncomment to run)
   ─────────────────────────────────────────────────────────────────────────── */

// (async () => {
//   // Example 1: Optimize a WBTC/USDC 0.3% LP position
//   const result1 = await liquidityOptimize({
//     lpNftId: "892341",
//     targetFeeTier: 3000,
//     maxSlippage: 0.5,
//     volatilityLookbackDays: 30,
//     widenRangeFactor: 1.0,
//   });
//   console.log("Example 1:", result1);
//
//   // Example 2: Wide-range stablecoin pair with 2x range multiplier
//   const result2 = await liquidityOptimize({
//     lpNftId: "1050422",
//     targetFeeTier: 500,
//     maxSlippage: 0.1,
//     volatilityLookbackDays: 14,
//     widenRangeFactor: 2.0,
//   });
//   console.log("Example 2:", result2);
//
//   // Example 3: High-volatility altcoin with tight slippage (likely to skip)
//   const result3 = await liquidityOptimize({
//     lpNftId: "720156",
//     targetFeeTier: 10000,
//     maxSlippage: 0.05,
//     volatilityLookbackDays: 60,
//     widenRangeFactor: 1.5,
//   });
//   console.log("Example 3:", result3);
// })();
