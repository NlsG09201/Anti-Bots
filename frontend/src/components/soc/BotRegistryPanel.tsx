"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Database, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { api, type BotRegistryEntry } from "@/lib/api";
import { useApiToken } from "@/stores/authStore";

const inputClass =
  "w-full rounded-lg border border-cyber-border bg-cyber-bg px-3 py-2 text-sm text-white outline-none focus:border-cyber-accent";

export function BotRegistryPanel() {
  const token = useApiToken();
  const queryClient = useQueryClient();
  const [platform, setPlatform] = useState<"all" | "twitch" | "kick">("all");
  const [query, setQuery] = useState("");
  const [username, setUsername] = useState("");
  const [botType, setBotType] = useState<"service" | "viewbot" | "spam" | "unknown">("unknown");
  const [evidence, setEvidence] = useState("");
  const [message, setMessage] = useState("");

  const stats = useQuery({
    queryKey: ["bot-registry-stats"],
    queryFn: () => api.botRegistry.stats(token!),
    enabled: !!token,
    refetchInterval: 30000,
  });
  const entries = useQuery({
    queryKey: ["bot-registry", platform, query],
    queryFn: () => api.botRegistry.search(token!, platform, query, 50),
    enabled: !!token,
    refetchInterval: 30000,
  });

  const refresh = useMutation({
    mutationFn: () => api.botRegistry.syncTwitchInsights(token!),
    onSuccess: async (result) => {
      setMessage(`Sincronización completada: ${result.synced.toLocaleString()} cuentas de Twitch.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["bot-registry-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["bot-registry"] }),
      ]);
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : "No se pudo sincronizar Twitch Insights."),
  });

  const register = useMutation({
    mutationFn: () =>
      api.botRegistry.registerKick(token!, {
        username,
        bot_type: botType,
        confidence: 0.9,
        evidence,
      }),
    onSuccess: async () => {
      setMessage(`Cuenta de Kick @${username} registrada.`);
      setUsername("");
      setEvidence("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["bot-registry-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["bot-registry"] }),
      ]);
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : "No se pudo registrar la cuenta de Kick."),
  });

  const items: BotRegistryEntry[] = entries.data?.items ?? [];

  return (
    <section className="rounded-xl border border-cyber-border/80 bg-cyber-surface/40 p-4 backdrop-blur-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5 text-cyber-accent" />
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide text-white">
              Base de datos de bots
            </h3>
            <p className="text-xs text-cyber-muted">
              Directorio compartido para Twitch y Kick
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => refresh.mutate()}
          disabled={refresh.isPending || !token}
          className="inline-flex items-center gap-2 rounded-lg border border-cyber-accent/40 px-3 py-2 text-xs font-medium text-cyber-accent hover:bg-cyber-accent/10 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refresh.isPending ? "animate-spin" : ""}`} />
          Sincronizar Twitch Insights
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ["Total", stats.data?.total ?? 0],
          ["Twitch", stats.data?.twitch ?? 0],
          ["Kick", stats.data?.kick ?? 0],
          ["Twitch Insights", stats.data?.sources?.twitchinsights ?? 0],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-lg border border-cyber-border/60 bg-cyber-bg/50 p-3">
            <p className="text-[10px] uppercase tracking-widest text-cyber-muted">{label}</p>
            <p className="mt-1 font-mono text-xl font-semibold text-white">
              {Number(value).toLocaleString()}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-2">
        <select
          aria-label="Filtrar por plataforma"
          className={inputClass}
          value={platform}
          onChange={(event) => setPlatform(event.target.value as typeof platform)}
        >
          <option value="all">Todas las plataformas</option>
          <option value="twitch">Twitch</option>
          <option value="kick">Kick</option>
        </select>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-cyber-muted" />
          <input
            aria-label="Buscar cuenta"
            className={`${inputClass} pl-9`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar nombre de usuario…"
          />
        </div>
      </div>

      <div className="max-h-64 overflow-y-auto rounded-lg border border-cyber-border/50">
        {entries.isLoading ? (
          <p className="p-4 text-xs text-cyber-muted">Cargando directorio…</p>
        ) : items.length === 0 ? (
          <p className="p-4 text-xs text-cyber-muted">No hay cuentas que coincidan con la búsqueda.</p>
        ) : (
          <div className="divide-y divide-cyber-border/40">
            {items.map((item) => (
              <div key={`${item.platform}:${item.username}:${item.source}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">@{item.username}</p>
                  <p className="text-[10px] text-cyber-muted">
                    {item.source} · {item.bot_type} · confianza {Math.round(item.confidence * 100)}%
                  </p>
                </div>
                <span className="rounded border border-cyber-border px-2 py-1 text-[10px] uppercase text-cyber-muted">
                  {item.platform}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-cyber-border/60 bg-cyber-bg/30 p-3 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-cyber-accent" />
          <h4 className="text-xs font-semibold uppercase tracking-wide text-white">
            Registrar cuenta conocida de Kick
          </h4>
          <span className="text-[10px] text-cyber-muted">Solo administradores</span>
        </div>
        <form
          className="grid grid-cols-1 md:grid-cols-2 gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setMessage("");
            register.mutate();
          }}
        >
          <input
            className={inputClass}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="Nombre de usuario Kick"
            aria-label="Nombre de usuario Kick"
            minLength={2}
            maxLength={100}
            required
          />
          <select
            className={inputClass}
            value={botType}
            onChange={(event) => setBotType(event.target.value as typeof botType)}
            aria-label="Clasificación de cuenta"
          >
            <option value="service">Bot de servicio legítimo</option>
            <option value="viewbot">Viewbot</option>
            <option value="spam">Spam bot</option>
            <option value="unknown">Bot sin clasificar</option>
          </select>
          <textarea
            className={`${inputClass} md:col-span-2 min-h-16 resize-y`}
            value={evidence}
            onChange={(event) => setEvidence(event.target.value)}
            placeholder="Evidencia verificable (origen, badge, documentación o registro observado)…"
            aria-label="Evidencia de la cuenta"
            minLength={10}
            maxLength={1000}
            required
          />
          <button
            type="submit"
            disabled={register.isPending || !username.trim() || evidence.trim().length < 10}
            className="md:col-span-2 rounded-lg bg-cyber-accent px-3 py-2 text-xs font-semibold text-cyber-bg hover:opacity-90 disabled:opacity-50"
          >
            {register.isPending ? "Registrando…" : "Registrar cuenta Kick"}
          </button>
        </form>
      </div>

      {message && <p role="status" className="text-xs text-cyber-muted">{message}</p>}
      {stats.isError && <p role="alert" className="text-xs text-cyber-warning">No se pudieron cargar las estadísticas del directorio.</p>}
      <p className="text-[10px] leading-4 text-cyber-muted">
        Una cuenta catalogada como bot de servicio no se considera maliciosa. Las clasificaciones viewbot y spam generan señales para revisión, no un bloqueo automático.
      </p>
    </section>
  );
}
