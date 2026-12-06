"use client";

import { Activity, ArrowUpRight, Clock3, ShieldCheck, Sparkles } from "lucide-react";
import { AttackMap } from "@/components/soc/AttackMap";
import { MetricsGrid } from "@/components/soc/MetricsGrid";
import { RealtimeCharts } from "@/components/soc/RealtimeCharts";
import { SuspiciousViewers } from "@/components/soc/SuspiciousViewers";
import { ThreatTimeline } from "@/components/soc/ThreatTimeline";
import { AlertsPanel } from "@/components/soc/AlertsPanel";
import { AdminPanel } from "@/components/soc/AdminPanel";
import { LiveEventFeed } from "@/components/soc/LiveEventFeed";
import { PlatformSocPanel } from "@/components/soc/PlatformSocPanel";
import { KnownBotsPanel } from "@/components/soc/KnownBotsPanel";
import { BotRegistryPanel } from "@/components/soc/BotRegistryPanel";
import { PlatformMonitorHealthPanel } from "@/components/soc/PlatformMonitorHealthPanel";
import { Badge } from "@/components/ui/badge";
import { useSocData } from "@/hooks/useSocData";
import { useTwitchBotsSoc } from "@/hooks/useTwitchBotsSoc";
import { usePlatformMonitorHealth } from "@/hooks/usePlatformMonitorHealth";
import { cn } from "@/lib/utils";

function SectionHeading({ eyebrow, title, detail }: { eyebrow: string; title: string; detail?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[.2em] text-cyber-accent">{eyebrow}</p>
        <h2 className="mt-1 text-lg font-semibold tracking-tight text-cyber-text">{title}</h2>
        {detail && <p className="mt-1 text-xs text-cyber-muted">{detail}</p>}
      </div>
    </div>
  );
}

export default function SocDashboardPage() {
  const {
    displayStats, timeline, heatmap, gatewayTimeline, displayAlerts,
    suspectedViewers, liveStream, security, mapThreats, threatTimeline,
    connected, displaySoc, socFeedEvents, liveEvents,
  } = useSocData();
  const { overview: tbiOverview, detections: tbiDetections, loading: tbiLoading } = useTwitchBotsSoc();
  const { overview: pmhOverview, loading: pmhLoading } = usePlatformMonitorHealth();

  return (
    <div className="space-y-8">
      <section className="grid-pattern relative overflow-hidden rounded-[1.75rem] border border-cyber-border p-6 shadow-2xl shadow-black/10 sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-80 w-80 rounded-full bg-cyber-accent/10 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute bottom-0 right-[28%] h-40 w-40 rounded-full bg-cyber-info/5 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-7 xl:flex-row xl:items-end">
          <div className="max-w-2xl">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-cyber-accent/25 bg-cyber-accent/10 px-3 py-1.5 text-[11px] font-semibold text-cyber-accent">
              <Sparkles size={13} /> CENTRO DE OPERACIONES DE SEGURIDAD
            </div>
            <h1 className="text-3xl font-semibold leading-tight tracking-[-.04em] text-cyber-text sm:text-4xl">
              Tu comunidad, <span className="text-cyber-accent">bajo control.</span>
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-cyber-muted sm:text-base">
              Supervisa tus canales, investiga señales sospechosas y coordina la respuesta desde un solo centro de seguridad.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={connected ? "default" : "muted"}>
              <span className={cn("mr-1.5 inline-block h-2 w-2 rounded-full", connected ? "animate-pulse bg-cyber-accent" : "bg-cyber-muted")} />
              {connected ? "Conexión en vivo" : "Reconectando"}
            </Badge>
            <Badge variant="info"><Activity size={12} className="mr-1 inline" />{displayStats?.active_attacks ?? 0} incidentes activos</Badge>
          </div>
        </div>
        <div className="relative mt-8 grid grid-cols-1 gap-3 border-t border-cyber-border/70 pt-5 sm:grid-cols-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyber-accent/10 text-cyber-accent"><ShieldCheck size={18} /></span>
            <span><span className="block text-xs font-semibold text-cyber-text">Protección inteligente</span><span className="mt-0.5 block text-[11px] text-cyber-muted">Detección y revisión de señales</span></span>
          </div>
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyber-info/10 text-cyber-info"><Activity size={18} /></span>
            <span><span className="block text-xs font-semibold text-cyber-text">Actividad de canales</span><span className="mt-0.5 block text-[11px] text-cyber-muted">Datos disponibles de tus conexiones</span></span>
          </div>
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyber-warning/10 text-cyber-warning"><Clock3 size={18} /></span>
            <span><span className="block text-xs font-semibold text-cyber-text">Respuesta centralizada</span><span className="mt-0.5 block text-[11px] text-cyber-muted">Alertas, eventos e historial</span></span>
          </div>
        </div>
      </section>

      <section>
        <SectionHeading eyebrow="Visión general" title="Indicadores de seguridad" detail="Métricas agregadas de los canales y servicios disponibles para tu cuenta." />
        <MetricsGrid stats={displayStats} security={security} />
      </section>

      <section>
        <SectionHeading eyebrow="Ecosistema" title="Estado de plataformas" detail="Visibilidad por plataforma según las integraciones configuradas." />
        <PlatformSocPanel soc={displaySoc} />
      </section>

      <section className="grid grid-cols-1 gap-5 2xl:grid-cols-2">
        <div className="space-y-4">
          <SectionHeading eyebrow="Inteligencia de amenazas" title="Red de bots y detecciones" detail="Señales y coincidencias disponibles en el análisis." />
          <KnownBotsPanel overview={tbiOverview} detections={tbiDetections} loading={tbiLoading} />
          <BotRegistryPanel />
        </div>
        <div className="space-y-4">
          <SectionHeading eyebrow="Salud operativa" title="Monitoreo de integraciones" detail="Estado de los conectores y servicios de observabilidad." />
          <PlatformMonitorHealthPanel overview={pmhOverview} loading={pmhLoading} />
          <AdminPanel security={security} />
        </div>
      </section>

      <section>
        <SectionHeading eyebrow="Análisis geográfico" title="Mapa de actividad y amenazas" detail="Distribución de señales registradas por el sistema." />
        <div className="overflow-hidden rounded-2xl border border-cyber-border bg-cyber-surface p-3 sm:p-5">
          <AttackMap threats={mapThreats} />
        </div>
      </section>

      <section>
        <SectionHeading eyebrow="Tendencias" title="Actividad a lo largo del tiempo" detail="Evolución de eventos y señales detectadas." />
        <RealtimeCharts timeline={timeline} heatmap={heatmap} gateway={gatewayTimeline} />
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-7">
          <SectionHeading eyebrow="Respuesta" title="Eventos recientes" />
          <LiveEventFeed events={socFeedEvents} liveEvents={liveEvents} />
        </div>
        <div className="space-y-4 xl:col-span-5">
          <SectionHeading eyebrow="Atención prioritaria" title="Espectadores sospechosos" />
          <SuspiciousViewers viewers={suspectedViewers} stream={liveStream} />
        </div>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <div className="space-y-4">
          <SectionHeading eyebrow="Centro de alertas" title="Alertas que requieren revisión" />
          <AlertsPanel alerts={displayAlerts} />
        </div>
        <div className="space-y-4">
          <SectionHeading eyebrow="Secuencia de eventos" title="Línea de tiempo de amenazas" />
          <ThreatTimeline entries={threatTimeline} />
        </div>
      </section>
    </div>
  );
}