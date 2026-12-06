"use client";

import { Suspense, useEffect, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Shield, Tv, CheckCircle, AlertCircle, Radio, ExternalLink } from "lucide-react";
import { PlatformBadge } from "@/components/PlatformBadge";
import { api } from "@/lib/api";
import { useApiToken, useAuthStore } from "@/stores/authStore";

const CONNECTION_STATUS_LABELS: Record<string, string> = {
  not_configured: "No configurada",
  pending_authorization: "Autorización pendiente",
  connected: "Conectada",
  degraded: "Degradada",
  reauthorization_required: "Requiere reautorización",
  disconnected: "Desconectada",
  error: "Error",
};

function ConnectionStatusBadge({ status }: { status?: string }) {
  const normalized = status || "not_configured";
  const tone =
    normalized === "connected"
      ? "border-cyber-accent/40 text-cyber-accent bg-cyber-accent/10"
      : normalized === "degraded" || normalized === "pending_authorization"
        ? "border-cyber-warning/40 text-cyber-warning bg-cyber-warning/10"
        : normalized === "error" || normalized === "reauthorization_required"
          ? "border-red-400/40 text-red-300 bg-red-400/10"
          : "border-cyber-border text-cyber-muted bg-cyber-bg";
  return (
    <span className={`inline-flex rounded border px-2 py-1 text-[10px] font-medium ${tone}`}>
      {CONNECTION_STATUS_LABELS[normalized] || "Estado desconocido"}
    </span>
  );
}

function SettingsContent() {
  const searchParams = useSearchParams();
  const accessToken = useApiToken();
  const user = useAuthStore((s) => s.user);
  const token = accessToken!;
  const queryClient = useQueryClient();

  const [mfaCode, setMfaCode] = useState("");
  const [setupData, setSetupData] = useState<{
    qr_code_base64: string;
    provisioning_uri: string;
  } | null>(null);
  const [message, setMessage] = useState("");

  const isAdmin =
    user?.role === "admin" || user?.role === "super_admin" || user?.role === "analyst";

  useEffect(() => {
    if (searchParams.get("twitch") === "connected") void queryClient.invalidateQueries({ queryKey: ["twitch-status"] });
    if (searchParams.get("kick") === "connected") void queryClient.invalidateQueries({ queryKey: ["kick-status"] });
    if (searchParams.get("youtube") === "connected") void queryClient.invalidateQueries({ queryKey: ["youtube-status"] });
    if (searchParams.get("tiktok") === "connected") void queryClient.invalidateQueries({ queryKey: ["tiktok-status"] });
  }, [searchParams, queryClient]);

  const kickError = searchParams.get("kick_error");
  const kickDetail = searchParams.get("kick_msg") || kickError || "";
  const youtubeError = searchParams.get("youtube_error");
  const youtubeDetail = searchParams.get("youtube_msg") || youtubeError || "";
  const youtubeFailure = youtubeError
    ? {
        code: youtubeError,
        message: youtubeDetail,
        redirectUri: searchParams.get("youtube_redirect_uri") || undefined,
      }
    : null;
  const twitchError = searchParams.get("twitch_error");
  const twitchDetail = searchParams.get("twitch_msg") || twitchError || "";
  const callbackMessage = twitchError
    ? twitchError === "redirect_mismatch"
      ? "Twitch: la Redirect URI no coincide. En dev.twitch.tv anade exactamente: https://anti-bots-api.vercel.app/api/v1/integrations/twitch/callback (" + twitchDetail + ")"
      : twitchError === "credentials_invalid"
        ? "Twitch: credenciales invalidas en Render. Revisa TWITCH_CLIENT_ID y TWITCH_CLIENT_SECRET (" + twitchDetail + ")"
        : "Error Twitch (" + twitchError + "): " + twitchDetail
    : youtubeError
      ? youtubeError === "token_exchange_failed" && youtubeDetail.toLowerCase().includes("access_denied")
        ? "YouTube bloqueo el acceso porque la app sigue en modo de prueba o tu cuenta no esta autorizada como tester."
        : youtubeError === "token_exchange_failed" && youtubeDetail.toLowerCase().includes("invalid_client")
          ? "YouTube rechazo la autenticacion del cliente. Revisa Client ID, Client Secret y la Redirect URI exacta."
          : youtubeDetail
      : kickError
        ? kickError === "token_exchange_failed" && kickDetail.toLowerCase().includes("invalid_client")
          ? "Kick rechazo las credenciales OAuth. En Vercel → proyecto anti-bots-api → Settings → Environment Variables, verifica KICK_CLIENT_ID y KICK_CLIENT_SECRET de la misma app de Kick. Registra como Redirect URL exacta: https://anti-bots-api.vercel.app/api/v1/integrations/kick/callback. Luego redepliega el backend."
          : kickDetail
        : searchParams.get("tiktok_error")
          ? "TikTok: " + (searchParams.get("tiktok_error") || "error de autorización") + ". Revisa las credenciales de Login Kit y la Redirect URI registrada."
          : searchParams.get("tiktok") === "connected"
            ? "TikTok conectado como perfil. LIVE no está habilitado en esta integración."
            : searchParams.get("youtube") === "connected"
          ? "YouTube conectado. Live chat y metricas via OAuth."
          : searchParams.get("kick") === "connected"
            ? "Kick conectado. Monitores SOC activos cuando el canal este LIVE."
            : searchParams.get("twitch") === "connected"
              ? "Twitch conectado. Se actualizo el estado de permisos y EventSub."
              : "";
  const displayedMessage = message || callbackMessage;
  const { data: mfaStatus } = useQuery({
    queryKey: ["mfa-status"],
    queryFn: () => api.mfa.status(token),
    enabled: !!token && isAdmin,
  });

  const { data: twitchStatus } = useQuery({
    queryKey: ["twitch-status"],
    queryFn: () => api.twitch.status(token),
    enabled: !!token,
  });

  const { data: twitchSetup } = useQuery({
    queryKey: ["twitch-setup"],
    queryFn: () => api.twitch.setup(token),
    enabled: !!token,
  });

  const { data: kickStatus } = useQuery({
    queryKey: ["kick-status"],
    queryFn: () => api.kick.status(token),
    enabled: !!token,
  });

  const { data: webhookDeliveries } = useQuery({
    queryKey: ["webhook-deliveries"],
    queryFn: () => api.webhooks.deliveries(token, 10),
    enabled: !!token,
  });

  const { data: kickSetup } = useQuery({
    queryKey: ["kick-setup"],
    queryFn: () => api.kick.setup(token),
    enabled: !!token,
  });

  const { data: youtubeStatus } = useQuery({
    queryKey: ["youtube-status"],
    queryFn: () => api.youtube.status(token),
    enabled: !!token,
  });

  const { data: youtubeSetup } = useQuery({
    queryKey: ["youtube-setup"],
    queryFn: () => api.youtube.setup(token),
    enabled: !!token,
  });

  const { data: tiktokStatus } = useQuery({
    queryKey: ["tiktok-status"],
    queryFn: () => api.tiktok.status(token),
    enabled: !!token,
  });

  const { data: tiktokSetup } = useQuery({
    queryKey: ["tiktok-setup"],
    queryFn: () => api.tiktok.setup(token),
    enabled: !!token,
  });

  const setupMfa = useMutation({
    mutationFn: () => api.mfa.setup(token),
    onSuccess: (data) => setSetupData(data),
  });

  const enableMfa = useMutation({
    mutationFn: () => api.mfa.enable(token, mfaCode),
    onSuccess: () => {
      setMessage("MFA activado correctamente");
      setSetupData(null);
      setMfaCode("");
      queryClient.invalidateQueries({ queryKey: ["mfa-status"] });
    },
  });

  const disableMfa = useMutation({
    mutationFn: () => api.mfa.disable(token, mfaCode),
    onSuccess: () => {
      setMessage("MFA desactivado");
      setMfaCode("");
      queryClient.invalidateQueries({ queryKey: ["mfa-status"] });
    },
  });

  const connectTwitch = useMutation({
    mutationFn: (streamId?: string) => api.twitch.authorize(token, streamId),
    onSuccess: (data) => {
      if (!data.authorization_url) {
        setMessage("No se recibió URL de autorización de Twitch.");
        return;
      }
      window.location.href = data.authorization_url;
    },
    onError: (err: unknown) => {
      setMessage(err instanceof Error ? err.message : "Error al conectar con Twitch");
    },
  });

  const retryTwitchEventSub = useMutation({
    mutationFn: (streamId: string) => api.twitch.subscribe(token, streamId),
    onSuccess: (result) => {
      const chatReady = result.subscriptions["channel.chat.message"]?.status === "enabled";
      setMessage(
        chatReady
          ? "EventSub de chat quedó activo."
          : "EventSub sigue pendiente; revisa el error y actualiza los permisos Twitch si hace falta.",
      );
      queryClient.invalidateQueries({ queryKey: ["twitch-status"] });
    },
    onError: (err: unknown) => {
      setMessage(err instanceof Error ? err.message : "No se pudo reintentar EventSub");
    },
  });

  const connectKick = useMutation({
    mutationFn: (streamId?: string) => api.kick.authorize(token, streamId),
    onSuccess: (data) => {
      if (data.authorization_url) window.location.href = data.authorization_url;
    },
    onError: (err: unknown) => {
      setMessage(err instanceof Error ? err.message : "Error al conectar Kick");
    },
  });

  const connectYoutube = useMutation({
    mutationFn: () => api.youtube.authorize(token),
    onSuccess: (data) => {
      if (data.authorization_url) window.location.href = data.authorization_url;
    },
    onError: (err: unknown) => {
      setMessage(err instanceof Error ? err.message : "Error al conectar YouTube");
    },
  });

  const connectTiktok = useMutation({
    mutationFn: () => api.tiktok.authorize(token),
    onSuccess: (data) => {
      if (data.authorization_url) window.location.href = data.authorization_url;
      else setMessage("TikTok no devolvió una URL de autorización.");
    },
    onError: (err: unknown) => setMessage(err instanceof Error ? err.message : "Error al conectar TikTok"),
  });

  const disconnectTwitch = useMutation({
    mutationFn: (streamId: string) => api.twitch.disconnect(token, streamId),
    onSuccess: ({ provider_revoked }) => {
      setMessage(
        provider_revoked
          ? "Twitch se desconectó de StreamShield y se revocó el permiso."
          : "Twitch se desconectó de StreamShield. No se pudo confirmar la revocación en Twitch.",
      );
      queryClient.invalidateQueries({ queryKey: ["twitch-status"] });
      queryClient.invalidateQueries({ queryKey: ["streams"] });
    },
    onError: (err: unknown) => setMessage(err instanceof Error ? err.message : "No se pudo desconectar Twitch"),
  });

  const disconnectKick = useMutation({
    mutationFn: (streamId: string) => api.kick.disconnect(token, streamId),
    onSuccess: ({ provider_revoked }) => {
      setMessage(
        provider_revoked
          ? "Kick se desconectó de StreamShield y se revocó el permiso."
          : "Kick se desconectó de StreamShield. No se pudo confirmar la revocación en Kick.",
      );
      queryClient.invalidateQueries({ queryKey: ["kick-status"] });
      queryClient.invalidateQueries({ queryKey: ["streams"] });
    },
    onError: (err: unknown) => setMessage(err instanceof Error ? err.message : "No se pudo desconectar Kick"),
  });

  const disconnectYoutube = useMutation({
    mutationFn: (streamId: string) => api.youtube.disconnect(token, streamId),
    onSuccess: ({ provider_revoked }) => {
      setMessage(
        provider_revoked
          ? "YouTube se desconectó de StreamShield y se revocó el permiso."
          : "YouTube se desconectó de StreamShield. No se pudo confirmar la revocación en Google.",
      );
      queryClient.invalidateQueries({ queryKey: ["youtube-status"] });
      queryClient.invalidateQueries({ queryKey: ["streams"] });
    },
    onError: (err: unknown) => setMessage(err instanceof Error ? err.message : "No se pudo desconectar YouTube"),
  });

  const requestDisconnect = (platform: "Twitch" | "Kick" | "YouTube", streamId: string) => {
    if (!window.confirm(`¿Desconectar ${platform} de StreamShield?`)) return;
    if (platform === "Twitch") disconnectTwitch.mutate(streamId);
    if (platform === "Kick") disconnectKick.mutate(streamId);
    if (platform === "YouTube") disconnectYoutube.mutate(streamId);
  };

  return (
    <div className="space-y-8 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-white">Configuración</h1>
        <p className="text-cyber-muted text-sm mt-1">Integraciones y seguridad de cuenta</p>
      </div>

      {displayedMessage && (
        <div className="cyber-card flex items-center gap-3 text-cyber-accent border-cyber-accent/30">
          <CheckCircle size={20} />
          <p className="text-sm">{displayedMessage}</p>
        </div>
      )}

      <section className="cyber-card space-y-4">
        <div className="flex items-center gap-3">
          <Tv className="text-purple-400" size={24} />
          <div>
            <h2 className="font-semibold text-white">Twitch</h2>
            <p className="text-xs text-cyber-muted">
              Conecta tu canal para EventSub y detección en vivo
            </p>
          </div>
        </div>

        {twitchSetup && !twitchSetup.credentials_ok && (
          <div className="p-4 rounded-lg bg-cyber-danger/10 border border-cyber-danger/40 space-y-3 text-sm text-red-300">
            <p className="font-semibold text-red-400 flex items-center gap-2">
              <AlertCircle size={16} />
              Credenciales Twitch inválidas en Vercel
            </p>
            {twitchSetup.client_id_equals_secret ? (
              <p>
                El Client ID y el Client Secret son <strong>iguales</strong> (valores de plantilla).
                Twitch rechaza la conexión porque esas credenciales no corresponden a una app real.
              </p>
            ) : (
              <p>
                Falta `TWITCH_CLIENT_ID` o `TWITCH_CLIENT_SECRET`, o uno de ellos no pertenece a la
                misma app de Twitch.
              </p>
            )}
            <ol className="list-decimal list-inside space-y-1 text-cyber-muted">
              <li>
                Crea una app en{" "}
                <a href="https://dev.twitch.tv/console/apps" target="_blank" rel="noreferrer" className="text-cyber-info underline">
                  dev.twitch.tv
                </a>
              </li>
              <li>
                OAuth Redirect URL (copiar tal cual):<br />
                <code className="text-cyber-accent break-all">{twitchSetup.redirect_uri}</code>
              </li>
              <li>
                En Vercel → Settings → Environment Variables: <code>TWITCH_CLIENT_ID</code> y <code>TWITCH_CLIENT_SECRET</code>{" "}
                (deben ser <strong>diferentes</strong>)
              </li>
              <li>Redeploy en Vercel y vuelve a conectar</li>
            </ol>
          </div>
        )}

        {twitchStatus?.connected ? (
          <div className="space-y-2">
            {twitchStatus.channels.map((ch) => (
              <div
                key={ch.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 bg-cyber-bg rounded border border-cyber-border"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-white font-medium">{ch.channel_name}</span>
                    <ConnectionStatusBadge status={ch.connection_status} />
                  </div>
                  {ch.connection_error_code && (
                    <p className="text-[11px] text-cyber-warning mt-1">
                      Diagnóstico: {ch.connection_error_code}
                    </p>
                  )}
                  <p className={ch.chat_events_ready ? "text-cyber-accent text-xs" : "text-cyber-warning text-xs"}>
                    {ch.chat_events_ready
                      ? "EventSub chat activo · permisos listos"
                      : ch.eventsub_subscriptions?.["channel.chat.message"]?.status === "not_configured"
                        ? "Webhook no configurado en el servidor"
                        : "Chat EventSub pendiente · reintenta o actualiza permisos de Twitch"}
                  </p>
                  {!ch.chat_events_ready && ch.eventsub_subscriptions?.["channel.chat.message"]?.message && (
                    <p className="text-xs text-cyber-muted mt-1">
                      {ch.eventsub_subscriptions["channel.chat.message"].message}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className={ch.is_live ? "text-cyber-accent text-xs" : "text-cyber-muted text-xs"}>
                    {ch.is_live ? "EN VIVO" : "Offline"}
                  </span>
                  <button
                    type="button"
                    onClick={() => connectTwitch.mutate(ch.id)}
                    disabled={connectTwitch.isPending}
                    className="text-xs px-3 py-2 rounded border border-cyber-info/40 text-cyber-info hover:bg-cyber-info/10 disabled:opacity-50"
                  >
                    {connectTwitch.isPending ? "Conectando…" : "Actualizar permisos"}
                  </button>
                  {!ch.chat_events_ready && (
                    <button
                      type="button"
                      onClick={() => retryTwitchEventSub.mutate(ch.id)}
                      disabled={retryTwitchEventSub.isPending}
                      className="text-xs px-3 py-2 rounded border border-cyber-warning/40 text-cyber-warning hover:bg-cyber-warning/10 disabled:opacity-50"
                    >
                      {retryTwitchEventSub.isPending ? "Reintentando…" : "Reintentar EventSub"}
                    </button>
                  )}
                  {ch.has_oauth && ch.can_disconnect && (
                    <button
                      type="button"
                      onClick={() => requestDisconnect("Twitch", ch.id)}
                      disabled={disconnectTwitch.isPending}
                      className="text-xs px-3 py-2 rounded border border-red-400/40 text-red-300 hover:bg-red-400/10 disabled:opacity-50"
                    >
                      {disconnectTwitch.isPending ? "Desconectando..." : "Desconectar"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <button
            onClick={() => connectTwitch.mutate(undefined)}
            disabled={!twitchStatus?.configured || connectTwitch.isPending}
            className="cyber-btn-primary"
          >
            {connectTwitch.isPending ? "Redirigiendo..." : "Conectar con Twitch"}
          </button>
        )}

        <p className="text-xs text-cyber-muted">
          Redirect URI en{" "}
          <a
            href="https://dev.twitch.tv/console/apps"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyber-info hover:underline"
          >
            Twitch Developer Console
          </a>
          :{" "}
          <code className="text-cyber-info break-all">
            https://anti-bots-api.vercel.app/api/v1/integrations/twitch/callback
          </code>
        </p>
      </section>

      <section className="cyber-card space-y-4">
        <div className="flex items-center gap-3">
          <PlatformBadge platform="kick" />
          <div>
            <h2 className="font-semibold text-white">Kick</h2>
            <p className="text-xs text-cyber-muted">
              OAuth + PKCE para API oficial y monitoreo SOC en worker dedicado
            </p>
          </div>
        </div>
        {kickSetup && !kickSetup.credentials_ok && (
          <p className="text-xs text-cyber-warning">
            Configura KICK_CLIENT_ID y KICK_CLIENT_SECRET en Vercel (proyecto anti-bots-api). Redirect:{" "}
            <code className="text-cyber-info break-all">{kickSetup.redirect_uri}</code>
          </p>
        )}
        {kickStatus?.channels?.length ? (
          <div className="space-y-2">
            {kickStatus.channels.map((ch) => (
              <div
                key={ch.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 bg-cyber-bg rounded border border-cyber-border"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-white">{ch.channel_name}</span>
                    <ConnectionStatusBadge status={ch.connection_status} />
                  </div>
                  {ch.connection_error_code && (
                    <p className="text-[11px] text-cyber-warning mt-1">
                      Diagnóstico: {ch.connection_error_code}
                    </p>
                  )}
                  <p className="text-xs text-cyber-muted">
                    {ch.is_live ? "LIVE" : "Offline"} · OAuth {ch.has_oauth ? "✓" : "—"}
                  </p>
                </div>
                {ch.can_disconnect && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => connectKick.mutate(ch.id)}
                      disabled={!kickStatus?.configured || connectKick.isPending}
                      className="text-xs px-3 py-2 rounded border border-cyber-accent/40 text-cyber-accent hover:bg-cyber-accent/10 disabled:opacity-50"
                    >
                      {connectKick.isPending ? "Conectando..." : ch.has_oauth ? "Reconectar" : "Conectar"}
                    </button>
                    {ch.has_oauth && (
                      <button
                        type="button"
                        onClick={() => requestDisconnect("Kick", ch.id)}
                        disabled={disconnectKick.isPending}
                        className="text-xs px-3 py-2 rounded border border-red-400/40 text-red-300 hover:bg-red-400/10 disabled:opacity-50"
                      >
                        {disconnectKick.isPending ? "Desconectando..." : "Desconectar"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => connectKick.mutate(undefined)}
            disabled={!kickStatus?.configured || connectKick.isPending}
            className="cyber-btn-primary"
          >
            {connectKick.isPending ? "Redirigiendo..." : "Conectar Kick"}
          </button>
        )}
      </section>

      <section className="cyber-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-white">Historial de webhooks</h2>
            <p className="text-xs text-cyber-muted">
              Últimas entregas verificadas de las plataformas conectadas
            </p>
          </div>
          <span className="text-xs text-cyber-muted">
            {webhookDeliveries?.total ?? 0} registros
          </span>
        </div>
        {webhookDeliveries?.items?.length ? (
          <div className="space-y-2">
            {webhookDeliveries.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-cyber-border bg-cyber-bg p-3"
              >
                <div className="min-w-0">
                  <p className="text-sm text-white">
                    {item.platform.toUpperCase()} · {item.event_type}
                  </p>
                  <p className="text-[11px] text-cyber-muted">
                    {item.received_at ? new Date(item.received_at).toLocaleString("es-CO") : "Fecha no disponible"}
                    {" · "}Intentos: {item.attempts}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded border border-cyber-border px-2 py-1 text-[10px] text-cyber-info">
                    {item.status}
                  </span>
                  {item.last_error_code && (
                    <span className="text-[10px] text-cyber-warning">
                      {item.last_error_code}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-cyber-muted">
            Todavía no hay entregas asociadas a esta organización.
          </p>
        )}
      </section>

      <section className="cyber-card space-y-4">
        <div className="flex items-center gap-3">
          <PlatformBadge platform="youtube" />
          <div>
            <h2 className="font-semibold text-white">YouTube Live</h2>
            <p className="text-xs text-cyber-muted">
              OAuth para live chat autenticado (además de YOUTUBE_API_KEY pública)
            </p>
          </div>
        </div>
        {youtubeSetup && !youtubeSetup.credentials_ok && (
          <p className="text-xs text-cyber-warning">
            Define YOUTUBE_CLIENT_ID y YOUTUBE_CLIENT_SECRET. Redirect:{" "}
            <code className="text-cyber-info break-all">{youtubeSetup.redirect_uri}</code>
          </p>
        )}
        {youtubeFailure && (
          <div className="p-4 rounded-lg bg-cyber-warning/10 border border-cyber-warning/40 text-sm text-cyber-warning space-y-3">
            <p className="font-semibold">Diagnóstico de YouTube</p>
            <p>{youtubeFailure.message}</p>
            <div className="space-y-1 text-xs text-cyber-muted">
              <p>
                Código: <code className="text-cyber-info">{youtubeFailure.code}</code>
              </p>
              {youtubeFailure.redirectUri && (
                <p className="break-all">
                  Redirect URI usada:{" "}
                  <code className="text-cyber-info">{youtubeFailure.redirectUri}</code>
                </p>
              )}
            </div>
            <a
              href="https://console.cloud.google.com/apis/credentials"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 text-cyber-info hover:underline"
            >
              Abrir Google Cloud Console
              <ExternalLink size={14} />
            </a>
          </div>
        )}
        {youtubeStatus?.connected ? (
          <div className="space-y-2">
            {youtubeStatus.channels.map((ch) => (
              <div
                key={ch.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 bg-cyber-bg rounded border border-cyber-border"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-white">{ch.channel_name}</span>
                    <ConnectionStatusBadge status={ch.connection_status} />
                  </div>
                  {ch.connection_error_code && (
                    <p className="text-[11px] text-cyber-warning mt-1">
                      Diagnóstico: {ch.connection_error_code}
                    </p>
                  )}
                  <p className="text-xs text-cyber-muted">
                    {ch.is_live ? "LIVE" : "Offline"} · OAuth {ch.has_oauth ? "✓" : "—"}
                  </p>
                </div>
                {ch.has_oauth && ch.can_disconnect && (
                  <button
                    type="button"
                    onClick={() => requestDisconnect("YouTube", ch.id)}
                    disabled={disconnectYoutube.isPending}
                    className="text-xs px-3 py-2 rounded border border-red-400/40 text-red-300 hover:bg-red-400/10 disabled:opacity-50"
                  >
                    {disconnectYoutube.isPending ? "Desconectando..." : "Desconectar"}
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => connectYoutube.mutate()}
            disabled={!youtubeStatus?.configured || connectYoutube.isPending}
            className="cyber-btn-primary"
          >
            {connectYoutube.isPending ? "Redirigiendo..." : "Conectar YouTube"}
          </button>
        )}
      </section>

      <section className="cyber-card space-y-4">
        <div className="flex items-center gap-3">
          <Tv className="text-pink-400" size={24} />
          <div>
            <h2 className="font-semibold text-white">TikTok</h2>
            <p className="text-xs text-cyber-muted">Conecta tu perfil oficial mediante TikTok Login Kit</p>
          </div>
        </div>
        {tiktokStatus?.connected ? (
          <div className="space-y-2">
            {tiktokStatus.channels.map((channel) => (
              <div key={channel.id} className="rounded-lg border border-white/10 p-3 text-sm text-white">
                <div className="font-medium">{channel.channel_name}</div>
                <div className="text-xs text-cyber-muted">Perfil conectado · ID {channel.external_id}</div>
              </div>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => connectTiktok.mutate()}
            disabled={!tiktokSetup?.configured || connectTiktok.isPending}
            className="cyber-btn-primary"
          >
            {connectTiktok.isPending ? "Redirigiendo..." : "Conectar TikTok"}
          </button>
        )}
        <p className="text-xs text-amber-300">
          La conexión actual valida el perfil y la identidad. La detección de viewers/chat LIVE y la moderación de TikTok siguen desactivadas hasta que TikTok apruebe esos permisos oficiales.
        </p>
        {!tiktokSetup?.configured && (
          <p className="text-xs text-cyber-muted">
            Configura TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET y TIKTOK_REDIRECT_URI en el proyecto anti-bots-api de Vercel.
          </p>
        )}
      </section>

      <section className="cyber-card space-y-2 border-cyber-info/30">
        <div className="flex items-center gap-2">
          <Radio size={18} className="text-cyber-info" />
          <h2 className="font-semibold text-white text-sm">Worker SOC (Render)</h2>
        </div>
        <p className="text-xs text-cyber-muted">
          El servicio <code>anti-bots-platform-monitor</code> ejecuta monitores Kick/YouTube/TikTok
          sin cargar Weka ni IRC. El API tiene <code>PLATFORM_MONITOR_RUN_IN_API=false</code>.
        </p>
      </section>

      {isAdmin && (
        <section className="cyber-card space-y-4">
          <div className="flex items-center gap-3">
            <Shield className="text-cyber-accent" size={24} />
            <div>
              <h2 className="font-semibold text-white">Autenticación MFA</h2>
              <p className="text-xs text-cyber-muted">
                Recomendado para admin/analyst — Google Authenticator, Authy
              </p>
            </div>
          </div>

          <p className="text-sm text-cyber-muted">
            Estado:{" "}
            <span className={mfaStatus?.enabled ? "text-cyber-accent" : "text-cyber-warning"}>
              {mfaStatus?.enabled ? "Activado" : "Desactivado"}
            </span>
          </p>

          {!mfaStatus?.enabled && !setupData && (
            <button
              onClick={() => setupMfa.mutate()}
              className="cyber-btn-primary"
              disabled={setupMfa.isPending}
            >
              Configurar MFA
            </button>
          )}

          {setupData && (
            <div className="space-y-4">
              <Image
                src={`data:image/png;base64,${setupData.qr_code_base64}`}
                alt="MFA QR"
                width={192}
                height={192}
                unoptimized
                className="mx-auto w-48 h-48 rounded border border-cyber-border"
              />
              <label className="sr-only" htmlFor="mfa-setup-code">Código para activar MFA</label>
              <input
                id="mfa-setup-code"
                name="mfa_setup_code"
                type="text"
                placeholder="Código de 6 dígitos"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full px-4 py-3 bg-cyber-bg border border-cyber-border rounded-md text-white text-center font-mono text-xl tracking-widest"
              />
              <button
                onClick={() => enableMfa.mutate()}
                disabled={mfaCode.length !== 6 || enableMfa.isPending}
                className="w-full cyber-btn-primary"
              >
                Activar MFA
              </button>
            </div>
          )}

          {mfaStatus?.enabled && (
            <div className="space-y-3">
              <label className="sr-only" htmlFor="mfa-disable-code">Código para desactivar MFA</label>
              <input
                id="mfa-disable-code"
                name="mfa_disable_code"
                type="text"
                placeholder="Código para desactivar"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full px-4 py-3 bg-cyber-bg border border-cyber-border rounded-md text-white text-center font-mono"
              />
              <button
                onClick={() => disableMfa.mutate()}
                disabled={mfaCode.length !== 6}
                className="cyber-btn-danger w-full"
              >
                Desactivar MFA
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<p className="text-cyber-muted">Cargando...</p>}>
      <SettingsContent />
    </Suspense>
  );
}
