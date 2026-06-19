"use client";

import { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { Navbar } from "@/components/navbar";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import {
  formatUsd,
  formatPercent,
  formatTimestamp,
  truncateTxHash,
  getBasescanTxUrl,
  generateTxHash,
} from "@/lib/utils";
import { cn } from "@/lib/utils";
import {
  TrendingUp,
  TrendingDown,
  Download,
  Trophy,
  Filter,
  ArrowUpRight,
  ArrowDownRight,
  Activity,
  Target,
  Percent,
  AlertTriangle,
  Zap,
  Clock,
  ChevronDown,
} from "lucide-react";

// ── Animation Variants ──
const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.07, delayChildren: 0.1 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 280, damping: 22 } },
};

// ── Mock Data ──
const CHART_DATA = Array.from({ length: 90 }, (_, i) => {
  const day = i + 1;
  const baseReturn = 1 + day * 0.003 + Math.sin(day * 0.15) * 0.02;
  const agentReturn = baseReturn * (1 + Math.sin(day * 0.1) * 0.015 + day * 0.0025);
  const buyHoldReturn = baseReturn * (1 + Math.sin(day * 0.08) * 0.03 + day * 0.001);
  return {
    day: `Day ${day}`,
    agent: Number(agentReturn.toFixed(4)),
    buyHold: Number(buyHoldReturn.toFixed(4)),
  };
});

const TRADES = Array.from({ length: 50 }, (_, i) => {
  const pnl = (Math.random() - 0.3) * 500;
  return {
    id: generateTxHash(),
    strategy: ["Arbitrage", "Yield Farm", "Momentum", "Mean Reversion", "Breakout"][i % 5],
    token: ["ETH", "USDC", "cbETH", "AERO", "BRETT"][i % 5],
    entry: Number((2000 + Math.random() * 1000).toFixed(2)),
    exit: Number((2000 + Math.random() * 1200).toFixed(2)),
    pnl,
    pnlPercent: Number(((pnl / 2500) * 100).toFixed(2)),
    size: Number((Math.random() * 10 + 0.5).toFixed(4)),
    timestamp: Date.now() - i * 1800000,
    status: Math.random() > 0.1 ? "Closed" : "Open",
  };
});

const LEADERBOARD = [
  { rank: 1, name: "SentinelOS", returns: 32.4, trades: 284, winRate: 78, sharpe: 2.1, isSentinel: true },
  { rank: 2, name: "AlphaBot_v3", returns: 28.1, trades: 412, winRate: 71, sharpe: 1.8, isSentinel: false },
  { rank: 3, name: "YieldHunter_x", returns: 24.7, trades: 356, winRate: 68, sharpe: 1.6, isSentinel: false },
  { rank: 4, name: "DeFiGuardian", returns: 21.3, trades: 198, winRate: 65, sharpe: 1.5, isSentinel: false },
  { rank: 5, name: "WhaleWatcher", returns: 18.9, trades: 267, winRate: 62, sharpe: 1.4, isSentinel: false },
  { rank: 6, name: "VaultKeeper", returns: 15.2, trades: 145, winRate: 58, sharpe: 1.2, isSentinel: false },
  { rank: 7, name: "MomentumBot", returns: 12.8, trades: 389, winRate: 55, sharpe: 1.0, isSentinel: false },
];

// ── Animated Counter ──
function AnimatedCounter({ value, prefix = "", suffix = "", decimals = 0 }: {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}) {
  const [display, setDisplay] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);
  const hasAnimated = useRef(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !hasAnimated.current) {
          hasAnimated.current = true;
          const duration = 1200;
          const start = performance.now();
          const animate = (now: number) => {
            const elapsed = now - start;
            const progress = Math.min(elapsed / duration, 1);
            const eased = 1 - Math.pow(1 - progress, 3);
            setDisplay(value * eased);
            if (progress < 1) requestAnimationFrame(animate);
          };
          requestAnimationFrame(animate);
        }
      },
      { threshold: 0.5 }
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [value]);

  return (
    <span ref={ref}>
      {prefix}{display.toFixed(decimals)}{suffix}
    </span>
  );
}

// ── Stats Card ──
function StatCard({
  title,
  value,
  prefix,
  suffix,
  decimals = 0,
  icon: Icon,
  color,
  subtext,
}: {
  title: string;
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  icon: React.ElementType;
  color: string;
  subtext: string;
}) {
  return (
    <motion.div
      variants={itemVariants}
      className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6 hover:border-slate-700/60 transition-all group"
    >
      <div className="flex items-center justify-between mb-4">
        <div className={cn("h-10 w-10 rounded-xl flex items-center justify-center", color)}>
          <Icon className="h-5 w-5 text-white" />
        </div>
        <span className="text-xs text-slate-500">{subtext}</span>
      </div>
      <p className="text-sm text-slate-400 mb-1">{title}</p>
      <p className="text-3xl font-bold text-white tabular-nums">
        <AnimatedCounter value={value} prefix={prefix} suffix={suffix} decimals={decimals} />
      </p>
    </motion.div>
  );
}

// ── Custom Chart Tooltip ──
function ChartTooltip({ active, payload, label }: any) {
  if (!active || !payload) return null;
  return (
    <div className="rounded-lg border border-slate-700/50 bg-slate-900/95 px-4 py-3 shadow-xl">
      <p className="text-xs text-slate-500 mb-1.5">{label}</p>
      {payload.map((p: any, i: number) => (
        <div key={i} className="flex items-center gap-2">
          <div className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: p.color }} />
          <span className="text-xs text-slate-400">{p.name}:</span>
          <span className="text-sm font-semibold text-white">{formatPercent((p.value - 1) * 100)}</span>
        </div>
      ))}
    </div>
  );
}

export default function AlphaPage() {
  const [timeRange, setTimeRange] = useState<"7d" | "30d" | "90d" | "All">("30d");
  const [strategyFilter, setStrategyFilter] = useState("All");
  const [tokenFilter, setTokenFilter] = useState("All");
  const [tradePage, setTradePage] = useState(0);

  const TRADES_PER_PAGE = 10;

  const filteredData = (() => {
    const rangeMap = { "7d": 7, "30d": 30, "90d": 90, All: 90 };
    const days = rangeMap[timeRange];
    return CHART_DATA.slice(0, days);
  })();

  const filteredTrades = TRADES.filter((t) => {
    if (strategyFilter !== "All" && t.strategy !== strategyFilter) return false;
    if (tokenFilter !== "All" && t.token !== tokenFilter) return false;
    return true;
  });

  const paginatedTrades = filteredTrades.slice(
    tradePage * TRADES_PER_PAGE,
    (tradePage + 1) * TRADES_PER_PAGE
  );
  const totalPages = Math.ceil(filteredTrades.length / TRADES_PER_PAGE);

  const handleExportCSV = () => {
    const headers = ["ID", "Strategy", "Token", "Entry", "Exit", "PnL", "PnL%", "Size", "Status", "Time"];
    const rows = filteredTrades.map((t) => [
      t.id, t.strategy, t.token, t.entry, t.exit, t.pnl, t.pnlPercent, t.size, t.status,
      new Date(t.timestamp).toISOString(),
    ]);
    const csv = [headers, ...rows].map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sentinelos-alpha-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Navbar />
      <main className="pt-20 pb-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <motion.div variants={containerVariants} initial="hidden" animate="show">
          {/* ── Header ── */}
          <motion.div variants={itemVariants} className="mb-8">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold text-white flex items-center gap-3">
                  <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center">
                    <TrendingUp className="h-5 w-5 text-white" />
                  </div>
                  Proof of Alpha
                </h1>
                <p className="text-slate-400 mt-1">Track SentinelOS trading performance and verified returns</p>
              </div>
              <button
                onClick={handleExportCSV}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800/50 border border-slate-700/50 text-sm font-medium text-slate-300 hover:bg-slate-700/50 hover:text-white transition-colors"
              >
                <Download className="h-4 w-4" />
                Export CSV
              </button>
            </div>
          </motion.div>

          {/* ── Stats Cards ── */}
          <motion.div variants={containerVariants} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            <StatCard
              title="Win Rate"
              value={78}
              suffix="%"
              icon={Target}
              color="bg-emerald-600"
              subtext="All time"
            />
            <StatCard
              title="Total Profit"
              value={12450}
              prefix="+$"
              icon={TrendingUp}
              color="bg-cyan-600"
              subtext="Cumulative"
            />
            <StatCard
              title="Sharpe Ratio"
              value={2.1}
              decimals={1}
              icon={Zap}
              color="bg-violet-600"
              subtext="Risk-adjusted"
            />
            <StatCard
              title="Max Drawdown"
              value={-8.3}
              suffix="%"
              decimals={1}
              icon={AlertTriangle}
              color="bg-amber-600"
              subtext="Worst peak-to-trough"
            />
          </motion.div>

          {/* ── Filters ── */}
          <motion.div variants={itemVariants} className="mb-6 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 bg-slate-800/50 border border-slate-700/50 rounded-lg p-1">
              {(["7d", "30d", "90d", "All"] as const).map((range) => (
                <button
                  key={range}
                  onClick={() => setTimeRange(range)}
                  className={cn(
                    "px-3 py-1.5 rounded-md text-sm font-medium transition-all",
                    timeRange === range
                      ? "bg-emerald-600 text-white shadow-md"
                      : "text-slate-400 hover:text-slate-200"
                  )}
                >
                  {range}
                </button>
              ))}
            </div>

            <div className="relative">
              <select
                value={strategyFilter}
                onChange={(e) => setStrategyFilter(e.target.value)}
                className="appearance-none bg-slate-800/50 border border-slate-700/50 rounded-lg pl-3 pr-8 py-1.5 text-sm text-slate-300 focus:outline-none focus:border-emerald-500/50"
              >
                <option value="All">All Strategies</option>
                <option>Arbitrage</option>
                <option>Yield Farm</option>
                <option>Momentum</option>
                <option>Mean Reversion</option>
                <option>Breakout</option>
              </select>
              <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 pointer-events-none" />
            </div>

            <div className="relative">
              <select
                value={tokenFilter}
                onChange={(e) => setTokenFilter(e.target.value)}
                className="appearance-none bg-slate-800/50 border border-slate-700/50 rounded-lg pl-3 pr-8 py-1.5 text-sm text-slate-300 focus:outline-none focus:border-emerald-500/50"
              >
                <option value="All">All Tokens</option>
                <option>ETH</option>
                <option>USDC</option>
                <option>cbETH</option>
                <option>AERO</option>
                <option>BRETT</option>
              </select>
              <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 pointer-events-none" />
            </div>
          </motion.div>

          {/* ── Cumulative Returns Chart ── */}
          <motion.section variants={itemVariants} className="mb-8 rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <Activity className="h-5 w-5 text-emerald-400" /> Cumulative Returns
            </h2>
            <div className="h-[360px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={filteredData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="agentGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="buyHoldGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#64748b" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#64748b" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="day"
                    stroke="#475569"
                    tick={{ fill: "#64748b", fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    interval={Math.floor(filteredData.length / 8)}
                  />
                  <YAxis
                    stroke="#475569"
                    tick={{ fill: "#64748b", fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `${((v - 1) * 100).toFixed(0)}%`}
                    domain={["auto", "auto"]}
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend
                    formatter={(value) => <span className="text-xs text-slate-400">{value}</span>}
                  />
                  <Area
                    type="monotone"
                    dataKey="agent"
                    name="SentinelOS"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    fill="url(#agentGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="buyHold"
                    name="Buy & Hold"
                    stroke="#64748b"
                    strokeWidth={1.5}
                    strokeDasharray="5 5"
                    fill="url(#buyHoldGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </motion.section>

          {/* ── Leaderboard ── */}
          <motion.section variants={itemVariants} className="mb-8 rounded-2xl border border-slate-800/60 bg-slate-900/50 overflow-hidden">
            <div className="p-6 pb-4">
              <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                <Trophy className="h-5 w-5 text-amber-400" /> Agent Leaderboard
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-800/60">
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3">Rank</th>
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3">Agent</th>
                    <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3">Returns</th>
                    <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3">Trades</th>
                    <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3">Win Rate</th>
                    <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3">Sharpe</th>
                  </tr>
                </thead>
                <tbody>
                  {LEADERBOARD.map((agent) => (
                    <motion.tr
                      key={agent.rank}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: agent.rank * 0.05 }}
                      className={cn(
                        "border-b border-slate-800/40 transition-colors",
                        agent.isSentinel ? "bg-emerald-500/5" : "hover:bg-slate-800/30"
                      )}
                    >
                      <td className="px-6 py-3.5">
                        <span className={cn(
                          "inline-flex items-center justify-center h-7 w-7 rounded-lg text-sm font-bold",
                          agent.rank === 1 ? "bg-amber-500/10 text-amber-400" :
                          agent.rank === 2 ? "bg-slate-400/10 text-slate-300" :
                          agent.rank === 3 ? "bg-orange-500/10 text-orange-400" :
                          "text-slate-500"
                        )}>
                          {agent.rank}
                        </span>
                      </td>
                      <td className="px-6 py-3.5">
                        <span className={cn("text-sm font-semibold", agent.isSentinel ? "text-emerald-400" : "text-white")}>
                          {agent.name}
                          {agent.isSentinel && (
                            <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              SentinelOS
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-right text-sm font-semibold text-emerald-400">
                        +{agent.returns.toFixed(1)}%
                      </td>
                      <td className="px-6 py-3.5 text-right text-sm text-slate-400">
                        {agent.trades.toLocaleString()}
                      </td>
                      <td className="px-6 py-3.5 text-right text-sm text-slate-300">
                        {agent.winRate}%
                      </td>
                      <td className="px-6 py-3.5 text-right text-sm text-slate-300">
                        {agent.sharpe.toFixed(1)}
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.section>

          {/* ── Trade Feed ── */}
          <motion.section variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 overflow-hidden">
            <div className="p-6 pb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                <Activity className="h-5 w-5 text-cyan-400" /> Trade Feed
              </h2>
              <span className="text-xs text-slate-500">{filteredTrades.length} trades</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-800/60">
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Strategy</th>
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Token</th>
                    <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Size</th>
                    <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Entry</th>
                    <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Exit</th>
                    <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">P&L</th>
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Time</th>
                    <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedTrades.map((trade, i) => (
                    <motion.tr
                      key={trade.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: i * 0.02 }}
                      className="border-b border-slate-800/40 hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-800/50 text-xs font-medium text-slate-300">
                          <Filter className="h-3 w-3 text-slate-500" />
                          {trade.strategy}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm font-medium text-white">{trade.token}</td>
                      <td className="px-4 py-3 text-sm text-slate-400 text-right">{trade.size}</td>
                      <td className="px-4 py-3 text-sm text-slate-400 text-right">${trade.entry.toLocaleString()}</td>
                      <td className="px-4 py-3 text-sm text-slate-400 text-right">${trade.exit.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {trade.pnl >= 0 ? (
                            <ArrowUpRight className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <ArrowDownRight className="h-3.5 w-3.5 text-rose-400" />
                          )}
                          <span className={cn("text-sm font-semibold", trade.pnl >= 0 ? "text-emerald-400" : "text-rose-400")}>
                            {formatUsd(trade.pnl)}
                          </span>
                          <span className={cn("text-xs", trade.pnlPercent >= 0 ? "text-emerald-500/60" : "text-rose-500/60")}>
                            {trade.pnlPercent >= 0 ? "+" : ""}{trade.pnlPercent.toFixed(2)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        <div className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatTimestamp(trade.timestamp)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn(
                          "inline-flex px-2 py-0.5 rounded-full text-xs font-medium",
                          trade.status === "Open"
                            ? "bg-cyan-500/10 text-cyan-400"
                            : "bg-slate-800 text-slate-400"
                        )}>
                          {trade.status}
                        </span>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Pagination */}
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-800/60">
              <p className="text-xs text-slate-500">
                Page {tradePage + 1} of {totalPages}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setTradePage(Math.max(0, tradePage - 1))}
                  disabled={tradePage === 0}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/50 text-slate-400 hover:bg-slate-700/50 disabled:opacity-30 transition-colors"
                >
                  Previous
                </button>
                <button
                  onClick={() => setTradePage(Math.min(totalPages - 1, tradePage + 1))}
                  disabled={tradePage === totalPages - 1}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/50 text-slate-400 hover:bg-slate-700/50 disabled:opacity-30 transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          </motion.section>
        </motion.div>
      </main>
    </div>
  );
}
