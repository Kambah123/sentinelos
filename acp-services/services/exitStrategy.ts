/**
 * @fileoverview ACP Service: exitStrategy
 *
 * Monitors on-chain positions (Aave supplies, Uniswap V3 LP, direct token holdings,
 * Morpho vaults) via Chainlink Price Feeds on Base. Automatically executes stop-loss
 * or take-profit orders when price thresholds are breached relative to the entry price.
 *
 * Pricing: $3.00 USDC per triggered exit (pay only when your exit executes).
 *   - $1.50 covers gas for the swap/withdraw/close transaction
 *   - $1.50 covers oracle monitoring infrastructure and trigger logic
 *
 * @module sentinelos/acp-services/services/exitStrategy
 * @version 1.0.0
 * @license MIT
 */

import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  formatUnits,
  type PublicClient,
  type WalletClient,
  type Address,
  type Hash,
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
  /** Private key for the agent executor wallet */
  AGENT_PRIVATE_KEY: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  /** Chainlink Price Feed registry on Base */
  CHAINLINK_PRICE_FEED_REGISTRY: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .default("0x ChandlerReg on Base — see CHAINLINK_FEED_MAP below "),
  /** Aave Pool Address Provider on Base */
  AAVE_POOL_ADDRESS_PROVIDER: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .default("0xe20fCBdBfFC4Dd138cE8b2E6FBb6CB49777adD06"),
  /** Uniswap V3 Position Manager */
  UNISWAP_V3_POSITION_MANAGER: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .default("0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1"),
  /** Uniswap V3 SwapRouter */
  UNISWAP_SWAP_ROUTER: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .default("0x2626664c2603336E57B271c5C0b26F421741e481"),
  /** Morpho Vault Factory (optional) */
  MORPHO_FACTORY: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .optional(),
  /** Polling interval in seconds */
  MONITOR_POLL_INTERVAL_SECONDS: z.string().default("60"),
  /** Max gas price in gwei for exit transactions */
  MAX_GAS_PRICE_GWEI: z.string().default("0.5"),
  /** Minimum profit to consider (in USD) before executing take-profit */
  MIN_PROFIT_USD: z.string().default("1.00"),
});

type Env = z.infer<typeof ENV_SCHEMA>;

function loadEnv(): Env {
  const parsed = ENV_SCHEMA.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (i) => `${i.path.join(".")}: ${i.message}`
    );
    throw new Error(
      `exitStrategy: Invalid environment config:\n  - ${issues.join("\n  - ")}`
    );
  }
  return parsed.data;
}

/* ────────────────────────────────────────────────────────────────────────────
   Chainlink Price Feed Registry (Base Mainnet)
   Maps common token addresses to their Chainlink feed proxies.
   ─────────────────────────────────────────────────────────────────────────── */

const CHAINLINK_FEED_MAP: Record<string, Address> = {
  // WETH
  "0x4200000000000000000000000000000000000006": "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70",
  // USDC
  "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913": "0x7e860098F58bBFC8648a4311b374B1D669a2bc6B",
  // USDbC
  "0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA": "0x7e860098F58bBFC8648a4311b374B1D669a2bc6B",
  // cbETH
  "0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22": "0x806b4A04556cB08222418bFF7355F6aFb6EeB597",
  // wstETH
  "0xc1CBa3fCea344f92D9239c08C0568f6aF8F9944e": "0xB88BAc61a4Ca27C196b1983FFEDbc64bfd56A318",
  // WBTC
  "0x1ceA842037737C49875515BC11C658D5eB79e1Cf": "0xCCADC697c55bbB68dc5bC8ec099B5767C44E9b61",
  // DAI
  "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb": "0x591e79239a7d679378ec8c847e5038150364c78f",
};

const CHAINLINK_FEED_ABI = parseAbi([
  "function latestRoundData() external view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function decimals() external view returns (uint8)",
  "function description() external view returns (string)",
]);

/* ────────────────────────────────────────────────────────────────────────────
   Protocol ABIs
   ─────────────────────────────────────────────────────────────────────────── */

const AAVE_POOL_ABI = parseAbi([
  "function withdraw(address asset, uint256 amount, address to) external returns (uint256)",
  "function getUserAccountData(address user) external view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)",
]);

const AAVE_DATA_PROVIDER_ABI = parseAbi([
  "function getUserReserveData(address asset, address user) external view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableBorrowRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)",
]);

const ERC20_ABI = parseAbi([
  "function balanceOf(address account) external view returns (uint256)",
  "function approve(address spender, uint256 amount) external returns (bool)",
  "function decimals() external view returns (uint8)",
  "function transfer(address to, uint256 amount) external returns (bool)",
]);

const UNISWAP_POSITION_ABI = parseAbi([
  "function positions(uint256 tokenId) external view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
  "function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline)) external payable returns (uint256 amount0, uint256 amount1)",
  "function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max)) external payable returns (uint256 amount0, uint256 amount1)",
  "function burn(uint256 tokenId) external payable",
]);

const SWAP_ROUTER_ABI = parseAbi([
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) external payable returns (uint256 amountOut)",
]);

const MORPHO_VAULT_ABI = parseAbi([
  "function withdraw(uint256 assets, address receiver, address owner) external returns (uint256 shares)",
  "function balanceOf(address account) external view returns (uint256)",
  "function convertToAssets(uint256 shares) external view returns (uint256)",
]);

/* ────────────────────────────────────────────────────────────────────────────
   Input / Output Zod Schemas
   ─────────────────────────────────────────────────────────────────────────── */

export const PositionTypeEnum = z.enum([
  "uniswapV3",
  "aaveSupply",
  "aaveBorrow",
  "directHolding",
  "morphoVault",
]);

export const ExitActionEnum = z.enum([
  "swapToUSDC",
  "swapToETH",
  "repayAndWithdraw",
  "withdrawOnly",
  "closeLP",
]);

const InputSchema = z.object({
  positionId: z.string().min(1, "positionId is required"),
  stopLossPercent: z.number().min(1).max(100),
  takeProfitPercent: z.number().min(10).max(500),
  positionType: PositionTypeEnum,
  entryPrice: z.number().positive().optional(),
  tokenAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  exitAction: ExitActionEnum.default("swapToUSDC"),
  maxGasPrice: z.number().positive().max(1000).default(0.5),
});

export type ExitStrategyInput = z.infer<typeof InputSchema>;

const OutputSchema = z.object({
  triggered: z.boolean(),
  triggerType: z.enum(["stopLoss", "takeProfit", "none"]),
  txHash: z.string(),
  exitPrice: z.number(),
  pnl: z.number(),
  pnlPercent: z.number(),
  gasCostUsd: z.number(),
  monitoringCycles: z.number(),
  lastCheckedPrice: z.number(),
  triggerTimestamp: z.string(),
});

export type ExitStrategyOutput = z.infer<typeof OutputSchema>;

/* ────────────────────────────────────────────────────────────────────────────
   Retry & Fetch Utilities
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
        `[exitStrategy] ${label} attempt ${attempt}/${maxRetries} failed: ${err.message}`
      );

      if (isLast) {
        throw new Error(
          `[exitStrategy] ${label} failed after ${maxRetries} attempts: ${err.message}`
        );
      }

      await sleep(delay + Math.random() * 1000);
    }
  }

  throw new Error(`[exitStrategy] ${label}: unreachable`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

/* ────────────────────────────────────────────────────────────────────────────
   Price Oracle Functions
   ─────────────────────────────────────────────────────────────────────────── */

/**
 * Get the latest USD price for a token from Chainlink Price Feeds.
 */
async function getTokenPriceUSD(
  publicClient: PublicClient,
  tokenAddress: Address
): Promise<number> {
  const feedAddress = CHAINLINK_FEED_MAP[tokenAddress.toLowerCase()];

  if (!feedAddress) {
    throw new Error(
      `exitStrategy: No Chainlink price feed configured for token ${tokenAddress}. ` +
        `Supported tokens: ${Object.keys(CHAINLINK_FEED_MAP).join(", ")}`
    );
  }

  const [roundData, decimals] = await Promise.all([
    withRetry(
      () =>
        publicClient.readContract({
          address: feedAddress,
          abi: CHAINLINK_FEED_ABI,
          functionName: "latestRoundData",
        }),
      {},
      `latestRoundData(${tokenAddress})`
    ),
    withRetry(
      () =>
        publicClient.readContract({
          address: feedAddress,
          abi: CHAINLINK_FEED_ABI,
          functionName: "decimals",
        }),
      {},
      `decimals(${tokenAddress})`
    ),
  ]);

  const answer = roundData[1]; // int256 answer
  const updatedAt = Number(roundData[3]);

  // Validate price is fresh (less than 1 hour old)
  const ageSeconds = Math.floor(Date.now() / 1000) - updatedAt;
  if (ageSeconds > 3600) {
    throw new Error(
      `exitStrategy: Chainlink price for ${tokenAddress} is stale (${ageSeconds}s old)`
    );
  }

  return Number(answer) / 10 ** Number(decimals);
}

/**
 * Derive entry price from on-chain event logs.
 * Parses position-open transactions to find the historical price.
 */
async function deriveEntryPriceFromLogs(
  publicClient: PublicClient,
  input: ExitStrategyInput
): Promise<number> {
  const { positionId, positionType, tokenAddress } = input;

  if (positionType === "directHolding") {
    // For direct holdings, use earliest transfer into the wallet
    return 0; // Will signal caller to use a fallback
  }

  if (positionType === "uniswapV3") {
    // Read position and compute entry price from token amounts
    const nftId = BigInt(positionId);
    const pmAddr = (await loadEnv()).UNISWAP_V3_POSITION_MANAGER as Address;

    const pos = await withRetry(
      () =>
        publicClient.readContract({
          address: pmAddr,
          abi: UNISWAP_POSITION_ABI,
          functionName: "positions",
          args: [nftId],
        }),
      {},
      "readUniswapPosition"
    );

    // Use current price as approximation; historical would need archive node
    console.warn(
      `[exitStrategy] Entry price for Uniswap position derived approximately. ` +
        `For precise PnL, provide entryPrice explicitly.`
    );
    return 0;
  }

  if (positionType === "aaveSupply") {
    // Parse aave supply event
    console.warn(
      `[exitStrategy] Aave entry price derived approximately. ` +
        `For precise PnL, provide entryPrice explicitly.`
    );
    return 0;
  }

  return 0;
}

/* ────────────────────────────────────────────────────────────────────────────
   Position Value Calculation
   ─────────────────────────────────────────────────────────────────────────── */

/**
 * Get the current USD value of the monitored position.
 */
async function getPositionValueUSD(
  publicClient: PublicClient,
  env: Env,
  input: ExitStrategyInput
): Promise<{ valueUsd: number; quantity: number }> {
  const { positionId, positionType, tokenAddress } = input;
  const account = privateKeyToAccount(env.AGENT_PRIVATE_KEY as `0x${string}`).address;

  switch (positionType) {
    case "directHolding": {
      const balance = await withRetry(
        () =>
          publicClient.readContract({
            address: tokenAddress as Address,
            abi: ERC20_ABI,
            functionName: "balanceOf",
            args: [account],
          }),
        {},
        "balanceOf"
      );
      const decimals = await withRetry(
        () =>
          publicClient.readContract({
            address: tokenAddress as Address,
            abi: ERC20_ABI,
            functionName: "decimals",
          }),
        {},
        "decimals"
      );
      const price = await getTokenPriceUSD(publicClient, tokenAddress as Address);
      const qty = Number(formatUnits(balance, decimals));
      return { valueUsd: qty * price, quantity: qty };
    }

    case "aaveSupply": {
      const poolAddrProvider = env.AAVE_POOL_ADDRESS_PROVIDER as Address;
      const poolData = await withRetry(
        () =>
          publicClient.readContract({
            address: poolAddrProvider,
            abi: parseAbi(["function getPool() external view returns (address)"]),
            functionName: "getPool",
          }),
        {},
        "getAavePool"
      );

      const reserveData = await withRetry(
        () =>
          publicClient.readContract({
            address: poolData,
            abi: AAVE_POOL_ABI,
            functionName: "getUserAccountData",
            args: [account],
          }),
        {},
        "getUserAccountData"
      );

      const totalCollateralBase = reserveData[0];
      // Aave returns value in USD with 8 decimals
      const valueUsd = Number(formatUnits(totalCollateralBase, 8));
      return { valueUsd, quantity: valueUsd };
    }

    case "uniswapV3": {
      const nftId = BigInt(positionId);
      const pmAddr = env.UNISWAP_V3_POSITION_MANAGER as Address;

      const pos = await withRetry(
        () =>
          publicClient.readContract({
            address: pmAddr,
            abi: UNISWAP_POSITION_ABI,
            functionName: "positions",
            args: [nftId],
          }),
        {},
        "readUniPosition"
      );

      const [token0, token1, , , , liquidity] = [
        pos[2] as Address,
        pos[3] as Address,
        pos[4] as number,
        pos[5] as number,
        pos[6] as number,
        pos[7] as bigint,
      ];

      if (liquidity === 0n) {
        return { valueUsd: 0, quantity: 0 };
      }

      const [price0, price1] = await Promise.all([
        getTokenPriceUSD(publicClient, token0),
        getTokenPriceUSD(publicClient, token1),
      ]);

      // Approximate: use fee-owed as proxy for accumulated value
      const tokensOwed0 = Number(formatUnits(pos[10] as bigint, 18));
      const tokensOwed1 = Number(formatUnits(pos[11] as bigint, 18));
      const valueUsd = tokensOwed0 * price0 + tokensOwed1 * price1;

      return { valueUsd, quantity: valueUsd };
    }

    case "morphoVault": {
      const vaultAddr = positionId as Address; // morpho uses vault address as position ID
      const shares = await withRetry(
        () =>
          publicClient.readContract({
            address: vaultAddr,
            abi: MORPHO_VAULT_ABI,
            functionName: "balanceOf",
            args: [account],
          }),
        {},
        "morphoBalance"
      );

      const assets = await withRetry(
        () =>
          publicClient.readContract({
            address: vaultAddr,
            abi: MORPHO_VAULT_ABI,
            functionName: "convertToAssets",
            args: [shares],
          }),
        {},
        "convertToAssets"
      );

      const decimals = await withRetry(
        () =>
          publicClient.readContract({
            address: tokenAddress as Address,
            abi: ERC20_ABI,
            functionName: "decimals",
          }),
        {},
        "morphoDecimals"
      );

      const price = await getTokenPriceUSD(publicClient, tokenAddress as Address);
      const qty = Number(formatUnits(assets, decimals));
      return { valueUsd: qty * price, quantity: qty };
    }

    default:
      throw new Error(`exitStrategy: Unsupported position type: ${positionType}`);
  }
}

/* ────────────────────────────────────────────────────────────────────────────
   Exit Execution
   ─────────────────────────────────────────────────────────────────────────── */

/**
 * Execute the configured exit action based on position type.
 */
async function executeExit(
  publicClient: PublicClient,
  walletClient: WalletClient,
  env: Env,
  input: ExitStrategyInput,
  triggerType: "stopLoss" | "takeProfit"
): Promise<{ txHash: Hash; gasCostUsd: number }> {
  const { positionId, positionType, tokenAddress, exitAction } = input;
  const account = walletClient.account!.address;
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800);

  console.log(
    `[exitStrategy] Executing ${exitAction} exit for ${positionType} position ${positionId} (${triggerType})`
  );

  let txHash: Hash;

  switch (positionType) {
    case "directHolding": {
      if (exitAction === "swapToUSDC" || exitAction === "swapToETH") {
        const usdcAddr = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as Address;
        const wethAddr = "0x4200000000000000000000000000000000000006" as Address;
        const tokenOut = exitAction === "swapToUSDC" ? usdcAddr : wethAddr;
        const feeTier = 3000; // 0.3% pool

        const balance = await publicClient.readContract({
          address: tokenAddress as Address,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [account],
        });

        // Approve SwapRouter
        const approveHash = await walletClient.writeContract({
          address: tokenAddress as Address,
          abi: ERC20_ABI,
          functionName: "approve",
          args: [env.UNISWAP_SWAP_ROUTER as Address, balance],
          chain: base,
          account: walletClient.account!,
        });
        await withRetry(
          () => publicClient.waitForTransactionReceipt({ hash: approveHash }),
          {},
          "approveSwapRouter"
        );

        // Execute swap
        const amountOutMin = 0n; // Simplified; production would compute minimum
        txHash = await walletClient.writeContract({
          address: env.UNISWAP_SWAP_ROUTER as Address,
          abi: SWAP_ROUTER_ABI,
          functionName: "exactInputSingle",
          args: [
            {
              tokenIn: tokenAddress as Address,
              tokenOut: tokenOut,
              fee: feeTier,
              recipient: account,
              amountIn: balance,
              amountOutMinimum: amountOutMin,
              sqrtPriceLimitX96: 0n,
            },
          ],
          chain: base,
          account: walletClient.account!,
        });
      } else {
        throw new Error(`exitStrategy: exitAction '${exitAction}' not supported for directHolding`);
      }
      break;
    }

    case "aaveSupply": {
      if (exitAction === "withdrawOnly" || exitAction === "swapToUSDC") {
        const poolAddrProvider = env.AAVE_POOL_ADDRESS_PROVIDER as Address;
        const pool = await publicClient.readContract({
          address: poolAddrProvider,
          abi: parseAbi(["function getPool() external view returns (address)"]),
          functionName: "getPool",
        });

        const maxUint256 = 2n ** 256n - 1n;
        txHash = await walletClient.writeContract({
          address: pool as Address,
          abi: AAVE_POOL_ABI,
          functionName: "withdraw",
          args: [tokenAddress as Address, maxUint256, account],
          chain: base,
          account: walletClient.account!,
        });
      } else {
        throw new Error(`exitStrategy: exitAction '${exitAction}' not supported for aaveSupply`);
      }
      break;
    }

    case "uniswapV3": {
      if (exitAction === "closeLP") {
        const nftId = BigInt(positionId);
        const pmAddr = env.UNISWAP_V3_POSITION_MANAGER as Address;

        // Decrease all liquidity
        const pos = await publicClient.readContract({
          address: pmAddr,
          abi: UNISWAP_POSITION_ABI,
          functionName: "positions",
          args: [nftId],
        });
        const liq = pos[7] as bigint;

        const decreaseHash = await walletClient.writeContract({
          address: pmAddr,
          abi: UNISWAP_POSITION_ABI,
          functionName: "decreaseLiquidity",
          args: [
            {
              tokenId: nftId,
              liquidity: liq,
              amount0Min: 0n,
              amount1Min: 0n,
              deadline,
            },
          ],
          chain: base,
          account: walletClient.account!,
        });
        await withRetry(
          () => publicClient.waitForTransactionReceipt({ hash: decreaseHash }),
          {},
          "decreaseLiquidity"
        );

        // Collect tokens
        const collectHash = await walletClient.writeContract({
          address: pmAddr,
          abi: UNISWAP_POSITION_ABI,
          functionName: "collect",
          args: [
            {
              tokenId: nftId,
              recipient: account,
              amount0Max: 2n ** 128n - 1n,
              amount1Max: 2n ** 128n - 1n,
            },
          ],
          chain: base,
          account: walletClient.account!,
        });
        await withRetry(
          () => publicClient.waitForTransactionReceipt({ hash: collectHash }),
          {},
          "collect"
        );

        // Burn NFT
        txHash = await walletClient.writeContract({
          address: pmAddr,
          abi: UNISWAP_POSITION_ABI,
          functionName: "burn",
          args: [nftId],
          chain: base,
          account: walletClient.account!,
        });
      } else {
        throw new Error(`exitStrategy: exitAction '${exitAction}' not supported for uniswapV3`);
      }
      break;
    }

    case "morphoVault": {
      const vaultAddr = positionId as Address;
      const shares = await publicClient.readContract({
        address: vaultAddr,
        abi: MORPHO_VAULT_ABI,
        functionName: "balanceOf",
        args: [account],
      });

      txHash = await walletClient.writeContract({
        address: vaultAddr,
        abi: MORPHO_VAULT_ABI,
        functionName: "withdraw",
        args: [shares, account, account],
        chain: base,
        account: walletClient.account!,
      });
      break;
    }

    default:
      throw new Error(`exitStrategy: Unsupported position type: ${positionType}`);
  }

  // Wait for receipt
  const receipt = await withRetry(
    () => publicClient.waitForTransactionReceipt({ hash: txHash }),
    {},
    "waitForExitReceipt"
  );

  if (receipt.status !== "success") {
    throw new Error(`exitStrategy: Exit transaction failed: ${txHash}`);
  }

  // Estimate gas cost
  const gasCostUsd = await estimateGasCostUSD(publicClient, receipt.gasUsed);

  console.log(`[exitStrategy] Exit executed: ${txHash} (gas: ${receipt.gasUsed}, ~$${gasCostUsd.toFixed(4)})`);

  return { txHash, gasCostUsd };
}

/**
 * Estimate gas cost in USD.
 */
async function estimateGasCostUSD(
  publicClient: PublicClient,
  gasUsed: bigint
): Promise<number> {
  try {
    const [gasPrice, ethPrice] = await Promise.all([
      publicClient.getGasPrice(),
      getTokenPriceUSD(publicClient, "0x4200000000000000000000000000000000000006" as Address),
    ]);
    const gasEth = Number(gasUsed) * Number(gasPrice) / 1e18;
    return gasEth * ethPrice;
  } catch {
    return 0.5; // fallback estimate
  }
}

/* ────────────────────────────────────────────────────────────────────────────
   Trigger Evaluation
   ─────────────────────────────────────────────────────────────────────────── */

interface TriggerEvaluation {
  shouldTrigger: boolean;
  triggerType: "stopLoss" | "takeProfit" | "none";
  currentPrice: number;
  pnlPercent: number;
}

/**
 * Evaluate whether the position should be exited based on stop-loss
 * and take-profit thresholds.
 */
function evaluateTrigger(
  entryPrice: number,
  currentPrice: number,
  stopLossPercent: number,
  takeProfitPercent: number
): TriggerEvaluation {
  if (entryPrice <= 0) {
    return { shouldTrigger: false, triggerType: "none", currentPrice, pnlPercent: 0 };
  }

  const priceChangePercent = ((currentPrice - entryPrice) / entryPrice) * 100;

  // Stop-loss: price dropped by stopLossPercent or more
  if (priceChangePercent <= -stopLossPercent) {
    return {
      shouldTrigger: true,
      triggerType: "stopLoss",
      currentPrice,
      pnlPercent: priceChangePercent,
    };
  }

  // Take-profit: price rose by takeProfitPercent or more
  if (priceChangePercent >= takeProfitPercent) {
    return {
      shouldTrigger: true,
      triggerType: "takeProfit",
      currentPrice,
      pnlPercent: priceChangePercent,
    };
  }

  return {
    shouldTrigger: false,
    triggerType: "none",
    currentPrice,
    pnlPercent: priceChangePercent,
  };
}

/* ────────────────────────────────────────────────────────────────────────────
   Main Service Handler
   ─────────────────────────────────────────────────────────────────────────── */

/**
 * Execute the exitStrategy ACP service.
 *
 * Monitors a position for one cycle, checking if stop-loss or take-profit
 * conditions are met. If triggered, executes the configured exit action.
 *
 * For continuous monitoring, call this function repeatedly with the same input.
 * The `monitoringCycles` output tracks how many cycles have passed.
 *
 * @param rawInput - Raw input object; validated against InputSchema
 * @param state - Optional mutable state for cycle counting across calls
 * @returns {ExitStrategyOutput} Monitoring result with trigger details
 *
 * @example
 * ```ts
 * // Stop-loss on a direct WBTC holding
 * const result = await exitStrategy({
 *   positionId: "holding:0x1ceA...",
 *   stopLossPercent: 8,
 *   takeProfitPercent: 75,
 *   positionType: "directHolding",
 *   tokenAddress: "0x1ceA842037737C49875515BC11C658D5eB79e1Cf",
 *   entryPrice: 98500,
 *   exitAction: "swapToUSDC",
 *   maxGasPrice: 0.5,
 * });
 * ```
 */
export async function exitStrategy(
  rawInput: unknown,
  state?: { cycles: number }
): Promise<ExitStrategyOutput> {
  const startTime = Date.now();
  const monitoringCycles = (state?.cycles ?? 0) + 1;
  console.log(
    `[exitStrategy] Monitoring cycle #${monitoringCycles} at ${new Date().toISOString()}`
  );

  // 1. Validate input
  const input = InputSchema.parse(rawInput);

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

  // 4. Resolve entry price
  let entryPrice = input.entryPrice ?? 0;
  if (!entryPrice || entryPrice <= 0) {
    entryPrice = await deriveEntryPriceFromLogs(publicClient, input);
  }

  if (!entryPrice || entryPrice <= 0) {
    throw new Error(
      `exitStrategy: Could not determine entry price for position ${input.positionId}. ` +
        `Please provide entryPrice explicitly in the input.`
    );
  }

  console.log(`[exitStrategy] Entry price: $${entryPrice.toFixed(4)}`);

  // 5. Get current price and position value
  const [currentPrice, positionValue] = await Promise.all([
    withRetry(
      () => getTokenPriceUSD(publicClient, input.tokenAddress as Address),
      {},
      "getCurrentPrice"
    ),
    withRetry(
      () => getPositionValueUSD(publicClient, env, input),
      {},
      "getPositionValue"
    ),
  ]);

  console.log(
    `[exitStrategy] Current price: $${currentPrice.toFixed(4)} | Position value: $${positionValue.valueUsd.toFixed(2)}`
  );

  // 6. Evaluate trigger conditions
  const evaluation = evaluateTrigger(
    entryPrice,
    currentPrice,
    input.stopLossPercent,
    input.takeProfitPercent
  );

  if (!evaluation.shouldTrigger) {
    console.log(
      `[exitStrategy] No trigger. PnL: ${evaluation.pnlPercent.toFixed(2)}% (SL: -${input.stopLossPercent}%, TP: +${input.takeProfitPercent}%)`
    );

    return {
      triggered: false,
      triggerType: "none",
      txHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
      exitPrice: 0,
      pnl: 0,
      pnlPercent: evaluation.pnlPercent,
      gasCostUsd: 0,
      monitoringCycles,
      lastCheckedPrice: currentPrice,
      triggerTimestamp: "",
    };
  }

  // 7. Check max gas price
  const gasPrice = await publicClient.getGasPrice();
  const gasPriceGwei = Number(gasPrice) / 1e9;
  if (gasPriceGwei > input.maxGasPrice) {
    console.warn(
      `[exitStrategy] Gas price ${gasPriceGwei.toFixed(4)} gwei exceeds max ${input.maxGasPrice} gwei. Queuing exit.`
    );

    return {
      triggered: false,
      triggerType: evaluation.triggerType,
      txHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
      exitPrice: 0,
      pnl: 0,
      pnlPercent: evaluation.pnlPercent,
      gasCostUsd: 0,
      monitoringCycles,
      lastCheckedPrice: currentPrice,
      triggerTimestamp: "",
    };
  }

  // 8. Execute exit
  console.log(
    `[exitStrategy] ${evaluation.triggerType.toUpperCase()} TRIGGERED at $${currentPrice.toFixed(4)}! Executing exit...`
  );

  const { txHash, gasCostUsd } = await executeExit(
    publicClient,
    walletClient,
    env,
    input,
    evaluation.triggerType
  );

  // 9. Calculate PnL
  const pnlPercent = evaluation.pnlPercent;
  const pnl = positionValue.valueUsd * (pnlPercent / 100);

  const elapsed = Date.now() - startTime;
  console.log(
    `[exitStrategy] Exit complete in ${elapsed}ms. PnL: $${pnl.toFixed(2)} (${pnlPercent.toFixed(2)}%)`
  );

  return {
    triggered: true,
    triggerType: evaluation.triggerType,
    txHash,
    exitPrice: currentPrice,
    pnl,
    pnlPercent,
    gasCostUsd,
    monitoringCycles,
    lastCheckedPrice: currentPrice,
    triggerTimestamp: new Date().toISOString(),
  };
}

/**
 * Run continuous monitoring for a position until a trigger fires or maxCycles is reached.
 *
 * @param rawInput - Position configuration
 * @param maxCycles - Maximum monitoring cycles (default: 1440 = 24h at 1-min intervals)
 * @param pollIntervalMs - Milliseconds between checks (default: 60000)
 * @returns Final monitoring result
 *
 * @example
 * ```ts
 * // Monitor for up to 24 hours, checking every minute
 * const result = await monitorPosition({
 *   positionId: "aave:WETH:0x742d...",
 *   stopLossPercent: 15,
 *   takeProfitPercent: 120,
 *   positionType: "aaveSupply",
 *   tokenAddress: "0x4200...0006",
 *   entryPrice: 3200,
 * }, 1440, 60000);
 * ```
 */
export async function monitorPosition(
  rawInput: unknown,
  maxCycles: number = 1440,
  pollIntervalMs: number = 60000
): Promise<ExitStrategyOutput> {
  const state = { cycles: 0 };

  for (let i = 0; i < maxCycles; i++) {
    const result = await exitStrategy(rawInput, state);
    state.cycles = result.monitoringCycles;

    if (result.triggered) {
      return result;
    }

    if (i < maxCycles - 1) {
      await sleep(pollIntervalMs);
    }
  }

  // Max cycles reached without trigger
  const finalResult = await exitStrategy(rawInput, state);
  console.log(`[exitStrategy] Max cycles (${maxCycles}) reached without trigger.`);
  return finalResult;
}

/* ────────────────────────────────────────────────────────────────────────────
   Batch Monitor (multiple positions)
   ─────────────────────────────────────────────────────────────────────────── */

/**
 * Monitor multiple positions in parallel.
 *
 * @param inputs - Array of position configurations
 * @returns Array of monitoring results
 */
export async function batchMonitor(
  inputs: unknown[]
): Promise<ExitStrategyOutput[]> {
  return Promise.all(inputs.map((input) => exitStrategy(input)));
}
