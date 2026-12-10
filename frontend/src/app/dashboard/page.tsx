"use client";

import { Activity, Shield, ArrowUpRight, RadioTower } from "lucide-react";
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

export default function SocDashboardPage() {
  const {
    displayStats, timeline, heatmap, gatewayTimeline, displayAlerts, suspectedViewers,
    liveStream, security, mapThreats, threatTimeline, connected, displaySoc, socFeedEvents, liveEvents,
  } = useSocData();
  const { overview: tbiOverview, detections: tbiDetections, loading: tbiLoading } = useTwitchBotsSoc();
  const { overview: pmhOverview, loading: pmhLoading } = usePlatformMonitorHealth();

  return (
    <div className="min-w-0 space-y-6 sm:space-y-7">
      <section className="relative isolate overflow-hidden rounded-2xl border border-cyber-border bg-gradient-to-br from-cyber-surface via-cyber-surface to-cyber-accent/[.055] p-5 shadow-xl shadow-black/10 sm:p-7">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-28 -z-10 h-72 w-72 rounded-full bg-cyber-accent/[.08] blur-3xl"/>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-cyber-accent/30 to-transparent"/>
        <div className="relative flex min-w-0 flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyber-accent/20 bg-cyber-accent/[.08] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-cyber-accent">
              <Shield size={13}/> Resumen de seguridad
            </div>
            <h1 className="max-w-3xl text-2xl font-semibold leading-tight tracking-[-.035em] text-cyber-text sm:text-3xl lg:text-[2.15rem]">
              Tu centro de seguridad en vivo
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-cyber-muted sm:text-[15px]">
              Revisa la actividad de tus canales, las señales de amenaza y las alertas de moderación. Las métricas muestran los datos disponibles de tus canales conectados.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Badge variant={connected ? "default" : "muted"}>
              <span className={cn("mr-1.5 inline-block h-2 w-2 rounded-full", connected ? "bg-emerald-400 animate-pulse" : "bg-cyber-muted")}/>
              {connected ? "Actividad en vivo" : "Reconectando"}
            </Badge>
            <Badge variant="info"><Activity size={12} className="mr-1 inline"/>{displayStats?.active_attacks ?? 0} ataques activos</Badge>
          </div>
        </div>
        <div className="relative mt-6 grid gap-3 border-t border-cyber-border/70 pt-5 sm:grid-cols-2">
          <div className="flex items-center gap-3 rounded-xl bg-cyber-bg/45 px-3 py-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-lg border border-cyber-accent/20 bg-cyber-accent/10 text-cyber-accent"><RadioTower size={17}/></span>
            <div><p className="text-[10px] font-semibold uppercase tracking-wider text-cyber-muted">Canales y eventos</p><p className="mt-0.5 text-xs font-medium text-cyber-text">Visibilidad centralizada</p></div>
          </div>
          <div className="flex items-center gap-3 rounded-xl bg-cyber-bg/45 px-3 py-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-lg border border-cyber-accent/20 bg-cyber-accent/10 text-cyber-accent"><ArrowUpRight size={17}/></span>
            <div><p className="text-[10px] font-semibold uppercase tracking-wider text-cyber-muted">Análisis operativo</p><p className="mt-0.5 text-xs font-medium text-cyber-text">Señales con contexto</p></div>
          </div>
        </div>
      </section>

      <MetricsGrid stats={displayStats} security={security}/>
      <PlatformSocPanel soc={displaySoc}/>
      <KnownBotsPanel overview={tbiOverview} detections={tbiDetections} loading={tbiLoading}/>
      <BotRegistryPanel/>
      <PlatformMonitorHealthPanel overview={pmhOverview} loading={pmhLoading}/>

      <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-12 xl:gap-6">
        <div className="min-w-0 space-y-5 xl:col-span-8 xl:space-y-6">
          <section className="min-w-0 overflow-hidden rounded-2xl border border-cyber-border bg-cyber-surface/65 p-3 shadow-sm sm:p-4">
            <div className="mb-3 flex items-center justify-between gap-3 px-1">
              <div><p className="text-xs font-semibold text-cyber-text">Mapa global de amenazas</p><p className="mt-1 text-[10px] text-cyber-muted">Distribución geográfica de eventos disponibles</p></div>
              <span className="rounded-full border border-cyber-border bg-cyber-bg px-2.5 py-1 text-[9px] font-semibold uppercase tracking-wider text-cyber-muted">Inteligencia</span>
            </div>
            <AttackMap threats={mapThreats}/>
          </section>
          <RealtimeCharts timeline={timeline} heatmap={heatmap} gateway={gatewayTimeline}/>
        </div>
        <div className="min-w-0 space-y-5 xl:col-span-4 xl:space-y-6">
          <SuspiciousViewers viewers={suspectedViewers} stream={liveStream}/>
          <ThreatTimeline entries={threatTimeline}/>
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-3 lg:gap-6">
        <div className="min-w-0 space-y-5 lg:col-span-2 lg:space-y-6">
          <LiveEventFeed events={socFeedEvents} liveEvents={liveEvents}/>
          <AlertsPanel alerts={displayAlerts}/>
        </div>
        <div className="min-w-0"><AdminPanel security={security}/></div>
      </div>
    </div>
  );
}
