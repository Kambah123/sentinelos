"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Navbar } from "@/components/navbar";
import { cn } from "@/lib/utils";
import {
  Settings,
  Link2,
  LinkOff,
  Bot,
  MessageCircle,
  Twitter,
  Bell,
  Mail,
  AlertTriangle,
  Check,
  ChevronUp,
  Zap,
  Shield,
  BarChart3,
  ArrowRightLeft,
  Eye,
  TrendingUp,
  Globe,
  Lock,
  Layers,
  Sparkles,
  CreditCard,
  HardDrive,
  Trash2,
  Wallet,
  ExternalLink,
  Save,
} from "lucide-react";

const containerVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.06, delayChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 24 } },
};

// ── ACP Services Config ──
const ACP_SERVICES = [
  { id: "yield-rebalancing", label: "Yield Rebalancing", description: "Auto-rebalance across yield protocols", price: "0.5%/mo", icon: BarChart3 },
  { id: "arbitrage", label: "Cross-DEX Arbitrage", description: "Flash loan arbitrage execution", price: "1% profit", icon: ArrowRightLeft },
  { id: "mempool-guard", label: "Mempool Guard", description: "Sandwich attack protection", price: "0.3 ETH/mo", icon: Shield },
  { id: "exit-strategies", label: "Exit Strategies", description: "Stop-loss and take-profit automation", price: "0.2%/trade", icon: TrendingUp },
  { id: "portfolio-audit", label: "Portfolio Audit", description: "Comprehensive portfolio analysis", price: "0.1 ETH", icon: Eye },
  { id: "alpha-signals", label: "Alpha Signals", description: "Real-time alpha signal feed", price: "2k SNT/mo", icon: Zap },
  { id: "social-trading", label: "Social Trading", description: "Copy-trade SentinelOS", price: "10% profit", icon: Globe },
  { id: "contract-review", label: "Contract Review", description: "Smart contract security review", price: "0.5 ETH", icon: Lock },
  { id: "gas-optimization", label: "Gas Optimization", description: "AI gas price prediction", price: "0.05 ETH/mo", icon: Layers },
  { id: "whale-alerts", label: "Whale Alerts", description: "Large wallet movement alerts", price: "500 SNT/mo", icon: Sparkles },
];

// ── Fee Structure ──
const FEES = [
  { service: "Deposit", fee: "0%", note: "No deposit fees" },
  { service: "Withdrawal", fee: "0.1%", note: "Standard withdrawal" },
  { service: "Performance Fee", fee: "10%", note: "On profits above high watermark" },
  { service: "Management Fee", fee: "0.5%/yr", note: "Annual on AUM" },
  { service: "Emergency Exit", fee: "1%", note: "Slippage protection included" },
  { service: "Strategy Change", fee: "0%", note: "Unlimited changes" },
];

export default function SettingsPage() {
  const [virtualsConnected, setVirtualsConnected] = useState(true);
  const [apiKey, setApiKey] = useState("vs_live_abc123xyz789");
  const [serviceToggles, setServiceToggles] = useState<Record<string, boolean>>({
    "yield-rebalancing": true,
    "arbitrage": true,
    "mempool-guard": true,
    "exit-strategies": true,
    "portfolio-audit": false,
    "alpha-signals": true,
    "social-trading": false,
    "contract-review": false,
    "gas-optimization": true,
    "whale-alerts": false,
  });
  const [telegramToken, setTelegramToken] = useState("");
  const [discordWebhook, setDiscordWebhook] = useState("");
  const [twitterApiKey, setTwitterApiKey] = useState("");
  const [notifications, setNotifications] = useState({
    email: true,
    telegram: false,
    discord: true,
    tradeAlerts: true,
    proposalAlerts: true,
    securityAlerts: true,
    weeklyReport: true,
  });
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const toggleService = (id: string) => {
    setServiceToggles((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const activeServices = Object.values(serviceToggles).filter(Boolean).length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Navbar />
      <main className="pt-20 pb-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <motion.div variants={containerVariants} initial="hidden" animate="show">
          {/* ── Header ── */}
          <motion.div variants={itemVariants} className="mb-8">
            <h1 className="text-3xl font-bold text-white flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-slate-500 to-slate-600 flex items-center justify-center">
                <Settings className="h-5 w-5 text-white" />
              </div>
              Settings
            </h1>
          </motion.div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* ── Virtuals Connection ── */}
            <motion.section variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                <Bot className="h-5 w-5 text-emerald-400" /> Virtuals Connection
              </h2>
              <div className="flex items-center justify-between mb-4 p-4 rounded-xl bg-slate-800/30 border border-slate-700/30">
                <div className="flex items-center gap-3">
                  <div className={cn("h-3 w-3 rounded-full", virtualsConnected ? "bg-emerald-400 animate-pulse" : "bg-rose-400")} />
                  <span className="text-sm font-medium text-white">
                    {virtualsConnected ? "Connected" : "Disconnected"}
                  </span>
                </div>
                <button
                  onClick={() => setVirtualsConnected(!virtualsConnected)}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5",
                    virtualsConnected
                      ? "bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 border border-rose-500/20"
                      : "bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20"
                  )}
                >
                  {virtualsConnected ? <LinkOff className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
                  {virtualsConnected ? "Disconnect" : "Connect"}
                </button>
              </div>
              <label className="text-sm text-slate-400 mb-2 block">API Key</label>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="flex-1 rounded-xl bg-slate-800/50 border border-slate-700/50 px-4 py-2.5 text-sm text-slate-300 font-mono focus:outline-none focus:border-emerald-500/50"
                />
                <button className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 transition-colors flex items-center gap-1.5">
                  <Save className="h-4 w-4" /> Save
                </button>
              </div>
              <p className="text-xs text-slate-600 mt-2">
                Your API key is encrypted and stored locally. Never share it publicly.
              </p>
            </motion.section>

            {/* ── Bot Configuration ── */}
            <motion.section variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                <MessageCircle className="h-5 w-5 text-cyan-400" /> Bot Configuration
              </h2>
              <div className="space-y-4">
                <div>
                  <label className="text-sm text-slate-400 mb-1.5 block">Telegram Bot Token</label>
                  <input
                    type="password"
                    value={telegramToken}
                    onChange={(e) => setTelegramToken(e.target.value)}
                    placeholder="123456789:ABCdefGHIjklMNOpqrsTUVwxyz"
                    className="w-full rounded-xl bg-slate-800/50 border border-slate-700/50 px-4 py-2.5 text-sm text-slate-300 font-mono placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/50"
                  />
                </div>
                <div>
                  <label className="text-sm text-slate-400 mb-1.5 block">Discord Webhook URL</label>
                  <input
                    type="url"
                    value={discordWebhook}
                    onChange={(e) => setDiscordWebhook(e.target.value)}
                    placeholder="https://discord.com/api/webhooks/..."
                    className="w-full rounded-xl bg-slate-800/50 border border-slate-700/50 px-4 py-2.5 text-sm text-slate-300 font-mono placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/50"
                  />
                </div>
                <div>
                  <label className="text-sm text-slate-400 mb-1.5 block flex items-center gap-1.5">
                    <Twitter className="h-3.5 w-3.5" /> Twitter API Key
                  </label>
                  <input
                    type="password"
                    value={twitterApiKey}
                    onChange={(e) => setTwitterApiKey(e.target.value)}
                    placeholder="xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    className="w-full rounded-xl bg-slate-800/50 border border-slate-700/50 px-4 py-2.5 text-sm text-slate-300 font-mono placeholder:text-slate-600 focus:outline-none focus:border-sky-500/50"
                  />
                </div>
              </div>
            </motion.section>

            {/* ── ACP Service Toggles ── */}
            <motion.section variants={itemVariants} className="lg:col-span-2 rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                  <Zap className="h-5 w-5 text-amber-400" /> ACP Service Toggles
                </h2>
                <span className="text-xs text-slate-500">
                  {activeServices} / {ACP_SERVICES.length} active
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ACP_SERVICES.map((service) => {
                  const Icon = service.icon;
                  const isActive = serviceToggles[service.id];
                  return (
                    <motion.div
                      key={service.id}
                      layout
                      className={cn(
                        "flex items-center gap-3 p-3 rounded-xl border transition-all",
                        isActive
                          ? "border-emerald-500/20 bg-emerald-500/5"
                          : "border-slate-800/60 bg-slate-800/20"
                      )}
                    >
                      <div className={cn("h-9 w-9 rounded-lg flex items-center justify-center shrink-0", isActive ? "bg-emerald-600/10" : "bg-slate-700/30")}>
                        <Icon className={cn("h-4 w-4", isActive ? "text-emerald-400" : "text-slate-500")} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={cn("text-sm font-medium", isActive ? "text-white" : "text-slate-400")}>
                          {service.label}
                        </p>
                        <p className="text-xs text-slate-500">{service.description}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs text-slate-500 font-mono">{service.price}</span>
                        <button
                          onClick={() => toggleService(service.id)}
                          className={cn(
                            "relative h-6 w-11 rounded-full transition-colors",
                            isActive ? "bg-emerald-600" : "bg-slate-700"
                          )}
                        >
                          <motion.div
                            className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-md"
                            animate={{ left: isActive ? 22 : 2 }}
                            transition={{ type: "spring", stiffness: 500, damping: 30 }}
                          />
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </motion.section>

            {/* ── Notification Preferences ── */}
            <motion.section variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                <Bell className="h-5 w-5 text-violet-400" /> Notifications
              </h2>
              <div className="space-y-3">
                {([
                  { key: "email", label: "Email Notifications", desc: "Receive alerts via email", icon: Mail },
                  { key: "telegram", label: "Telegram Alerts", desc: "Bot messages for events", icon: MessageCircle },
                  { key: "discord", label: "Discord Alerts", desc: "Webhook notifications", icon: MessageCircle },
                  { key: "tradeAlerts", label: "Trade Executions", desc: "When trades open/close", icon: Zap },
                  { key: "proposalAlerts", label: "Agent Proposals", desc: "New action proposals", icon: Bot },
                  { key: "securityAlerts", label: "Security Alerts", desc: "Suspicious activity", icon: Shield },
                  { key: "weeklyReport", label: "Weekly Report", desc: "Summary every Monday", icon: CreditCard },
                ] as const).map((item) => {
                  const Icon = item.icon;
                  const checked = notifications[item.key as keyof typeof notifications];
                  return (
                    <label
                      key={item.key}
                      className="flex items-center gap-3 p-3 rounded-xl border border-slate-800/40 hover:border-slate-700/40 transition-colors cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setNotifications((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                        className="sr-only peer"
                      />
                      <div className="h-9 w-9 rounded-lg bg-slate-800/50 flex items-center justify-center shrink-0">
                        <Icon className="h-4 w-4 text-slate-400" />
                      </div>
                      <div className="flex-1">
                        <p className="text-sm font-medium text-white">{item.label}</p>
                        <p className="text-xs text-slate-500">{item.desc}</p>
                      </div>
                      <div className={cn(
                        "h-5 w-5 rounded-md border-2 flex items-center justify-center transition-all",
                        checked ? "bg-emerald-600 border-emerald-600" : "border-slate-600"
                      )}>
                        {checked && <Check className="h-3.5 w-3.5 text-white" />}
                      </div>
                    </label>
                  );
                })}
              </div>
            </motion.section>

            {/* ── Fee Structure ── */}
            <motion.section variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-cyan-400" /> Fee Structure
              </h2>
              <div className="rounded-xl border border-slate-800/60 overflow-hidden">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-slate-800/60 bg-slate-800/20">
                      <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-2.5">Service</th>
                      <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-4 py-2.5">Fee</th>
                    </tr>
                  </thead>
                  <tbody>
                    {FEES.map((fee) => (
                      <tr key={fee.service} className="border-b border-slate-800/40">
                        <td className="px-4 py-2.5">
                          <p className="text-sm text-white">{fee.service}</p>
                          <p className="text-xs text-slate-500">{fee.note}</p>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <span className={cn(
                            "text-sm font-semibold",
                            fee.fee === "0%" ? "text-emerald-400" : "text-amber-400"
                          )}>
                            {fee.fee}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </motion.section>

            {/* ── Compute Tier ── */}
            <motion.section variants={itemVariants} className="rounded-2xl border border-slate-800/60 bg-slate-900/50 p-6">
              <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                <HardDrive className="h-5 w-5 text-indigo-400" /> Compute Tier
              </h2>
              <div className="rounded-xl bg-gradient-to-br from-indigo-600/10 to-violet-600/10 border border-indigo-500/20 p-5 mb-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-indigo-300">Current Tier</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-xs font-semibold text-indigo-400">
                    Pro
                  </span>
                </div>
                <p className="text-2xl font-bold text-white mb-1">2.4M compute units / month</p>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden mb-2">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500"
                    initial={{ width: 0 }}
                    animate={{ width: "65%" }}
                    transition={{ duration: 1 }}
                  />
                </div>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>1.56M used</span>
                  <span>65%</span>
                </div>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-800/30 border border-slate-700/30">
                <div>
                  <p className="text-sm text-white font-medium">Upgrade to Enterprise</p>
                  <p className="text-xs text-slate-500">10M compute units + priority execution</p>
                </div>
                <button className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-500 transition-colors flex items-center gap-1.5">
                  <ChevronUp className="h-4 w-4" />
                  Upgrade
                </button>
              </div>
            </motion.section>

            {/* ── Danger Zone ── */}
            <motion.section variants={itemVariants} className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-6">
              <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-rose-400" /> Danger Zone
              </h2>
              <div className="space-y-3">
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-900/50 border border-slate-800/60">
                  <div>
                    <p className="text-sm font-medium text-white">Reset All Data</p>
                    <p className="text-xs text-slate-500">Clear preferences and history from this device</p>
                  </div>
                  <button
                    onClick={() => setShowResetConfirm(true)}
                    className="px-4 py-2 rounded-lg bg-rose-600/10 border border-rose-500/20 text-rose-400 text-sm font-medium hover:bg-rose-600/20 transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-900/50 border border-slate-800/60">
                  <div>
                    <p className="text-sm font-medium text-white">Disconnect Wallet</p>
                    <p className="text-xs text-slate-500">Remove wallet connection</p>
                  </div>
                  <button className="px-4 py-2 rounded-lg bg-rose-600/10 border border-rose-500/20 text-rose-400 text-sm font-medium hover:bg-rose-600/20 transition-colors flex items-center gap-1.5">
                    <Wallet className="h-4 w-4" />
                    Disconnect
                  </button>
                </div>
              </div>
            </motion.section>
          </div>
        </motion.div>
      </main>

      {/* Reset Confirm Modal */}
      {showResetConfirm && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
        >
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="w-full max-w-sm rounded-2xl border border-rose-500/30 bg-slate-900 p-6"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="h-10 w-10 rounded-full bg-rose-500/10 flex items-center justify-center">
                <AlertTriangle className="h-5 w-5 text-rose-400" />
              </div>
              <h3 className="text-lg font-semibold text-white">Reset All Data?</h3>
            </div>
            <p className="text-sm text-slate-400 mb-6">
              This will clear all your preferences, API keys, and local settings. This action cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setShowResetConfirm(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-sm font-medium hover:bg-slate-700 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => setShowResetConfirm(false)}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-medium hover:bg-rose-500 transition-colors"
              >
                Reset Everything
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </div>
  );
}
