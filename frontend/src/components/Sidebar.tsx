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
    { href: "/dashboard", label: "Resumen general", icon: LayoutDashboard },
    { href: "/dashboard/channels", label: "Canales conectados", icon: Radio },
    { href: "/dashboard/live-control", label: "Sala de control en vivo", icon: MonitorPlay },
    { href: "/dashboard/alerts", label: "Centro de alertas", icon: Shield },
  ]},
  { label: "Protección activa", items: [
    { href: "/dashboard/attacks", label: "Ataques", icon: AlertTriangle },
    { href: "/dashboard/bans", label: "Bloqueos", icon: Ban },
    { href: "/dashboard/viewers", label: "Espectadores", icon: Users },
    { href: "/dashboard/viewer-flow", label: "Flujo de audiencia", icon: Activity },
    { href: "/dashboard/operations-research", label: "Análisis operativo", icon: Calculator },
    { href: "/dashboard/bot", label: "Bot de Kick", icon: Bot },
    { href: "/dashboard/twitch-moderator", label: "Moderación Twitch", icon: ShieldAlert },
  ]},
  { label: "Threat intelligence", items: [
    { href: "/dashboard/security", label: "Centro SOC", icon: ShieldAlert },
    { href: "/dashboard/threat-intelligence", label: "Amenazas", icon: Radar },
    { href: "/dashboard/live-intelligence", label: "Inteligencia en vivo", icon: Radio },
    { href: "/dashboard/ai", label: "Analítica de IA", icon: Brain },
    { href: "/dashboard/assistant", label: "Asistente SOC", icon: MessageSquare },
    { href: "/dashboard/power-bi", label: "Power BI", icon: DatabaseZap },
    { href: "/dashboard/weka", label: "Modelo Weka J48", icon: Binary },
    { href: "/dashboard/ips", label: "Direcciones IP", icon: Globe },
    { href: "/dashboard/fingerprints", label: "Huellas digitales", icon: Fingerprint },
  ]},
  { label: "Administración", items: [
    { href: "/dashboard/widget", label: "Widget de seguridad", icon: Code },
    { href: "/dashboard/users", label: "Equipo y usuarios", icon: Users },
    { href: "/dashboard/settings", label: "Configuración", icon: Settings },
    { href: "/dashboard/deploy", label: "Estado del sistema", icon: Rocket },
  ]},
];

export function getDashboardPageTitle(pathname: string) {
  return navGroups.flatMap(group => group.items).find(item => item.href === pathname)?.label ?? "Centro de seguridad";
}

export function Sidebar({ mobileOpen = false, onClose }: { mobileOpen?: boolean; onClose?: () => void }) {
  const pathname = usePathname();
  const { logout, user } = useAuthStore();

  return <>
    {mobileOpen && <button type="button" aria-label="Cerrar menú" onClick={onClose} className="fixed inset-0 z-40 bg-slate-950/75 backdrop-blur-sm md:hidden" />}
    <aside id="primary-navigation" aria-label="Navegación del panel" className={clsx(
      "fixed inset-y-0 left-0 z-50 flex h-dvh w-[min(19rem,88vw)] -translate-x-full flex-col border-r border-cyber-border bg-cyber-surface shadow-2xl shadow-black/30 transition-transform duration-200 md:sticky md:top-0 md:z-20 md:h-screen md:w-[17.5rem] md:translate-x-0 md:shadow-none",
      mobileOpen && "translate-x-0"
    )}>
      <div className="flex h-[4.75rem] shrink-0 items-center justify-between border-b border-cyber-border/80 px-5">
        <Link href="/dashboard" prefetch={false} onClick={onClose} className="flex items-center gap-3 rounded-lg focus-visible:outline-offset-4">
          <span className="grid h-10 w-10 place-items-center rounded-xl border border-cyber-accent/25 bg-cyber-accent/10 text-cyber-accent shadow-[0_0_24px_rgb(var(--cyber-accent-rgb)/.08)]"><Shield size={21} strokeWidth={2.1}/></span>
          <span><span className="block text-[15px] font-bold tracking-tight text-cyber-text">Anti-Bots <span className="text-cyber-accent">AI</span></span><span className="mt-0.5 block text-[9px] font-semibold uppercase tracking-[.2em] text-cyber-muted">Security operations</span></span>
        </Link>
        <button type="button" onClick={onClose} aria-label="Cerrar navegación" className="grid h-9 w-9 place-items-center rounded-lg text-cyber-muted transition-colors hover:bg-cyber-surface-elevated hover:text-cyber-text md:hidden"><X size={18}/></button>
      </div>

      <div className="mx-4 mt-4 rounded-xl border border-cyber-accent/20 bg-gradient-to-br from-cyber-accent/[.09] to-transparent p-3.5">
        <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-cyber-accent shadow-[0_0_12px_rgb(var(--cyber-accent-rgb)/.9)]"/><span className="text-[10px] font-bold uppercase tracking-[.16em] text-cyber-accent">Workspace activo</span></div>
        <p className="mt-1.5 truncate text-xs font-semibold text-cyber-text">{user?.email || "Tu espacio de seguridad"}</p>
        <p className="mt-1 text-[10px] text-cyber-muted">Consola de protección y moderación</p>
      </div>

      <nav aria-label="Navegación principal" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-4">
        {navGroups.map(group => {
          const activeGroup = group.items.some(item => item.href === pathname);
          return <details key={group.label} open={activeGroup || group.label === "Workspace"} className="group/nav">
            <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between rounded-lg px-2 text-[9px] font-bold uppercase tracking-[.18em] text-cyber-muted/80 transition-colors hover:bg-cyber-surface-elevated/70 hover:text-cyber-text [&::-webkit-details-marker]:hidden">
              {group.label}<ChevronDown size={13} className="transition-transform group-open/nav:rotate-180"/>
            </summary>
            <div className="mt-1 space-y-1">
              {group.items.map(({href,label,icon:Icon}) => {
                const active = pathname === href;
                return <Link key={href} href={href} prefetch={false} onClick={onClose} aria-current={active ? "page" : undefined}
                  className={clsx("group flex min-h-10 items-center gap-3 rounded-xl px-3 text-[12px] font-medium transition-all duration-150",
                    active ? "bg-cyber-accent/10 text-cyber-accent ring-1 ring-inset ring-cyber-accent/25 shadow-[inset_3px_0_0_rgb(var(--cyber-accent-rgb))]" : "text-cyber-muted hover:bg-cyber-surface-elevated hover:text-cyber-text")}>
                  <Icon size={16} strokeWidth={1.8} className={active ? "shrink-0 text-cyber-accent" : "shrink-0 text-cyber-muted group-hover:text-cyber-text"}/><span className="min-w-0 truncate">{label}</span>
                </Link>;
              })}
            </div>
          </details>;
        })}
      </nav>

      <div className="shrink-0 border-t border-cyber-border/80 bg-cyber-bg/30 p-3">
        <div className="flex items-center gap-3 rounded-xl p-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-cyber-accent/20 bg-cyber-accent/10 text-xs font-bold text-cyber-accent">{(user?.email?.[0] || "U").toUpperCase()}</span>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-cyber-text">{user?.email || "Usuario"}</p><p className="text-[10px] text-cyber-muted">Cuenta conectada</p></div>
          <button type="button" onClick={logout} aria-label="Cerrar sesión" title="Cerrar sesión" className="grid h-10 w-10 place-items-center rounded-lg text-cyber-muted transition-colors hover:bg-cyber-danger/10 hover:text-cyber-danger"><LogOut size={16}/></button>
        </div>
      </div>
    </aside>
  </>;
}
