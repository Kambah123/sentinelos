"use client";

import { useState, useEffect, useRef } from "react";
import { motion, useInView, AnimatePresence } from "framer-motion";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  Shield,
  Zap,
  Clock,
  TrendingUp,
  TrendingDown,
  ExternalLink,
  Wallet,
  Activity,
  Bot,
  Globe,
  Lock,
  BarChart3,
  ChevronRight,
  Sparkles,
  Cpu,
  Eye,
  Network,
  CpuIcon,
  DollarSign,
  Users,
  Layers,
  Radio,
  CircleDot,
} from "lucide-react";
import { ConnectButton } from "@rainbow-me/rainbowkit";

import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableCell,
  TableHead,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  formatUSD,
  formatNumber,
  formatTimestamp,
  shortenTxHash,
  getBasescanUrl,
} from "@/lib/utils";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface Execution {
  txHash: string;
  action: string;
  pnl: number;
  gasCost: number;
  timestamp: string;
  status: "success" | "failed";
}

interface ACPService {
  id: string;
  name: string;
  description: string;
  icon: React.ReactNode;
  price: string;
  category: string;
}

interface TVLDataPoint {
  date: string;
  tvl: number;
  cumulativeFees: number;
}

/* ------------------------------------------------------------------ */
/*  Sample Data                                                        */
/* ------------------------------------------------------------------ */

const TVL_DATA_7D: TVLDataPoint[] = [
  { date: "Mon", tvl: 142500, cumulativeFees: 1250 },
  { date: "Tue", tvl: 158200, cumulativeFees: 1890 },
  { date: "Wed", tvl: 151800, cumulativeFees: 2340 },
  { date: "Thu", tvl: 172400, cumulativeFees: 3120 },
  { date: "Fri", tvl: 189100, cumulativeFees: 3980 },
  { date: "Sat", tvl: 195600, cumulativeFees: 4560 },
  { date: "Sun", tvl: 210340, cumulativeFees: 5230 },
];

const TVL_DATA_30D: TVLDataPoint[] = Array.from({ length: 30 }, (_, i) => {
  const day = i + 1;
  const base = 100000 + Math.sin(day * 0.3) * 30000 + day * 3500;
  return {
    date: `D${day}`,
    tvl: Math.round(base),
    cumulativeFees: Math.round(day * 180 + Math.sin(day * 0.5) * 500),
  };
});

const TVL_DATA_90D: TVLDataPoint[] = Array.from({ length: 90 }, (_, i) => {
  const day = i + 1;
  const base = 80000 + Math.sin(day * 0.1) * 25000 + day * 1400;
  return {
    date: `D${day}`,
    tvl: Math.round(base),
    cumulativeFees: Math.round(day * 60 + Math.sin(day * 0.2) * 300),
  };
});

const RECENT_EXECUTIONS: Execution[] = [
  {
    txHash: "0x7a8f3c2e1d0b9a4c5e6f70819283a4b5c6d7e8f90a1b2c3d4e5f6071",
    action: "Token Swap (USDC → WETH)",
    pnl: 124.5,
    gasCost: 0.42,
    timestamp: "2024-01-15T14:23:08Z",
    status: "success",
  },
  {
    txHash: "0x1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6",
    action: "Liquidity Add (Uniswap V3)",
    pnl: -23.8,
    gasCost: 0.68,
    timestamp: "2024-01-15T13:45:22Z",
    status: "success",
  },
  {
    txHash: "0x3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8",
    action: "Yield Harvest (Aave)",
    pnl: 89.2,
    gasCost: 0.31,
    timestamp: "2024-01-15T12:18:45Z",
    status: "success",
  },
  {
    txHash: "0x5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a",
    action: "Options Roll (Lyra)",
    pnl: 312.75,
    gasCost: 0.55,
    timestamp: "2024-01-15T11:02:17Z",
    status: "success",
  },
  {
    txHash: "0x718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2",
    action: "Bridge Transfer (Base ↔ Arbitrum)",
    pnl: -5.2,
    gasCost: 1.24,
    timestamp: "2024-01-15T09:34:51Z",
    status: "success",
  },
  {
    txHash: "0x93a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4",
    action: "Leverage Adjust (Morpho)",
    pnl: 456.0,
    gasCost: 0.89,
    timestamp: "2024-01-15T08:12:33Z",
    status: "success",
  },
  {
    txHash: "0xa4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5",
    action: "Arb Execution (Balancer)",
    pnl: -67.4,
    gasCost: 0.73,
    timestamp: "2024-01-15T06:58:09Z",
    status: "failed",
  },
  {
    txHash: "0xb5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f6",
    action: "Stake Compound (Lido)",
    pnl: 23.15,
    gasCost: 0.28,
    timestamp: "2024-01-15T05:41:27Z",
    status: "success",
  },
];

const ACP_SERVICES: ACPService[] = [
  {
    id: "sentient-alpha",
    name: "Sentient Alpha",
    description:
      "Autonomous alpha-seeking agent that scans DEX liquidity pools, detects arbitrage opportunities, and executes MEV-protected trades.",
    icon: <Eye className="h-6 w-6" />,
    price: "0.05 ETH / month",
    category: "Alpha",
  },
  {
    id: "sentient-yield",
    name: "Sentient Yield",
    description:
      "Intelligent yield optimizer that auto-allocates across lending protocols to maximize APY with dynamic rebalancing.",
    icon: <TrendingUp className="h-6 w-6" />,
    price: "0.03 ETH / month",
    category: "Yield",
  },
  {
    id: "sentient-risk",
    name: "Sentient Risk",
    description:
      "Real-time risk management agent monitoring positions, managing liquidation thresholds, and executing hedges.",
    icon: <Shield className="h-6 w-6" />,
    price: "0.04 ETH / month",
    category: "Risk",
  },
  {
    id: "sentient-bridge",
    name: "Sentient Bridge",
    description:
      "Cross-chain execution agent for seamless asset bridging with optimal route selection and gas estimation.",
    icon: <Network className="h-6 w-6" />,
    price: "0.06 ETH / month",
    category: "Bridge",
  },
  {
    id: "sentient-perps",
    name: "Sentient Perps",
    description:
      "Perpetual futures trading agent with momentum detection, dynamic leverage, and automated stop management.",
    icon: <BarChart3 className="h-6 w-6" />,
    price: "0.08 ETH / month",
    category: "Derivatives",
  },
  {
    id: "sentient-govern",
    name: "Sentient Govern",
    description:
      "Governance participation agent that auto-votes on DAO proposals based on sentiment analysis and user preferences.",
    icon: <Globe className="h-6 w-6" />,
    price: "0.02 ETH / month",
    category: "Governance",
  },
];

/* ------------------------------------------------------------------ */
/*  Animation Helpers                                                  */
/* ------------------------------------------------------------------ */

function AnimatedCounter({
  value,
  prefix = "",
  suffix = "",
  decimals = 2,
  duration = 1.5,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  duration?: number;
}) {
  const [display, setDisplay] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);
  const isInView = useInView(ref, { once: true });

  useEffect(() => {
    if (!isInView) return;
    let start = 0;
    const startTime = performance.now();
    const animate = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / (duration * 1000), 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      start = eased * value;
      setDisplay(start);
      if (progress < 1) requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }, [isInView, value, duration]);

  return (
    <span ref={ref}>
      {prefix}
      {decimals > 0
        ? display.toLocaleString("en-US", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })
        : Math.round(display).toLocaleString()}
      {suffix}
    </span>
  );
}

const fadeInUp = {
  hidden: { opacity: 0, y: 20 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.08, duration: 0.5, ease: "easeOut" },
  }),
};

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.06, delayChildren: 0.1 },
  },
};

/* ------------------------------------------------------------------ */
/*  Chart Tooltip                                                      */
/* ------------------------------------------------------------------ */

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ value: number; dataKey: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900/95 px-4 py-3 shadow-xl backdrop-blur">
      <p className="mb-1 text-xs font-medium text-slate-400">{label}</p>
      {payload.map((p, i) => (
        <p key={i} className="text-sm font-semibold text-slate-100">
          {p.dataKey === "tvl" ? "TVL" : "Fees"}: {formatUSD(p.value)}
        </p>
      ))}
    </div>
  );
}

/* ================================================================== */
/*  MAIN PAGE COMPONENT                                                */
/* ================================================================== */

export default function DashboardPage() {
  const [tvlRange, setTvlRange] = useState<"7d" | "30d" | "90d">("7d");
  const [agentOnline] = useState(true);
  const [lastAction] = useState("2 mins ago");

  const tvlData =
    tvlRange === "7d" ? TVL_DATA_7D : tvlRange === "30d" ? TVL_DATA_30D : TVL_DATA_90D;

  const totalPnl = RECENT_EXECUTIONS.reduce((sum, e) => sum + e.pnl, 0);
  const successRate =
    (RECENT_EXECUTIONS.filter((e) => e.status === "success").length /
      RECENT_EXECUTIONS.length) *
    100;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50">
      {/* ── Top Navigation ─────────────────────────────── */}
      <motion.header
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-xl"
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 shadow-lg shadow-emerald-900/30">
              <Shield className="h-5 w-5 text-white" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-lg font-bold tracking-tight text-slate-100">
                SentinelOS
              </span>
              <Badge variant="accent" className="hidden text-[10px] sm:inline-flex">
                BETA
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden items-center gap-2 text-sm text-slate-400 md:flex">
              <CircleDot
                className={`h-3 w-3 ${agentOnline ? "animate-pulse text-emerald-400" : "text-rose-400"}`}
              />
              <span className="font-mono text-xs">
                {agentOnline ? "Agent Online" : "Agent Offline"}
              </span>
            </div>
            <ConnectButton
              showBalance={false}
              chainStatus="icon"
              accountStatus="address"
            />
          </div>
        </div>
      </motion.header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* ── Hero Section ────────────────────────────── */}
        <motion.section
          initial="hidden"
          animate="visible"
          variants={staggerContainer}
          className="mb-8"
        >
          <motion.div variants={fadeInUp} custom={0} className="mb-2">
            <h1 className="text-3xl font-bold tracking-tight text-slate-100 sm:text-4xl">
              Dashboard
            </h1>
            <p className="mt-1 text-slate-400">
              Autonomous AI Execution Agent on{" "}
              <span className="font-semibold text-emerald-400">Base</span>
            </p>
          </motion.div>
        </motion.section>

        {/* ── Stats Row ───────────────────────────────── */}
        <motion.section
          initial="hidden"
          animate="visible"
          variants={staggerContainer}
          className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4"
        >
          {[
            {
              label: "Total Value Locked",
              value: 210340,
              prefix: "$",
              decimals: 0,
              icon: <Lock className="h-5 w-5 text-emerald-400" />,
            },
            {
              label: "24h P&L",
              value: totalPnl,
              prefix: "$",
              decimals: 2,
              icon:
                totalPnl >= 0 ? (
                  <TrendingUp className="h-5 w-5 text-emerald-400" />
                ) : (
                  <TrendingDown className="h-5 w-5 text-rose-400" />
                ),
              isPnl: true,
            },
            {
              label: "Success Rate",
              value: successRate,
              suffix: "%",
              decimals: 1,
              icon: <Activity className="h-5 w-5 text-emerald-400" />,
            },
            {
              label: "Total Executions",
              value: 12847,
              suffix: "",
              decimals: 0,
              icon: <Zap className="h-5 w-5 text-amber-400" />,
            },
          ].map((stat, i) => (
            <motion.div key={stat.label} variants={fadeInUp} custom={i}>
              <Card className="glow-border">
                <CardContent className="p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-400">
                      {stat.label}
                    </p>
                    {stat.icon}
                  </div>
                  <p
                    className={`mt-2 text-2xl font-bold tracking-tight ${
                      "isPnl" in stat && (stat as { isPnl: boolean }).isPnl
                        ? stat.value >= 0
                          ? "text-emerald-400"
                          : "text-rose-400"
                        : "text-slate-100"
                    }`}
                  >
                    <AnimatedCounter
                      value={Math.abs(stat.value)}
                      prefix={stat.prefix}
                      suffix={stat.suffix}
                      decimals={stat.decimals}
                      duration={1.2 + i * 0.2}
                    />
                  </p>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </motion.section>

        {/* ── Agent Status & Wallet ───────────────────── */}
        <motion.section
          initial="hidden"
          animate="visible"
          variants={staggerContainer}
          className="mb-8 grid gap-4 lg:grid-cols-3"
        >
          {/* Agent Status Card */}
          <motion.div variants={fadeInUp} custom={0} className="lg:col-span-2">
            <Card className="glow-border h-full">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bot className="h-5 w-5 text-emerald-400" />
                    <CardTitle>Agent Status</CardTitle>
                  </div>
                  <Badge
                    variant={agentOnline ? "success" : "destructive"}
                    className="animate-pulse"
                  >
                    <Radio className="mr-1 h-3 w-3" />
                    {agentOnline ? "ONLINE" : "OFFLINE"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="rounded-lg bg-slate-800/50 p-3">
                    <p className="text-xs text-slate-400">Last Action</p>
                    <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-200">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      {lastAction}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-800/50 p-3">
                    <p className="text-xs text-slate-400">Active Strategies</p>
                    <p className="mt-1 text-sm font-semibold text-slate-200">
                      4 running
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-800/50 p-3">
                    <p className="text-xs text-slate-400">Uptime</p>
                    <p className="mt-1 text-sm font-semibold text-emerald-400">
                      99.7%
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {["Arbitrage", "Yield Farming", "Liquidation Protection", "Options"].map(
                    (strategy) => (
                      <Badge
                        key={strategy}
                        variant="outline"
                        className="text-xs"
                      >
                        <Sparkles className="mr-1 h-3 w-3 text-emerald-400" />
                        {strategy}
                      </Badge>
                    )
                  )}
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Wallet Balance Card */}
          <motion.div variants={fadeInUp} custom={1}>
            <Card className="glow-border h-full">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <Wallet className="h-5 w-5 text-emerald-400" />
                  <CardTitle>Wallet Balance</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between rounded-lg bg-slate-800/50 p-3">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-slate-300">
                      Ξ
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-200">ETH</p>
                      <p className="text-xs text-slate-500">Base</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-slate-200">
                      <AnimatedCounter value={24.567} decimals={4} />
                    </p>
                    <p className="text-xs text-slate-500">
                      ≈ <AnimatedCounter value={65432.18} prefix="$" decimals={2} />
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-slate-800/50 p-3">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-emerald-400">
                      $
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-200">USDC</p>
                      <p className="text-xs text-slate-500">Base</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-slate-200">
                      <AnimatedCounter value={145892.34} decimals={2} />
                    </p>
                    <p className="text-xs text-slate-500">
                      ≈ <AnimatedCounter value={145892.34} prefix="$" decimals={2} />
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </motion.section>

        {/* ── TVL Chart ───────────────────────────────── */}
        <motion.section
          initial="hidden"
          animate="visible"
          variants={staggerContainer}
          className="mb-8"
        >
          <motion.div variants={fadeInUp} custom={0}>
            <Card className="glow-border">
              <CardHeader>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="h-5 w-5 text-emerald-400" />
                    <CardTitle>Total Value Locked</CardTitle>
                  </div>
                  <Tabs
                    value={tvlRange}
                    onValueChange={(v) => setTvlRange(v as "7d" | "30d" | "90d")}
                  >
                    <TabsList className="h-8">
                      <TabsTrigger value="7d" className="px-3 text-xs">
                        7D
                      </TabsTrigger>
                      <TabsTrigger value="30d" className="px-3 text-xs">
                        30D
                      </TabsTrigger>
                      <TabsTrigger value="90d" className="px-3 text-xs">
                        90D
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>
              </CardHeader>
              <CardContent>
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={tvlData}>
                      <defs>
                        <linearGradient
                          id="tvlGradient"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor="#10b981"
                            stopOpacity={0.3}
                          />
                          <stop
                            offset="100%"
                            stopColor="#10b981"
                            stopOpacity={0}
                          />
                        </linearGradient>
                        <linearGradient
                          id="feesGradient"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor="#f59e0b"
                            stopOpacity={0.2}
                          />
                          <stop
                            offset="100%"
                            stopColor="#f59e0b"
                            stopOpacity={0}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#1e293b"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        stroke="#475569"
                        tick={{ fill: "#64748b", fontSize: 12 }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        stroke="#475569"
                        tick={{ fill: "#64748b", fontSize: 12 }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v: number) =>
                          v >= 1000 ? `$${(v / 1000).toFixed(0)}k` : `$${v}`
                        }
                      />
                      <Tooltip content={<ChartTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="tvl"
                        stroke="#10b981"
                        strokeWidth={2}
                        fill="url(#tvlGradient)"
                        animationDuration={1000}
                      />
                      <Area
                        type="monotone"
                        dataKey="cumulativeFees"
                        stroke="#f59e0b"
                        strokeWidth={2}
                        fill="url(#feesGradient)"
                        animationDuration={1000}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </motion.section>

        {/* ── Recent Executions Table ─────────────────── */}
        <motion.section
          initial="hidden"
          animate="visible"
          variants={staggerContainer}
          className="mb-8"
        >
          <motion.div variants={fadeInUp} custom={0}>
            <Card className="glow-border">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers className="h-5 w-5 text-emerald-400" />
                    <CardTitle>Recent Executions</CardTitle>
                  </div>
                  <Badge variant="outline" className="font-mono text-xs">
                    {RECENT_EXECUTIONS.length} txs
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-slate-800 hover:bg-transparent">
                        <TableHead className="w-[200px] text-slate-400">
                          Transaction
                        </TableHead>
                        <TableHead className="text-slate-400">Action</TableHead>
                        <TableHead className="text-right text-slate-400">
                          P&L
                        </TableHead>
                        <TableHead className="text-right text-slate-400">
                          Gas
                        </TableHead>
                        <TableHead className="text-right text-slate-400">
                          Time
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <AnimatePresence>
                        {RECENT_EXECUTIONS.map((exec, i) => (
                          <motion.tr
                            key={exec.txHash}
                            initial={{ opacity: 0, x: -10 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: i * 0.04, duration: 0.3 }}
                            className="group border-b border-slate-800/60 transition-colors hover:bg-slate-800/40"
                          >
                            <TableCell className="font-mono">
                              <a
                                href={getBasescanUrl(exec.txHash)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-emerald-400 transition-colors hover:text-emerald-300"
                              >
                                {shortenTxHash(exec.txHash)}
                                <ExternalLink className="h-3 w-3 opacity-50 transition-opacity group-hover:opacity-100" />
                              </a>
                            </TableCell>
                            <TableCell className="text-slate-300">
                              {exec.action}
                            </TableCell>
                            <TableCell
                              className={`text-right font-mono font-semibold ${
                                exec.pnl >= 0
                                  ? "text-emerald-400"
                                  : "text-rose-400"
                              }`}
                            >
                              {exec.pnl >= 0 ? "+" : ""}
                              {formatUSD(exec.pnl)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-slate-400">
                              {exec.gasCost.toFixed(4)} ETH
                            </TableCell>
                            <TableCell className="text-right text-slate-500">
                              {formatTimestamp(exec.timestamp)}
                            </TableCell>
                          </motion.tr>
                        ))}
                      </AnimatePresence>
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </motion.section>

        {/* ── ACP Services Grid ───────────────────────── */}
        <motion.section
          initial="hidden"
          animate="visible"
          variants={staggerContainer}
          className="mb-8"
        >
          <motion.div variants={fadeInUp} custom={0} className="mb-4">
            <div className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-emerald-400" />
              <h2 className="text-xl font-bold tracking-tight text-slate-100">
                ACP Services
              </h2>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              Hire specialized AI agents powered by the Agent Commerce Protocol
            </p>
          </motion.div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ACP_SERVICES.map((service, i) => (
              <motion.div
                key={service.id}
                variants={fadeInUp}
                custom={i}
                whileHover={{ y: -4, transition: { duration: 0.2 } }}
              >
                <Card className="glow-border group h-full transition-all duration-300 hover:border-emerald-800/60">
                  <CardContent className="flex h-full flex-col p-5">
                    <div className="mb-4 flex items-center justify-between">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-950/60 text-emerald-400 ring-1 ring-emerald-800/40 transition-all group-hover:bg-emerald-900/60 group-hover:ring-emerald-700/60">
                        {service.icon}
                      </div>
                      <Badge variant="outline" className="text-[10px]">
                        {service.category}
                      </Badge>
                    </div>
                    <h3 className="mb-1 text-base font-semibold text-slate-100">
                      {service.name}
                    </h3>
                    <p className="mb-4 flex-1 text-sm leading-relaxed text-slate-400">
                      {service.description}
                    </p>
                    <div className="flex items-center justify-between pt-3 border-t border-slate-800/60">
                      <span className="font-mono text-sm font-medium text-emerald-400">
                        {service.price}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() =>
                          window.open(
                            `https://app.virtuals.io/acp/${service.id}`,
                            "_blank"
                          )
                        }
                      >
                        Hire Agent
                        <ChevronRight className="ml-1 h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>
        </motion.section>

        {/* ── Revenue Summary ─────────────────────────── */}
        <motion.section
          initial="hidden"
          animate="visible"
          variants={staggerContainer}
          className="mb-8"
        >
          <motion.div variants={fadeInUp} custom={0} className="mb-4">
            <div className="flex items-center gap-2">
              <DollarSign className="h-5 w-5 text-emerald-400" />
              <h2 className="text-xl font-bold tracking-tight text-slate-100">
                Revenue Summary
              </h2>
            </div>
          </motion.div>

          <div className="grid gap-4 sm:grid-cols-3">
            {[
              {
                label: "Daily Fees",
                value: 5230.45,
                change: "+12.3%",
                positive: true,
                period: "24h",
              },
              {
                label: "Weekly Fees",
                value: 36412.88,
                change: "+8.7%",
                positive: true,
                period: "7d",
              },
              {
                label: "Monthly Fees",
                value: 156789.34,
                change: "+23.1%",
                positive: true,
                period: "30d",
              },
            ].map((period, i) => (
              <motion.div key={period.label} variants={fadeInUp} custom={i}>
                <Card className="glow-border">
                  <CardContent className="p-5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-slate-400">
                        {period.label}
                      </p>
                      <Badge
                        variant={period.positive ? "profit" : "loss"}
                        className="text-[10px]"
                      >
                        {period.change}
                      </Badge>
                    </div>
                    <p className="mt-2 text-2xl font-bold tracking-tight text-slate-100">
                      <AnimatedCounter
                        value={period.value}
                        prefix="$"
                        decimals={2}
                        duration={1.5 + i * 0.3}
                      />
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Accumulated over {period.period}
                    </p>
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>
        </motion.section>

        {/* ── Footer ──────────────────────────────────── */}
        <motion.footer
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1, duration: 0.5 }}
          className="mt-12 border-t border-slate-800/80 pt-6"
        >
          <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <Shield className="h-4 w-4" />
              <span>SentinelOS v1.0.0</span>
              <span className="text-slate-700">|</span>
              <span>Base Network</span>
            </div>
            <div className="flex items-center gap-4 text-sm text-slate-500">
              <a
                href="https://docs.sentinelos.ai"
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors hover:text-emerald-400"
              >
                Docs
              </a>
              <a
                href="https://github.com/sentinelos"
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors hover:text-emerald-400"
              >
                GitHub
              </a>
              <a
                href="https://twitter.com/sentinelos"
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors hover:text-emerald-400"
              >
                Twitter
              </a>
            </div>
          </div>
        </motion.footer>
      </main>
    </div>
  );
}
