/**
 * @file utils/retry.ts
 * @description Retry utility with exponential backoff, jitter, and circuit breaker
 * for SentinelOS ACP services. Provides resilient execution of async operations
 * that may fail due to transient network or RPC errors.
 *
 * @module sentinelos/acp-services/utils/retry
 * @version 1.0.0
 */

import type { RetryConfig, CircuitBreakerConfig, CircuitState } from "../types";

// ───────────────────────────────────────────────────────────────────────────────
// Default Configuration
// ───────────────────────────────────────────────────────────────────────────────

/** Default retry configuration used when partial overrides are provided. */
export const DEFAULT_RETRY_CONFIG: Readonly<RetryConfig> = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
  backoffMultiplier: 2,
  jitter: true,
  retryIf: [],
  onRetry: undefined,
};

/** Default circuit breaker configuration. */
export const DEFAULT_CIRCUIT_CONFIG: Readonly<CircuitBreakerConfig> = {
  failureThreshold: 5,
  resetTimeoutMs: 30000,
  halfOpenMaxCalls: 1,
};

/** RPC-specific retry config — more aggressive for blockchain calls. */
export const RPC_RETRY_CONFIG: Readonly<RetryConfig> = {
  ...DEFAULT_RETRY_CONFIG,
  maxRetries: 5,
  baseDelayMs: 500,
  maxDelayMs: 10000,
  backoffMultiplier: 1.5,
  jitter: true,
  retryIf: [
    // Retry on network-level errors
    (err) => err instanceof Error && /network|timeout|connection|econnrefused/i.test(err.message),
    // Retry on RPC rate limiting
    (err) => err instanceof Error && /rate limit|too many requests|429/i.test(err.message),
    // Retry on nonce errors
    (err) => err instanceof Error && /nonce|replacement/i.test(err.message),
    // Retry on transient RPC errors
    (err) => err instanceof Error && /internal server error|503|502|504/i.test(err.message),
  ],
};

/** Transaction-specific retry config — conservative for on-chain operations. */
export const TX_RETRY_CONFIG: Readonly<RetryConfig> = {
  ...DEFAULT_RETRY_CONFIG,
  maxRetries: 3,
  baseDelayMs: 2000,
  maxDelayMs: 60000,
  backoffMultiplier: 2,
  jitter: true,
  retryIf: [
    // Only retry on known transient failures
    (err) => err instanceof Error && /nonce too low|replacement fee too low|underpriced/i.test(err.message),
    (err) => err instanceof Error && /timeout/i.test(err.message),
  ],
};

// ───────────────────────────────────────────────────────────────────────────────
// Retry Function
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Executes an async operation with configurable retry logic.
 *
 * Features:
 * - Exponential backoff with configurable multiplier
 * - Random jitter to prevent thundering herd
 * - Configurable max delay cap
 * - Per-error-type retry predicates
 * - Retry attempt callbacks for observability
 *
 * @template T — Return type of the operation
 * @param operation — Async function to execute with retry
 * @param config — Partial retry configuration (merged with defaults)
 * @returns The result of the operation
 * @throws The last error encountered after all retries are exhausted
 *
 * @example
 * ```typescript
 * // Basic usage with defaults
 * const blockNumber = await withRetry(() => client.getBlockNumber());
 *
 * // Custom config for critical path
 * const result = await withRetry(
 *   () => fetchCriticalData(),
 *   { maxRetries: 5, baseDelayMs: 2000 }
 * );
 *
 * // With retry notification
 * const result = await withRetry(
 *   () => callExternalAPI(),
 *   {
 *     onRetry: (attempt, error, delay) => {
 *       console.log(`Retry ${attempt}/3 after ${delay}ms: ${error.message}`);
 *     },
 *   }
 * );
 * ```
 */
export async function withRetry<T>(
  operation: () => Promise<T>,
  config: Partial<RetryConfig> = {}
): Promise<T> {
  const cfg: RetryConfig = { ...DEFAULT_RETRY_CONFIG, ...config };
  let lastError: unknown;

  // Ensure retryIf is always an array
  const retryPredicates = cfg.retryIf ?? [];

  for (let attempt = 0; attempt <= cfg.maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      // Don't retry on the final attempt
      if (attempt >= cfg.maxRetries) {
        break;
      }

      // Check if this error type should be retried
      if (retryPredicates.length > 0) {
        const shouldRetry = retryPredicates.some((predicate) =>
          predicate(error)
        );
        if (!shouldRetry) {
          throw error; // Non-retryable error — fail fast
        }
      }

      // Calculate delay with exponential backoff
      const delayMs = calculateDelay(attempt + 1, cfg);

      // Notify observer
      if (cfg.onRetry) {
        try {
          cfg.onRetry(attempt + 1, error, delayMs);
        } catch {
          // Observer errors should not break retry logic
        }
      }

      // Wait before next attempt
      await sleep(delayMs);
    }
  }

  // All retries exhausted — rethrow the last error
  throw lastError;
}

// ───────────────────────────────────────────────────────────────────────────────
// Circuit Breaker
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Circuit breaker for protecting downstream services from cascading failures.
 *
 * States:
 * - **Closed**: Normal operation, requests pass through
 * - **Open**: Failure threshold reached, requests fail fast
 * - **Half-Open**: Probe period after timeout, limited requests allowed
 *
 * @example
 * ```typescript
 * const breaker = new CircuitBreaker("alchemy-rpc", { failureThreshold: 5 });
 *
 * const result = await breaker.execute(() => fetchFromAlchemy());
 * // If 5 failures occur within the window, subsequent calls throw immediately
 * // After 30s, a probe request is allowed to test recovery
 * ```
 */
export class CircuitBreaker {
  public readonly name: string;
  private readonly config: CircuitBreakerConfig;
  private state: CircuitState = "closed";
  private failureCount = 0;
  private successCount = 0;
  private lastFailureTime = 0;
  private halfOpenCalls = 0;

  constructor(name: string, config?: Partial<CircuitBreakerConfig>) {
    this.name = name;
    this.config = { ...DEFAULT_CIRCUIT_CONFIG, ...config };
  }

  /** Current circuit state. */
  get currentState(): CircuitState {
    return this.state;
  }

  /** Whether the circuit is currently closed (allowing traffic). */
  get isClosed(): boolean {
    return this.state === "closed";
  }

  /** Whether the circuit is currently open (blocking traffic). */
  get isOpen(): boolean {
    return this.state === "open";
  }

  /** Current failure count since last reset. */
  get currentFailureCount(): number {
    return this.failureCount;
  }

  /**
   * Executes an operation behind the circuit breaker.
   * @throws {CircuitBreakerOpenError} If the circuit is open
   * @throws The underlying error if the operation fails
   */
  async execute<T>(operation: () => Promise<T>): Promise<T> {
    // Check if we should transition from open to half-open
    if (this.state === "open") {
      const timeSinceLastFailure = Date.now() - this.lastFailureTime;
      if (timeSinceLastFailure >= this.config.resetTimeoutMs) {
        this.transitionTo("half-open");
      } else {
        throw new CircuitBreakerOpenError(
          this.name,
          this.config.resetTimeoutMs - timeSinceLastFailure
        );
      }
    }

    // In half-open state, limit probe calls
    if (this.state === "half-open" && this.halfOpenCalls >= this.config.halfOpenMaxCalls) {
      throw new CircuitBreakerOpenError(this.name, 0);
    }

    if (this.state === "half-open") {
      this.halfOpenCalls++;
    }

    try {
      const result = await operation();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  /** Force the circuit into the open state. */
  forceOpen(): void {
    this.transitionTo("open");
    this.lastFailureTime = Date.now();
  }

  /** Force the circuit into the closed state. */
  forceClose(): void {
    this.transitionTo("closed");
  }

  /** Reset all counters to zero without changing state. */
  resetCounters(): void {
    this.failureCount = 0;
    this.successCount = 0;
    this.halfOpenCalls = 0;
  }

  // ── Internal State Machine ───────────────────────────────────────────────

  private onSuccess(): void {
    this.successCount++;

    if (this.state === "half-open") {
      // Probes succeeded — close the circuit
      this.transitionTo("closed");
    }

    // Gradually reduce failure count on success (decay)
    if (this.failureCount > 0) {
      this.failureCount = Math.max(0, this.failureCount - 1);
    }
  }

  private onFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();

    if (
      this.state === "closed" &&
      this.failureCount >= this.config.failureThreshold
    ) {
      this.transitionTo("open");
    } else if (this.state === "half-open") {
      // Probe failed — go back to open
      this.transitionTo("open");
    }
  }

  private transitionTo(newState: CircuitState): void {
    const oldState = this.state;
    this.state = newState;

    if (newState === "closed") {
      this.failureCount = 0;
      this.halfOpenCalls = 0;
      this.successCount = 0;
    } else if (newState === "open") {
      this.halfOpenCalls = 0;
      this.successCount = 0;
    } else if (newState === "half-open") {
      this.halfOpenCalls = 0;
      this.failureCount = 0;
    }

    // Emit state change for observability
    if (oldState !== newState) {
      process.nextTick(() => {
        // Could emit an event here for monitoring
      });
    }
  }
}

/** Error thrown when a circuit breaker is in the open state. */
export class CircuitBreakerOpenError extends Error {
  public readonly circuitName: string;
  public readonly retryAfterMs: number;

  constructor(circuitName: string, retryAfterMs: number) {
    super(
      `Circuit breaker "${circuitName}" is OPEN. ` +
        retryAfterMs > 0
        ? `Retry after ${retryAfterMs}ms.`
        : "No probe slots available."
    );
    this.name = "CircuitBreakerOpenError";
    this.circuitName = circuitName;
    this.retryAfterMs = retryAfterMs;
  }
}

// ───────────────────────────────────────────────────────────────────────────────
// Utility Functions
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Calculates the delay for a given retry attempt using exponential backoff
 * with optional jitter.
 *
 * @param attempt — 1-based attempt number (1 = first retry)
 * @param config — Retry configuration
 * @returns Delay in milliseconds
 */
function calculateDelay(attempt: number, config: RetryConfig): number {
  // Base exponential: delay = baseDelay * multiplier^(attempt-1)
  const exponentialDelay =
    config.baseDelayMs * Math.pow(config.backoffMultiplier, attempt - 1);

  // Cap at maximum delay
  const cappedDelay = Math.min(exponentialDelay, config.maxDelayMs);

  // Apply jitter: add random 0-25% to prevent thundering herd
  if (config.jitter) {
    const jitterFactor = 1 + Math.random() * 0.25;
    return Math.round(cappedDelay * jitterFactor);
  }

  return Math.round(cappedDelay);
}

/**
 * Promise-based sleep utility.
 *
 * @param ms — Milliseconds to sleep
 * @returns Promise that resolves after the delay
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ───────────────────────────────────────────────────────────────────────────────
// Decorator-style Wrapper
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Wraps a function with retry logic, returning a new function that
 * automatically retries on failure.
 *
 * @template TArgs — Argument types of the wrapped function
 * @template TReturn — Return type of the wrapped function
 * @param fn — Function to wrap with retry
 * @param config — Retry configuration
 * @returns A function with the same signature that includes retry behavior
 *
 * @example
 * ```typescript
 * const fetchWithRetry = retryable(
 *   (url: string) => fetch(url).then(r => r.json()),
 *   { maxRetries: 3 }
 * );
 *
 * const data = await fetchWithRetry("https://api.example.com/data");
 * ```
 */
export function retryable<TArgs extends unknown[], TReturn>(
  fn: (...args: TArgs) => Promise<TReturn>,
  config: Partial<RetryConfig> = {}
): (...args: TArgs) => Promise<TReturn> {
  return (...args: TArgs) => withRetry(() => fn(...args), config);
}
