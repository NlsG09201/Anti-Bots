"use client";

import Link from "next/link";
import {
  Globe,
  Radio,
  Settings,
  Shield,
  Users,
  Workflow,
} from "lucide-react";
import type { SecurityDashboard } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";

const adminLinks = [
  { href: "/dashboard/users", label: "Usuarios", icon: Users },
  { href: "/dashboard/channels", label: "Canales", icon: Radio },
  { href: "/dashboard/ips", label: "Threat intel IPs", icon: Globe },
  { href: "/dashboard/security", label: "Security SOC", icon: Shield },
  { href: "/dashboard/settings", label: "Configuración", icon: Settings },
];

interface AdminPanelProps {
  security?: SecurityDashboard;
}

export function AdminPanel({ security }: AdminPanelProps) {
  const { user } = useAuthStore();
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";

  return (
    <section
      aria-labelledby="admin-panel-title"
      className="relative z-0 isolate flex h-fit min-h-0 w-full min-w-0 self-start flex-col overflow-hidden rounded-2xl border border-cyber-border bg-cyber-surface p-4 shadow-sm sm:p-5"
    >
      <div className="mb-4 flex min-w-0 items-center gap-2">
        <Workflow size={18} className="shrink-0 text-cyber-accent" />
        <h2 id="admin-panel-title" className="truncate text-xs font-semibold uppercase tracking-widest text-cyber-muted">
          Panel administrativo
        </h2>
      </div>

      <div className="min-w-0 rounded-xl border border-cyber-border bg-cyber-bg p-3">
        <p className="break-all text-sm font-semibold leading-5 text-cyber-text" title={user?.email || undefined}>
          {user?.email || "Usuario"}
        </p>
        <p className="mt-1 text-xs capitalize text-cyber-muted">
          Rol: {user?.role ?? "—"}
        </p>
      </div>

      {security && (
        <div className="mt-3 grid grid-cols-2 gap-2 text-center">
          <div className="min-w-0 rounded-xl border border-cyber-border bg-cyber-bg px-2 py-3">
            <p className="text-lg font-mono font-bold text-cyber-danger">
              {security.summary.proxy_detections}
            </p>
            <p className="text-[10px] text-cyber-muted">Proxy</p>
          </div>
          <div className="min-w-0 rounded-xl border border-cyber-border bg-cyber-bg px-2 py-3">
            <p className="text-lg font-mono font-bold text-cyber-warning">
              {security.summary.vpn_detections}
            </p>
            <p className="text-[10px] text-cyber-muted">VPN</p>
          </div>
        </div>
      )}

      <nav aria-label="Administración" className="mt-4 grid min-w-0 grid-cols-1 gap-2">
        {adminLinks.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            className="flex min-h-11 w-full min-w-0 items-center gap-3 rounded-xl border border-cyber-border bg-cyber-bg px-3 text-xs font-medium text-cyber-muted transition-colors hover:border-cyber-accent/50 hover:bg-cyber-accent/5 hover:text-cyber-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyber-accent"
          >
            <Icon size={16} className="shrink-0" />
            <span className="min-w-0 truncate">{label}</span>
          </Link>
        ))}
      </nav>

      {!isAdmin && (
        <p className="mt-3 rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2 text-[10px] leading-5 text-cyber-muted">
          Algunas acciones requieren rol analyst/admin.
        </p>
      )}
    </section>
  );
}
