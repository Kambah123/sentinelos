/**
 * @file utils/logger.ts
 * @description Structured JSON logging utility for SentinelOS ACP services.
 * Provides request ID tracking, configurable log levels, and production-ready
 * output formatting for observability platforms (Datadog, CloudWatch, etc.).
 *
 * @module sentinelos/acp-services/utils/logger
 * @version 1.0.0
 */

import { hostname } from "os";
import { type Address } from "viem";

// ───────────────────────────────────────────────────────────────────────────────
// Log Level Definitions
// ───────────────────────────────────────────────────────────────────────────────

/** Supported log verbosity levels in order of severity. */
export type LogLevel = "debug" | "info" | "warn" | "error" | "fatal";

/** Numeric priority for each log level (lower = less severe). */
const LOG_LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  fatal: 4,
};

/** Environment-configured minimum log level. */
const MIN_LOG_LEVEL: LogLevel =
  (process.env.LOG_LEVEL?.toLowerCase() as LogLevel) ??
  (process.env.DEBUG === "true" ? "debug" : "info");

/** Whether to output pretty-printed logs (development) vs JSON (production). */
const PRETTY_LOGS =
  process.env.LOG_FORMAT === "pretty" || process.env.NODE_ENV === "development";

// ───────────────────────────────────────────────────────────────────────────────
// Type Definitions
// ───────────────────────────────────────────────────────────────────────────────

/** Structured log entry emitted by the logger. */
export interface LogEntry {
  /** ISO 8601 timestamp. */
  readonly timestamp: string;
  /** Log level. */
  readonly level: LogLevel;
  /** Log message. */
  readonly message: string;
  /** Service name. */
  readonly service: string;
  /** Service version. */
  readonly version: string;
  /** Hostname of the machine. */
  readonly host: string;
  /** Environment (development, production, etc.). */
  readonly env: string;
  /** Optional request ID for distributed tracing. */
  readonly requestId?: string;
  /** Optional EVM address context. */
  readonly address?: Address;
  /** Optional chain ID context. */
  readonly chainId?: number;
  /** Optional error details. */
  readonly error?: LogErrorDetails;
  /** Optional duration in milliseconds. */
  readonly durationMs?: number;
  /** Additional structured metadata. */
  readonly meta?: Record<string, unknown>;
}

/** Error details captured in log entries. */
export interface LogErrorDetails {
  readonly name: string;
  readonly message: string;
  readonly code?: string;
  readonly stack?: string;
  readonly cause?: unknown;
}

/** Options for creating a Logger instance. */
export interface LoggerOptions {
  /** Service name for log attribution. */
  readonly serviceName: string;
  /** Service version. */
  readonly serviceVersion: string;
  /** Minimum log level to output. @default "info" */
  readonly minLevel?: LogLevel;
  /** Whether to enable debug logging. @default false */
  readonly debug?: boolean;
  /** Default request ID for all logs without explicit override. */
  readonly defaultRequestId?: string;
  /** Additional fields to include in every log entry. */
  readonly defaultMeta?: Record<string, unknown>;
  /** Custom output function (useful for testing). @default console.error */
  readonly output?: (line: string) => void;
}

// ───────────────────────────────────────────────────────────────────────────────
// Logger Class
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Production-grade structured logger for ACP services.
 *
 * Features:
 * - JSON-formatted output for log aggregation platforms
 * - Request ID propagation for distributed tracing
 * - Automatic error serialization with stack traces
 * - Pretty-print mode for development
 * - Contextual child loggers
 *
 * @example
 * ```typescript
 * const logger = new Logger({
 *   serviceName: "acp-defi-aggregator",
 *   serviceVersion: "1.0.0",
 * });
 *
 * logger.info("Service started", { port: 3000 });
 * logger.error("Transaction failed", { error: err, requestId: "req-123" });
 *
 * // Child logger with bound context
 * const reqLogger = logger.child({ requestId: "abc-123" });
 * reqLogger.info("Processing request");
 * ```
 */
export class Logger {
  /** Service name attached to all log entries. */
  public readonly serviceName: string;
  /** Service version attached to all log entries. */
  public readonly serviceVersion: string;
  /** Current minimum log level. */
  public readonly minLevel: LogLevel;

  private readonly defaultRequestId?: string;
  private readonly defaultMeta: Record<string, unknown>;
  private readonly output: (line: string) => void;

  constructor(options: LoggerOptions) {
    this.serviceName = options.serviceName;
    this.serviceVersion = options.serviceVersion;
    this.minLevel =
      options.minLevel ?? (options.debug ? "debug" : MIN_LOG_LEVEL);
    this.defaultRequestId = options.defaultRequestId;
    this.defaultMeta = options.defaultMeta ?? {};
    this.output = options.output ?? ((line: string) => console.error(line));
  }

  // ── Level Checks ─────────────────────────────────────────────────────────

  /** Returns true if debug-level logging is enabled. */
  get isDebugEnabled(): boolean {
    return LOG_LEVEL_PRIORITY[this.minLevel] <= LOG_LEVEL_PRIORITY.debug;
  }

  /** Returns true if info-level logging is enabled. */
  get isInfoEnabled(): boolean {
    return LOG_LEVEL_PRIORITY[this.minLevel] <= LOG_LEVEL_PRIORITY.info;
  }

  // ── Public Logging Methods ───────────────────────────────────────────────

  /**
   * Logs a debug message. Use for verbose internal state dumps.
   * Suppressed in production by default.
   */
  debug(message: string, meta?: Record<string, unknown>): void {
    this.log("debug", message, meta);
  }

  /**
   * Logs an informational message. Use for normal operational events.
   */
  info(message: string, meta?: Record<string, unknown>): void {
    this.log("info", message, meta);
  }

  /**
   * Logs a warning. Use for recoverable issues that need attention.
   */
  warn(message: string, meta?: Record<string, unknown>): void {
    this.log("warn", message, meta);
  }

  /**
   * Logs an error. Use for failures that impact service operation.
   */
  error(message: string, meta?: Record<string, unknown>): void {
    this.log("error", message, meta);
  }

  /**
   * Logs a fatal error. Use for unrecoverable failures requiring immediate action.
   */
  fatal(message: string, meta?: Record<string, unknown>): void {
    this.log("fatal", message, meta);
  }

  // ── Specialized Logging ──────────────────────────────────────────────────

  /**
   * Logs the start of an operation with automatic duration tracking.
   * Returns a function to call when the operation completes.
   *
   * @example
   * ```typescript
   * const end = logger.startTimer("Fetch market data");
   * const data = await fetchMarkets();
   * end({ marketsCount: data.length });
   * ```
   */
  startTimer(
    message: string,
    meta?: Record<string, unknown>
  ): (endMeta?: Record<string, unknown>) => void {
    const startTime = performance.now();
    this.info(`${message} — started`, meta);

    return (endMeta?: Record<string, unknown>) => {
      const durationMs = Math.round(performance.now() - startTime);
      this.info(`${message} — completed`, {
        ...meta,
        ...endMeta,
        durationMs,
      });
    };
  }

  /**
   * Logs a blockchain transaction with its hash and status.
   */
  logTransaction(
    message: string,
    txHash: string,
    meta?: Record<string, unknown>
  ): void {
    this.info(message, { txHash, ...meta });
  }

  /**
   * Logs a service request lifecycle event.
   */
  logRequest(
    requestId: string,
    status: "received" | "executing" | "completed" | "failed",
    meta?: Record<string, unknown>
  ): void {
    this.info(`Request ${requestId} — ${status}`, { requestId, status, ...meta });
  }

  // ── Child Logger ─────────────────────────────────────────────────────────

  /**
   * Creates a child logger with additional default context fields.
   * The child inherits all parent configuration.
   *
   * @param meta — Fields to merge into every log entry from the child
   * @returns New Logger instance with bound context
   *
   * @example
   * ```typescript
   * const reqLogger = logger.child({ requestId: "abc-123", chainId: 8453 });
   * reqLogger.info("Processing"); // All logs include requestId and chainId
   * ```
   */
  child(meta: Record<string, unknown>): Logger {
    return new Logger({
      serviceName: this.serviceName,
      serviceVersion: this.serviceVersion,
      minLevel: this.minLevel,
      defaultRequestId:
        (meta.requestId as string) ?? this.defaultRequestId,
      defaultMeta: { ...this.defaultMeta, ...meta },
      output: this.output,
    });
  }

  // ── Internal Implementation ──────────────────────────────────────────────

  /**
   * Core logging implementation. Checks level, builds entry, and outputs.
   */
  private log(
    level: LogLevel,
    message: string,
    meta?: Record<string, unknown>
  ): void {
    if (LOG_LEVEL_PRIORITY[level] < LOG_LEVEL_PRIORITY[this.minLevel]) {
      return;
    }

    const entry = this.buildEntry(level, message, meta);
    const line = PRETTY_LOGS ? this.formatPretty(entry) : this.formatJson(entry);
    this.output(line);
  }

  /**
   * Builds a complete log entry from the provided data.
   */
  private buildEntry(
    level: LogLevel,
    message: string,
    meta?: Record<string, unknown>
  ): LogEntry {
    const merged = { ...this.defaultMeta, ...meta };

    // Extract special fields from meta
    const requestId = (merged.requestId as string) ?? this.defaultRequestId;
    const address = merged.address as Address | undefined;
    const chainId = merged.chainId as number | undefined;
    const durationMs = merged.durationMs as number | undefined;
    const error = merged.error
      ? this.serializeError(merged.error as Error)
      : undefined;

    // Remove extracted fields from remaining meta
    const {
      requestId: _r,
      address: _a,
      chainId: _c,
      durationMs: _d,
      error: _e,
      ...restMeta
    } = merged;

    return {
      timestamp: new Date().toISOString(),
      level,
      message,
      service: this.serviceName,
      version: this.serviceVersion,
      host: hostname(),
      env: process.env.NODE_ENV ?? "production",
      ...(requestId ? { requestId } : {}),
      ...(address ? { address } : {}),
      ...(chainId !== undefined ? { chainId } : {}),
      ...(error ? { error } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(Object.keys(restMeta).length > 0 ? { meta: restMeta } : {}),
    };
  }

  /**
   * Serializes an Error into a structured LogErrorDetails object.
   */
  private serializeError(err: Error): LogErrorDetails {
    return {
      name: err.name,
      message: err.message,
      code: (err as Record<string, unknown>).code as string | undefined,
      stack: err.stack,
      cause: (err as Error & { cause?: unknown }).cause,
    };
  }

  /**
   * Formats a log entry as a compact JSON line.
   */
  private formatJson(entry: LogEntry): string {
    return JSON.stringify(entry);
  }

  /**
   * Formats a log entry as human-readable colored text for development.
   */
  private formatPretty(entry: LogEntry): string {
    const levelColors: Record<LogLevel, string> = {
      debug: "\x1b[36m",   // cyan
      info: "\x1b[32m",    // green
      warn: "\x1b[33m",    // yellow
      error: "\x1b[31m",   // red
      fatal: "\x1b[35m",   // magenta
    };
    const reset = "\x1b[0m";

    const color = levelColors[entry.level];
    const levelPadded = entry.level.toUpperCase().padEnd(5);

    let line = `${entry.timestamp} ${color}${levelPadded}${reset} [${entry.service}@${entry.version}] ${entry.message}`;

    if (entry.requestId) {
      line += ` \x1b[90mreq=${entry.requestId}\x1b[0m`;
    }
    if (entry.durationMs !== undefined) {
      line += ` \x1b[90m+${entry.durationMs}ms\x1b[0m`;
    }
    if (entry.error) {
      line += `\n  \x1b[31m${entry.error.name}: ${entry.error.message}\x1b[0m`;
      if (entry.error.stack && this.isDebugEnabled) {
        const frames = entry.error.stack.split("\n").slice(1, 4);
        line += frames.map((f) => `\n    ${f.trim()}`).join("");
      }
    }
    if (entry.meta && Object.keys(entry.meta).length > 0) {
      const metaStr = Object.entries(entry.meta)
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
        .join(" ");
      line += `\n  \x1b[90m${metaStr}\x1b[0m`;
    }

    return line;
  }
}

// ───────────────────────────────────────────────────────────────────────────────
// Singleton Default Logger
// ───────────────────────────────────────────────────────────────────────────────

let _defaultLogger: Logger | null = null;

/**
 * Returns the default logger instance for this process.
 * Lazily initialized from environment variables.
 */
export function getDefaultLogger(): Logger {
  if (!_defaultLogger) {
    _defaultLogger = new Logger({
      serviceName: process.env.SERVICE_NAME ?? "sentinelos-acp",
      serviceVersion: process.env.SERVICE_VERSION ?? "0.0.0",
      debug: process.env.DEBUG === "true",
    });
  }
  return _defaultLogger;
}

/**
 * Resets the default logger singleton.
 * Primarily useful for testing.
 */
export function resetDefaultLogger(): void {
  _defaultLogger = null;
}

// ───────────────────────────────────────────────────────────────────────────────
// Convenience Exports
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Quick log at DEBUG level using the default logger.
 */
export function logDebug(message: string, meta?: Record<string, unknown>): void {
  getDefaultLogger().debug(message, meta);
}

/**
 * Quick log at INFO level using the default logger.
 */
export function logInfo(message: string, meta?: Record<string, unknown>): void {
  getDefaultLogger().info(message, meta);
}

/**
 * Quick log at WARN level using the default logger.
 */
export function logWarn(message: string, meta?: Record<string, unknown>): void {
  getDefaultLogger().warn(message, meta);
}

/**
 * Quick log at ERROR level using the default logger.
 */
export function logError(message: string, meta?: Record<string, unknown>): void {
  getDefaultLogger().error(message, meta);
}
