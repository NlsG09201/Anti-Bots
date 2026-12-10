"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity, AlertTriangle, Ban, Binary, Bot, Brain, Calculator, ChevronDown, Code,
  DatabaseZap, Fingerprint, Globe, LayoutDashboard, LogOut, MessageSquare, MonitorPlay, Radio,
  Radar, Rocket, Settings, Shield, ShieldAlert, Users, X,
} from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import clsx from "clsx";

const navGroups = [
  { label: "Workspace", items: [
    { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
    { href: "/dashboard/channels", label: "Connected channels", icon: Radio },
    { href: "/dashboard/live-control", label: "Live control room", icon: MonitorPlay },
    { href: "/dashboard/alerts", label: "Alert center", icon: Shield },
  ]},
  { label: "Active protection", items: [
    { href: "/dashboard/attacks", label: "Attacks", icon: AlertTriangle },
    { href: "/dashboard/bans", label: "Bans", icon: Ban },
    { href: "/dashboard/viewers", label: "Viewers", icon: Users },
    { href: "/dashboard/viewer-flow", label: "Viewer flow", icon: Activity },
    { href: "/dashboard/operations-research", label: "Operations research", icon: Calculator },
    { href: "/dashboard/bot", label: "Kick bot", icon: Bot },
    { href: "/dashboard/twitch-moderator", label: "Twitch moderation", icon: ShieldAlert },
  ]},
  { label: "Threat intelligence", items: [
    { href: "/dashboard/security", label: "SOC overview", icon: ShieldAlert },
    { href: "/dashboard/threat-intelligence", label: "Threat intelligence", icon: Radar },
    { href: "/dashboard/live-intelligence", label: "Live intelligence", icon: Radio },
    { href: "/dashboard/ai", label: "AI analytics", icon: Brain },
    { href: "/dashboard/assistant", label: "SOC assistant", icon: MessageSquare },
    { href: "/dashboard/power-bi", label: "Power BI", icon: DatabaseZap },
    { href: "/dashboard/weka", label: "Weka J48 model", icon: Binary },
    { href: "/dashboard/ips", label: "IP addresses", icon: Globe },
    { href: "/dashboard/fingerprints", label: "Fingerprints", icon: Fingerprint },
  ]},
  { label: "Administration", items: [
    { href: "/dashboard/widget", label: "Security widget", icon: Code },
    { href: "/dashboard/users", label: "Team and users", icon: Users },
    { href: "/dashboard/settings", label: "Settings", icon: Settings },
    { href: "/dashboard/deploy", label: "System status", icon: Rocket },
  ]},
];

export function getDashboardPageTitle(pathname: string) {
  return navGroups.flatMap(group => group.items).find(item => item.href === pathname)?.label ?? "Security center";
}

export function Sidebar({ mobileOpen = false, onClose }: { mobileOpen?: boolean; onClose?: () => void }) {
  const pathname = usePathname();
  const { logout, user } = useAuthStore();

  return <>
    {mobileOpen && <button type="button" aria-label="Close navigation menu" onClick={onClose} className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-sm md:hidden" />}
    <aside id="primary-navigation" aria-label="Primary navigation" className={clsx(
      "fixed inset-y-0 left-0 z-50 flex h-dvh w-[min(19rem,88vw)] -translate-x-full flex-col border-r border-cyber-border bg-cyber-surface shadow-2xl transition-transform duration-200 md:sticky md:top-0 md:z-20 md:h-screen md:w-[17rem] md:translate-x-0 md:shadow-none",
      mobileOpen && "translate-x-0"
    )}>
      <div className="flex h-[4.75rem] shrink-0 items-center justify-between border-b border-cyber-border px-5">
        <Link href="/dashboard" prefetch={false} onClick={onClose} className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyber-accent/10 text-cyber-accent ring-1 ring-inset ring-cyber-accent/25"><Shield size={21} strokeWidth={2.1}/></span>
          <span><span className="block text-[15px] font-bold tracking-tight text-cyber-text">Anti-Bots AI<span className="text-cyber-accent">.</span></span><span className="mt-0.5 block text-[9px] font-semibold uppercase tracking-[.2em] text-cyber-muted">Security operations</span></span>
        </Link>
        <button type="button" onClick={onClose} aria-label="Close navigation" className="grid h-9 w-9 place-items-center rounded-lg text-cyber-muted hover:bg-cyber-surface-elevated md:hidden"><X size={18}/></button>
      </div>

      <div className="mx-4 mt-4 rounded-xl border border-cyber-accent/20 bg-cyber-accent/[.06] p-3">
        <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-cyber-accent shadow-[0_0_12px_rgb(var(--cyber-accent-rgb)/.9)]"/><span className="text-[10px] font-bold uppercase tracking-[.16em] text-cyber-accent">Active workspace</span></div>
        <p className="mt-1.5 truncate text-xs font-semibold text-cyber-text">{user?.email || "Your security workspace"}</p>
      </div>

      <nav aria-label="Main navigation" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-4">
        {navGroups.map(group => {
          const activeGroup = group.items.some(item => pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href + "/")));
          return <details key={group.label} open={activeGroup || group.label === "Workspace"} className="group/nav">
            <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between rounded-lg px-2 text-[9px] font-bold uppercase tracking-[.18em] text-cyber-muted/80 transition-colors hover:bg-cyber-surface-elevated hover:text-cyber-text [&::-webkit-details-marker]:hidden">
              {group.label}<ChevronDown size={13} className="transition-transform group-open/nav:rotate-180"/>
            </summary>
            <div className="mt-1 space-y-1">
              {group.items.map(({href,label,icon:Icon}) => {
                const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));
                return <Link key={href} href={href} prefetch={false} onClick={onClose} aria-current={active ? "page" : undefined}
                  className={clsx("group flex min-h-10 items-center gap-3 rounded-xl px-3 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyber-accent",
                    active ? "bg-cyber-accent/10 text-cyber-accent ring-1 ring-inset ring-cyber-accent/25 shadow-[inset_3px_0_0_rgb(var(--cyber-accent-rgb))]" : "text-cyber-muted hover:bg-cyber-surface-elevated hover:text-cyber-text")}>
                  <Icon size={16} strokeWidth={1.8} className={active ? "text-cyber-accent" : "text-cyber-muted group-hover:text-cyber-text"}/><span className="min-w-0 truncate">{label}</span>
                </Link>;
              })}
            </div>
          </details>;
        })}
      </nav>

      <div className="shrink-0 border-t border-cyber-border p-3">
        <div className="flex items-center gap-3 rounded-xl p-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-cyber-surface-elevated text-xs font-bold text-cyber-accent">{(user?.email?.[0] || "U").toUpperCase()}</span>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-cyber-text">{user?.email || "User"}</p><p className="text-[10px] text-cyber-muted">Signed-in account</p></div>
          <button type="button" onClick={logout} aria-label="Sign out" title="Sign out" className="grid h-9 w-9 place-items-center rounded-lg text-cyber-muted transition-colors hover:bg-cyber-danger/10 hover:text-cyber-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyber-accent"><LogOut size={16}/></button>
        </div>
      </div>
    </aside>
  </>;
}
