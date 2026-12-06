"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity, AlertTriangle, Ban, Binary, Bot, Brain, Calculator, ChevronDown, ClipboardList, Code, DatabaseZap,
  Fingerprint, Globe, LayoutDashboard, LogOut, MessageSquare, MonitorPlay, Radio, Radar, Rocket,
  Settings, Shield, ShieldAlert, Users, X,
} from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import clsx from "clsx";

const navGroups = [
  { label: "Principal", items: [
    { href: "/dashboard", label: "Resumen general", icon: LayoutDashboard },
    { href: "/dashboard/channels", label: "Canales conectados", icon: Radio },
    { href: "/dashboard/live-control", label: "Sala de control en vivo", icon: MonitorPlay },
    { href: "/dashboard/alerts", label: "Centro de alertas", icon: Shield },
    { href: "/dashboard/cases", label: "Incidentes", icon: ClipboardList },
  ]},
  { label: "Protección", items: [
    { href: "/dashboard/attacks", label: "Ataques", icon: AlertTriangle },
    { href: "/dashboard/bans", label: "Bloqueos", icon: Ban },
    { href: "/dashboard/viewers", label: "Espectadores", icon: Users },
    { href: "/dashboard/viewer-flow", label: "Flujo de audiencia", icon: Activity },
    { href: "/dashboard/streaming-defense", label: "Defensa de streaming", icon: Radar },
    { href: "/dashboard/operations-research", label: "Análisis operativo", icon: Calculator },
    { href: "/dashboard/bot", label: "Bot de Kick", icon: Bot },
    { href: "/dashboard/twitch-moderator", label: "Moderación de Twitch", icon: ShieldAlert },
  ]},
  { label: "Inteligencia", items: [
    { href: "/dashboard/security", label: "Centro de seguridad", icon: ShieldAlert },
    { href: "/dashboard/threat-intelligence", label: "Inteligencia de amenazas", icon: Radar },
    { href: "/dashboard/live-intelligence", label: "Inteligencia en vivo", icon: Radio },
    { href: "/dashboard/ai", label: "Análisis con IA", icon: Brain },
    { href: "/dashboard/assistant", label: "Asistente SOC", icon: MessageSquare },
    { href: "/dashboard/power-bi", label: "Power BI", icon: DatabaseZap },
    { href: "/dashboard/weka", label: "Weka J48", icon: Binary },
    { href: "/dashboard/ips", label: "IPs sospechosas", icon: Globe },
    { href: "/dashboard/fingerprints", label: "Huellas digitales", icon: Fingerprint },
  ]},
  { label: "Administración", items: [
    { href: "/dashboard/widget", label: "Widget", icon: Code },
    { href: "/dashboard/users", label: "Usuarios", icon: Users },
    { href: "/dashboard/settings", label: "Configuración", icon: Settings },
    { href: "/dashboard/deploy", label: "Despliegue", icon: Rocket },
  ]},
];

export function getDashboardPageTitle(pathname: string) {
  return navGroups.flatMap((group) => group.items).find((item) => item.href === pathname)?.label ?? "Espacio de seguridad";
}

export function Sidebar({ mobileOpen = false, onClose }: { mobileOpen?: boolean; onClose?: () => void }) {
  const pathname = usePathname();
  const { logout, user } = useAuthStore();

  return (
    <>
      {mobileOpen && <button type="button" aria-label="Cerrar menú" onClick={onClose} className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-sm md:hidden" />}
      <aside id="primary-navigation" className={clsx(
        "fixed inset-y-0 left-0 z-50 flex h-dvh w-[min(19rem,88vw)] -translate-x-full flex-col border-r border-cyber-border bg-cyber-surface shadow-2xl transition-transform duration-200 md:fixed md:inset-y-0 md:left-0 md:z-20 md:h-screen md:w-64 md:translate-x-0 md:shadow-none",
        mobileOpen && "translate-x-0",
      )}>
        <div className="flex h-[4.5rem] shrink-0 items-center justify-between border-b border-cyber-border px-5">
          <Link href="/dashboard" prefetch={false} onClick={onClose} className="flex items-center gap-3 rounded-md focus-visible:outline-none">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyber-accent text-white shadow-lg shadow-cyber-accent/20"><Shield size={20} strokeWidth={2.2} /></span>
            <span><span className="block text-sm font-extrabold tracking-[.06em] text-cyber-text">STREAM<span className="text-cyber-accent">SHIELD</span></span><span className="mt-0.5 block text-[9px] font-semibold uppercase tracking-[.18em] text-cyber-muted">Security operations</span></span>
          </Link>
          <button type="button" onClick={onClose} aria-label="Cerrar navegación" className="rounded-lg p-2 text-cyber-muted hover:bg-cyber-surface-elevated hover:text-cyber-text md:hidden"><X size={18} /></button>
        </div>
        <div className="mx-3 mt-4 rounded-xl border border-cyber-accent/20 bg-cyber-accent/5 px-3 py-3">
          <div className="flex items-center justify-between"><span className="text-[9px] font-bold uppercase tracking-[.18em] text-cyber-muted">Workspace</span><span className="h-1.5 w-1.5 rounded-full bg-cyber-accent" /></div>
          <p className="mt-1 text-xs font-semibold text-cyber-text">Centro de protección</p>
          <p className="mt-0.5 text-[10px] text-cyber-muted">Monitoreo de comunidades</p>
        </div>
        <nav aria-label="Navegación principal" className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4">
          {navGroups.map((group, index) => {
            const activeGroup = group.items.some((item) => item.href === pathname);
            return <details key={group.label} open={activeGroup || index === 0} className="group">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between rounded-lg px-2 text-[9px] font-bold uppercase tracking-[.18em] text-cyber-muted hover:text-cyber-text [&::-webkit-details-marker]:hidden">
                {group.label}<ChevronDown size={13} className="transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-1 space-y-1">
                {group.items.map(({ href, label, icon: Icon }) => {
                  const active = pathname === href;
                  return <Link key={href} href={href} prefetch={false} onClick={onClose} aria-current={active ? "page" : undefined} className={clsx(
                    "group/link flex min-h-10 items-center gap-3 rounded-xl px-3 text-[12px] font-medium transition-all",
                    active ? "bg-cyber-accent text-white shadow-md shadow-cyber-accent/15" : "text-cyber-muted hover:bg-cyber-surface-elevated hover:text-cyber-text",
                  )}>
                    <Icon size={15} strokeWidth={1.9} /><span>{label}</span>
                    {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-white" />}
                  </Link>;
                })}
              </div>
            </details>;
          })}
        </nav>
        <div className="shrink-0 border-t border-cyber-border p-4">
          <div className="mb-3 flex items-center gap-3 rounded-xl bg-cyber-bg/70 p-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-cyber-surface-elevated text-xs font-bold text-cyber-accent">{(user?.email?.[0] || "U").toUpperCase()}</span>
            <div className="min-w-0"><p className="truncate text-[11px] font-semibold text-cyber-text">{user?.email || "Usuario"}</p><p className="text-[9px] text-cyber-muted">Cuenta activa</p></div>
          </div>
          <button type="button" onClick={logout} className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-xs font-semibold text-cyber-muted transition-colors hover:bg-cyber-danger/10 hover:text-cyber-danger"><LogOut size={15} />Cerrar sesión</button>
        </div>
      </aside>
    </>
  );
}