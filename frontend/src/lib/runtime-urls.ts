/** Evita que un NEXT_PUBLIC_* con localhost en Vercel rompa producción. */

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

function isLocalUrl(url: string): boolean {
  return /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(url);
}

function configuredApiHost(configured: string): string | null {
  try {
    return new URL(configured).hostname;
  } catch {
    return null;
  }
}

/** Keep auth requests on the same-origin Vercel API proxy when possible; long-running calls may use the direct Vercel API URL. */
function mustUseSameOriginProxy(hostname: string, configured: string): boolean {
  if (isLocalHost(hostname)) return false;
  const apiHost = configuredApiHost(configured);
  if (!apiHost) return false;
  return apiHost !== hostname;
}

export function resolveApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";

  if (typeof window === "undefined") {
    return configured && !isLocalUrl(configured) ? configured : "http://localhost:8000";
  }

  if (isLocalHost(window.location.hostname)) {
    return configured || "http://localhost:8000";
  }

  if (configured && !isLocalUrl(configured)) {
    if (mustUseSameOriginProxy(window.location.hostname, configured)) {
      return "";
    }
    return configured;
  }

  return "";
}

/**
 * Llamadas largas (IRC ~30s) van directo al backend para evitar timeout del proxy Vercel (~60s).
 * Auth va por Bearer; no depende de cookies cross-origin.
 */
export function resolveDirectApiBaseUrl(): string {
  const direct = process.env.NEXT_PUBLIC_API_DIRECT_URL?.replace(/\/$/, "") ?? "";
  const configured = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "";

  if (typeof window === "undefined") {
    if (direct && !isLocalUrl(direct)) return direct;
    return configured && !isLocalUrl(configured) ? configured : "http://localhost:8000";
  }

  if (isLocalHost(window.location.hostname)) {
    return direct || configured || "http://localhost:8000";
  }

  const frontendHost = window.location.hostname;
  const directHost = direct ? configuredApiHost(direct) : null;
  const configuredHost = configured ? configuredApiHost(configured) : null;
  const isVercelHost = frontendHost.endsWith(".vercel.app");

  if (direct && !isLocalUrl(direct) && directHost && directHost !== frontendHost) {
    return direct;
  }

  // Never treat the Vercel same-origin rewrite as the direct API target.
  if (isVercelHost || directHost === frontendHost || configuredHost === frontendHost) {
    if (configured && !isLocalUrl(configured) && configuredHost !== frontendHost) {
      return configured;
    }
    return direct || configured || "https://anti-bots-api.vercel.app";
  }

  if (configured && !isLocalUrl(configured)) {
    return configured;
  }

  const proxied = resolveApiBaseUrl();
  return proxied && !isLocalUrl(proxied) ? proxied : "https://anti-bots-api.vercel.app";
}

export function resolveWsBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_WS_URL?.replace(/\/$/, "") ?? "";

  if (typeof window === "undefined") {
    return configured && !isLocalUrl(configured) ? configured : "ws://localhost:8000";
  }

  if (isLocalHost(window.location.hostname)) {
    return configured || "ws://localhost:8000";
  }

  // Vercel Functions do not keep persistent WebSocket connections open.
  // Use the frontend's HTTP polling fallback instead of retrying a dead socket.
  if (window.location.hostname.endsWith(".vercel.app")) {
    return "";
  }

  if (configured && !isLocalUrl(configured)) {
    return configured;
  }

  return "";
}
