/**
 * @fileoverview ACP DEX Liquidity Check Service
 * @module sentinelos/acp-services/services/dexLiquidityCheck
 * @version 1.0.0
 *
 * Analyzes DEX liquidity depth across multiple decentralized exchanges on Base chain
 * (and others) via DEX Screener API. Computes a composite liquidity health score (0-100)
 * and returns ranked trading pairs with volume and depth metrics.
 *
 * @example
 * ```typescript
 * const service = new DexLiquidityCheckService();
 * const result = await service.check({
 *   tokenAddress: "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
 *   chain: "base"
 * });
 * ```
 *
 * @author SentinelOS Team
 * @license MIT
 */

import { z } from "zod";

// ============================================================================
// Environment Configuration
// ============================================================================

const ENV_VARS = [
  "DEXSCREENER_API_URL",
  "CACHE_TTL_MS",
  "RATE_LIMIT_PER_MINUTE",
] as const;

function loadConfig() {
  const missing = ENV_VARS.filter((v) => !process.env[v]);
  if (missing.length > 0) {
    console.warn(`[dexLiquidityCheck] Missing optional env vars: ${missing.join(", ")}. Using defaults.`);
  }

  return {
    dexscreenerApiUrl: process.env.DEXSCREENER_API_URL ?? "https://api.dexscreener.com/latest",
    cacheTtlMs: parseInt(process.env.CACHE_TTL_MS ?? "60000", 10),
    rateLimitPerMinute: parseInt(process.env.RATE_LIMIT_PER_MINUTE ?? "60", 10),
  };
}

// ============================================================================
// Zod Input Validation
// ============================================================================

export const DexLiquidityCheckInputSchema = z.object({
  tokenAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Invalid EVM address"),
  chain: z.enum([
    "base", "ethereum", "arbitrum", "optimism", "polygon", "bsc", "avalanche"
  ]).default("base"),
  minLiquidityUsd: z.number().min(0).default(1000),
  topN: z.number().int().min(1).max(50).default(10),
});

export type DexLiquidityCheckInput = z.infer<typeof DexLiquidityCheckInputSchema>;

// ============================================================================
// Type Definitions
// ============================================================================

export interface DexLiquidityCheckOutput {
  token: string;
  tokenSymbol?: string;
  chain: string;
  totalLiquidityUsd: number;
  volume24h: number;
  dexCount: number;
  pairCount: number;
  topPairs: TopPair[];
  score: number;
  scoreBreakdown: ScoreBreakdown;
  timestamp: number;
}

export interface TopPair {
  dex: string;
  pair: string;
  liquidityUsd: number;
  volume24h: number;
  price?: number;
  feeTier?: string;
  apr24h?: number;
}

export interface ScoreBreakdown {
  depthScore: number;
  volumeScore: number;
  distributionScore: number;
}

export interface DexLiquidityCheckError {
  error: string;
  code: "INVALID_ADDRESS" | "UNSUPPORTED_CHAIN" | "NO_PAIRS_FOUND" | "RATE_LIMITED" | "API_ERROR" | "UNKNOWN_ERROR";
  retryable: boolean;
  retryAfterMs?: number;
}

interface DexScreenerPair {
  chainId: string;
  dexId: string;
  pairAddress: string;
  baseToken: {
    address: string;
    name: string;
    symbol: string;
  };
  quoteToken: {
    address: string;
    name: string;
    symbol: string;
  };
  priceNative: string;
  priceUsd: string;
  txns: {
    h24: { buys: number; sells: number };
  };
  volume: {
    h24: number;
  };
  priceChange: {
    h24: number;
  };
  liquidity: {
    usd: number;
    base: number;
    quote: number;
  };
  fdv: number;
  marketCap: number;
  pairCreatedAt: number;
  info: {
    imageUrl?: string;
    websites?: { label: string; url: string }[];
    socials?: { type: string; url: string }[];
  };
}

interface CacheEntry {
  data: DexLiquidityCheckOutput;
  expiresAt: number;
}

interface RateLimiterState {
  tokens: number;
  lastRefill: number;
}

// ============================================================================
// Chain ID Mapping
// ============================================================================

const CHAIN_ID_MAP: Record<string, string> = {
  base: "base",
  ethereum: "ethereum",
  arbitrum: "arbitrum",
  optimism: "optimism",
  polygon: "polygon",
  bsc: "bsc",
  avalanche: "avalanche",
};

// ============================================================================
// Liquidity Score Thresholds
// ============================================================================

const SCORE_THRESHOLDS = {
  depth: [
    { threshold: 50_000_000, score: 100 },
    { threshold: 20_000_000, score: 90 },
    { threshold: 10_000_000, score: 80 },
    { threshold: 5_000_000, score: 70 },
    { threshold: 2_000_000, score: 60 },
    { threshold: 1_000_000, score: 50 },
    { threshold: 500_000, score: 40 },
    { threshold: 200_000, score: 30 },
    { threshold: 100_000, score: 20 },
    { threshold: 50_000, score: 10 },
    { threshold: 10_000, score: 5 },
    { threshold: 0, score: 0 },
  ],
  volume: [
    { threshold: 10_000_000, score: 100 },
    { threshold: 5_000_000, score: 85 },
    { threshold: 2_000_000, score: 70 },
    { threshold: 1_000_000, score: 60 },
    { threshold: 500_000, score: 50 },
    { threshold: 200_000, score: 40 },
    { threshold: 100_000, score: 30 },
    { threshold: 50_000, score: 20 },
    { threshold: 10_000, score: 10 },
    { threshold: 0, score: 0 },
  ],
  distribution: [
    { threshold: 6, score: 100 },
    { threshold: 5, score: 95 },
    { threshold: 4, score: 85 },
    { threshold: 3, score: 70 },
    { threshold: 2, score: 50 },
    { threshold: 1, score: 25 },
    { threshold: 0, score: 0 },
  ],
};

// ============================================================================
// Custom Error Classes
// ============================================================================

class RateLimitError extends Error {
  constructor(message: string, public retryAfterMs: number) {
    super(message);
    this.name = "RateLimitError";
  }
}

class ApiError extends Error {
  constructor(message: string, public statusCode: number, public retryable: boolean) {
    super(message);
    this.name = "ApiError";
  }
}

// ============================================================================
// Service Class
// ============================================================================

export class DexLiquidityCheckService {
  private readonly config: ReturnType<typeof loadConfig>;
  private readonly cache: Map<string, CacheEntry> = new Map();
  private readonly rateLimiter: Map<string, RateLimiterState> = new Map();
  private readonly cleanupInterval: NodeJS.Timeout;

  constructor() {
    this.config = loadConfig();
    this.cleanupInterval = setInterval(() => this.cleanupCache(), 60000);

    console.log("[DexLiquidityCheckService] Initialized:", {
      cacheTtlMs: this.config.cacheTtlMs,
      rateLimitPerMinute: this.config.rateLimitPerMinute,
    });
  }

  dispose(): void {
    clearInterval(this.cleanupInterval);
    this.cache.clear();
    this.rateLimiter.clear();
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Check DEX liquidity for a token.
   *
   * @param rawInput - Service input parameters
   * @returns Liquidity analysis with health score
   *
   * @example
   * ```typescript
   * const result = await service.check({
   *   tokenAddress: "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
   *   chain: "base",
   *   minLiquidityUsd: 50000,
   *   topN: 5
   * });
   * ```
   */
  async check(rawInput: unknown): Promise<DexLiquidityCheckOutput | DexLiquidityCheckError> {
    // 1. Validate input
    let input: DexLiquidityCheckInput;
    try {
      input = DexLiquidityCheckInputSchema.parse(rawInput);
    } catch (err) {
      const message = err instanceof z.ZodError
        ? err.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ")
        : "Invalid input";
      return this.createError("INVALID_ADDRESS", message, false);
    }

    // 2. Validate chain support
    const chainId = CHAIN_ID_MAP[input.chain];
    if (!chainId) {
      return this.createError("UNSUPPORTED_CHAIN", `Chain "${input.chain}" is not supported`, false);
    }

    // 3. Check cache
    const cacheKey = this.buildCacheKey(input);
    const cached = this.checkCache(cacheKey);
    if (cached) {
      return { ...cached, score: cached.score }; // Return cached directly
    }

    // 4. Rate limiting
    const rateLimitErr = this.checkRateLimit(input.chain);
    if (rateLimitErr) return rateLimitErr;

    try {
      // 5. Fetch and analyze
      const result = await this.analyzeLiquidity(input, chainId);
      this.setCache(cacheKey, result);
      return result;
    } catch (err) {
      return this.handleError(err);
    }
  }

  /**
   * Get service metadata for ACP registry
   */
  getMetadata(): {
    name: string;
    version: string;
    priceUsd: number;
    supportedChains: string[];
    scoreMethodology: string;
  } {
    return {
      name: "dexLiquidityCheck",
      version: "1.0.0",
      priceUsd: 0.50,
      supportedChains: Object.keys(CHAIN_ID_MAP),
      scoreMethodology: "Weighted composite: 40% depth, 35% volume, 25% DEX distribution",
    };
  }

  // ---------------------------------------------------------------------------
  // Core Analysis
  // ---------------------------------------------------------------------------

  /**
   * Fetch pair data and compute liquidity analysis
   */
  private async analyzeLiquidity(
    input: DexLiquidityCheckInput,
    chainId: string
  ): Promise<DexLiquidityCheckOutput> {
    const pairs = await this.fetchPairs(input.tokenAddress, chainId);

    if (pairs.length === 0) {
      throw new ApiError(
        `No liquidity pairs found for ${input.tokenAddress} on ${input.chain}`,
        404,
        false
      );
    }

    // Filter by minimum liquidity
    const filtered = pairs.filter((p) => (p.liquidity?.usd ?? 0) >= input.minLiquidityUsd);
    const effectivePairs = filtered.length > 0 ? filtered : pairs;

    // Aggregate metrics
    const totalLiquidity = effectivePairs.reduce((s, p) => s + (p.liquidity?.usd ?? 0), 0);
    const totalVolume = effectivePairs.reduce((s, p) => s + (p.volume?.h24 ?? 0), 0);
    const uniqueDexes = new Set(effectivePairs.map((p) => p.dexId)).size;

    // Build top pairs
    const sorted = effectivePairs
      .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))
      .slice(0, input.topN);

    const topPairs: TopPair[] = sorted.map((p) => ({
      dex: this.formatDexName(p.dexId),
      pair: `${p.baseToken.symbol}/${p.quoteToken.symbol}`,
      liquidityUsd: p.liquidity?.usd ?? 0,
      volume24h: p.volume?.h24 ?? 0,
      price: parseFloat(p.priceUsd) || undefined,
      apr24h: this.calculateApr(p),
    }));

    // Calculate scores
    const scoreBreakdown = {
      depthScore: this.calculateScore(totalLiquidity, SCORE_THRESHOLDS.depth),
      volumeScore: this.calculateScore(totalVolume, SCORE_THRESHOLDS.volume),
      distributionScore: this.calculateScore(uniqueDexes, SCORE_THRESHOLDS.distribution),
    };

    // Weighted composite score
    const score = Math.round(
      scoreBreakdown.depthScore * 0.40 +
      scoreBreakdown.volumeScore * 0.35 +
      scoreBreakdown.distributionScore * 0.25
    );

    return {
      token: input.tokenAddress,
      tokenSymbol: effectivePairs[0]?.baseToken.symbol,
      chain: input.chain,
      totalLiquidityUsd: totalLiquidity,
      volume24h: totalVolume,
      dexCount: uniqueDexes,
      pairCount: effectivePairs.length,
      topPairs,
      score: Math.min(100, Math.max(0, score)),
      scoreBreakdown,
      timestamp: Date.now(),
    };
  }

  /**
   * Fetch all pairs for a token from DEX Screener
   */
  private async fetchPairs(tokenAddress: string, chainId: string): Promise<DexScreenerPair[]> {
    // DEX Screener API: /dex/tokens/{tokenAddresses}
    // Can query multiple addresses comma-separated
    const url = `${this.config.dexscreenerApiUrl}/dex/tokens/${tokenAddress}`;

    const response = await this.fetchWithRetry(url);
    const result = await response.json();

    let pairs: DexScreenerPair[] = result.pairs ?? [];

    // Filter to requested chain
    pairs = pairs.filter((p) => p.chainId?.toLowerCase() === chainId.toLowerCase());

    return pairs;
  }

  // ---------------------------------------------------------------------------
  // HTTP with Retry
  // ---------------------------------------------------------------------------

  private async fetchWithRetry(
    url: string,
    options: RequestInit = {},
    maxRetries = 3
  ): Promise<Response> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const response = await fetch(url, {
          ...options,
          signal: AbortSignal.timeout(15000),
        });

        if (response.status === 429) {
          const retryAfter = response.headers.get("Retry-After");
          const retryMs = retryAfter
            ? parseInt(retryAfter, 10) * 1000
            : Math.min(2 ** attempt * 1000, 30000);

          if (attempt < maxRetries) {
            console.warn(`[dexLiquidityCheck] Rate limited, retrying after ${retryMs}ms`);
            await this.delay(retryMs);
            continue;
          }
          throw new RateLimitError("Rate limited by DEX Screener", retryMs);
        }

        if (!response.ok) {
          const body = await response.text().catch(() => "unknown");
          const retryable = response.status >= 500 || response.status === 408;
          throw new ApiError(`HTTP ${response.status}: ${body.slice(0, 200)}`, response.status, retryable);
        }

        return response;
      } catch (err) {
        lastError = err as Error;
        if (err instanceof ApiError && !err.retryable) throw err;
        if (err instanceof RateLimitError && attempt >= maxRetries) throw err;

        if (attempt < maxRetries) {
          const backoff = Math.min(2 ** attempt * 1000 + Math.random() * 1000, 30000);
          await this.delay(backoff);
        }
      }
    }

    throw lastError ?? new Error("Unknown fetch error");
  }

  // ---------------------------------------------------------------------------
  // Score Calculation
  // ---------------------------------------------------------------------------

  /**
   * Calculate a score (0-100) based on value against thresholds
   */
  private calculateScore(
    value: number,
    thresholds: Array<{ threshold: number; score: number }>
  ): number {
    for (const { threshold, score } of thresholds) {
      if (value >= threshold) return score;
    }
    return 0;
  }

  /**
   * Calculate 24h APR from fees if possible
   */
  private calculateApr(pair: DexScreenerPair): number | undefined {
    const volume24h = pair.volume?.h24 ?? 0;
    const liquidity = pair.liquidity?.usd ?? 0;
    if (liquidity <= 0 || volume24h <= 0) return undefined;

    // Estimate APR: assume 0.3% fee tier (common default)
    // APR = (daily_volume * fee * 365) / liquidity
    const estimatedFee = 0.003;
    const apr = (volume24h * estimatedFee * 365) / liquidity * 100;
    return Math.round(apr * 100) / 100;
  }

  /**
   * Format DEX identifier to human-readable name
   */
  private formatDexName(dexId: string): string {
    const formatting: Record<string, string> = {
      aerodrome: "Aerodrome",
      uniswap: "Uniswap V3",
      "uniswap-v2": "Uniswap V2",
      "uniswap-v3": "Uniswap V3",
      sushiswap: "SushiSwap",
      pancakeswap: "PancakeSwap",
      curve: "Curve",
      balancer: "Balancer",
      velodrome: "Velodrome",
      thena: "Thena",
      traderjoe: "Trader Joe",
      camelot: "Camelot",
      raydium: "Raydium",
      orca: "Orca",
      phoenix: "Phoenix",
      meteora: "Meteora",
      lifinity: "Lifinity",
      dexalot: "Dexalot",
      beethovenx: "Beethoven X",
      tarot: "Tarot",
      equalizer: "Equalizer",
    };
    return formatting[dexId.toLowerCase()] ?? dexId.charAt(0).toUpperCase() + dexId.slice(1);
  }

  // ---------------------------------------------------------------------------
  // Rate Limiting
  // ---------------------------------------------------------------------------

  private checkRateLimit(key: string): DexLiquidityCheckError | null {
    const now = Date.now();
    const state = this.rateLimiter.get(key) ?? {
      tokens: this.config.rateLimitPerMinute,
      lastRefill: now,
    };

    const elapsedMs = now - state.lastRefill;
    const tokensToAdd = (elapsedMs / 60000) * this.config.rateLimitPerMinute;
    state.tokens = Math.min(this.config.rateLimitPerMinute, state.tokens + tokensToAdd);
    state.lastRefill = now;

    if (state.tokens < 1) {
      const retryAfterMs = Math.ceil(60000 / this.config.rateLimitPerMinute);
      return this.createError("RATE_LIMITED", `Rate limit exceeded`, true, retryAfterMs);
    }

    state.tokens -= 1;
    this.rateLimiter.set(key, state);
    return null;
  }

  // ---------------------------------------------------------------------------
  // Caching
  // ---------------------------------------------------------------------------

  private buildCacheKey(input: DexLiquidityCheckInput): string {
    return `liq:${input.tokenAddress}:${input.chain}:${input.minLiquidityUsd}:${input.topN}`;
  }

  private checkCache(key: string): DexLiquidityCheckOutput | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    return entry.data;
  }

  private setCache(key: string, data: DexLiquidityCheckOutput): void {
    this.cache.set(key, { data, expiresAt: Date.now() + this.config.cacheTtlMs });
  }

  private cleanupCache(): void {
    const now = Date.now();
    let cleaned = 0;
    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expiresAt) {
        this.cache.delete(key);
        cleaned++;
      }
    }
    if (cleaned > 0) {
      console.log(`[dexLiquidityCheck] Cleaned ${cleaned} expired cache entries`);
    }
  }

  // ---------------------------------------------------------------------------
  // Error Handling
  // ---------------------------------------------------------------------------

  private handleError(err: unknown): DexLiquidityCheckError {
    if (err instanceof RateLimitError) {
      return this.createError("RATE_LIMITED", err.message, true, err.retryAfterMs);
    }
    if (err instanceof ApiError) {
      const code = err.statusCode === 404 ? "NO_PAIRS_FOUND" : "API_ERROR";
      return this.createError(code, err.message, err.retryable);
    }
    if (err instanceof Error) {
      return this.createError("UNKNOWN_ERROR", err.message, false);
    }
    return this.createError("UNKNOWN_ERROR", "An unknown error occurred", false);
  }

  private createError(
    code: DexLiquidityCheckError["code"],
    message: string,
    retryable: boolean,
    retryAfterMs?: number
  ): DexLiquidityCheckError {
    return { error: message, code, retryable, ...(retryAfterMs !== undefined ? { retryAfterMs } : {}) };
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// ============================================================================
// Singleton Instance
// ============================================================================

let serviceInstance: DexLiquidityCheckService | null = null;

export function getDexLiquidityCheckService(): DexLiquidityCheckService {
  if (!serviceInstance) {
    serviceInstance = new DexLiquidityCheckService();
  }
  return serviceInstance;
}

// ============================================================================
// ACP Handler Export
// ============================================================================

export async function dexLiquidityCheckHandler(
  rawInput: unknown
): Promise<DexLiquidityCheckOutput | DexLiquidityCheckError> {
  return getDexLiquidityCheckService().check(rawInput);
}

// ============================================================================
// Example Usage
// ============================================================================

if (require.main === module) {
  (async () => {
    const service = new DexLiquidityCheckService();

    const ex1 = await service.check({
      tokenAddress: "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
      chain: "base",
      topN: 5,
    });
    console.log("Example 1 (AERO liquidity):", JSON.stringify(ex1, null, 2));

    const ex2 = await service.check({
      tokenAddress: "0x4200000000000000000000000000000000000006",
      chain: "base",
      minLiquidityUsd: 50000,
    });
    console.log("Example 2 (WETH liquidity):", JSON.stringify(ex2, null, 2));

    service.dispose();
  })();
}
