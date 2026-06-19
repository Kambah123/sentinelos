/**
 * @fileoverview ACP Market Data Pull Service
 * @module sentinelos/acp-services/services/marketDataPull
 * @version 1.0.0
 *
 * Production-grade market data aggregation service combining CoinGecko API
 * for price/volume/market cap data with DEX Screener for liquidity depth.
 * Features 30-second caching, rate limiting, and retry logic.
 *
 * @example
 * ```typescript
 * const service = new MarketDataPullService();
 * const result = await service.pull({
 *   tokenSymbol: "ETH",
 *   fields: ["price", "volume", "marketCap"]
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

/**
 * Required environment variables for the market data service
 */
const ENV_VARS = [
  "COINGECKO_API_KEY",
  "COINGECKO_API_URL",     // default: https://api.coingecko.com/api/v3
  "DEXSCREENER_API_URL",   // default: https://api.dexscreener.com/latest
  "CACHE_TTL_MS",          // default: 30000 (30 seconds)
  "RATE_LIMIT_PER_MINUTE", // default: 30
] as const;

/**
 * Validates and loads environment configuration
 */
function loadConfig() {
  const missing = ENV_VARS.filter((v) => !process.env[v] && v !== "COINGECKO_API_KEY");
  if (missing.length > 0) {
    console.warn(`[marketDataPull] Missing optional env vars: ${missing.join(", ")}. Using defaults.`);
  }

  return {
    coingeckoApiKey: process.env.COINGECKO_API_KEY ?? "",
    coingeckoApiUrl: process.env.COINGECKO_API_URL ?? "https://api.coingecko.com/api/v3",
    dexscreenerApiUrl: process.env.DEXSCREENER_API_URL ?? "https://api.dexscreener.com/latest",
    cacheTtlMs: parseInt(process.env.CACHE_TTL_MS ?? "30000", 10),
    rateLimitPerMinute: parseInt(process.env.RATE_LIMIT_PER_MINUTE ?? "30", 10),
  };
}

// ============================================================================
// Zod Input Validation Schema
// ============================================================================

const ValidField = z.enum(["price", "volume", "marketCap", "change24h", "liquidity"]);

export const MarketDataPullInputSchema = z.object({
  tokenSymbol: z.string().min(1).max(20).toUpperCase(),
  fields: z.array(ValidField).min(1).refine(
    (arr) => arr.length === new Set(arr).size,
    { message: "Fields must be unique" }
  ),
  currency: z.enum(["usd", "eur", "gbp", "jpy", "btc", "eth"]).default("usd"),
  includeSources: z.boolean().default(true),
});

export type MarketDataPullInput = z.infer<typeof MarketDataPullInputSchema>;
export type MarketDataField = z.infer<typeof ValidField>;

// ============================================================================
// Type Definitions
// ============================================================================

export interface MarketDataOutput {
  token: string;
  data: Partial<Record<MarketDataField, number>>;
  sources: string[];
  timestamp: number;
  cached?: boolean;
  cacheAgeMs?: number;
}

export interface MarketDataError {
  error: string;
  code: "INVALID_TOKEN" | "FIELD_NOT_AVAILABLE" | "RATE_LIMITED" | "API_ERROR" | "CACHE_MISS_TIMEOUT" | "UNKNOWN_ERROR";
  retryable: boolean;
  retryAfterMs?: number;
}

interface CoinGeckoMarketData {
  current_price: Record<string, number>;
  total_volume: Record<string, number>;
  market_cap: Record<string, number>;
  price_change_percentage_24h: number;
}

interface DexScreenerPair {
  priceUsd: string;
  volume: { h24: number };
  liquidity: { usd: number };
  baseToken: { symbol: string };
}

interface CacheEntry {
  data: MarketDataOutput;
  expiresAt: number;
}

interface RateLimiterState {
  tokens: number;
  lastRefill: number;
}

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
  constructor(
    message: string,
    public statusCode: number,
    public retryable: boolean
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// ============================================================================
// Token ID Mapping (CoinGecko)
// ============================================================================

const TOKEN_ID_MAP: Record<string, string> = {
  BTC: "bitcoin",
  ETH: "ethereum",
  USDC: "usd-coin",
  USDT: "tether",
  DAI: "dai",
  AERO: "aerodrome-finance",
  BRETT: "brett-2",
  DEGEN: "degen-base",
  CBETH: "coinbase-wrapped-staked-eth",
  WETH: "weth",
  WBTC: "wrapped-bitcoin",
  LINK: "chainlink",
  UNI: "uniswap",
  AAVE: "aave",
  MORPHO: "morpho",
  SNX: "havven",
  OP: "optimism",
  ARB: "arbitrum",
  MATIC: "polygon",
  SOL: "solana",
  AVAX: "avalanche-2",
  DOT: "polkadot",
  ATOM: "cosmos",
  NEAR: "near",
  FTM: "fantom",
  GNO: "gnosis",
  CRV: "curve-dao-token",
  LDO: "lido-dao",
  MKR: "maker",
  COMP: "compound-governance-token",
  YFI: "yearn-finance",
  "1INCH": "1inch",
  SUSHI: "sushi",
  BAL: "balancer",
  LQTY: "liquity",
  RPL: "rocket-pool",
  FXS: "frax-share",
  FRAX: "frax",
  PENDLE: "pendle",
  RDNT: "radiant-capital",
  VELO: "velodrome-finance",
  TAROT: "tarot",
  EQUAL: "equalizer-dex",
  MAI: "mimatic",
  BEETS: "beethoven-x",
  SONNE: "sonne-finance",
  DOLA: "dola-usd",
  ALCX: "alchemix",
};

// ============================================================================
// Service Class
// ============================================================================

export class MarketDataPullService {
  private readonly config: ReturnType<typeof loadConfig>;
  private readonly cache: Map<string, CacheEntry> = new Map();
  private readonly rateLimiter: Map<string, RateLimiterState> = new Map();
  private readonly cleanupInterval: NodeJS.Timeout;

  /**
   * Creates a new MarketDataPullService instance
   */
  constructor() {
    this.config = loadConfig();

    // Periodic cache cleanup
    this.cleanupInterval = setInterval(() => this.cleanupCache(), 60000);

    console.log("[MarketDataPullService] Initialized with config:", {
      cacheTtlMs: this.config.cacheTtlMs,
      rateLimitPerMinute: this.config.rateLimitPerMinute,
    });
  }

  /**
   * Dispose of resources (timers, etc.)
   */
  dispose(): void {
    clearInterval(this.cleanupInterval);
    this.cache.clear();
    this.rateLimiter.clear();
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Pull market data for a token with specified fields.
   *
   * @param rawInput - Service input parameters
   * @returns Structured market data or error
   *
   * @example
   * ```typescript
   * const result = await service.pull({
   *   tokenSymbol: "ETH",
   *   fields: ["price", "volume", "marketCap"]
   * });
   * // => { token: "ETH", data: { price: 3452.78, volume: 15234567890, marketCap: 415234567890 }, sources: ["coingecko"], timestamp: 1704067200000 }
   * ```
   */
  async pull(rawInput: unknown): Promise<MarketDataOutput | MarketDataError> {
    // 1. Validate input
    let input: MarketDataPullInput;
    try {
      input = MarketDataPullInputSchema.parse(rawInput);
    } catch (err) {
      const message = err instanceof z.ZodError
        ? err.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ")
        : "Invalid input";
      return this.createError("FIELD_NOT_AVAILABLE", message, false);
    }

    // 2. Check cache
    const cacheKey = this.buildCacheKey(input);
    const cached = this.checkCache(cacheKey);
    if (cached) {
      return { ...cached, cached: true, cacheAgeMs: Date.now() - cached.timestamp };
    }

    // 3. Enforce rate limiting
    const rateLimitError = this.checkRateLimit("global");
    if (rateLimitError) return rateLimitError;

    try {
      // 4. Fetch data from appropriate sources
      const result = await this.fetchData(input);

      // 5. Store in cache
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
    fields: string[];
    cacheTtlMs: number;
    supportedTokens: number;
  } {
    return {
      name: "marketDataPull",
      version: "1.0.0",
      priceUsd: 0.25,
      fields: ["price", "volume", "marketCap", "change24h", "liquidity"],
      cacheTtlMs: this.config.cacheTtlMs,
      supportedTokens: Object.keys(TOKEN_ID_MAP).length,
    };
  }

  // ---------------------------------------------------------------------------
  // Data Fetching
  // ---------------------------------------------------------------------------

  /**
   * Orchestrates data fetching from multiple sources based on requested fields
   */
  private async fetchData(input: MarketDataPullInput): Promise<MarketDataOutput> {
    const { tokenSymbol, fields, currency } = input;
    const data: Partial<Record<MarketDataField, number>> = {};
    const sources: string[] = [];

    // Determine which API sources are needed
    const needsCoinGecko = fields.some((f) => ["price", "volume", "marketCap", "change24h"].includes(f));
    const needsDexScreener = fields.includes("liquidity");

    // Fetch from CoinGecko
    if (needsCoinGecko) {
      const cgData = await this.fetchCoinGecko(tokenSymbol, currency);
      sources.push("coingecko");

      if (fields.includes("price")) {
        data.price = cgData.current_price[currency] ?? null as unknown as number;
      }
      if (fields.includes("volume")) {
        data.volume = cgData.total_volume[currency] ?? null as unknown as number;
      }
      if (fields.includes("marketCap")) {
        data.marketCap = cgData.market_cap[currency] ?? null as unknown as number;
      }
      if (fields.includes("change24h")) {
        data.change24h = cgData.price_change_percentage_24h ?? null as unknown as number;
      }
    }

    // Fetch from DEX Screener
    if (needsDexScreener) {
      const dsData = await this.fetchDexScreener(tokenSymbol);
      sources.push("dex-screener");

      if (fields.includes("liquidity") && dsData.length > 0) {
        // Sum liquidity across all pairs
        data.liquidity = dsData.reduce((sum, pair) => sum + (pair.liquidity?.usd ?? 0), 0);
      }
    }

    // Validate all requested fields are present
    const missingFields = fields.filter((f) => data[f] === undefined || data[f] === null);
    if (missingFields.length > 0 && missingFields.length === fields.length) {
      throw new ApiError(
        `No data available for ${tokenSymbol} (missing: ${missingFields.join(", ")})`,
        404,
        false
      );
    }

    return {
      token: tokenSymbol,
      data,
      sources,
      timestamp: Date.now(),
    };
  }

  /**
   * Fetch market data from CoinGecko API with retry logic
   */
  private async fetchCoinGecko(
    tokenSymbol: string,
    currency: string
  ): Promise<CoinGeckoMarketData> {
    const tokenId = TOKEN_ID_MAP[tokenSymbol];
    if (!tokenId) {
      // Try search endpoint first
      const searchResult = await this.searchCoinGeckoToken(tokenSymbol);
      if (!searchResult) {
        throw new ApiError(
          `Token "${tokenSymbol}" not found on CoinGecko`,
          404,
          false
        );
      }
      return this.fetchCoinGeckoById(searchResult, currency);
    }

    return this.fetchCoinGeckoById(tokenId, currency);
  }

  /**
   * Search for a token on CoinGecko by symbol
   */
  private async searchCoinGeckoToken(symbol: string): Promise<string | null> {
    const url = `${this.config.coingeckoApiUrl}/search?query=${encodeURIComponent(symbol.toLowerCase())}`;

    const response = await this.fetchWithRetry(url, {
      headers: this.getCoinGeckoHeaders(),
    });

    const result = await response.json();
    const coin = result.coins?.find(
      (c: { symbol: string }) => c.symbol.toUpperCase() === symbol.toUpperCase()
    );

    return coin?.id ?? null;
  }

  /**
   * Fetch CoinGecko market data by token ID
   */
  private async fetchCoinGeckoById(
    tokenId: string,
    currency: string
  ): Promise<CoinGeckoMarketData> {
    const url = new URL(`${this.config.coingeckoApiUrl}/coins/${tokenId}`);
    url.searchParams.set("localization", "false");
    url.searchParams.set("tickers", "false");
    url.searchParams.set("market_data", "true");
    url.searchParams.set("community_data", "false");
    url.searchParams.set("developer_data", "false");
    url.searchParams.set("sparkline", "false");

    const response = await this.fetchWithRetry(url.toString(), {
      headers: this.getCoinGeckoHeaders(),
    });

    const result = await response.json();

    if (!result.market_data) {
      throw new ApiError(
        `No market data available for token ID: ${tokenId}`,
        404,
        false
      );
    }

    return result.market_data as CoinGeckoMarketData;
  }

  /**
   * Fetch liquidity data from DEX Screener API with retry logic
   */
  private async fetchDexScreener(tokenSymbol: string): Promise<DexScreenerPair[]> {
    // Try token profile search
    const url = `${this.config.dexscreenerApiUrl}/dex/search?q=${encodeURIComponent(tokenSymbol)}`;

    const response = await this.fetchWithRetry(url);
    const result = await response.json();

    const pairs: DexScreenerPair[] = result.pairs ?? [];

    // Filter to pairs matching our token
    const filtered = pairs.filter(
      (pair) =>
        pair.baseToken?.symbol?.toUpperCase() === tokenSymbol.toUpperCase()
    );

    return filtered.length > 0 ? filtered : pairs.slice(0, 10);
  }

  // ---------------------------------------------------------------------------
  // HTTP Utilities with Retry Logic
  // ---------------------------------------------------------------------------

  /**
   * Execute HTTP fetch with exponential backoff retry
   */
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

        // Handle rate limiting
        if (response.status === 429) {
          const retryAfter = response.headers.get("Retry-After");
          const retryMs = retryAfter
            ? parseInt(retryAfter, 10) * 1000
            : Math.min(2 ** attempt * 1000, 30000);

          console.warn(`[marketDataPull] Rate limited on ${url}, retrying after ${retryMs}ms`);

          if (attempt < maxRetries) {
            await this.delay(retryMs);
            continue;
          }
          throw new RateLimitError("Rate limited by API", retryMs);
        }

        if (!response.ok) {
          const body = await response.text().catch(() => "unknown");
          const retryable = response.status >= 500 || response.status === 408;
          throw new ApiError(
            `HTTP ${response.status}: ${body.slice(0, 200)}`,
            response.status,
            retryable
          );
        }

        return response;
      } catch (err) {
        lastError = err as Error;

        // Don't retry non-retryable errors
        if (err instanceof ApiError && !err.retryable) {
          throw err;
        }

        if (err instanceof RateLimitError && attempt >= maxRetries) {
          throw err;
        }

        if (attempt < maxRetries) {
          const backoff = Math.min(2 ** attempt * 1000 + Math.random() * 1000, 30000);
          console.warn(`[marketDataPull] Attempt ${attempt + 1} failed, retrying after ${backoff}ms: ${(err as Error).message}`);
          await this.delay(backoff);
        }
      }
    }

    throw lastError ?? new Error("Unknown fetch error");
  }

  /**
   * Get CoinGecko API headers (auth when key available)
   */
  private getCoinGeckoHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (this.config.coingeckoApiKey) {
      headers["x-cg-demo-api-key"] = this.config.coingeckoApiKey;
    }
    return headers;
  }

  // ---------------------------------------------------------------------------
  // Rate Limiting
  // ---------------------------------------------------------------------------

  /**
   * Check and consume rate limit token. Returns error if rate limited.
   */
  private checkRateLimit(key: string): MarketDataError | null {
    const now = Date.now();
    const state = this.rateLimiter.get(key) ?? { tokens: this.config.rateLimitPerMinute, lastRefill: now };

    // Refill tokens
    const elapsedMs = now - state.lastRefill;
    const tokensToAdd = (elapsedMs / 60000) * this.config.rateLimitPerMinute;
    state.tokens = Math.min(
      this.config.rateLimitPerMinute,
      state.tokens + tokensToAdd
    );
    state.lastRefill = now;

    if (state.tokens < 1) {
      const retryAfterMs = Math.ceil(60000 / this.config.rateLimitPerMinute);
      return this.createError(
        "RATE_LIMITED",
        `Rate limit exceeded. Max ${this.config.rateLimitPerMinute} requests/minute.`,
        true,
        retryAfterMs
      );
    }

    state.tokens -= 1;
    this.rateLimiter.set(key, state);
    return null;
  }

  // ---------------------------------------------------------------------------
  // Caching
  // ---------------------------------------------------------------------------

  /**
   * Build cache key from input
   */
  private buildCacheKey(input: MarketDataPullInput): string {
    return `${input.tokenSymbol}:${input.fields.sort().join(",")}:${input.currency}`;
  }

  /**
   * Check if valid cached entry exists
   */
  private checkCache(key: string): MarketDataOutput | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    return entry.data;
  }

  /**
   * Store result in cache
   */
  private setCache(key: string, data: MarketDataOutput): void {
    this.cache.set(key, {
      data,
      expiresAt: Date.now() + this.config.cacheTtlMs,
    });
  }

  /**
   * Clean expired cache entries
   */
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
      console.log(`[marketDataPull] Cleaned ${cleaned} expired cache entries`);
    }
  }

  // ---------------------------------------------------------------------------
  // Error Handling
  // ---------------------------------------------------------------------------

  /**
   * Convert thrown errors into structured MarketDataError
   */
  private handleError(err: unknown): MarketDataError {
    if (err instanceof RateLimitError) {
      return this.createError("RATE_LIMITED", err.message, true, err.retryAfterMs);
    }
    if (err instanceof ApiError) {
      const code = err.statusCode === 404 ? "INVALID_TOKEN" : "API_ERROR";
      return this.createError(code, err.message, err.retryable);
    }
    if (err instanceof Error) {
      return this.createError("UNKNOWN_ERROR", err.message, false);
    }
    return this.createError("UNKNOWN_ERROR", "An unknown error occurred", false);
  }

  /**
   * Create structured error response
   */
  private createError(
    code: MarketDataError["code"],
    message: string,
    retryable: boolean,
    retryAfterMs?: number
  ): MarketDataError {
    return {
      error: message,
      code,
      retryable,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    };
  }

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  /**
   * Promise-based delay
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// ============================================================================
// Standalone Service Instance
// ============================================================================

let serviceInstance: MarketDataPullService | null = null;

/**
 * Get singleton service instance
 */
export function getMarketDataPullService(): MarketDataPullService {
  if (!serviceInstance) {
    serviceInstance = new MarketDataPullService();
  }
  return serviceInstance;
}

// ============================================================================
// ACP Handler Export
// ============================================================================

/**
 * ACP-compliant handler for the marketDataPull service.
 * Can be registered directly with the SentinelOS ACP router.
 */
export async function marketDataPullHandler(rawInput: unknown): Promise<MarketDataOutput | MarketDataError> {
  const service = getMarketDataPullService();
  return service.pull(rawInput);
}

// ============================================================================
// Example Usage (for documentation/testing)
// ============================================================================

if (require.main === module) {
  (async () => {
    const service = new MarketDataPullService();

    // Example 1: Basic price + volume
    const ex1 = await service.pull({
      tokenSymbol: "ETH",
      fields: ["price", "volume", "marketCap"],
    });
    console.log("Example 1:", JSON.stringify(ex1, null, 2));

    // Example 2: With liquidity (multi-source)
    const ex2 = await service.pull({
      tokenSymbol: "AERO",
      fields: ["price", "liquidity", "volume"],
    });
    console.log("Example 2:", JSON.stringify(ex2, null, 2));

    // Example 3: Cached response
    const ex3a = await service.pull({
      tokenSymbol: "BTC",
      fields: ["price"],
    });
    console.log("Example 3 (first):", JSON.stringify(ex3a, null, 2));

    await new Promise((r) => setTimeout(r, 1000));
    const ex3b = await service.pull({
      tokenSymbol: "BTC",
      fields: ["price"],
    });
    console.log("Example 3 (cached):", JSON.stringify(ex3b, null, 2));

    service.dispose();
  })();
}
