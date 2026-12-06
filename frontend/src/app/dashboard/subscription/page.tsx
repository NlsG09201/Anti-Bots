"use client";

import { useEffect, useState } from "react";
import { Activity, Building2, CheckCircle2, CreditCard, Users, Radio, AlertCircle } from "lucide-react";
import { getAccessToken } from "@/lib/api";

type UsageValue = { channels: number; seats: number; monthly_events: number };
type Overview = {
  entitlement_version: number;
  workspace: { id: string; name: string };
  plan: { code: string; name: string; limits: UsageValue };
  usage: UsageValue;
  remaining: UsageValue;
  enforcement: { channels: string; seats: string; monthly_events: string };
  billing: { status: string; provider_configured: boolean; message: string };
};

const PLANS = [
  { code: "basic", name: "Basic", description: "Para creadores que empiezan", channels: 1, seats: 1, events: "10.000" },
  { code: "professional", name: "Professional", description: "Para equipos y agencias", channels: 5, seats: 5, events: "100.000" },
  { code: "enterprise", name: "Enterprise", description: "Para operaciones a gran escala", channels: 25, seats: 25, events: "1.000.000" },
];

function UsageBar({ label, used, limit, hardLimit = false }: { label: string; used: number; limit: number; hardLimit?: boolean }) {
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-cyber-muted">{label}</span>
        <span className="font-medium text-cyber-text tabular-nums">{used.toLocaleString("es-CO")} / {limit.toLocaleString("es-CO")}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-cyber-bg">
        <div className="h-full rounded-full bg-cyber-accent transition-all" style={{ width: `${percent}%` }} />
      </div>
      <p className="text-xs text-cyber-muted">{hardLimit ? "Límite aplicado al crear canales" : "Medición informativa; límite aún no aplicado"}</p>
    </div>
  );
}

export default function SubscriptionPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const token = getAccessToken();
    fetch("/api/v1/saas/overview", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body?.detail?.message || body?.message || "No se pudo consultar el plan.");
        return body as Overview;
      })
      .then(setOverview)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "No se pudo consultar la suscripción.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  return (
    <section className="space-y-6">
      <header className="rounded-2xl border border-cyber-border bg-cyber-surface p-6">
        <div className="flex items-center gap-3">
          <CreditCard className="text-cyber-accent" size={24} />
          <div>
            <h1 className="text-2xl font-semibold text-cyber-text">Planes y suscripción</h1>
            <p className="text-sm text-cyber-muted">Control de uso, capacidades y estado comercial del espacio de trabajo.</p>
          </div>
        </div>
      </header>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-cyber-danger/30 bg-cyber-danger/10 p-4 text-sm text-cyber-danger">
          <AlertCircle size={18} /> {error}
        </div>
      )}
      {loading && <p className="text-sm text-cyber-muted">Consultando el uso del espacio...</p>}

      {overview && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <article className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
              <div className="flex items-center gap-2 text-cyber-muted"><Building2 size={17} /> Espacio de trabajo</div>
              <p className="mt-2 text-lg font-semibold text-cyber-text">{overview.workspace.name}</p>
              <p className="mt-1 text-xs text-cyber-muted">Cuenta multiusuario aislada por organización</p>
            </article>
            <article className="rounded-xl border border-cyber-accent/40 bg-cyber-surface p-5">
              <div className="flex items-center gap-2 text-cyber-muted"><CheckCircle2 size={17} /> Plan actual</div>
              <p className="mt-2 text-lg font-semibold capitalize text-cyber-text">{overview.plan.name}</p>
              <p className="mt-1 text-xs text-cyber-muted">Versión de permisos {overview.entitlement_version}</p>
            </article>
            <article className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
              <div className="flex items-center gap-2 text-cyber-muted"><CreditCard size={17} /> Facturación</div>
              <p className="mt-2 text-lg font-semibold text-cyber-text">Configuración pendiente</p>
              <p className="mt-1 text-xs text-cyber-muted">{overview.billing.message}</p>
            </article>
          </div>

          <div className="rounded-2xl border border-cyber-border bg-cyber-surface p-6 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-cyber-text">Consumo del período</h2>
              <p className="text-sm text-cyber-muted">Los límites técnicos se aplican en el servidor, no solo en la interfaz.</p>
            </div>
            <UsageBar label="Canales protegidos" used={overview.usage.channels} limit={overview.plan.limits.channels} hardLimit />
            <UsageBar label="Usuarios activos" used={overview.usage.seats} limit={overview.plan.limits.seats} />
            <UsageBar label="Eventos del mes" used={overview.usage.monthly_events} limit={overview.plan.limits.monthly_events} />
          </div>

          <div>
            <div className="mb-3">
              <h2 className="text-lg font-semibold text-cyber-text">Opciones de plan</h2>
              <p className="text-sm text-cyber-muted">Capacidades técnicas de referencia. Los precios y cobros aún no están habilitados.</p>
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              {PLANS.map((plan) => {
                const current = plan.code === overview.plan.code;
                return (
                  <article key={plan.code} className={`rounded-2xl border p-5 ${current ? "border-cyber-accent bg-cyber-accent/5" : "border-cyber-border bg-cyber-surface"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg font-semibold text-cyber-text">{plan.name}</h3>
                      {current && <span className="rounded-full bg-cyber-accent/15 px-2 py-1 text-xs font-medium text-cyber-accent">Plan actual</span>}
                    </div>
                    <p className="mt-1 text-sm text-cyber-muted">{plan.description}</p>
                    <ul className="mt-5 space-y-3 text-sm text-cyber-text">
                      <li className="flex items-center gap-2"><Radio size={16} className="text-cyber-accent" /> {plan.channels} canales</li>
                      <li className="flex items-center gap-2"><Users size={16} className="text-cyber-accent" /> {plan.seats} usuarios</li>
                      <li className="flex items-center gap-2"><Activity size={16} className="text-cyber-accent" /> {plan.events} eventos / mes</li>
                    </ul>
                    <p className="mt-5 border-t border-cyber-border pt-3 text-xs text-cyber-muted">Cambio de plan y pagos: próximamente, tras configurar un proveedor de facturación.</p>
                  </article>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
