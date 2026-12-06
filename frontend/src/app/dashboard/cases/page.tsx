"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity, AlertTriangle, CheckCircle2, ChevronRight, ClipboardList,
  FileText, Fingerprint, Plus, RefreshCw, ShieldCheck, UserRound,
} from "lucide-react";
import { api, IncidentCaseRow, IncidentCaseState } from "@/lib/api";
import { useApiToken } from "@/stores/authStore";

const stateLabels: Record<IncidentCaseState, string> = {
  new: "Nuevo", triaged: "Clasificado", investigating: "En investigación",
  contained: "Contenido", resolved: "Resuelto", false_positive: "Falso positivo", closed: "Cerrado",
};
const stateStyles: Record<IncidentCaseState, string> = {
  new: "border-sky-400/30 bg-sky-400/10 text-sky-300",
  triaged: "border-indigo-400/30 bg-indigo-400/10 text-indigo-300",
  investigating: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  contained: "border-cyan-400/30 bg-cyan-400/10 text-cyan-300",
  resolved: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  false_positive: "border-slate-400/30 bg-slate-400/10 text-slate-300",
  closed: "border-slate-500/30 bg-slate-500/10 text-slate-400",
};
const nextStates: Partial<Record<IncidentCaseState, IncidentCaseState[]>> = {
  new: ["triaged", "false_positive"],
  triaged: ["investigating", "false_positive"],
  investigating: ["contained", "resolved", "false_positive"],
  contained: ["investigating", "resolved"],
  resolved: ["closed"],
  false_positive: ["closed"],
};

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
function severityLabel(value: number) {
  if (value >= 0.8) return "Crítica";
  if (value >= 0.6) return "Alta";
  if (value >= 0.35) return "Media";
  return "Baja";
}

export default function IncidentCasesPage() {
  const token = useApiToken();
  const client = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [streamId, setStreamId] = useState("");
  const [correlationId, setCorrelationId] = useState("");
  const [severity, setSeverity] = useState("0.5");
  const [confidence, setConfidence] = useState("0.5");
  const [note, setNote] = useState("");
  const [noteVisible, setNoteVisible] = useState(false);
  const [evidenceSource, setEvidenceSource] = useState("stream_event");
  const [evidenceRef, setEvidenceRef] = useState("");
  const [evidenceDescription, setEvidenceDescription] = useState("");
  const [reason, setReason] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [queueName, setQueueName] = useState("SOC L1");
  const [feedback, setFeedback] = useState("");

  const casesQuery = useQuery({
    queryKey: ["incident-cases"],
    queryFn: () => api.cases.list(token!),
    enabled: !!token,
    refetchInterval: 30000,
  });
  const streamsQuery = useQuery({
    queryKey: ["incident-case-streams"],
    queryFn: () => api.streams.list(token!),
    enabled: !!token && showCreate,
  });
  const usersQuery = useQuery({
    queryKey: ["incident-case-users"],
    queryFn: () => api.users.list(token!),
    enabled: !!token && !!selectedId,
  });
  const detailQuery = useQuery({
    queryKey: ["incident-case", selectedId],
    queryFn: () => api.cases.get(token!, selectedId!),
    enabled: !!token && !!selectedId,
  });
  const timelineQuery = useQuery({
    queryKey: ["incident-case-timeline", selectedId],
    queryFn: () => api.cases.timeline(token!, selectedId!),
    enabled: !!token && !!selectedId,
  });
  const recommendationsQuery = useQuery({
    queryKey: ["incident-case-recommendations", selectedId],
    queryFn: () => api.cases.recommendations(token!, selectedId!),
    enabled: !!token && !!selectedId,
  });

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["incident-cases"] });
    void client.invalidateQueries({ queryKey: ["incident-case", selectedId] });
    void client.invalidateQueries({ queryKey: ["incident-case-timeline", selectedId] });
    void client.invalidateQueries({ queryKey: ["incident-case-recommendations", selectedId] });
  };

  const createMutation = useMutation({
    mutationFn: () => api.cases.create(token!, {
      stream_id: streamId, correlation_id: correlationId.trim(),
      severity: Number(severity), confidence: Number(confidence),
    }),
    onSuccess: (result) => {
      setShowCreate(false); setCorrelationId(""); setFeedback("Caso registrado correctamente.");
      setSelectedId(result.id); refresh();
    },
    onError: (error: Error) => setFeedback(error.message),
  });
  const stateMutation = useMutation({
    mutationFn: (target: IncidentCaseState) => api.cases.changeState(token!, selectedId!, target, reason.trim()),
    onSuccess: () => { setReason(""); setFeedback("Estado actualizado."); refresh(); },
    onError: (error: Error) => setFeedback(error.message),
  });
  const assignmentMutation = useMutation({
    mutationFn: () => api.cases.assign(token!, selectedId!, {
      assignee_id: assigneeId === "unassigned" ? null : (assigneeId || detailQuery.data?.assignee_id || null), queue: queueName.trim() || null,
    }),
    onSuccess: () => { setFeedback("Asignación actualizada."); refresh(); },
    onError: (error: Error) => setFeedback(error.message),
  });
  const noteMutation = useMutation({
    mutationFn: () => api.cases.addNote(token!, selectedId!, note.trim(), noteVisible),
    onSuccess: () => { setNote(""); setFeedback("Nota añadida al historial."); refresh(); },
    onError: (error: Error) => setFeedback(error.message),
  });
  const evidenceMutation = useMutation({
    mutationFn: () => api.cases.addEvidence(token!, selectedId!, {
      source: evidenceSource, reference: evidenceRef.trim(), description: evidenceDescription.trim(),
    }),
    onSuccess: (result) => {
      setEvidenceRef(""); setEvidenceDescription("");
      setFeedback(`Referencia registrada · SHA-256: ${result.sha256.slice(0, 16)}…`); refresh();
    },
    onError: (error: Error) => setFeedback(error.message),
  });
  const decisionMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "approved" | "rejected" }) =>
      api.cases.decide(token!, selectedId!, id, decision, reason.trim() || "Decisión revisada por analista"),
    onSuccess: (result) => { setFeedback(result.message); refresh(); },
    onError: (error: Error) => setFeedback(error.message),
  });

  const rows = casesQuery.data?.cases ?? [];
  const counts = useMemo(() => ({
    open: rows.filter((item) => !["resolved", "false_positive", "closed"].includes(item.state)).length,
    critical: rows.filter((item) => item.severity >= 0.8 && !["resolved", "closed"].includes(item.state)).length,
    investigating: rows.filter((item) => item.state === "investigating").length,
    resolved: rows.filter((item) => ["resolved", "closed"].includes(item.state)).length,
  }), [rows]);
  const selected = detailQuery.data;
  const availableStates = selected ? nextStates[selected.state] ?? [] : [];

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-cyber-border bg-cyber-surface p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-cyber-accent/5 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.15em] text-cyber-accent">
              <ClipboardList size={15} /> Respuesta a incidentes
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-cyber-text md:text-3xl">Gestión de casos</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-cyber-muted">
              Clasifica, investiga y documenta incidentes de seguridad con trazabilidad por espacio de trabajo.
            </p>
          </div>
          <div className="flex gap-2">
            <button onClick={refresh} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-cyber-border px-3 text-sm text-cyber-muted hover:text-cyber-text">
              <RefreshCw size={15} /> Actualizar
            </button>
            <button onClick={() => setShowCreate((value) => !value)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-cyber-accent px-4 text-sm font-semibold text-slate-950 hover:brightness-110">
              <Plus size={16} /> Nuevo caso
            </button>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[
          { label: "Casos abiertos", value: counts.open, icon: Activity },
          { label: "Severidad crítica", value: counts.critical, icon: AlertTriangle },
          { label: "En investigación", value: counts.investigating, icon: Fingerprint },
          { label: "Resueltos / cerrados", value: counts.resolved, icon: CheckCircle2 },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-cyber-border bg-cyber-surface p-4">
            <div className="flex items-center justify-between text-cyber-muted"><span className="text-xs">{item.label}</span><item.icon size={16} /></div>
            <p className="mt-3 text-2xl font-semibold tabular-nums text-cyber-text">{item.value}</p>
          </div>
        ))}
      </section>

      {feedback && <div role="status" className="rounded-lg border border-cyber-accent/25 bg-cyber-accent/5 px-4 py-3 text-sm text-cyber-text">{feedback}</div>}

      {showCreate && (
        <section className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
          <h2 className="mb-4 text-base font-semibold text-cyber-text">Registrar un incidente</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-1.5 text-xs text-cyber-muted">Canal
              <select value={streamId} onChange={(event) => setStreamId(event.target.value)} className="w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2.5 text-sm text-cyber-text">
                <option value="">Selecciona un canal</option>
                {(streamsQuery.data ?? []).map((stream) => <option key={stream.id} value={stream.id}>{stream.platform} · {stream.channel_name}</option>)}
              </select>
            </label>
            <label className="space-y-1.5 text-xs text-cyber-muted">ID de correlación
              <input value={correlationId} onChange={(event) => setCorrelationId(event.target.value)} maxLength={255} placeholder="Ej. raid-sospechosa-2026-001" className="w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2.5 text-sm text-cyber-text" />
            </label>
            <label className="space-y-1.5 text-xs text-cyber-muted">Severidad · {Number(severity).toFixed(2)}
              <input type="range" min="0" max="1" step="0.05" value={severity} onChange={(event) => setSeverity(event.target.value)} className="w-full accent-cyan-400" />
            </label>
            <label className="space-y-1.5 text-xs text-cyber-muted">Confianza · {Number(confidence).toFixed(2)}
              <input type="range" min="0" max="1" step="0.05" value={confidence} onChange={(event) => setConfidence(event.target.value)} className="w-full accent-cyan-400" />
            </label>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button onClick={() => setShowCreate(false)} className="rounded-lg border border-cyber-border px-4 py-2 text-sm text-cyber-muted">Cancelar</button>
            <button disabled={!streamId || !correlationId.trim() || createMutation.isPending} onClick={() => createMutation.mutate()} className="rounded-lg bg-cyber-accent px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">{createMutation.isPending ? "Guardando…" : "Crear caso"}</button>
          </div>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(360px,0.9fr)]">
        <section className="min-w-0 overflow-hidden rounded-xl border border-cyber-border bg-cyber-surface">
          <div className="flex items-center justify-between border-b border-cyber-border px-4 py-3">
            <h2 className="font-semibold text-cyber-text">Cola de incidentes</h2>
            <span className="text-xs text-cyber-muted">{casesQuery.data?.count ?? 0} registros</span>
          </div>
          {casesQuery.isLoading ? <p className="p-6 text-sm text-cyber-muted">Cargando casos…</p> :
            casesQuery.isError ? <p className="p-6 text-sm text-cyber-danger">{(casesQuery.error as Error).message}</p> :
            rows.length === 0 ? <div className="p-8 text-center"><ShieldCheck className="mx-auto mb-3 text-cyber-muted" size={28} /><p className="text-sm font-medium text-cyber-text">No hay incidentes registrados</p><p className="mt-1 text-xs text-cyber-muted">Cuando registres un caso aparecerá aquí.</p></div> :
            <div className="divide-y divide-cyber-border/70">
              {rows.map((item: IncidentCaseRow) => (
                <button key={item.id} onClick={() => { setSelectedId(item.id); setFeedback(""); }} className={`flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-cyber-bg/50 ${selectedId === item.id ? "bg-cyber-accent/5" : ""}`}>
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.severity >= 0.8 ? "bg-rose-400" : item.severity >= 0.5 ? "bg-amber-400" : "bg-cyan-400"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-cyber-text">{item.channel || item.platform}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] ${stateStyles[item.state]}`}>{stateLabels[item.state]}</span>
                    </span>
                    <span className="mt-1 block text-xs text-cyber-muted">{item.platform} · {dateLabel(item.created_at)}</span>
                  </span>
                  <span className="hidden text-right sm:block"><span className="block text-xs font-medium text-cyber-text">{severityLabel(item.severity)}</span><span className="text-[10px] text-cyber-muted">Severidad</span></span>
                  <ChevronRight size={16} className="shrink-0 text-cyber-muted" />
                </button>
              ))}
            </div>}
        </section>

        <section className="min-w-0 space-y-4">
          {!selectedId ? (
            <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-cyber-border bg-cyber-surface/50 p-8 text-center">
              <ClipboardList size={30} className="mb-3 text-cyber-muted" />
              <h2 className="font-semibold text-cyber-text">Panel de investigación</h2>
              <p className="mt-2 max-w-xs text-xs leading-5 text-cyber-muted">Selecciona un caso de la cola para revisar su historial, documentar evidencia y registrar decisiones.</p>
            </div>
          ) : detailQuery.isLoading ? <div className="rounded-xl border border-cyber-border bg-cyber-surface p-6 text-sm text-cyber-muted">Cargando investigación…</div> :
            detailQuery.isError ? <div className="rounded-xl border border-cyber-border bg-cyber-surface p-6 text-sm text-cyber-danger">{(detailQuery.error as Error).message}</div> :
            selected && <>
              <div className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
                <div className="flex items-start justify-between gap-3">
                  <div><p className="text-xs uppercase tracking-wider text-cyber-muted">Expediente</p><h2 className="mt-1 break-all text-lg font-semibold text-cyber-text">{selected.channel || selected.platform}</h2><p className="mt-1 text-xs text-cyber-muted">{selected.platform} · {selected.id.slice(0, 8)}</p></div>
                  <span className={`rounded-full border px-2.5 py-1 text-xs ${stateStyles[selected.state]}`}>{stateLabels[selected.state]}</span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-lg bg-cyber-bg p-3"><p className="text-[10px] text-cyber-muted">Severidad</p><p className="mt-1 text-lg font-semibold text-cyber-text">{severityLabel(selected.severity)} · {Math.round(selected.severity * 100)}%</p></div>
                  <div className="rounded-lg bg-cyber-bg p-3"><p className="text-[10px] text-cyber-muted">Confianza</p><p className="mt-1 text-lg font-semibold text-cyber-text">{Math.round(selected.confidence * 100)}%</p></div>
                </div>
                <p className="mt-3 text-xs text-cyber-muted">Creado {dateLabel(selected.created_at)}</p>
                <div className="mt-4 space-y-3 border-t border-cyber-border pt-4">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-cyber-text"><UserRound size={15} /> Responsable y cola</h3>
                  <label className="block text-xs text-cyber-muted">Analista asignado
                    <select value={assigneeId || selected.assignee_id || "unassigned"} onChange={(event) => setAssigneeId(event.target.value)} className="mt-1.5 w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2 text-sm text-cyber-text">
                      <option value="unassigned">Sin asignar</option>
                      {(usersQuery.data ?? []).filter((user) => user.is_active).map((user) => <option key={user.id} value={user.id}>{user.username || user.email} · {user.role}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs text-cyber-muted">Cola de trabajo
                    <input value={queueName} onChange={(event) => setQueueName(event.target.value)} maxLength={100} className="mt-1.5 w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2 text-sm text-cyber-text" />
                  </label>
                  <button disabled={assignmentMutation.isPending || usersQuery.isLoading} onClick={() => assignmentMutation.mutate()} className="rounded-lg border border-cyber-border px-3 py-2 text-xs text-cyber-text disabled:opacity-50">Guardar asignación</button>
                </div>
                <div className="mt-4 space-y-2 border-t border-cyber-border pt-4">
                  <label className="block text-xs text-cyber-muted">Motivo / justificación de cambio
                    <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Describe la decisión del analista" className="mt-1.5 w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2 text-sm text-cyber-text" />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {availableStates.map((target) => <button key={target} disabled={!reason.trim() || stateMutation.isPending} onClick={() => stateMutation.mutate(target)} className="rounded-lg border border-cyber-border px-3 py-2 text-xs text-cyber-text hover:border-cyber-accent disabled:opacity-40">Mover a {stateLabels[target]}</button>)}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
                <h3 className="flex items-center gap-2 font-semibold text-cyber-text"><FileText size={16} /> Añadir nota</h3>
                <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={5000} placeholder="Documenta hallazgos y pasos de investigación…" className="mt-3 w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2 text-sm text-cyber-text" />
                <label className="mt-2 flex items-center gap-2 text-xs text-cyber-muted"><input type="checkbox" checked={noteVisible} onChange={(event) => setNoteVisible(event.target.checked)} /> Visible en el informe del cliente</label>
                <button disabled={!note.trim() || noteMutation.isPending} onClick={() => noteMutation.mutate()} className="mt-3 rounded-lg bg-cyber-accent px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50">Guardar nota</button>
              </div>

              <div className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
                <h3 className="flex items-center gap-2 font-semibold text-cyber-text"><Fingerprint size={16} /> Referencia de evidencia</h3>
                <p className="mt-1 text-xs text-cyber-muted">Se guarda una referencia y su hash, no se carga el archivo original.</p>
                <div className="mt-3 space-y-2">
                  <input value={evidenceSource} onChange={(event) => setEvidenceSource(event.target.value)} placeholder="Fuente" className="w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2 text-sm text-cyber-text" />
                  <input value={evidenceRef} onChange={(event) => setEvidenceRef(event.target.value)} placeholder="ID o URI interna de evidencia" className="w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2 text-sm text-cyber-text" />
                  <input value={evidenceDescription} onChange={(event) => setEvidenceDescription(event.target.value)} placeholder="Descripción breve" className="w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2 text-sm text-cyber-text" />
                  <button disabled={!evidenceRef.trim() || !evidenceSource.trim() || evidenceMutation.isPending} onClick={() => evidenceMutation.mutate()} className="rounded-lg border border-cyber-border px-3 py-2 text-xs text-cyber-text disabled:opacity-50">Registrar referencia</button>
                </div>
              </div>

              <div className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
                <h3 className="flex items-center gap-2 font-semibold text-cyber-text"><ShieldCheck size={16} /> Respuesta recomendada</h3>
                <p className="mt-1 text-xs text-cyber-muted">Solo recomendaciones. No se ejecutan baneos, timeouts ni llamadas a plataformas.</p>
                {recommendationsQuery.data?.recommendations.map((item) => <div key={item.id} className="mt-3 rounded-lg border border-cyber-border p-3">
                  <div className="flex items-center justify-between gap-2"><p className="text-sm font-medium text-cyber-text">{item.title}</p><span className="text-[10px] uppercase text-cyber-muted">{item.risk}</span></div>
                  <p className="mt-1 text-xs leading-5 text-cyber-muted">{item.description}</p>
                  <div className="mt-2 flex gap-2">
                    <button onClick={() => decisionMutation.mutate({ id: item.id, decision: "approved" })} disabled={decisionMutation.isPending} className="rounded border border-emerald-400/30 px-2 py-1 text-[11px] text-emerald-300">Aprobar revisión</button>
                    <button onClick={() => decisionMutation.mutate({ id: item.id, decision: "rejected" })} disabled={decisionMutation.isPending} className="rounded border border-cyber-border px-2 py-1 text-[11px] text-cyber-muted">Rechazar</button>
                  </div>
                </div>)}
              </div>

              <div className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
                <h3 className="flex items-center gap-2 font-semibold text-cyber-text"><Activity size={16} /> Línea de investigación</h3>
                {timelineQuery.isLoading ? <p className="mt-3 text-xs text-cyber-muted">Cargando historial…</p> :
                  <div className="mt-3 space-y-3">
                    {(timelineQuery.data?.events ?? []).map((event) => <div key={event.id} className="border-l border-cyber-border pl-3">
                      <p className="text-xs font-medium text-cyber-text">{event.type.replaceAll("_", " ")}</p>
                      <p className="mt-0.5 text-[10px] text-cyber-muted">{dateLabel(event.created_at)}</p>
                      {typeof event.details.reason === "string" && <p className="mt-1 text-xs text-cyber-muted">{event.details.reason}</p>}
                      {typeof event.details.body === "string" && <p className="mt-1 whitespace-pre-wrap text-xs text-cyber-muted">{event.details.body}</p>}
                    </div>)}
                    {!timelineQuery.data?.events.length && <p className="text-xs text-cyber-muted">Aún no hay eventos en el historial.</p>}
                  </div>}
              </div>
            </>}
        </section>
      </div>
    </div>
  );
}
