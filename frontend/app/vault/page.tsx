"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Navbar } from "@/components/navbar";
import {
  formatUsd,
  formatPercent,
  formatTimestamp,
  formatAddress,
  truncateTxHash,
  getBasescanTxUrl,
  generateTxHash,
  calculateApy,
} from "@/lib/utils";
import { cn } from "@/lib/utils";
import {
  Wallet,
  TrendingUp,
  Clock,
  AlertTriangle,
  Check,
  ChevronDown,
  Shield,
  ArrowUpRight,
  ArrowDownRight,
  Landmark,
  Droplets,
  Wind,
  ThumbsUp,
  ThumbsDown,
  Ban,
  Settings2,
  History,
  Sparkles,
  Lock,
  Unlock,
  Info,
} from "lucide-react";

const containerVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.06, delayChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 24 } },
};

// ── Token Options ──
const TOKENS = [
  { symbol: "WETH", name: "Wrapped ETH", balance: 4.25, price: 2650, apy: 3.2 },
  { symbol: "USDC", name: "USD Coin", balance: 12500, price: 1, apy: 5.8 },
  { symbol: "cbETH", name: "Coinbase ETH", balance: 2.1, price: 2780, apy: 3.8 },
  { symbol: "USDbC", name: "USDC on Base", balance: 8400, price: 1, apy: 6.1 },
];

// ── Positions ──
const POSITIONS = [
  {
    protocol: "Aave V3",
    icon: Landmark,
    color: "from-purple-600 to-indigo-600",
    deposited: 18500,
    apy: 5.84,
    share: 42.5,
    tokens: "USDC + USDbC",
  },
  {
    protocol: "Uniswap V3",
    icon: Droplets,
    color: "from-pink-600 to-rose-600",
    deposited: 12800,
    apy: 12.4,
    share: 29.4,
    tokens: "WETH/USDC",
  },
  {
    protocol: "Aerodrome",
    icon: Wind,
    color: "from-cyan-600 to-blue-600",
    deposited: 12200,
    apy: 18.2,
    share: 28.1,
    tokens: "cbETH/WETH",
  },
];

// ── Proposals ──
const PROPOSALS = [
  {
    id: 1,
    action: "Rebalance USDC from Aave to Aerodrome AERO/USDC pool",
    reason: "APY delta of 12.4% detected. Risk score: Low.",
    expectedApy: 18.2,
    currentApy: 5.84,
    riskLevel: "Low",
    expiresAt: Date.now() + 3600000 * 4,
  },
  {
    id: 2,
    action: "Increase WETH position in Uniswap V3 range 2400-2800",
    reason: "Volatility signals indicate favorable range compression.",
    expectedApy: 15.8,
    currentApy: 12.4,
    riskLevel: "Medium",
    expiresAt: Date.now() + 3600000 * 6,
  },
  {
    id: 3,
    action: "Emergency exit cbETH position due to upcoming upgrade",
    reason: "Coinbase announced cbETH v2 migration in 48h.",
    expectedApy: 0,
    currentApy: 3.8,
    riskLevel: "High",
    expiresAt: Date.now() + 3600000 * 2,
  },
];

// ── Transaction History ──
const TX_HISTORY = Array.from({ length: 20 }, (_, i) => ({
  id: generateTxHash(),
  type: ["Deposit", "Withdraw", "Yield Harvest", "Rebalance", "Fee"][i % 5],
  protocol: ["Aave V3", "Uniswap V3", "Aerodrome"][i % 3],
  amount: ["+5,000 USDC", "-2,000 USDC", "+145 USDC", "+0 WETH", "-50 USDC"][i % 5],
  usd: [5000, -2000, 145, 0, -50][i % 5],
  timestamp: Date.now() - i * 3600000 * 4,
  status: "Confirmed",
}));

export default function VaultPage() {
  const [activeTab, setActiveTab] = useState<"deposit" | "withdraw">("deposit");
  const [selectedToken, setSelectedToken] = useState(TOKENS[0]);
  const [amount, setAmount] = useState("");
  const [stopLoss, setStopLoss] = useState(15);
  const [takeProfit, setTakeProfit] = useState(100);
  const [showEmergency, setShowEmergency] = useState(false);
  const [emergencyStep, setEmergencyStep] = useState(0);
  const [txPage, setTxPage] = useState(0);
  const [walletConnected, setWalletConnected] = useState(false);

  const TX_PER_PAGE = 7;
  const totalDeposits = POSITIONS.reduce((s, p) => s + p.deposited, 0);
  const avgApy = POSITIONS.reduce((s, p) => s + p.apy * (p.deposited / totalDeposits), 0);
  const pendingRewards = 1847;

  const handleEmergencyConfirm = () => {
    if (emergencyStep === 0) {
      setEmergencyStep(1);
    } else {
      setShowEmergency(false);
      setEmergencyStep(0);
    }
  };

  const paginatedTx = TX_HISTORY.slice(txPage * TX_PER_PAGE, (txPage + 1) * TX_PER_PAGE);
  const totalPages = Math.ceil(TX_HISTORY.length / TX_PER_PAGE);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Navbar />
      <main className="pt-20 pb-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <motion.div variants={containerVariants} initial="hidden" animate="show">
          {/* ── Header ── */}
          <motion.div variants={itemVariants} className="mb-8">
            <h1 className="text-3xl font-bold text-white flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-violet-500 to-purple-500 flex items-center justify-center">
                <Landmark className="h-5 w-5 text-white" />
              </div>
              User Vault
            </h1>
            <p className="text-slate-400 mt-1">Manage deposits, yield positions, and risk settings</p>
          </motion.div>

          {/* ── Wallet Connect Banner ── */}
          {!walletConnected && (
            <motion.div
              variants={itemVariants}
              className="mb-8 rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-8 flex flex-col items-center text-center"
            >
              <div className="h-16 w-16 rounded-2xl bg-emerald-600 flex items-center justify-center mb-4 shadow-lg shadow-emerald-600/20">
                <Wallet className="h-8 w-8 text-white" />
              </div>
              <h2 className="text-xl font-semibold text-white mb-2">Connect Your Wallet</h2>
              <p className="text-slate-400 mb-6 max-w-md">
                Connect your wallet to view your vault balance, manage positions, and approve agent proposals.
              </p>
              <button
                onClick={() => setWalletConnected(true)}
                className="px-6 py-3 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-500 transition-all shadow-lg shadow-emerald-600/20 hover:shadow-emerald-500/30"
              >
                Connect Wallet
              </button>
            </motion.div>
          )}

          {/* ── Balance Cards ── */}
          <motion.div variants={containerVariants} className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
            <motion.div variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <div className="flex items-center gap-2 mb-3">
                <div className="h-8 w-8 rounded-lg bg-emerald-600/10 flex items-center justify-center">
                  <Wallet className="h-4 w-4 text-emerald-400" />
                </div>
                <span className="text-sm text-slate-400">Total Deposits</span>
              </div>
              <motion.p
                className="text-3xl font-bold text-white tabular-nums"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.3, type: "spring" }}
              >
                {formatUsd(totalDeposits)}
              </motion.p>
              <p className="text-xs text-slate-500 mt-1">Across 3 protocols</p>
            </motion.div>

            <motion.div variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <div className="flex items-center gap-2 mb-3">
                <div className="h-8 w-8 rounded-lg bg-cyan-600/10 flex items-center justify-center">
                  <TrendingUp className="h-4 w-4 text-cyan-400" />
                </div>
                <span className="text-sm text-slate-400">Available Yield</span>
              </div>
              <p className="text-3xl font-bold text-white tabular-nums">{avgApy.toFixed(1)}%</p>
              <p className="text-xs text-slate-500 mt-1">Weighted average APY</p>
            </motion.div>

            <motion.div variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <div className="flex items-center gap-2 mb-3">
                <div className="h-8 w-8 rounded-lg bg-amber-600/10 flex items-center justify-center">
                  <Clock className="h-4 w-4 text-amber-400" />
                </div>
                <span className="text-sm text-slate-400">Pending Rewards</span>
              </div>
              <p className="text-3xl font-bold text-white tabular-nums">{formatUsd(pendingRewards)}</p>
              <p className="text-xs text-slate-500 mt-1">Ready to harvest</p>
            </motion.div>
          </motion.div>

          {/* ── Deposit/Withdraw + Positions Grid ── */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 mb-8">
            {/* Deposit/Withdraw Panel */}
            <motion.section variants={itemVariants} className="lg:col-span-2 rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              {/* Tabs */}
              <div className="flex rounded-lg bg-slate-800/50 p-1 mb-6">
                {(["deposit", "withdraw"] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    className={cn(
                      "flex-1 py-2 rounded-md text-sm font-medium transition-all capitalize",
                      activeTab === tab
                        ? "bg-emerald-600 text-white shadow-md"
                        : "text-slate-400 hover:text-slate-200"
                    )}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              {/* Token Selector */}
              <label className="text-sm text-slate-400 mb-2 block">Select Token</label>
              <div className="relative mb-4">
                <button className="w-full flex items-center justify-between rounded-xl bg-slate-800/50 border border-slate-700/50 px-4 py-3 hover:border-slate-600/50 transition-colors">
                  <div className="flex items-center gap-3">
                    <div className="h-8 w-8 rounded-full bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center text-xs font-bold text-white">
                      {selectedToken.symbol[0]}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">{selectedToken.symbol}</p>
                      <p className="text-xs text-slate-500">{selectedToken.name}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm text-white">{selectedToken.balance.toLocaleString()}</p>
                    <p className="text-xs text-slate-500">{formatUsd(selectedToken.balance * selectedToken.price)}</p>
                  </div>
                </button>
              </div>

              {/* Amount Input */}
              <label className="text-sm text-slate-400 mb-2 block">Amount</label>
              <div className="relative mb-4">
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-xl bg-slate-800/50 border border-slate-700/50 px-4 py-3 text-lg font-semibold text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500/50 tabular-nums"
                />
                <button
                  onClick={() => setAmount(String(selectedToken.balance))}
                  className="absolute right-3 top-1/2 -translate-y-1/2 px-3 py-1 rounded-md bg-slate-700/50 text-xs font-medium text-emerald-400 hover:bg-slate-700 transition-colors"
                >
                  MAX
                </button>
              </div>

              {/* Quick Select */}
              <div className="flex gap-2 mb-6">
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    onClick={() => setAmount(String((selectedToken.balance * pct / 100).toFixed(4)))}
                    className="flex-1 py-1.5 rounded-lg bg-slate-800/50 border border-slate-700/50 text-xs font-medium text-slate-400 hover:text-white hover:border-slate-600/50 transition-colors"
                  >
                    {pct}%
                  </button>
                ))}
              </div>

              {/* Submit */}
              <button
                className={cn(
                  "w-full py-3 rounded-xl font-semibold transition-all shadow-lg",
                  activeTab === "deposit"
                    ? "bg-emerald-600 text-white hover:bg-emerald-500 shadow-emerald-600/20 hover:shadow-emerald-500/30"
                    : "bg-rose-600 text-white hover:bg-rose-500 shadow-rose-600/20 hover:shadow-rose-500/30"
                )}
              >
                {activeTab === "deposit" ? "Deposit" : "Withdraw"} {selectedToken.symbol}
              </button>

              <p className="text-xs text-slate-500 mt-3 text-center">
                Estimated APY: <span className="text-emerald-400 font-semibold">{selectedToken.apy}%</span>
              </p>
            </motion.section>

            {/* Positions */}
            <motion.section variants={itemVariants} className="lg:col-span-3 rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-emerald-400" /> Active Positions
              </h2>
              <div className="space-y-3">
                {POSITIONS.map((pos, i) => {
                  const Icon = pos.icon;
                  return (
                    <motion.div
                      key={pos.protocol}
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: i * 0.1 }}
                      className="rounded-xl border border-slate-800/60 bg-slate-800/30 p-4 hover:border-slate-700/60 transition-all group"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className={cn("h-10 w-10 rounded-lg bg-gradient-to-br flex items-center justify-center", pos.color)}>
                            <Icon className="h-5 w-5 text-white" />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-white">{pos.protocol}</p>
                            <p className="text-xs text-slate-500">{pos.tokens}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-semibold text-white">{formatUsd(pos.deposited)}</p>
                          <p className="text-xs text-emerald-400">{pos.apy}% APY</p>
                        </div>
                      </div>
                      <div className="mt-3">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-slate-500">Pool share</span>
                          <span className="text-slate-400">{pos.share.toFixed(1)}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <motion.div
                            className={cn("h-full rounded-full bg-gradient-to-r", pos.color)}
                            initial={{ width: 0 }}
                            animate={{ width: `${pos.share}%` }}
                            transition={{ duration: 0.8, delay: i * 0.1 }}
                          />
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </motion.section>
          </div>

          {/* ── Risk Settings + Proposals Grid ── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
            {/* Risk Settings */}
            <motion.section variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                <Settings2 className="h-5 w-5 text-violet-400" /> Risk Settings
              </h2>

              {/* Stop Loss */}
              <div className="mb-6">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm text-slate-300 flex items-center gap-1.5">
                    <ArrowDownRight className="h-4 w-4 text-rose-400" />
                    Stop Loss
                  </label>
                  <span className="text-sm font-semibold text-rose-400">{stopLoss}%</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={50}
                  value={stopLoss}
                  onChange={(e) => setStopLoss(Number(e.target.value))}
                  className="w-full h-2 rounded-full bg-slate-800 accent-rose-500 cursor-pointer"
                />
                <div className="flex justify-between text-xs text-slate-500 mt-1">
                  <span>1%</span>
                  <span>50%</span>
                </div>
              </div>

              {/* Take Profit */}
              <div className="mb-6">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm text-slate-300 flex items-center gap-1.5">
                    <ArrowUpRight className="h-4 w-4 text-emerald-400" />
                    Take Profit
                  </label>
                  <span className="text-sm font-semibold text-emerald-400">{takeProfit}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={500}
                  step={10}
                  value={takeProfit}
                  onChange={(e) => setTakeProfit(Number(e.target.value))}
                  className="w-full h-2 rounded-full bg-slate-800 accent-emerald-500 cursor-pointer"
                />
                <div className="flex justify-between text-xs text-slate-500 mt-1">
                  <span>10%</span>
                  <span>500%</span>
                </div>
              </div>

              {/* Emergency Withdrawal */}
              <div className="pt-4 border-t border-slate-800/60">
                <button
                  onClick={() => setShowEmergency(true)}
                  className="w-full py-3 rounded-xl bg-rose-600/10 border border-rose-500/20 text-rose-400 font-semibold hover:bg-rose-600/20 hover:border-rose-500/40 transition-all flex items-center justify-center gap-2"
                >
                  <AlertTriangle className="h-4 w-4" />
                  Emergency Withdrawal
                </button>
              </div>
            </motion.section>

            {/* Pending Proposals */}
            <motion.section variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-amber-400" /> Pending Agent Proposals
              </h2>
              <div className="space-y-3">
                {PROPOSALS.map((proposal) => (
                  <div
                    key={proposal.id}
                    className={cn(
                      "rounded-xl border p-4 transition-all",
                      proposal.riskLevel === "High"
                        ? "border-rose-500/20 bg-rose-500/5"
                        : proposal.riskLevel === "Medium"
                        ? "border-amber-500/20 bg-amber-500/5"
                        : "border-slate-800/60 bg-slate-800/30"
                    )}
                  >
                    <div className="flex items-start justify-between mb-2">
                      <p className="text-sm font-medium text-white flex-1 mr-2">{proposal.action}</p>
                      <span
                        className={cn(
                          "shrink-0 px-2 py-0.5 rounded-full text-xs font-medium",
                          proposal.riskLevel === "High"
                            ? "bg-rose-500/10 text-rose-400"
                            : proposal.riskLevel === "Medium"
                            ? "bg-amber-500/10 text-amber-400"
                            : "bg-emerald-500/10 text-emerald-400"
                        )}
                      >
                        {proposal.riskLevel}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mb-3">{proposal.reason}</p>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-3 text-xs">
                        <span className="text-slate-500">
                          Current: <span className="text-slate-300">{proposal.currentApy}%</span>
                        </span>
                        {proposal.expectedApy > 0 && (
                          <>
                            <ArrowUpRight className="h-3 w-3 text-emerald-400" />
                            <span className="text-slate-500">
                              Expected: <span className="text-emerald-400 font-semibold">{proposal.expectedApy}%</span>
                            </span>
                          </>
                        )}
                      </div>
                      <span className="text-xs text-slate-600">
                        Expires {formatTimestamp(proposal.expiresAt)}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <button className="flex-1 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 transition-colors flex items-center justify-center gap-1.5">
                        <ThumbsUp className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button className="flex-1 py-2 rounded-lg bg-slate-800 text-slate-300 text-sm font-medium hover:bg-slate-700 transition-colors flex items-center justify-center gap-1.5">
                        <ThumbsDown className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </motion.section>
          </div>

          {/* ── Transaction History ── */}
          <motion.section variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 overflow-hidden">
            <div className="p-6 pb-4">
              <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                <History className="h-5 w-5 text-cyan-400" /> Transaction History
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-800/60">
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Type</th>
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Protocol</th>
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Amount</th>
                    <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">USD</th>
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Time</th>
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedTx.map((tx, i) => (
                    <motion.tr
                      key={tx.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: i * 0.03 }}
                      className="border-b border-slate-800/40 hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <span className={cn(
                          "inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium",
                          tx.type === "Deposit" && "bg-emerald-500/10 text-emerald-400",
                          tx.type === "Withdraw" && "bg-rose-500/10 text-rose-400",
                          tx.type === "Yield Harvest" && "bg-cyan-500/10 text-cyan-400",
                          tx.type === "Rebalance" && "bg-violet-500/10 text-violet-400",
                          tx.type === "Fee" && "bg-slate-700 text-slate-300",
                        )}>
                          {tx.type}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm text-slate-300">{tx.protocol}</td>
                      <td className="px-4 py-3 text-sm font-medium text-white">{tx.amount}</td>
                      <td className={cn("px-4 py-3 text-sm text-right font-medium", tx.usd >= 0 ? "text-emerald-400" : "text-rose-400")}>
                        {tx.usd >= 0 ? "+" : ""}{formatUsd(tx.usd)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{formatTimestamp(tx.timestamp)}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                          <Check className="h-3 w-3" /> Confirmed
                        </span>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-800/60">
              <p className="text-xs text-slate-500">Page {txPage + 1} of {totalPages}</p>
              <div className="flex gap-2">
                <button
                  onClick={() => setTxPage(Math.max(0, txPage - 1))}
                  disabled={txPage === 0}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/50 text-slate-400 hover:bg-slate-700/50 disabled:opacity-30 transition-colors"
                >
                  Previous
                </button>
                <button
                  onClick={() => setTxPage(Math.min(totalPages - 1, txPage + 1))}
                  disabled={txPage === totalPages - 1}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/50 text-slate-400 hover:bg-slate-700/50 disabled:opacity-30 transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          </motion.section>
        </motion.div>
      </main>

      {/* ── Emergency Withdrawal Modal ── */}
      <AnimatePresence>
        {showEmergency && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-slate-900 p-6 shadow-2xl"
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="h-10 w-10 rounded-full bg-rose-500/10 flex items-center justify-center">
                  <AlertTriangle className="h-5 w-5 text-rose-400" />
                </div>
                <h3 className="text-lg font-semibold text-white">Emergency Withdrawal</h3>
              </div>

              {emergencyStep === 0 ? (
                <>
                  <p className="text-sm text-slate-400 mb-4">
                    This will withdraw <strong className="text-white">all</strong> your funds from all protocols immediately.
                    This action cannot be undone and may incur gas fees and slippage.
                  </p>
                  <div className="rounded-xl bg-rose-500/5 border border-rose-500/10 p-3 mb-6">
                    <p className="text-xs text-rose-400 flex items-center gap-1.5">
                      <Info className="h-3.5 w-3.5" />
                      Estimated loss from slippage: ~0.5-2%
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <button
                      onClick={() => setShowEmergency(false)}
                      className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-sm font-medium hover:bg-slate-700 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleEmergencyConfirm}
                      className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-medium hover:bg-rose-500 transition-colors"
                    >
                      I Understand, Continue
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm text-slate-400 mb-4">
                    Please confirm once more. Type <strong className="text-white font-mono">WITHDRAW ALL</strong> below to execute.
                  </p>
                  <input
                    type="text"
                    placeholder="WITHDRAW ALL"
                    className="w-full rounded-xl bg-slate-800/50 border border-slate-700/50 px-4 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-rose-500/50 mb-6"
                  />
                  <div className="flex gap-3">
                    <button
                      onClick={() => { setShowEmergency(false); setEmergencyStep(0); }}
                      className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-sm font-medium hover:bg-slate-700 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleEmergencyConfirm}
                      className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-medium hover:bg-rose-500 transition-colors"
                    >
                      Confirm Emergency Exit
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
