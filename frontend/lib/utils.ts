import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Merge Tailwind CSS classes with proper precedence
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Format Ethereum address to 0x1234...5678
 */
export function formatAddress(address: string | undefined, chars = 4): string {
  if (!address) return "";
  if (address.length <= chars * 2 + 2) return address;
  return `${address.slice(0, chars + 2)}...${address.slice(-chars)}`;
}

/**
 * Format number as USD with commas and 2 decimals
 */
export function formatUsd(value: number | string | undefined, decimals = 2): string {
  if (value === undefined || value === null) return "$0.00";
  const num = typeof value === "string" ? parseFloat(value) : value;
  if (isNaN(num)) return "$0.00";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

/**
 * Format number as percentage with sign
 */
export function formatPercent(value: number | string | undefined, decimals = 2): string {
  if (value === undefined || value === null) return "0.00%";
  const num = typeof value === "string" ? parseFloat(value) : value;
  if (isNaN(num)) return "0.00%";
  const sign = num > 0 ? "+" : "";
  return `${sign}${num.toFixed(decimals)}%`;
}

/**
 * Format timestamp to relative time (e.g., "2h ago")
 */
export function formatTimestamp(timestamp: number | string | Date): string {
  const now = Date.now();
  const time = typeof timestamp === "string" ? new Date(timestamp).getTime() : timestamp instanceof Date ? timestamp.getTime() : timestamp * 1000;
  const diffMs = now - time;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(time).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Truncate transaction hash with optional Basescan link
 */
export function truncateTxHash(hash: string | undefined, chars = 6): string {
  if (!hash) return "";
  if (hash.length <= chars * 2 + 2) return hash;
  return `${hash.slice(0, chars + 2)}...${hash.slice(-chars)}`;
}

/**
 * Get Basescan transaction URL
 */
export function getBasescanTxUrl(hash: string): string {
  return `https://basescan.org/tx/${hash}`;
}

/**
 * Get Basescan address URL
 */
export function getBasescanAddressUrl(address: string): string {
  return `https://basescan.org/address/${address}`;
}

/**
 * Calculate APY from daily returns
 * apy = (1 + dailyRate)^365 - 1
 */
export function calculateApy(dailyReturn: number): number {
  return (1 + dailyReturn) ** 365 - 1;
}

/**
 * Format large numbers with K/M/B/T suffix
 */
export function formatCompact(value: number | string): string {
  if (value === undefined || value === null) return "0";
  const num = typeof value === "string" ? parseFloat(value) : value;
  if (isNaN(num)) return "0";
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(num);
}

/**
 * Sleep/delay helper
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Copy text to clipboard
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Generate random hash for demo data
 */
export function generateTxHash(): string {
  return `0x${Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join("")}`;
}

/**
 * Stagger animation delays for children
 */
export function getStaggerDelay(index: number, base = 0.05): number {
  return index * base;
}
