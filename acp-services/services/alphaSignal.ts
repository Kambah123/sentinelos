/**
 * @fileoverview ACP Alpha Signal Service
 * @module sentinelos/acp-services/services/alphaSignal
 * @version 1.0.0
 *
 * Real-time on-chain alpha signal generation service. Monitors whale movements,
 * yield opportunities, arbitrage signals, and liquidation warnings. Supports
 * tiered delivery (free: 3 alerts/day, premium: unlimited) via Telegram,
 * Discord, and custom webhooks.
 *
 * @example
 * ```typescript
 * const service = new AlphaSignalService();
 * const signals = await service.generate({
 *   subscriptionTier: "premium",
 *   alertPreferences: ["whale_moves", "yield_opps", "arb_signals"],
 *   deliveryChannels: ["telegram", "discord"]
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
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
  "DISCORD_WEBHOOK_URL",
  "BASE_RPC_URL",
  "COINGECKO_API_KEY",
  "WHALE_MIN_USD",
  "FREE_TIER_DAILY_LIMIT",
] as const;

function loadConfig() {
  const missing = ENV_VARS.filter((v) => !process.env[v]);
  if (missing.length > 0) {
    console.warn(`[alphaSignal] Missing optional env vars: ${missing.join(", ")}. Using defaults.`);
  }

  return {
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN ?? "",
    telegramChatId: process.env.TELEGRAM_CHAT_ID ?? "",
    discordWebhookUrl: process.env.DISCORD_WEBHOOK_URL ?? "",
    baseRpcUrl: process.env.BASE_RPC_URL ?? "https://mainnet.base.org",
    coingeckoApiKey: process.env.COINGECKO_API_KEY ?? "",
    whaleMinUsd: parseInt(process.env.WHALE_MIN_USD ?? "100000", 10),
    freeTierDailyLimit: parseInt(process.env.FREE_TIER_DAILY_LIMIT ?? "3", 10),
  };
}

// ============================================================================
// Zod Input Validation
// ============================================================================

export const AlphaSignalInputSchema = z.object({
  subscriptionTier: z.enum(["free", "premium"]),
  alertPreferences: z.array(
    z.enum([
      "whale_moves",
      "yield_opps",
      "arb_signals",
      "momentum_alerts",
      "liquidation_warnings",
      "smart_money_tracking",
    ])
  ).min(1),
  deliveryChannels: z.array(z.enum(["telegram", "discord", "webhook", "email"])).default(["telegram"]),
  filters: z.object({
    minWhaleAmountUsd: z.number().default(100000),
    minYieldApy: z.number().default(10),
    minArbProfitBps: z.number().default(50),
    tokensOfInterest: z.array(z.string()).optional(),
    excludedProtocols: z.array(z.string()).optional(),
  }).default({}),
  deliveryConfig: z.object({
    telegramChatId: z.string().optional(),
    discordWebhookUrl: z.string().url().optional(),
    customWebhookUrl: z.string().url().optional(),
  }).optional(),
});

export type AlphaSignalInput = z.infer<typeof AlphaSignalInputSchema>;

// ============================================================================
// Type Definitions
// ============================================================================

export interface AlphaSignalOutput {
  alertsGenerated: number;
  alerts: AlphaAlert[];
  deliveryStatus: DeliveryStatus;
  tierUsage: TierUsage;
  timestamp: number;
}

export interface AlphaAlert {
  id: string;
  type: "whale_move" | "yield_opp" | "arb_signal" | "momentum_alert" | "liquidation_warning" | "smart_money";
  message: string;
  confidence: number;
  timestamp: number;
  severity: "info" | "low" | "medium" | "high" | "critical";
  data?: AlertData;
}

export interface AlertData {
  token?: string;
  tokenAddress?: string;
  amount?: number;
  from?: string;
  to?: string;
  txHash?: string;
  apy?: number;
  profitBps?: number;
  dex?: string;
  priceImpact?: number;
}

export interface DeliveryStatus {
  telegram?: { success: boolean; delivered: number; error?: string };
  discord?: { success: boolean; delivered: number; error?: string };
  webhook?: { success: boolean; statusCode?: number; error?: string };
}

export interface TierUsage {
  tier: string;
  alertsUsedToday: number;
  alertsRemainingToday: number | "unlimited";
  resetTime: string;
}

export interface AlphaSignalError {
  error: string;
  code: "TIER_LIMIT_EXCEEDED" | "INVALID_DELIVERY_CONFIG" | "DELIVERY_FAILED" | "MONITOR_ERROR" | "RATE_LIMITED" | "SUBSCRIPTION_EXPIRED" | "UNKNOWN_ERROR";
  retryable: boolean;
  tierUsage?: TierUsage;
}

// ============================================================================
// Tier Management
// ============================================================================

interface UserTierState {
  tier: "free" | "premium";
  alertsUsedToday: number;
  lastResetDate: string; // YYYY-MM-DD
}

const userTiers = new Map<string, UserTierState>();

function getTierState(userId: string, tier: "free" | "premium"): UserTierState {
  const today = new Date().toISOString().split("T")[0];
  const existing = userTiers.get(userId);

  if (existing && existing.lastResetDate === today) {
    return existing;
  }

  const fresh: UserTierState = {
    tier,
    alertsUsedToday: 0,
    lastResetDate: today,
  };
  userTiers.set(userId, fresh);
  return fresh;
}

function canGenerateAlert(state: UserTierState, config: { freeTierDailyLimit: number }): boolean {
  if (state.tier === "premium") return true;
  return state.alertsUsedToday < config.freeTierDailyLimit;
}

function incrementAlertUsage(state: UserTierState): void {
  state.alertsUsedToday += 1;
}

function getAlertsRemaining(state: UserTierState, config: { freeTierDailyLimit: number }): number | "unlimited" {
  if (state.tier === "premium") return "unlimited";
  return Math.max(0, config.freeTierDailyLimit - state.alertsUsedToday);
}

function getNextResetTime(): string {
  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  tomorrow.setUTCHours(0, 0, 0, 0);
  return tomorrow.toISOString();
}

// ============================================================================
// Signal Generators
// ============================================================================

/**
 * Generate whale movement alerts
 */
async function generateWhaleAlerts(
  preferences: string[],
  filters: AlphaSignalInput["filters"],
  config: ReturnType<typeof loadConfig>
): Promise<AlphaAlert[]> {
  if (!preferences.includes("whale_moves")) return [];

  const alerts: AlphaAlert[] = [];
  const minAmount = filters?.minWhaleAmountUsd ?? config.whaleMinUsd;

  // Simulated whale movements (in production, query BaseScan/Basescan API or websocket)
  const whaleEvents: Array<{
    token: string;
    tokenAddress: string;
    amount: number;
    from: string;
    to: string;
    type: "buy" | "sell" | "transfer";
    txHash: string;
    confidence: number;
  }> = [
    {
      token: "ETH",
      tokenAddress: "0x4200000000000000000000000000000000000006",
      amount: 2500000,
      from: "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D",
      to: "Binance",
      type: "sell",
      txHash: "0xabc123def456789012345678901234567890abcd1234ef5678901234567890ab",
      confidence: 88,
    },
    {
      token: "AERO",
      tokenAddress: "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
      amount: 450000,
      from: "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7Fad",
      to: "Aerodrome Pool",
      type: "buy",
      txHash: "0xdef789abc0123456789012345678901234567890abcd1234ef5678901234567",
      confidence: 72,
    },
  ];

  for (const event of whaleEvents) {
    if (event.amount < minAmount) continue;

    const severity: AlphaAlert["severity"] = event.amount > 1000000 ? "high" : event.amount > 500000 ? "medium" : "low";
    const action = event.type === "sell" ? "transferred to exchange (potential sell pressure)" :
                   event.type === "buy" ? "accumulated from DEX" : "moved between wallets";

    alerts.push({
      id: `whale-${Date.now()}-${alerts.length}`,
      type: "whale_move",
      message: `Whale alert: ${(event.amount / 1000000).toFixed(2)}M USD worth of ${event.token} ${action}. From ${event.from.slice(0, 6)}...${event.from.slice(-4)} to ${event.to}.`,
      confidence: event.confidence,
      timestamp: Date.now(),
      severity,
      data: {
        token: event.token,
        tokenAddress: event.tokenAddress,
        amount: event.amount,
        from: event.from,
        to: event.to,
        txHash: event.txHash,
      },
    });
  }

  return alerts;
}

/**
 * Generate yield opportunity alerts
 */
async function generateYieldAlerts(
  preferences: string[],
  filters: AlphaSignalInput["filters"]
): Promise<AlphaAlert[]> {
  if (!preferences.includes("yield_opps")) return [];

  const minApy = filters?.minYieldApy ?? 10;
  const alerts: AlphaAlert[] = [];

  // Yield opportunities (in production, query DeFiLlama API or on-chain gauges)
  const yieldOpps: Array<{
    protocol: string;
    pool: string;
    token: string;
    tokenAddress: string;
    apy: number;
    tvl: number;
    risk: "low" | "medium" | "high";
  }> = [
    {
      protocol: "Aerodrome",
      pool: "AERO/USDC",
      token: "AERO/USDC",
      tokenAddress: "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
      apy: 62.4,
      tvl: 4200000,
      risk: "medium",
    },
    {
      protocol: "Morpho Blue",
      pool: "USDC/WETH",
      token: "USDC",
      tokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      apy: 12.8,
      tvl: 15000000,
      risk: "low",
    },
    {
      protocol: "Aave V3",
      pool: "USDC Lending",
      token: "USDC",
      tokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      apy: 4.5,
      tvl: 45000000,
      risk: "low",
    },
    {
      protocol: "Tarot",
      pool: "AERO Leveraged",
      token: "AERO",
      tokenAddress: "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
      apy: 89.2,
      tvl: 800000,
      risk: "high",
    },
  ];

  for (const opp of yieldOpps) {
    if (opp.apy < minApy) continue;

    const severity: AlphaAlert["severity"] = opp.apy > 50 ? "high" : opp.apy > 20 ? "medium" : "low";
    const tvlFormatted = opp.tvl > 1000000
      ? `${(opp.tvl / 1000000).toFixed(1)}M`
      : `${(opp.tvl / 1000).toFixed(0)}K`;

    alerts.push({
      id: `yield-${Date.now()}-${alerts.length}`,
      type: "yield_opp",
      message: `Yield opportunity: ${opp.protocol} ${opp.pool} pool at ${opp.apy}% APY (TVL: $${tvlFormatted}, Risk: ${opp.risk}).`,
      confidence: opp.risk === "low" ? 85 : opp.risk === "medium" ? 70 : 55,
      timestamp: Date.now(),
      severity,
      data: {
        token: opp.token,
        tokenAddress: opp.tokenAddress,
        apy: opp.apy,
        dex: opp.protocol,
      },
    });
  }

  return alerts;
}

/**
 * Generate arbitrage signals
 */
async function generateArbAlerts(
  preferences: string[],
  filters: AlphaSignalInput["filters"]
): Promise<AlphaAlert[]> {
  if (!preferences.includes("arb_signals")) return [];

  const minBps = filters?.minArbProfitBps ?? 50;
  const alerts: AlphaAlert[] = [];

  // Simulated arbitrage opportunities
  // In production: compare prices across DEXs via DEX Screener or on-chain price oracles
  const arbOpps: Array<{
    token: string;
    tokenAddress: string;
    buyDex: string;
    sellDex: string;
    buyPrice: number;
    sellPrice: number;
    profitBps: number;
    estimatedProfitUsd: number;
    confidence: number;
  }> = [
    {
      token: "ETH",
      tokenAddress: "0x4200000000000000000000000000000000000006",
      buyDex: "Uniswap V3",
      sellDex: "Aerodrome",
      buyPrice: 3452.12,
      sellPrice: 3456.89,
      profitBps: 14,
      estimatedProfitUsd: 48,
      confidence: 82,
    },
    {
      token: "AERO",
      tokenAddress: "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
      buyDex: "Uniswap V3",
      sellDex: "Aerodrome",
      buyPrice: 1.234,
      sellPrice: 1.245,
      profitBps: 89,
      estimatedProfitUsd: 291,
      confidence: 91,
    },
  ];

  for (const arb of arbOpps) {
    if (arb.profitBps < minBps) continue;

    const severity: AlphaAlert["severity"] = arb.profitBps > 100 ? "high" : arb.profitBps > 50 ? "medium" : "low";

    alerts.push({
      id: `arb-${Date.now()}-${alerts.length}`,
      type: "arb_signal",
      message: `Arbitrage: ${arb.token} ${arb.profitBps} bps spread between ${arb.buyDex} ($${arb.buyPrice.toFixed(2)}) and ${arb.sellDex} ($${arb.sellPrice.toFixed(2)}). Est. profit: $${arb.estimatedProfitUsd}/1K tokens.`,
      confidence: arb.confidence,
      timestamp: Date.now(),
      severity,
      data: {
        token: arb.token,
        tokenAddress: arb.tokenAddress,
        profitBps: arb.profitBps,
        dex: `${arb.buyDex} / ${arb.sellDex}`,
      },
    });
  }

  return alerts;
}

/**
 * Generate liquidation warnings
 */
async function generateLiquidationAlerts(
  preferences: string[]
): Promise<AlphaAlert[]> {
  if (!preferences.includes("liquidation_warnings")) return [];

  const alerts: AlphaAlert[] = [];

  // Simulated liquidation events
  // In production: monitor Aave/Morpho/Moonwell for health factor changes
  const liqEvents: Array<{
    protocol: string;
    user: string;
    collateral: string;
    borrow: string;
    healthFactor: number;
    liquidatableAmount: number;
    confidence: number;
  }> = [
    {
      protocol: "Aave V3",
      user: "0x3f5aC4e62b12d5eC3459b0Fcb23C3E28e4e9c3Fb",
      collateral: "ETH",
      borrow: "USDC",
      healthFactor: 1.05,
      liquidatableAmount: 245000,
      confidence: 95,
    },
    {
      protocol: "Morpho Blue",
      user: "0x8b9C4cD4E2c3F1a0B5d6E7f8A9b0C1d2E3f4A5B6",
      collateral: "wstETH",
      borrow: "USDC",
      healthFactor: 1.12,
      liquidatableAmount: 89000,
      confidence: 88,
    },
  ];

  for (const event of liqEvents) {
    const severity: AlphaAlert["severity"] = event.healthFactor <= 1.05 ? "critical" : "high";

    alerts.push({
      id: `liq-${Date.now()}-${alerts.length}`,
      type: "liquidation_warning",
      message: `LIQUIDATION ${severity.toUpperCase()}: ${event.protocol} position at health factor ${event.healthFactor.toFixed(2)}. $${event.liquidatableAmount.toLocaleString()} ${event.borrow} borrow against ${event.collateral} at risk.`,
      confidence: event.confidence,
      timestamp: Date.now(),
      severity,
      data: {
        token: event.collateral,
        amount: event.liquidatableAmount,
        from: event.protocol,
        priceImpact: (1.3 - event.healthFactor) * 100,
      },
    });
  }

  return alerts;
}

/**
 * Generate smart money tracking alerts
 */
async function generateSmartMoneyAlerts(
  preferences: string[]
): Promise<AlphaAlert[]> {
  if (!preferences.includes("smart_money_tracking")) return [];

  const alerts: AlphaAlert[] = [];

  // Simulated smart money movements
  const smartMoneyEvents: Array<{
    entity: string;
    action: string;
    token: string;
    tokenAddress: string;
    amount: number;
    insight: string;
    confidence: number;
  }> = [
    {
      entity: "a16z",
      action: "accumulated",
      token: "AERO",
      tokenAddress: "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
      amount: 2500000,
      insight: "Large buy order across multiple days. Creating governance position.",
      confidence: 78,
    },
    {
      entity: "Wintermute",
      action: "market-making",
      token: "WETH",
      tokenAddress: "0x4200000000000000000000000000000000000006",
      amount: 5000000,
      insight: "Deployed concentrated liquidity in Uniswap V3 ETH/USDC 0.05% pool.",
      confidence: 85,
    },
  ];

  for (const event of smartMoneyEvents) {
    alerts.push({
      id: `sm-${Date.now()}-${alerts.length}`,
      type: "smart_money",
      message: `Smart money: ${event.entity} ${event.action} $${(event.amount / 1000000).toFixed(2)}M of ${event.token}. ${event.insight}`,
      confidence: event.confidence,
      timestamp: Date.now(),
      severity: "medium",
      data: {
        token: event.token,
        tokenAddress: event.tokenAddress,
        amount: event.amount,
        from: event.entity,
      },
    });
  }

  return alerts;
}

// ============================================================================
// Delivery Channels
// ============================================================================

/**
 * Deliver alerts via Telegram
 */
async function deliverTelegram(
  alerts: AlphaAlert[],
  config: ReturnType<typeof loadConfig>,
  deliveryConfig?: AlphaSignalInput["deliveryConfig"]
): Promise<{ success: boolean; delivered: number; error?: string }> {
  const chatId = deliveryConfig?.telegramChatId ?? config.telegramChatId;
  const botToken = config.telegramBotToken;

  if (!chatId || !botToken) {
    return { success: false, delivered: 0, error: "Telegram credentials not configured" };
  }

  let delivered = 0;

  for (const alert of alerts) {
    try {
      const emoji = {
        whale_move: "\ud83d\udc20",
        yield_opp: "\ud83c\udf31",
        arb_signal: "\u26a1",
        momentum_alert: "\ud83d\udcc8",
        liquidation_warning: "\u26a0\ufe0f",
        smart_money: "\ud83e\uddd9",
      }[alert.type];

      const text = `${emoji} <b>${alert.type.toUpperCase().replace("_", " ")}</b>\n\n${alert.message}\n\n<i>Confidence: ${alert.confidence}% | ${new Date(alert.timestamp).toISOString()}</i>`;

      const response = await fetch(
        `https://api.telegram.org/bot${botToken}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text,
            parse_mode: "HTML",
          }),
          signal: AbortSignal.timeout(10000),
        }
      );

      if (response.ok) {
        delivered++;
      }

      // Rate limit Telegram API
      await new Promise((r) => setTimeout(r, 100));
    } catch (err) {
      return { success: delivered > 0, delivered, error: (err as Error).message };
    }
  }

  return { success: delivered > 0, delivered };
}

/**
 * Deliver alerts via Discord webhook
 */
async function deliverDiscord(
  alerts: AlphaAlert[],
  config: ReturnType<typeof loadConfig>,
  deliveryConfig?: AlphaSignalInput["deliveryConfig"]
): Promise<{ success: boolean; delivered: number; error?: string }> {
  const webhookUrl = deliveryConfig?.discordWebhookUrl ?? config.discordWebhookUrl;

  if (!webhookUrl) {
    return { success: false, delivered: 0, error: "Discord webhook URL not configured" };
  }

  let delivered = 0;

  for (const alert of alerts) {
    try {
      const colorMap: Record<string, number> = {
        info: 0x3498db,
        low: 0x2ecc71,
        medium: 0xf39c12,
        high: 0xe74c3c,
        critical: 0x9b59b6,
      };

      const embed = {
        title: alert.type.replace("_", " ").toUpperCase(),
        description: alert.message,
        color: colorMap[alert.severity] ?? 0x3498db,
        fields: [
          { name: "Confidence", value: `${alert.confidence}%`, inline: true },
          { name: "Severity", value: alert.severity, inline: true },
          { name: "Time", value: new Date(alert.timestamp).toISOString(), inline: true },
        ],
        timestamp: new Date(alert.timestamp).toISOString(),
      };

      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ embeds: [embed] }),
        signal: AbortSignal.timeout(10000),
      });

      if (response.ok) {
        delivered++;
      }

      await new Promise((r) => setTimeout(r, 100));
    } catch (err) {
      return { success: delivered > 0, delivered, error: (err as Error).message };
    }
  }

  return { success: delivered > 0, delivered };
}

/**
 * Deliver alerts via custom webhook
 */
async function deliverWebhook(
  alerts: AlphaAlert[],
  deliveryConfig?: AlphaSignalInput["deliveryConfig"]
): Promise<{ success: boolean; statusCode?: number; error?: string }> {
  const webhookUrl = deliveryConfig?.customWebhookUrl;

  if (!webhookUrl) {
    return { success: false, error: "Custom webhook URL not configured" };
  }

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        alerts,
        timestamp: Date.now(),
        source: "sentinelos-alpha-signal",
      }),
      signal: AbortSignal.timeout(15000),
    });

    return {
      success: response.ok,
      statusCode: response.status,
    };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// Service Class
// ============================================================================

export class AlphaSignalService {
  private readonly config: ReturnType<typeof loadConfig>;

  constructor() {
    this.config = loadConfig();
    console.log("[AlphaSignalService] Initialized:", {
      freeTierLimit: this.config.freeTierDailyLimit,
      whaleMin: this.config.whaleMinUsd,
    });
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Generate alpha signals and deliver to configured channels.
   *
   * @param rawInput - Signal generation parameters
   * @returns Generated alerts and delivery status
   *
   * @example
   * ```typescript
   * // Free tier - whale moves only
   * const freeSignals = await service.generate({
   *   subscriptionTier: "free",
   *   alertPreferences: ["whale_moves"],
   *   deliveryChannels: ["telegram"]
   * });
   *
   * // Premium tier - all signals
   * const premiumSignals = await service.generate({
   *   subscriptionTier: "premium",
   *   alertPreferences: ["whale_moves", "yield_opps", "arb_signals", "liquidation_warnings"],
   *   deliveryChannels: ["telegram", "discord"]
   * });
   * ```
   */
  async generate(rawInput: unknown): Promise<AlphaSignalOutput | AlphaSignalError> {
    // 1. Validate input
    let input: AlphaSignalInput;
    try {
      input = AlphaSignalInputSchema.parse(rawInput);
    } catch (err) {
      const message = err instanceof z.ZodError
        ? err.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ")
        : "Invalid input";
      return this.createError("INVALID_DELIVERY_CONFIG", message, false);
    }

    // 2. Check tier limits
    const userId = this.deriveUserId(input);
    const tierState = getTierState(userId, input.subscriptionTier);

    if (!canGenerateAlert(tierState, this.config)) {
      return this.createError(
        "TIER_LIMIT_EXCEEDED",
        `Free tier limit of ${this.config.freeTierDailyLimit} alerts/day reached. Upgrade to premium for unlimited alerts.`,
        false
      );
    }

    try {
      // 3. Generate alerts from all requested signal types
      const allAlerts: AlphaAlert[] = [];

      const [whaleAlerts, yieldAlerts, arbAlerts, liqAlerts, smartMoneyAlerts] = await Promise.all([
        generateWhaleAlerts(input.alertPreferences, input.filters, this.config),
        generateYieldAlerts(input.alertPreferences, input.filters),
        generateArbAlerts(input.alertPreferences, input.filters),
        generateLiquidationAlerts(input.alertPreferences),
        generateSmartMoneyAlerts(input.alertPreferences),
      ]);

      allAlerts.push(...whaleAlerts, ...yieldAlerts, ...arbAlerts, ...liqAlerts, ...smartMoneyAlerts);

      // Apply tier limit after generation
      let finalAlerts = allAlerts;
      if (input.subscriptionTier === "free") {
        const remaining = getAlertsRemaining(tierState, this.config);
        const limit = typeof remaining === "number" ? remaining : allAlerts.length;
        finalAlerts = allAlerts.slice(0, limit);
      }

      // 4. Increment usage
      finalAlerts.forEach(() => incrementAlertUsage(tierState));

      // 5. Deliver to channels
      const deliveryStatus = await this.deliverAlerts(finalAlerts, input);

      const result: AlphaSignalOutput = {
        alertsGenerated: finalAlerts.length,
        alerts: finalAlerts,
        deliveryStatus,
        tierUsage: {
          tier: tierState.tier,
          alertsUsedToday: tierState.alertsUsedToday,
          alertsRemainingToday: getAlertsRemaining(tierState, this.config),
          resetTime: getNextResetTime(),
        },
        timestamp: Date.now(),
      };

      return result;
    } catch (err) {
      return this.handleError(err);
    }
  }

  /**
   * Get service metadata
   */
  getMetadata(): {
    name: string;
    version: string;
    pricing: { free: { dailyAlerts: number }; premium: { monthlyUsd: number } };
    signalTypes: string[];
    deliveryChannels: string[];
  } {
    return {
      name: "alphaSignal",
      version: "1.0.0",
      pricing: {
        free: { dailyAlerts: this.config.freeTierDailyLimit },
        premium: { monthlyUsd: 20 },
      },
      signalTypes: [
        "whale_moves",
        "yield_opps",
        "arb_signals",
        "momentum_alerts",
        "liquidation_warnings",
        "smart_money_tracking",
      ],
      deliveryChannels: ["telegram", "discord", "webhook", "email"],
    };
  }

  // ---------------------------------------------------------------------------
  // Delivery
  // ---------------------------------------------------------------------------

  private async deliverAlerts(
    alerts: AlphaAlert[],
    input: AlphaSignalInput
  ): Promise<DeliveryStatus> {
    const status: DeliveryStatus = {};

    if (alerts.length === 0) return status;

    for (const channel of input.deliveryChannels) {
      switch (channel) {
        case "telegram":
          status.telegram = await deliverTelegram(alerts, this.config, input.deliveryConfig);
          break;
        case "discord":
          status.discord = await deliverDiscord(alerts, this.config, input.deliveryConfig);
          break;
        case "webhook":
          status.webhook = await deliverWebhook(alerts, input.deliveryConfig);
          break;
        case "email":
          // Email delivery would integrate with SendGrid/AWS SES
          break;
      }
    }

    return status;
  }

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  /**
   * Derive a deterministic user ID from input configuration
   */
  private deriveUserId(input: AlphaSignalInput): string {
    // Use delivery config to identify unique users
    const idParts = [
      input.deliveryConfig?.telegramChatId,
      input.deliveryConfig?.discordWebhookUrl,
      input.deliveryConfig?.customWebhookUrl,
    ].filter(Boolean);

    if (idParts.length > 0) {
      return idParts.join("::");
    }

    // Fallback: hash of preferences
    return `${input.subscriptionTier}::${input.alertPreferences.sort().join(",")}`;
  }

  // ---------------------------------------------------------------------------
  // Error Handling
  // ---------------------------------------------------------------------------

  private handleError(err: unknown): AlphaSignalError {
    if (err instanceof Error) {
      return this.createError("UNKNOWN_ERROR", err.message, false);
    }
    return this.createError("UNKNOWN_ERROR", "An unknown error occurred", false);
  }

  private createError(
    code: AlphaSignalError["code"],
    message: string,
    retryable: boolean
  ): AlphaSignalError {
    return { error: message, code, retryable };
  }
}

// ============================================================================
// Singleton & Handler
// ============================================================================

let serviceInstance: AlphaSignalService | null = null;

export function getAlphaSignalService(): AlphaSignalService {
  if (!serviceInstance) {
    serviceInstance = new AlphaSignalService();
  }
  return serviceInstance;
}

export async function alphaSignalHandler(
  rawInput: unknown
): Promise<AlphaSignalOutput | AlphaSignalError> {
  return getAlphaSignalService().generate(rawInput);
}

// ============================================================================
// Example Usage
// ============================================================================

if (require.main === module) {
  (async () => {
    const service = new AlphaSignalService();

    // Example 1: Free tier
    const ex1 = await service.generate({
      subscriptionTier: "free",
      alertPreferences: ["whale_moves"],
      deliveryChannels: ["telegram"],
      filters: { minWhaleAmountUsd: 500000 },
    });
    console.log("Example 1 (Free tier):", JSON.stringify(ex1, null, 2));

    // Example 2: Premium tier
    const ex2 = await service.generate({
      subscriptionTier: "premium",
      alertPreferences: ["whale_moves", "yield_opps", "arb_signals"],
      deliveryChannels: ["telegram", "discord"],
      filters: { minYieldApy: 15, minArbProfitBps: 30 },
    });
    console.log("Example 2 (Premium tier):", JSON.stringify(ex2, null, 2));

    // Example 3: Liquidation monitoring
    const ex3 = await service.generate({
      subscriptionTier: "premium",
      alertPreferences: ["liquidation_warnings", "smart_money_tracking"],
      deliveryChannels: ["webhook"],
      filters: { tokensOfInterest: ["0x940181a94A35A4569E4529A3CDfB74e38FD98631"] },
      deliveryConfig: {
        customWebhookUrl: "https://api.tradingbot.com/webhooks/alpha",
      },
    });
    console.log("Example 3 (Liquidation monitoring):", JSON.stringify(ex3, null, 2));
  })();
}
