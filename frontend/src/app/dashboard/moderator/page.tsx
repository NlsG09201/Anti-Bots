"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, ExternalLink, Loader2, Radio, ShieldAlert, Users } from "lucide-react";
import { api, type Stream, type Viewer } from "@/lib/api";
import { useApiToken } from "@/stores/authStore";

function officialPlayer(stream: Stream): { kind: "embed" | "link"; url: string } | null {
  if (typeof window === "undefined") return null;
  const login = String(stream.settings?.login || stream.channel_name || "").replace(/^@/, "");
  if (stream.platform === "twitch") {
    const parent = window.location.hostname;
    return {
      kind: "embed",
      url: `https://player.twitch.tv/?channel=${encodeURIComponent(login)}&parent=${encodeURIComponent(parent)}&autoplay=false&muted=true`,
    };
  }
  if (stream.platform === "youtube") {
    const videoId = String(stream.settings?.live_video_id || stream.external_id || "");
    return videoId.length === 11
      ? { kind: "embed", url: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}` }
      : { kind: "link", url: `https://www.youtube.com/channel/${encodeURIComponent(stream.external_id || "")}/live` };
  }
  if (stream.platform === "kick") {
    return login
      ? { kind: "link", url: `https://kick.com/${encodeURIComponent(login)}` }
      : { kind: "link", url: `https://kick.com/${encodeURIComponent(stream.channel_name)}` };
  }
  return { kind: "link", url: `https://www.tiktok.com/@${encodeURIComponent(login)}` };
}

export default function ModeratorCenterPage() {
  const token = useApiToken();
  const queryClient = useQueryClient();
  const [streamId, setStreamId] = useState("");
  const [action, setAction] = useState<"timeout" | "ban">("timeout");
  const [notice, setNotice] = useState("");

  const streamsQuery = useQuery({
    queryKey: ["streams"],
    queryFn: () => api.streams.list(token),
    enabled: !!token,
    refetchInterval: 20_000,
  });

  const streams = streamsQuery.data ?? [];
  const activeId = streamId || streams[0]?.id || "";
  const stream = streams.find((item) => item.id === activeId);
  const player = useMemo(() => stream ? officialPlayer(stream) : null, [stream]);

  const viewersQuery = useQuery({
    queryKey: ["moderator-viewers", activeId, "all"],
    queryFn: () => api.streams.viewers(token, activeId, "all"),
    enabled: !!token && !!activeId,
    refetchInterval: 10_000,
  });

  const blockMutation = useMutation({
    mutationFn: ({ viewer, applyPlatform }: { viewer: Viewer; applyPlatform: boolean }) =>
      api.streams.blockViewer(token, activeId, viewer.id, {
        action,
        reason: "Suspicious account reviewed in the moderator center",
        duration_seconds: action === "timeout" ? 600 : null,
        apply_twitch_ban: applyPlatform,
      }),
    onSuccess: (result) => {
      setNotice(result.message || "Moderation action recorded.");
      void queryClient.invalidateQueries({ queryKey: ["moderator-viewers", activeId] });
      void queryClient.invalidateQueries({ queryKey: ["viewers"] });
    },
    onError: (error: Error) => setNotice(error.message),
  });

  const viewers = viewersQuery.data ?? [];

  return (
    <main className="space-y-5">
      <header className="rounded-2xl border border-cyber-border bg-cyber-surface p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-cyber-accent/10 text-cyber-accent">
            <ShieldAlert size={22} />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyber-accent">Unified operations</p>
            <h1 className="mt-1 text-2xl font-semibold text-cyber-text">Moderator Center</h1>
          </div>
        </div>
      </header>

      {streams.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-xs text-cyber-muted" htmlFor="moderator-stream">
            Connected stream
            <select
              id="moderator-stream"
              value={activeId}
              onChange={(event) => {
                setStreamId(event.target.value);
                setNotice("");
              }}
              className="block min-w-[240px] rounded-lg border border-cyber-border bg-cyber-surface px-3 py-2 text-sm text-cyber-text"
            >
              {streams.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.channel_name} · {item.platform}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-cyber-muted" htmlFor="moderation-action">
            Action
            <select
              id="moderation-action"
              value={action}
              onChange={(event) => setAction(event.target.value as "timeout" | "ban")}
              className="block rounded-lg border border-cyber-border bg-cyber-surface px-3 py-2 text-sm text-cyber-text"
            >
              <option value="timeout">Timeout 10 minutes</option>
              <option value="ban">Permanent ban</option>
            </select>
          </label>
        </div>
      )}

      {notice && (
        <div role="status" className="rounded-xl border border-cyber-border bg-cyber-surface p-3 text-sm text-cyber-text">
          {notice}
        </div>
      )}

      {stream ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,0.75fr)]">
          <section className="overflow-hidden rounded-2xl border border-cyber-border bg-cyber-surface">
            <div className="flex items-center justify-between border-b border-cyber-border px-4 py-3">
              <div className="flex items-center gap-2">
                <Radio size={16} className={stream.is_live ? "text-cyber-danger" : "text-cyber-muted"} />
                <span className="text-sm font-semibold text-cyber-text">
                  {stream.is_live ? "Live stream" : "Stream offline"}
                </span>
              </div>
              {player && (
                <a
                  href={player.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-cyber-accent"
                >
                  Open official platform <ExternalLink size={13} />
                </a>
              )}
            </div>
            {player?.kind === "embed" ? (
              <iframe
                title={`Official ${stream.platform} player`}
                src={player.url}
                className="aspect-video w-full border-0 bg-black"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            ) : (
              <div className="flex aspect-video items-center justify-center bg-cyber-bg p-8 text-center">
                <div>
                  <Radio size={34} className="mx-auto text-cyber-muted" />
                  <p className="mt-3 text-sm text-cyber-muted">
                    Official embedding is not available for this platform or stream state.
                  </p>
                  {player && (
                    <a
                      href={player.url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-4 inline-flex items-center gap-2 rounded-lg border border-cyber-border px-4 py-2 text-sm text-cyber-accent"
                    >
                      Open official stream <ExternalLink size={14} />
                    </a>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-cyber-border bg-cyber-surface">
            <div className="flex items-center justify-between border-b border-cyber-border px-4 py-3">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-cyber-accent" />
                <h2 className="text-sm font-semibold text-cyber-text">Viewer investigation</h2>
              </div>
              <span className="text-xs text-cyber-muted">{viewers.length} tracked</span>
            </div>
            <div className="max-h-[520px] overflow-y-auto p-3">
              {viewersQuery.isLoading ? (
                <p className="flex items-center gap-2 p-3 text-sm text-cyber-muted">
                  <Loader2 size={15} className="animate-spin" /> Loading viewers
                </p>
              ) : viewers.length === 0 ? (
                <p className="p-3 text-sm text-cyber-muted">No tracked chat viewers for this stream.</p>
              ) : (
                <div className="space-y-2">
                  {viewers.map((viewer) => (
                    <article key={viewer.id} className="rounded-xl border border-cyber-border/70 bg-cyber-bg/40 p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-cyber-text">
                            {viewer.platform_username}
                          </p>
                          <p className="mt-1 text-xs text-cyber-muted">
                            Risk {Math.round(viewer.risk_score)} · {viewer.chat_messages ?? 0} chat messages
                          </p>
                        </div>
                        {viewer.is_suspected_bot && (
                          <span className="rounded-full border border-cyber-danger/40 px-2 py-1 text-[10px] text-cyber-danger">
                            Suspicious
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={blockMutation.isPending}
                        onClick={() => {
                          if (window.confirm(`${action === "ban" ? "Permanently ban" : "Timeout"} @${viewer.platform_username}?`)) {
                            blockMutation.mutate({
                              viewer,
                              applyPlatform: stream.platform === "twitch" || stream.platform === "kick",
                            });
                          }
                        }}
                        className="mt-3 inline-flex items-center gap-2 rounded-lg border border-cyber-danger/40 px-3 py-2 text-xs font-semibold text-cyber-danger disabled:opacity-50"
                      >
                        <Ban size={13} />
                        {action === "ban" ? "Ban" : "Timeout"}
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <section className="rounded-2xl border border-cyber-border bg-cyber-surface p-8 text-center text-sm text-cyber-muted">
          Add or connect a stream to open the moderator console.
        </section>
      )}
    </main>
  );
}
