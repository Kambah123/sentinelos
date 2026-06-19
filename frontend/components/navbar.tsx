"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { cn, formatAddress } from "@/lib/utils";
import {
  Shield,
  LayoutDashboard,
  UserCircle,
  TrendingUp,
  Wallet,
  Settings,
  Menu,
  X,
  ChevronDown,
  ExternalLink,
} from "lucide-react";

const NAV_LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/profile", label: "Profile", icon: UserCircle },
  { href: "/alpha", label: "Alpha", icon: TrendingUp },
  { href: "/vault", label: "Vault", icon: Wallet },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  // Simulated wallet state - replace with actual wagmi hook
  const isConnected = false;
  const address: `0x${string}` | undefined = undefined;

  return (
    <nav className="fixed top-0 left-0 right-0 z-50 border-b border-slate-800/60 bg-slate-950/80 backdrop-blur-xl">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between">
          {/* Logo */}
          <Link href="/landing" className="flex items-center gap-2.5 group">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 shadow-lg shadow-emerald-500/20 group-hover:shadow-emerald-500/40 transition-shadow">
              <Shield className="h-5 w-5 text-white" />
              <div className="absolute inset-0 rounded-lg bg-gradient-to-br from-emerald-400 to-cyan-400 opacity-0 group-hover:opacity-100 transition-opacity blur-sm" />
            </div>
            <span className="text-lg font-bold bg-gradient-to-r from-emerald-400 via-cyan-400 to-emerald-400 bg-clip-text text-transparent">
              SentinelOS
            </span>
          </Link>

          {/* Desktop Nav Links */}
          <div className="hidden md:flex items-center gap-1">
            {NAV_LINKS.map((link) => {
              const isActive = pathname === link.href;
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={cn(
                    "relative flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "text-emerald-400"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {link.label}
                  {isActive && (
                    <motion.div
                      layoutId="navbar-active"
                      className="absolute inset-0 rounded-lg bg-emerald-500/10 border border-emerald-500/20"
                      transition={{ type: "spring", bounce: 0.2, duration: 0.6 }}
                    />
                  )}
                </Link>
              );
            })}
          </div>

          {/* Desktop Right Side */}
          <div className="hidden md:flex items-center gap-3">
            {/* Network Switcher */}
            <NetworkSwitcher />

            {/* Wallet Connect */}
            <WalletButton isConnected={isConnected} address={address} />
          </div>

          {/* Mobile Menu Button */}
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="md:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/50 transition-colors"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="md:hidden border-t border-slate-800/60 bg-slate-950/95 backdrop-blur-xl overflow-hidden"
          >
            <div className="px-4 py-3 space-y-1">
              {NAV_LINKS.map((link) => {
                const isActive = pathname === link.href;
                const Icon = link.icon;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                        : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {link.label}
                  </Link>
                );
              })}
              <div className="pt-2 border-t border-slate-800/60 space-y-2">
                <NetworkSwitcher mobile />
                <WalletButton isConnected={isConnected} address={address} mobile />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </nav>
  );
}

function NetworkSwitcher({ mobile = false }: { mobile?: boolean }) {
  const [open, setOpen] = useState(false);
  // Simulated network state
  const chainId = 8453; // Base mainnet
  const isBase = chainId === 8453;

  if (mobile) {
    return (
      <button className="flex items-center gap-2 w-full rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 bg-slate-800/50 border border-slate-700/50">
        <div className={cn("h-2.5 w-2.5 rounded-full", isBase ? "bg-emerald-500" : "bg-amber-500")} />
        {isBase ? "Base Mainnet" : "Base Sepolia"}
      </button>
    );
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-lg bg-slate-800/50 border border-slate-700/50 px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 transition-colors"
      >
        <div className={cn("h-2.5 w-2.5 rounded-full", isBase ? "bg-emerald-500" : "bg-amber-500")} />
        {isBase ? "Base" : "Sepolia"}
        <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
      </button>
      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: -5, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -5, scale: 0.95 }}
              transition={{ duration: 0.15 }}
              className="absolute right-0 mt-2 w-48 rounded-xl bg-slate-900 border border-slate-700/50 shadow-xl shadow-black/20 overflow-hidden z-20"
            >
              <button
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 transition-colors"
              >
                <div className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                Base Mainnet
                {isBase && <span className="ml-auto text-xs text-emerald-400">Active</span>}
              </button>
              <button
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 transition-colors"
              >
                <div className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                Base Sepolia
                {!isBase && <span className="ml-auto text-xs text-emerald-400">Active</span>}
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

function WalletButton({
  isConnected,
  address,
  mobile = false,
}: {
  isConnected: boolean;
  address: `0x${string}` | undefined;
  mobile?: boolean;
}) {
  if (mobile) {
    return (
      <button
        className={cn(
          "flex items-center gap-2 w-full rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
          isConnected
            ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
            : "bg-emerald-600 text-white hover:bg-emerald-500"
        )}
      >
        {isConnected ? (
          <>
            <div className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            {formatAddress(address)}
          </>
        ) : (
          <>
            <Wallet className="h-4 w-4" />
            Connect Wallet
          </>
        )}
      </button>
    );
  }

  return (
    <button
      className={cn(
        "flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all",
        isConnected
          ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20"
          : "bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-600/20 hover:shadow-emerald-500/30"
      )}
    >
      {isConnected ? (
        <>
          <div className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
          {formatAddress(address)}
        </>
      ) : (
        <>
          <Wallet className="h-4 w-4" />
          Connect Wallet
        </>
      )}
    </button>
  );
}
