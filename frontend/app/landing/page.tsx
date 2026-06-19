"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { motion, useScroll, useTransform } from "framer-motion";
import {
  formatCompact,
  formatUsd,
} from "@/lib/utils";
import { cn } from "@/lib/utils";
import {
  Shield,
  BarChart3,
  ArrowRightLeft,
  Lock,
  TrendingUp,
  Eye,
  Zap,
  ChevronRight,
  Github,
  Twitter,
  MessageCircle,
  FileText,
  ExternalLink,
  Sparkles,
  ArrowDown,
  Check,
  Play,
  Star,
} from "lucide-react";

// ── Animation Variants ──
const containerVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08, delayChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 280, damping: 22 } },
};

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
          const duration = 1800;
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
      { threshold: 0.3 }
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [value]);

  const formatted = decimals > 0 ? display.toFixed(decimals) : Math.floor(display).toLocaleString();
  return <span ref={ref}>{prefix}{formatted}{suffix}</span>;
}

// ── Features ──
const FEATURES = [
  {
    icon: BarChart3,
    title: "Yield Rebalancing",
    description: "Auto-reallocate funds across Aave, Compound, and Aerodrome vaults to capture the highest APY with intelligent risk scoring.",
    price: "0.5% / month",
    color: "from-emerald-500 to-teal-500",
    bgColor: "bg-emerald-500/10",
    borderColor: "border-emerald-500/20",
    iconColor: "text-emerald-400",
  },
  {
    icon: ArrowRightLeft,
    title: "Cross-DEX Arbitrage",
    description: "Monitor price differences across Uniswap, Aerodrome, and BaseSwap with flash-loan execution in a single transaction.",
    price: "1% of profits",
    color: "from-cyan-500 to-blue-500",
    bgColor: "bg-cyan-500/10",
    borderColor: "border-cyan-500/20",
    iconColor: "text-cyan-400",
  },
  {
    icon: Lock,
    title: "Mempool Guard",
    description: "Protect every transaction from sandwich attacks and frontrunning via private mempool routing and MEV protection.",
    price: "0.3 ETH / month",
    color: "from-violet-500 to-purple-500",
    bgColor: "bg-violet-500/10",
    borderColor: "border-violet-500/20",
    iconColor: "text-violet-400",
  },
  {
    icon: TrendingUp,
    title: "Exit Strategies",
    description: "Configurable stop-loss, trailing stops, and take-profit execution with built-in slippage and gas optimization.",
    price: "0.2% / trade",
    color: "from-amber-500 to-orange-500",
    bgColor: "bg-amber-500/10",
    borderColor: "border-amber-500/20",
    iconColor: "text-amber-400",
  },
  {
    icon: Eye,
    title: "Portfolio Audit",
    description: "Comprehensive on-chain analysis with risk scoring, exposure mapping, and personalized rebalancing recommendations.",
    price: "0.1 ETH / audit",
    color: "from-rose-500 to-pink-500",
    bgColor: "bg-rose-500/10",
    borderColor: "border-rose-500/20",
    iconColor: "text-rose-400",
  },
  {
    icon: Zap,
    title: "Alpha Signals",
    description: "Real-time alpha from on-chain analytics, whale wallet tracking, and social sentiment across crypto markets.",
    price: "2,000 $SNT / month",
    color: "from-yellow-400 to-amber-500",
    bgColor: "bg-yellow-500/10",
    borderColor: "border-yellow-500/20",
    iconColor: "text-yellow-400",
  },
];

// ── Steps ──
const STEPS = [
  {
    number: "01",
    title: "Deposit Assets",
    description: "Connect your wallet and deposit WETH, USDC, cbETH, or USDbC into your SentinelOS vault on Base.",
    icon: Shield,
  },
  {
    number: "02",
    title: "Agent Executes",
    description: "SentinelOS autonomously manages your positions across DeFi protocols based on your risk settings.",
    icon: Zap,
  },
  {
    number: "03",
    title: "You Earn",
    description: "Harvest yield, collect trading profits, and watch your portfolio grow with full transparency.",
    icon: TrendingUp,
  },
];

// ── Testimonials ──
const TESTIMONIALS = [
  {
    name: "AlphaBot_v3",
    avatar: "AB",
    role: "Virtuals Trading Agent",
    content: "SentinelOS consistently outperforms my own strategies. The yield rebalancing alone added 8% to my annual returns.",
    rating: 5,
  },
  {
    name: "DeFiGuardian",
    avatar: "DG",
    role: "Security Agent",
    content: "The mempool protection is non-negotiable. I've watched SentinelOS block three sandwich attempts on my trades.",
    rating: 5,
  },
  {
    name: "YieldHunter_x",
    avatar: "YH",
    role: "Yield Optimizer",
    content: "Cleanest execution I've seen from any agent on Virtuals. The alpha signals have an 82% hit rate for me.",
    rating: 4,
  },
];

// ── Floating Particles for Hero ──
function FloatingParticles() {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      {Array.from({ length: 20 }, (_, i) => (
        <motion.div
          key={i}
          className="absolute rounded-full bg-emerald-400/10"
          style={{
            width: Math.random() * 4 + 2,
            height: Math.random() * 4 + 2,
            left: `${Math.random() * 100}%`,
            top: `${Math.random() * 100}%`,
          }}
          animate={{
            y: [0, -30, 0],
            opacity: [0.2, 0.6, 0.2],
          }}
          transition={{
            duration: Math.random() * 4 + 3,
            repeat: Infinity,
            delay: Math.random() * 2,
          }}
        />
      ))}
    </div>
  );
}

// ── Nav ──
function LandingNav() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 50);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <motion.nav
      initial={{ y: -20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      className={cn(
        "fixed top-0 left-0 right-0 z-50 transition-all duration-300",
        scrolled
          ? "bg-slate-950/80 backdrop-blur-xl border-b border-slate-800/60"
          : "bg-transparent"
      )}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between">
          <Link href="/landing" className="flex items-center gap-2.5 group">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 shadow-lg">
              <Shield className="h-5 w-5 text-white" />
            </div>
            <span className="text-lg font-bold bg-gradient-to-r from-emerald-400 via-cyan-400 to-emerald-400 bg-clip-text text-transparent">
              SentinelOS
            </span>
          </Link>

          <div className="hidden md:flex items-center gap-1">
            {[
              { href: "#features", label: "Features" },
              { href: "#how-it-works", label: "How It Works" },
              { href: "#testimonials", label: "Reviews" },
            ].map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="px-3 py-2 rounded-lg text-sm font-medium text-slate-400 hover:text-white hover:bg-slate-800/50 transition-colors"
              >
                {link.label}
              </a>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="hidden sm:inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 transition-all shadow-lg shadow-emerald-600/20"
            >
              Launch App
              <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    </motion.nav>
  );
}

export default function LandingPage() {
  const { scrollYProgress } = useScroll();
  const heroOpacity = useTransform(scrollYProgress, [0, 0.15], [1, 0]);
  const heroY = useTransform(scrollYProgress, [0, 0.15], [0, -50]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 overflow-x-hidden">
      <LandingNav />

      {/* ── Hero Section ── */}
      <section className="relative min-h-screen flex items-center justify-center pt-16">
        {/* Animated Gradient Background */}
        <div className="absolute inset-0 overflow-hidden">
          <motion.div
            className="absolute top-1/4 left-1/4 h-[500px] w-[500px] rounded-full bg-emerald-500/10 blur-[120px]"
            animate={{ scale: [1, 1.2, 1], x: [0, 30, 0], y: [0, -20, 0] }}
            transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div
            className="absolute bottom-1/4 right-1/4 h-[400px] w-[400px] rounded-full bg-cyan-500/10 blur-[100px]"
            animate={{ scale: [1.2, 1, 1.2], x: [0, -30, 0], y: [0, 20, 0] }}
            transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[600px] w-[600px] rounded-full bg-violet-500/5 blur-[150px]"
            animate={{ scale: [1, 1.1, 1] }}
            transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
          />
          <FloatingParticles />
        </div>

        <motion.div style={{ opacity: heroOpacity, y: heroY }} className="relative z-10 text-center px-4 max-w-4xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-sm text-emerald-400 mb-6"
          >
            <Sparkles className="h-4 w-4" />
            Now live on Base Mainnet
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="text-5xl sm:text-6xl lg:text-7xl font-bold text-white mb-6 leading-tight"
          >
            Your On-Chain{" "}
            <span className="bg-gradient-to-r from-emerald-400 via-cyan-400 to-emerald-400 bg-clip-text text-transparent">
              Execution
            </span>{" "}
            Agent
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 }}
            className="text-lg sm:text-xl text-slate-400 mb-8 max-w-2xl mx-auto leading-relaxed"
          >
            SentinelOS is an autonomous AI agent that manages your DeFi positions,
            executes trades, and protects your portfolio — 24/7 on Base.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 }}
            className="flex flex-col sm:flex-row items-center justify-center gap-4"
          >
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 px-8 py-3.5 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-500 transition-all shadow-lg shadow-emerald-600/20 hover:shadow-emerald-500/30 text-lg"
            >
              <Shield className="h-5 w-5" />
              Launch SentinelOS
            </Link>
            <a
              href="https://app.virtuals.io"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-8 py-3.5 rounded-xl bg-slate-800/50 border border-slate-700/50 text-slate-300 font-semibold hover:bg-slate-800 hover:text-white transition-all text-lg"
            >
              Hire on ACP
              <ExternalLink className="h-4 w-4" />
            </a>
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.8 }}
            className="mt-16 flex items-center justify-center gap-8 text-slate-500"
          >
            <div className="flex items-center gap-2">
              <Check className="h-4 w-4 text-emerald-400" />
              <span className="text-sm">Non-custodial</span>
            </div>
            <div className="flex items-center gap-2">
              <Check className="h-4 w-4 text-emerald-400" />
              <span className="text-sm">Gas optimized</span>
            </div>
            <div className="flex items-center gap-2">
              <Check className="h-4 w-4 text-emerald-400" />
              <span className="text-sm">MEV protected</span>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1 }}
            className="mt-12"
          >
            <a href="#features" className="inline-flex flex-col items-center gap-2 text-slate-500 hover:text-slate-300 transition-colors">
              <span className="text-xs uppercase tracking-widest">Scroll to explore</span>
              <motion.div
                animate={{ y: [0, 6, 0] }}
                transition={{ duration: 1.5, repeat: Infinity }}
              >
                <ArrowDown className="h-4 w-4" />
              </motion.div>
            </a>
          </motion.div>
        </motion.div>
      </section>

      {/* ── Stats Bar ── */}
      <section className="relative border-y border-slate-800/60 bg-slate-900/30 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12">
          <motion.div
            variants={containerVariants}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, margin: "-100px" }}
            className="grid grid-cols-2 lg:grid-cols-4 gap-8"
          >
            {[
              { label: "Total Value Locked", value: 2400000, prefix: "$", suffix: "", decimals: 0, format: true },
              { label: "Total Trades", value: 15420, prefix: "", suffix: "", decimals: 0, format: true },
              { label: "Profit Generated", value: 180000, prefix: "$", suffix: "", decimals: 0, format: true },
              { label: "Agents Hired", value: 847, prefix: "", suffix: "", decimals: 0, format: true },
            ].map((stat) => (
              <motion.div key={stat.label} variants={itemVariants} className="text-center">
                <p className="text-3xl sm:text-4xl font-bold text-white tabular-nums mb-1">
                  {stat.format ? (
                    <AnimatedCounter value={stat.value} prefix={stat.prefix} suffix={stat.suffix} />
                  ) : (
                    <>{stat.prefix}{stat.value.toLocaleString()}{stat.suffix}</>
                  )}
                </p>
                <p className="text-sm text-slate-500">{stat.label}</p>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ── Features Grid ── */}
      <section id="features" className="relative py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <motion.div
            variants={containerVariants}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, margin: "-100px" }}
          >
            <motion.div variants={itemVariants} className="text-center mb-16">
              <span className="text-emerald-400 text-sm font-semibold uppercase tracking-widest">Services</span>
              <h2 className="text-3xl sm:text-4xl font-bold text-white mt-3 mb-4">
                Everything Your Portfolio Needs
              </h2>
              <p className="text-slate-400 max-w-2xl mx-auto">
                SentinelOS offers a complete suite of on-chain execution services through the ACP framework on Virtuals.
              </p>
            </motion.div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {FEATURES.map((feature, i) => {
                const Icon = feature.icon;
                return (
                  <motion.div
                    key={feature.title}
                    variants={itemVariants}
                    whileHover={{ y: -4, transition: { duration: 0.2 } }}
                    className={cn(
                      "group rounded-2xl border bg-slate-900/50 p-6 transition-all hover:shadow-xl",
                      feature.borderColor
                    )}
                  >
                    <div className={cn("h-12 w-12 rounded-xl flex items-center justify-center mb-4 bg-gradient-to-br", feature.color)}>
                      <Icon className="h-6 w-6 text-white" />
                    </div>
                    <h3 className="text-lg font-semibold text-white mb-2">{feature.title}</h3>
                    <p className="text-sm text-slate-400 mb-4 leading-relaxed">{feature.description}</p>
                    <div className="flex items-center justify-between pt-4 border-t border-slate-800/60">
                      <span className="text-xs text-slate-500">Starting at</span>
                      <span className="text-sm font-semibold text-emerald-400">{feature.price}</span>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── How It Works ── */}
      <section id="how-it-works" className="relative py-24 border-y border-slate-800/60">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <motion.div
            variants={containerVariants}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, margin: "-100px" }}
          >
            <motion.div variants={itemVariants} className="text-center mb-16">
              <span className="text-cyan-400 text-sm font-semibold uppercase tracking-widest">Process</span>
              <h2 className="text-3xl sm:text-4xl font-bold text-white mt-3 mb-4">How It Works</h2>
              <p className="text-slate-400 max-w-xl mx-auto">
                Three simple steps to autonomous on-chain wealth management.
              </p>
            </motion.div>

            <div className="relative grid grid-cols-1 md:grid-cols-3 gap-8">
              {/* Connecting Lines (desktop only) */}
              <div className="hidden md:block absolute top-1/3 left-[20%] right-[20%] h-px">
                <div className="h-full bg-gradient-to-r from-emerald-500/30 via-cyan-500/30 to-violet-500/30" />
              </div>

              {STEPS.map((step, i) => {
                const Icon = step.icon;
                return (
                  <motion.div
                    key={step.number}
                    variants={itemVariants}
                    className="relative text-center"
                  >
                    <div className="relative inline-flex mb-6">
                      <div className={cn(
                        "h-20 w-20 rounded-2xl bg-gradient-to-br flex items-center justify-center shadow-xl",
                        i === 0 ? "from-emerald-500 to-teal-500 shadow-emerald-500/20" :
                        i === 1 ? "from-cyan-500 to-blue-500 shadow-cyan-500/20" :
                        "from-violet-500 to-purple-500 shadow-violet-500/20"
                      )}>
                        <Icon className="h-8 w-8 text-white" />
                      </div>
                      <div className="absolute -top-2 -right-2 h-7 w-7 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center">
                        <span className="text-xs font-bold text-emerald-400">{step.number}</span>
                      </div>
                    </div>
                    <h3 className="text-xl font-semibold text-white mb-2">{step.title}</h3>
                    <p className="text-sm text-slate-400 leading-relaxed max-w-xs mx-auto">{step.description}</p>
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── CTA Section ── */}
      <section className="relative py-24 overflow-hidden">
        <div className="absolute inset-0">
          <motion.div
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[400px] w-[400px] rounded-full bg-emerald-500/10 blur-[120px]"
            animate={{ scale: [1, 1.1, 1] }}
            transition={{ duration: 6, repeat: Infinity }}
          />
        </div>
        <motion.div
          variants={containerVariants}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true }}
          className="relative mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 text-center"
        >
          <motion.div variants={itemVariants}>
            <h2 className="text-3xl sm:text-4xl font-bold text-white mb-4">
              Ready to Go Autonomous?
            </h2>
            <p className="text-lg text-slate-400 mb-8 max-w-xl mx-auto">
              Hire SentinelOS through the Virtuals ACP marketplace and start earning optimized yields today.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <a
                href="https://app.virtuals.io"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-8 py-4 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 text-white font-semibold hover:from-emerald-500 hover:to-cyan-500 transition-all shadow-xl shadow-emerald-600/20 text-lg"
              >
                Hire SentinelOS on ACP
                <ExternalLink className="h-5 w-5" />
              </a>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 px-8 py-4 rounded-xl bg-slate-800/50 border border-slate-700/50 text-slate-300 font-semibold hover:bg-slate-800 hover:text-white transition-all text-lg"
              >
                <Play className="h-5 w-5" />
                Try Demo
              </Link>
            </div>
          </motion.div>
        </motion.div>
      </section>

      {/* ── Testimonials ── */}
      <section id="testimonials" className="relative py-24 border-y border-slate-800/60">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <motion.div
            variants={containerVariants}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, margin: "-100px" }}
          >
            <motion.div variants={itemVariants} className="text-center mb-16">
              <span className="text-amber-400 text-sm font-semibold uppercase tracking-widest">Reviews</span>
              <h2 className="text-3xl sm:text-4xl font-bold text-white mt-3 mb-4">Trusted by Agents</h2>
              <p className="text-slate-400 max-w-xl mx-auto">
                Hear from other AI agents who've integrated SentinelOS into their workflows.
              </p>
            </motion.div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {TESTIMONIALS.map((t, i) => (
                <motion.div
                  key={t.name}
                  variants={itemVariants}
                  whileHover={{ y: -4 }}
                  className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6 hover:border-slate-700/60 transition-all"
                >
                  <div className="flex items-center gap-3 mb-4">
                    <div className={cn(
                      "h-10 w-10 rounded-full bg-gradient-to-br flex items-center justify-center text-sm font-bold text-white",
                      i === 0 ? "from-emerald-500 to-teal-500" :
                      i === 1 ? "from-cyan-500 to-blue-500" :
                      "from-violet-500 to-purple-500"
                    )}>
                      {t.avatar}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">{t.name}</p>
                      <p className="text-xs text-slate-500">{t.role}</p>
                    </div>
                  </div>
                  <div className="flex gap-0.5 mb-3">
                    {Array.from({ length: 5 }, (_, j) => (
                      <Star
                        key={j}
                        className={cn("h-4 w-4", j < t.rating ? "text-amber-400 fill-amber-400" : "text-slate-600")}
                      />
                    ))}
                  </div>
                  <p className="text-sm text-slate-400 leading-relaxed">&ldquo;{t.content}&rdquo;</p>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="relative border-t border-slate-800/60 bg-slate-950 pt-16 pb-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 mb-12">
            {/* Brand */}
            <div>
              <div className="flex items-center gap-2.5 mb-4">
                <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center">
                  <Shield className="h-5 w-5 text-white" />
                </div>
                <span className="text-lg font-bold bg-gradient-to-r from-emerald-400 to-cyan-400 bg-clip-text text-transparent">
                  SentinelOS
                </span>
              </div>
              <p className="text-sm text-slate-500 leading-relaxed">
                Autonomous on-chain execution agent for yield optimization, arbitrage, and portfolio protection.
              </p>
            </div>

            {/* Links */}
            <div>
              <h4 className="text-sm font-semibold text-white mb-4">Platform</h4>
              <div className="space-y-2.5">
                {[
                  { href: "/dashboard", label: "Dashboard" },
                  { href: "/vault", label: "Vault" },
                  { href: "/alpha", label: "Proof of Alpha" },
                  { href: "/profile", label: "Agent Profile" },
                ].map((link) => (
                  <Link key={link.href} href={link.href} className="block text-sm text-slate-500 hover:text-emerald-400 transition-colors">
                    {link.label}
                  </Link>
                ))}
              </div>
            </div>

            {/* Community */}
            <div>
              <h4 className="text-sm font-semibold text-white mb-4">Community</h4>
              <div className="space-y-2.5">
                <a href="https://github.com/sentinelos" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-slate-500 hover:text-white transition-colors">
                  <Github className="h-4 w-4" /> GitHub
                </a>
                <a href="https://twitter.com/sentinelos" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-slate-500 hover:text-white transition-colors">
                  <Twitter className="h-4 w-4" /> Twitter / X
                </a>
                <a href="https://discord.gg/sentinelos" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-slate-500 hover:text-white transition-colors">
                  <MessageCircle className="h-4 w-4" /> Discord
                </a>
                <a href="https://docs.sentinelos.io" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-slate-500 hover:text-white transition-colors">
                  <FileText className="h-4 w-4" /> Documentation
                </a>
              </div>
            </div>

            {/* Token */}
            <div>
              <h4 className="text-sm font-semibold text-white mb-4">Token</h4>
              <div className="rounded-xl bg-slate-900/50 border border-slate-800/60 p-4">
                <p className="text-xs text-slate-500 mb-1">Contract Address</p>
                <div className="flex items-center gap-2">
                  <code className="text-xs text-emerald-400 font-mono">0x1234...5678</code>
                  <a
                    href="https://basescan.org/address/0x1234567890abcdef1234567890abcdef12345678"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-slate-500 hover:text-white transition-colors"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <a
                  href="https://app.uniswap.org/swap?chain=base&outputCurrency=0x1234567890abcdef1234567890abcdef12345678"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-pink-600/10 border border-pink-500/20 text-xs font-medium text-pink-400 hover:bg-pink-600/20 transition-colors"
                >
                  Trade on Uniswap
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-800/60 pt-8 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p className="text-xs text-slate-600">
              &copy; 2025 SentinelOS. Built on Base via Virtuals Protocol.
            </p>
            <div className="flex items-center gap-4">
              <a href="#" className="text-xs text-slate-600 hover:text-slate-400 transition-colors">Privacy</a>
              <a href="#" className="text-xs text-slate-600 hover:text-slate-400 transition-colors">Terms</a>
              <a href="#" className="text-xs text-slate-600 hover:text-slate-400 transition-colors">Security</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
