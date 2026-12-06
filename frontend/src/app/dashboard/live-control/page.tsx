"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, Ban, ExternalLink, Eye, Loader2, MonitorPlay, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { useApiToken } from "@/stores/authStore";

type Stream = {
  id: string;
  platform: "twitch" | "kick" | "youtube" | "tiktok" | string;
  external_id: string;
  channel_name: string;
  is_live: boolean;
  viewer_count: number;
  login?: string | null;
  can_manage?: boolean;
};
type Viewer = {
  id: string;
  platform_user_id?: string | null;
  platform_username?: string | null;
  risk_score: number;
  is_suspected_bot: boolean;
  is_active: boolean;
  chat_messages: number;
  j48_is_bot?: boolean | null;
  j48_probability?: number | null;
};

function csrfToken() {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(/(?:^|;\\s*)ss_csrf_token=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : "";
}

function playerUrl(stream: Stream): string | null {
  const channel = encodeURIComponent(stream.login || stream.channel_name);
  if (stream.platform === "twitch") {
    const parent = typeof window === "undefined" ? "" : window.location.hostname;
    return parent ? `https://player.twitch.tv/?channel=${channel}&parent=${encodeURIComponent(parent)}&autoplay=false&muted=true` : null;
  }
  if (stream.platform === "kick") return `https://player.kick.com/${channel}`;
  if (stream.platform === "youtube") {
    return `https://www.youtube.com/embed/live_stream?channel=${encodeURIComponent(stream.external_id)}`;
  }
  return null;
}

export default function LiveControlPage() {
  const token = useApiToken();
  const [streams, setStreams] = useState<Stream[]>([]);
  const [streamId, setStreamId] = useState("");
  const [viewers, setViewers] = useState<Viewer[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [busyViewer, setBusyViewer] = useState("");
  const [action, setAction] = useState<"timeout" | "ban">("ban");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const request = useCallback(async (path: string, method = "GET", body?: unknown) => {
    const response = await fetch(path, {
      method,
      credentials: "include",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(method !== "GET" && csrfToken() ? { "X-CSRF-Token": csrfToken() } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.detail || payload.message || `HTTP ${response.status}`);
    return payload;
  }, [token]);

  const loadStreams = useCallback(async () => {
    const payload = await request("/api/v1/streams");
    const rows = Array.isArray(payload) ? payload : payload.items || payload.streams || payload.data || [];
    const normalized = (rows as Stream[]).filter((row) => row?.id);
    setStreams(normalized);
    setStreamId((current) => normalized.some((row) => row.id === current) ? current : normalized[0]?.id || "");
  }, [request]);

  const loadViewers = useCallback(async (id: string) => {
    if (!id) { setViewers([]); return; }
    setViewersLoading(true);
    try {
      const payload = await request(`/api/v1/streams/${encodeURIComponent(id)}/viewers?filter=suspected`);
      setViewers(Array.isArray(payload) ? payload : payload.items || payload.viewers || []);
    } finally {
      setViewersLoading(false);
    }
  }, [request]);

  const refresh = useCallback(async () => {
    setError("");
    try {
      await loadStreams();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar los canales.");
    } finally {
      setLoading(false);
    }
  }, [loadStreams]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!streamId) return;
    void loadViewers(streamId).catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar los espectadores."));
    const timer = window.setInterval(() => {
      void loadViewers(streamId).catch(() => undefined);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [streamId, loadViewers]);

  const selected = useMemo(() => streams.find((stream) => stream.id === streamId) || null, [streams, streamId]);
  const player = selected && selected.is_live ? playerUrl(selected) : null;

  async function moderate(viewer: Viewer) {
    if (!selected || !selected.can_manage) return;
    const username = viewer.platform_username || viewer.platform_user_id || "este usuario";
    const label = action === "ban" ? "BANEAR" : "aplicar timeout a";
    if (!window.confirm(`¿Confirmas ${label} a ${username} en ${selected.channel_name}? Esta acción se enviará a la plataforma.`)) return;
    setBusyViewer(viewer.id);
    setError("");
    setNotice("");
    try {
      const result = await request(`/api/v1/streams/${encodeURIComponent(selected.id)}/viewers/${encodeURIComponent(viewer.id)}/block`, "POST", {
        action,
        reason: "Actividad sospechosa revisada desde StreamShield",
        duration_seconds: 600,
        duration_hours: 24,
        apply_twitch_ban: true,
      });
      setNotice(result.message || (result.local_only
        ? `La sanción de ${username} quedó registrada localmente; la plataforma no la aplicó.`
        : `La plataforma confirmó la moderación de ${username}.`));
      await loadViewers(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "La plataforma no aceptó la acción.");
    } finally {
      setBusyViewer("");
    }
  }

  return (
    <div className="space-y-6">
      <header className="overflow-hidden rounded-3xl border border-cyber-border bg-cyber-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.2em] text-cyber-accent"><MonitorPlay size={16} /> Sala de control</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-cyber-text">Transmisiones y moderación</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-cyber-muted">Visualiza canales en directo, revisa espectadores sospechosos y ejecuta sanciones manuales sin salir del panel.</p>
          </div>
          <button type="button" onClick={() => { void refresh(); if (streamId) void loadViewers(streamId); }} className="inline-flex items-center gap-2 rounded-xl border border-cyber-border px-4 py-2.5 text-sm font-semibold text-cyber-text hover:bg-cyber-surface-elevated"><RefreshCw size={15} /> Actualizar</button>
        </div>
      </header>

      {notice && <div role="status" className="rounded-xl border border-cyber-info/30 bg-cyber-info/10 px-4 py-3 text-sm text-cyber-text">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-cyber-danger/30 bg-cyber-danger/10 px-4 py-3 text-sm text-cyber-text">{error}</div>}

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="cyber-card p-4"><div className="flex items-center gap-2 text-cyber-muted"><Activity size={17}/><span className="text-xs">Canales registrados</span></div><p className="mt-3 text-3xl font-semibold text-cyber-text">{streams.length}</p></div>
        <div className="cyber-card p-4"><div className="flex items-center gap-2 text-cyber-muted"><MonitorPlay size={17}/><span className="text-xs">En directo</span></div><p className="mt-3 text-3xl font-semibold text-cyber-text">{streams.filter((stream) => stream.is_live).length}</p></div>
        <div className="cyber-card p-4"><div className="flex items-center gap-2 text-cyber-muted"><AlertTriangle size={17}/><span className="text-xs">Usuarios sospechosos</span></div><p className="mt-3 text-3xl font-semibold text-cyber-text">{viewers.length}</p></div>
      </section>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,.8fr)]">
        <div className="cyber-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cyber-border p-4">
            <div><h2 className="font-semibold text-cyber-text">Reproductor en vivo</h2><p className="mt-1 text-xs text-cyber-muted">El reproductor oficial depende de la plataforma y del estado público del canal.</p></div>
            <select aria-label="Seleccionar canal" value={streamId} onChange={(event) => setStreamId(event.target.value)} className="max-w-full rounded-xl border border-cyber-border bg-cyber-bg px-3 py-2 text-sm text-cyber-text">
              <option value="">Selecciona un canal</option>
              {streams.map((stream) => <option key={stream.id} value={stream.id}>{stream.platform.toUpperCase()} · {stream.channel_name}</option>)}
            </select>
          </div>
          <div className="bg-black">
            {loading ? <div className="grid aspect-video place-items-center text-sm text-slate-400"><Loader2 className="animate-spin" size={20}/></div>
              : !selected ? <div className="grid aspect-video place-items-center px-6 text-center text-sm text-slate-400">No hay canales registrados. Conecta o añade un canal desde Canales conectados.</div>
              : !selected.is_live ? <div className="grid aspect-video place-items-center px-6 text-center text-sm text-slate-400"><div><MonitorPlay className="mx-auto mb-3" size={32}/><p className="font-semibold text-white">{selected.channel_name}</p><p className="mt-1">El canal no figura en directo.</p></div></div>
              : player ? <iframe title={`Transmisión de ${selected.channel_name}`} src={player} className="aspect-video w-full" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
              : <div className="grid aspect-video place-items-center px-6 text-center text-sm text-slate-300"><div><MonitorPlay className="mx-auto mb-3" size={32}/><p className="font-semibold text-white">Reproductor no disponible</p><p className="mt-1">Esta plataforma no ofrece un reproductor integrado compatible en esta vista.</p></div></div>}
          </div>
          {selected && <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div><p className="font-semibold text-cyber-text">{selected.channel_name}</p><p className="mt-1 text-xs text-cyber-muted">{selected.platform.toUpperCase()} · {selected.viewer_count.toLocaleString()} espectadores reportados</p></div>
            <div className="flex items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${selected.is_live ? "bg-emerald-500/10 text-emerald-500" : "bg-cyber-surface-elevated text-cyber-muted"}`}>{selected.is_live ? "EN VIVO" : "FUERA DE LÍNEA"}</span><a href={selected.platform === "twitch" ? `https://twitch.tv/${encodeURIComponent(selected.login || selected.channel_name)}` : selected.platform === "kick" ? `https://kick.com/${encodeURIComponent(selected.login || selected.channel_name)}` : selected.platform === "youtube" ? `https://www.youtube.com/channel/${encodeURIComponent(selected.external_id)}` : "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-cyber-accent hover:underline">Abrir canal <ExternalLink size={13}/></a></div>
          </div>}
        </div>

        <aside className="cyber-card p-4">
          <div className="flex items-center justify-between gap-2"><div><h2 className="font-semibold text-cyber-text">Cola de revisión</h2><p className="mt-1 text-xs text-cyber-muted">Usuarios marcados como sospechosos</p></div><span className="rounded-full bg-cyber-danger/10 px-2.5 py-1 text-xs font-bold text-cyber-danger">{viewers.length}</span></div>
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-cyber-bg p-3 text-xs text-cyber-muted"><ShieldCheck size={16} className="shrink-0 text-cyber-accent"/> Revisa cada perfil antes de sancionar. No se ejecutan baneos automáticos.</div>
          <label className="mt-4 block text-xs font-semibold text-cyber-muted">Acción manual</label>
          <select value={action} onChange={(event) => setAction(event.target.value as "timeout" | "ban")} className="mt-1 w-full rounded-xl border border-cyber-border bg-cyber-bg px-3 py-2.5 text-sm text-cyber-text"><option value="ban">Ban permanente</option><option value="timeout">Timeout de 10 minutos</option></select>
          <div className="mt-4 max-h-[480px] space-y-2 overflow-y-auto">
            {viewersLoading ? <div className="flex items-center justify-center gap-2 py-8 text-sm text-cyber-muted"><Loader2 size={16} className="animate-spin"/> Actualizando usuarios…</div>
              : viewers.length === 0 ? <div className="py-8 text-center"><Users size={24} className="mx-auto text-cyber-muted"/><p className="mt-2 text-sm font-medium text-cyber-text">Sin coincidencias sospechosas</p><p className="mt-1 text-xs text-cyber-muted">Ejecuta el análisis de espectadores desde el panel de canal.</p></div>
              : viewers.map((viewer) => <div key={viewer.id} className="rounded-xl border border-cyber-border bg-cyber-bg/70 p-3">
                <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-semibold text-cyber-text">{viewer.platform_username || viewer.platform_user_id || "Usuario sin nombre"}</p><p className="mt-1 text-[11px] text-cyber-muted">{viewer.chat_messages} mensajes · Riesgo {Math.round(viewer.risk_score)}%</p></div><span className="shrink-0 rounded-full bg-cyber-danger/10 px-2 py-1 text-[10px] font-bold text-cyber-danger">SOSPECHOSO</span></div>
                <button type="button" onClick={() => void moderate(viewer)} disabled={!selected?.can_manage || busyViewer === viewer.id} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyber-danger px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">{busyViewer === viewer.id ? <Loader2 size={14} className="animate-spin"/> : <Ban size={14}/>} {action === "ban" ? "Banear usuario" : "Aplicar timeout"}</button>
                {!selected?.can_manage && <p className="mt-2 text-[10px] text-cyber-muted">Tu rol no tiene permiso para moderar este canal.</p>}
              </div>)}
          </div>
          <p className="mt-3 text-[10px] text-cyber-muted">Actualización automática cada 15 segundos mientras esta pantalla permanece abierta.</p>
        </aside>
      </section>
    </div>
  );
}
