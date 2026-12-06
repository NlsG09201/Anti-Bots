"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, Database, RefreshCw, ShieldCheck, Swords } from "lucide-react";
import { useApiToken } from "@/stores/authStore";

type StreamOption = { id: string; channel_name?: string; platform?: string; is_live?: boolean };
type Status = { total_indicators?: number; feeds?: { source: string; active_indicators: number }[]; supported_platforms?: string[]; automatic_bans?: boolean };
type Assessment = { risk_score: number; confidence: number; classification: string; severity: string; signals: { code: string; detail: string; weight: number }[]; attack_id?: string; recommendation: string };

function csrfToken() {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(/(?:^|;\s*)ss_csrf_token=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : "";
}

export default function StreamingDefensePage() {
  const token = useApiToken();
  const [status, setStatus] = useState<Status | null>(null);
  const [streams, setStreams] = useState<StreamOption[]>([]);
  const [streamId, setStreamId] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [syncReport, setSyncReport] = useState<Record<string, unknown> | null>(null);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [eventType, setEventType] = useState("mixed");
  const [viewerCount, setViewerCount] = useState("0");
  const [baseline, setBaseline] = useState("0");
  const [follows, setFollows] = useState("0");
  const [raidJoiners, setRaidJoiners] = useState("0");
  const [chatters, setChatters] = useState("0");
  const [messages, setMessages] = useState("0");
  const [duplicates, setDuplicates] = useState("0");
  const [synchronized, setSynchronized] = useState("0");
  const [usernames, setUsernames] = useState("");
  const [links, setLinks] = useState("");
  const [attackId, setAttackId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [action, setAction] = useState<"timeout" | "ban">("timeout");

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

  const refresh = useCallback(async () => {
    if (!token) return;
    const [s, streamPayload] = await Promise.all([
      request("/api/v1/streaming-defense/status"),
      request("/api/v1/streams"),
    ]);
    setStatus(s);
    const list = Array.isArray(streamPayload) ? streamPayload : (streamPayload.items || streamPayload.streams || streamPayload.data || []);
    const normalized = (list as Record<string, unknown>[]).map((item) => ({
      id: String(item.id || ""),
      channel_name: String(item.channel_name || item.name || item.external_id || "Canal"),
      platform: String(item.platform || ""),
      is_live: Boolean(item.is_live),
    })).filter((item) => item.id);
    setStreams(normalized);
    if (!streamId && normalized.length) setStreamId(normalized[0].id);
  }, [request, token, streamId]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      refresh().catch((error) => {
        if (active) setNotice(error.message);
      });
    });
    return () => { active = false; };
  }, [refresh]);

  async function syncFeeds() {
    setBusy("sync"); setNotice("");
    try {
      const result = await request("/api/v1/streaming-defense/feeds/sync", "POST", {});
      setSyncReport(result); await refresh(); setNotice("Feeds públicos sincronizados. Revisa el resultado por fuente.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "No se pudo sincronizar"); }
    finally { setBusy(""); }
  }

  async function analyze() {
    if (!streamId) { setNotice("Conecta o selecciona un canal primero."); return; }
    setBusy("analyze"); setNotice(""); setAssessment(null);
    try {
      const result = await request("/api/v1/streaming-defense/analyze", "POST", {
        stream_id: streamId, event_type: eventType,
        viewer_count: Number(viewerCount), viewer_baseline: Number(baseline),
        follows_last_minute: Number(follows), raid_joiners: Number(raidJoiners),
        unique_chatters_last_minute: Number(chatters), messages_last_minute: Number(messages),
        duplicate_message_ratio: Number(duplicates), synchronized_accounts: Number(synchronized),
        usernames: usernames.split(",").map((v) => v.trim()).filter(Boolean),
        links: links.split(",").map((v) => v.trim()).filter(Boolean),
      });
      setAssessment(result); if (result.attack_id) setAttackId(result.attack_id);
      setNotice(result.alert_created ? "Detección registrada y alerta creada." : "Análisis completado; no se alcanzó el umbral de alerta.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Falló el análisis"); }
    finally { setBusy(""); }
  }

  async function mitigate() {
    if (!attackId || !targetId) { setNotice("Indica el ID de ataque y el ID de usuario/canal de la plataforma."); return; }
    if (!window.confirm(`¿Ejecutar ${action} real contra el usuario ${targetId} en el canal seleccionado?`)) return;
    setBusy("mitigate"); setNotice("");
    try {
      await request(`/api/v1/streaming-defense/attacks/${attackId}/mitigate`, "POST", {
        confirmed: true, action, target_user_id: targetId,
        duration_seconds: 600, reason: "Anti-Bots: amenaza revisada por moderación",
      });
      setNotice("La plataforma aceptó la acción de moderación.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "La plataforma rechazó la acción"); }
    finally { setBusy(""); }
  }

  const field = "w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2 text-sm text-cyber-text";
  const label = "mb-1 block text-xs font-medium text-cyber-muted";
  return (
    <div className="space-y-6">
      <header className="rounded-2xl border border-cyber-border bg-cyber-surface p-6">
        <div className="flex items-center gap-2 text-cyber-accent"><ShieldCheck size={18} /><span className="text-xs font-semibold uppercase tracking-widest">Streaming Threat Defense</span></div>
        <h1 className="mt-2 text-2xl font-semibold text-cyber-text">Defensa inteligente de transmisiones</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-cyber-muted">Correlaciona señales de audiencia, follows, raids, chat y reputación externa. Las señales se guardan como incidentes con evidencias; ninguna cuenta se sanciona automáticamente por una sola anomalía.</p>
      </header>

      {notice && <div role="status" className="rounded-lg border border-cyber-border bg-cyber-surface px-4 py-3 text-sm text-cyber-text">{notice}</div>}

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-cyber-border bg-cyber-surface p-4"><Database className="text-cyber-accent" size={20}/><p className="mt-3 text-2xl font-semibold text-cyber-text">{status?.total_indicators ?? "—"}</p><p className="text-xs text-cyber-muted">Indicadores vigentes</p></div>
        <div className="rounded-xl border border-cyber-border bg-cyber-surface p-4"><Activity className="text-cyber-accent" size={20}/><p className="mt-3 text-2xl font-semibold text-cyber-text">{status?.feeds?.length ?? 0}/3</p><p className="text-xs text-cyber-muted">Fuentes con datos</p></div>
        <div className="rounded-xl border border-cyber-border bg-cyber-surface p-4"><ShieldCheck className="text-cyber-accent" size={20}/><p className="mt-3 text-2xl font-semibold text-cyber-text">Manual</p><p className="text-xs text-cyber-muted">Confirmación para sanciones</p></div>
      </section>

      <section className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-cyber-text">Inteligencia externa</h2><p className="mt-1 text-xs text-cyber-muted">URLhaus, Feodo Tracker y Spamhaus DROP</p></div><button onClick={syncFeeds} disabled={busy !== ""} className="inline-flex items-center gap-2 rounded-lg bg-cyber-accent px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50"><RefreshCw size={15} className={busy === "sync" ? "animate-spin" : ""}/>Sincronizar feeds</button></div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">{(status?.feeds || []).map((feed) => <div key={feed.source} className="rounded-lg border border-cyber-border p-3"><p className="text-sm font-medium text-cyber-text">{feed.source}</p><p className="mt-1 text-xs text-cyber-muted">{feed.active_indicators.toLocaleString()} indicadores activos</p></div>)}</div>
        {syncReport && <pre className="mt-3 max-h-48 overflow-auto rounded-lg bg-cyber-bg p-3 text-xs text-cyber-muted">{JSON.stringify(syncReport, null, 2)}</pre>}
      </section>

      <section className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
        <div className="mb-4 flex items-center gap-2"><Swords size={18} className="text-cyber-accent"/><h2 className="font-semibold text-cyber-text">Analizar actividad del canal</h2></div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label><span className={label}>Canal conectado</span><select className={field} value={streamId} onChange={(e) => setStreamId(e.target.value)}><option value="">Selecciona canal</option>{streams.map((s) => <option key={s.id} value={s.id}>{s.platform} · {s.channel_name}{s.is_live ? " · EN VIVO" : ""}</option>)}</select></label>
          <label><span className={label}>Tipo de evento</span><select className={field} value={eventType} onChange={(e) => setEventType(e.target.value)}><option value="mixed">Correlación general</option><option value="viewer_sample">Muestra de viewers</option><option value="follow_burst">Ráfaga de follows</option><option value="raid">Raid</option><option value="chat_batch">Lote de chat</option></select></label>
          <label><span className={label}>Viewers actuales</span><input className={field} type="number" min="0" value={viewerCount} onChange={(e) => setViewerCount(e.target.value)}/></label>
          <label><span className={label}>Media habitual</span><input className={field} type="number" min="0" value={baseline} onChange={(e) => setBaseline(e.target.value)}/></label>
          <label><span className={label}>Follows en 1 minuto</span><input className={field} type="number" min="0" value={follows} onChange={(e) => setFollows(e.target.value)}/></label>
          <label><span className={label}>Entradas de raid</span><input className={field} type="number" min="0" value={raidJoiners} onChange={(e) => setRaidJoiners(e.target.value)}/></label>
          <label><span className={label}>Chatters únicos/minuto</span><input className={field} type="number" min="0" value={chatters} onChange={(e) => setChatters(e.target.value)}/></label>
          <label><span className={label}>Mensajes/minuto</span><input className={field} type="number" min="0" value={messages} onChange={(e) => setMessages(e.target.value)}/></label>
          <label><span className={label}>Proporción duplicada (0–1)</span><input className={field} type="number" min="0" max="1" step="0.05" value={duplicates} onChange={(e) => setDuplicates(e.target.value)}/></label>
          <label><span className={label}>Cuentas sincronizadas</span><input className={field} type="number" min="0" value={synchronized} onChange={(e) => setSynchronized(e.target.value)}/></label>
          <label className="sm:col-span-2"><span className={label}>Usuarios detectados (separados por coma)</span><input className={field} value={usernames} onChange={(e) => setUsernames(e.target.value)} placeholder="usuario1, usuario2"/></label>
          <label className="sm:col-span-2"><span className={label}>Enlaces observados (separados por coma)</span><input className={field} value={links} onChange={(e) => setLinks(e.target.value)} placeholder="https://sitio-sospechoso.example"/></label>
        </div>
        <button onClick={analyze} disabled={busy !== "" || !streamId} className="mt-4 rounded-lg bg-cyber-accent px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">{busy === "analyze" ? "Analizando…" : "Analizar y registrar incidente"}</button>
        {assessment && <div className="mt-5 rounded-xl border border-cyber-border bg-cyber-bg p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs uppercase tracking-widest text-cyber-muted">Resultado</p><p className="mt-1 text-lg font-semibold text-cyber-text">{assessment.classification.replace(/_/g, " ")}</p></div><div className="text-right"><p className="text-3xl font-bold text-cyber-text">{assessment.risk_score}/100</p><p className="text-xs text-cyber-muted">Confianza {Math.round(assessment.confidence * 100)}%</p></div></div><div className="mt-3 space-y-2">{assessment.signals.map((signal) => <div key={signal.code} className="flex justify-between gap-3 text-sm"><span className="text-cyber-muted">{signal.detail}</span><span className="font-mono text-cyber-text">+{signal.weight}</span></div>)}</div>{assessment.attack_id && <p className="mt-3 break-all text-xs text-cyber-muted">Incidente: {assessment.attack_id}</p>}</div>}
      </section>

      <section className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
        <div className="mb-3 flex items-center gap-2"><AlertTriangle size={18} className="text-amber-400"/><h2 className="font-semibold text-cyber-text">Moderación confirmada</h2></div>
        <p className="mb-4 text-xs leading-5 text-cyber-muted">Ejecuta timeout o ban usando el OAuth autorizado del canal. Requiere el ID real del usuario de la plataforma y un incidente registrado. TikTok queda deshabilitado hasta contar con acceso oficial de moderación.</p>
        <div className="grid gap-3 sm:grid-cols-3"><label><span className={label}>ID del incidente</span><input className={field} value={attackId} onChange={(e) => setAttackId(e.target.value)} placeholder="UUID"/></label><label><span className={label}>ID de usuario/canal en plataforma</span><input className={field} value={targetId} onChange={(e) => setTargetId(e.target.value)} placeholder="ID de usuario o canal"/></label><label><span className={label}>Acción</span><select className={field} value={action} onChange={(e) => setAction(e.target.value as "timeout" | "ban")}><option value="timeout">Timeout 10 minutos</option><option value="ban">Ban permanente</option></select></label></div>
        <button onClick={mitigate} disabled={busy !== "" || !attackId || !targetId} className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm font-semibold text-amber-300 disabled:opacity-50">{busy === "mitigate" ? "Ejecutando…" : "Confirmar acción en la plataforma"}</button>
      </section>
    </div>
  );
}
