import { resolveApiBaseUrl, resolveDirectApiBaseUrl } from "@/lib/runtime-urls";

// En Vercel: "" → /api/* mismo origen (rewrite a Render). Ignora localhost en el build.
const API_URL = resolveApiBaseUrl();
// Bearer requests go directly to Render; cookie-session endpoints stay on Vercel's proxy.
const DIRECT_API_URL = resolveDirectApiBaseUrl();
const SPRING_API_URL = process.env.NEXT_PUBLIC_SPRING_API_URL?.replace(/\/$/, "") ?? "";

/** Token explícito o de sessionStorage; null/undefined si no hay sesión. */
export type ApiAuthToken = string | null | undefined;

export function resolveAuthToken(explicit?: ApiAuthToken): string | undefined {
  const trimmed = explicit?.trim();
  const token = (trimmed ? trimmed : getAccessToken()?.trim()) || undefined;
  return token;
}

const ACCESS_TOKEN_REFRESH_WINDOW_MS = 60_000;

function getAccessTokenExpiry(token: string): number | null {
  const payload = token.split(".")[1];
  if (!payload) return null;

  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const claims = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof claims.exp === "number" ? claims.exp * 1000 : null;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public retryAfterMs?: number) {
    super(message);
  }
}

const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 60_000;
const MAX_RATE_LIMIT_COOLDOWN_MS = 300_000;
const SERVICE_UNAVAILABLE_COOLDOWN_MS = 5_000;
let apiRateLimitedUntil = 0;
let apiUnavailableUntil = 0;

export function isApiTemporarilyUnavailable(): boolean {
  return apiUnavailableUntil > Date.now() || apiRateLimitedUntil > Date.now();
}

function retryAfterMilliseconds(response: Response): number {
  const retryAfter = response.headers.get("Retry-After")?.trim();
  if (!retryAfter) return DEFAULT_RATE_LIMIT_COOLDOWN_MS;

  const seconds = Number(retryAfter);
  const retryAt = Number.isFinite(seconds)
    ? Date.now() + Math.max(0, seconds) * 1000
    : Date.parse(retryAfter);
  if (!Number.isFinite(retryAt)) return DEFAULT_RATE_LIMIT_COOLDOWN_MS;

  return Math.min(
    MAX_RATE_LIMIT_COOLDOWN_MS,
    Math.max(1_000, retryAt - Date.now()),
  );
}

function rateLimitError(retryAfterMs: number): ApiError {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  return new ApiError(
    429,
    `La API limitó temporalmente las solicitudes. Espera ${seconds} segundos antes de volver a consultar.`,
    retryAfterMs,
  );
}

function parseApiErrorMessage(error: unknown, status: number): string {
  if (!error || typeof error !== "object") {
    return `HTTP ${status}`;
  }
  const body = error as Record<string, unknown>;
  if (typeof body.message === "string" && body.message) {
    return body.message;
  }
  if (Array.isArray(body.detail)) {
    const parts = body.detail
      .map((item) => {
        if (item && typeof item === "object" && "msg" in item) {
          return String((item as { msg: string }).msg);
        }
        return null;
      })
      .filter(Boolean);
    if (parts.length) return parts.join("; ");
  }
  if (typeof body.detail === "string") {
    return body.detail;
  }
  if (body.detail && typeof body.detail === "object") {
    const nested = body.detail as Record<string, unknown>;
    if (typeof nested.message === "string" && nested.message) {
      const cause = typeof nested.error === "string" ? nested.error.trim() : "";
      return cause && cause !== nested.message
        ? `${nested.message} (${cause})`
        : nested.message;
    }
    if (typeof nested.error === "string" && nested.error) {
      return nested.error;
    }
  }
  return `HTTP ${status}`;
}

function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|;\s*)ss_csrf_token=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/** Marker no sensible: evita renovar una sesión que no existe por cookie. */
function hasRefreshSessionHint(): boolean {
  if (typeof document === "undefined") return false;
  return /(?:^|;\s*)ss_session_hint=1(?:;|$)/.test(document.cookie);
}

/** POST/PUT/PATCH al mismo origen (proxy Vercel o API relativa) requieren CSRF si hay cookie de sesión. */
function shouldAttachCsrf(baseUrl?: string): boolean {
  if (typeof window === "undefined") return false;
  const raw = (baseUrl ?? API_URL).trim();
  if (!raw) return true;
  try {
    const target = new URL(raw, window.location.origin);
    return target.origin === window.location.origin;
  } catch {
    return false;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: ApiAuthToken,
  baseUrl?: string,
  allowAuthRetry = true,
  responseMode: "json" | "blob" = "json",
): Promise<T> {
  const isAuthAttempt =
    path === "/api/v1/auth/login" ||
    path === "/api/v1/auth/register" ||
    path === "/api/v1/auth/mfa/verify";
  const isLoginOrRegistration =
    path === "/api/v1/auth/login" || path === "/api/v1/auth/register";

  if (sessionTerminated && !isLoginOrRegistration && path !== "/api/v1/auth/refresh") {
    throw new ApiError(401, "Sesión expirada. Inicia sesión de nuevo.");
  }

  const unavailableFor = apiUnavailableUntil - Date.now();
  if (unavailableFor > 0) {
    throw new ApiError(
      503,
      "El servicio no responde por el momento. Espera unos segundos y vuelve a intentar.",
      unavailableFor,
    );
  }

  let authToken = resolveAuthToken(token);
  const expiresAt = authToken ? getAccessTokenExpiry(authToken) : null;
  if (
    authToken &&
    expiresAt !== null &&
    expiresAt <= Date.now() + ACCESS_TOKEN_REFRESH_WINDOW_MS
  ) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      authToken = refreshed;
    } else if (expiresAt <= Date.now()) {
      if (apiUnavailableUntil > Date.now()) {
        throw new ApiError(
          503,
          "El servidor no pudo renovar la sesion. Se conservara mientras vuelve a estar disponible.",
          apiUnavailableUntil - Date.now(),
        );
      }
      if (apiRateLimitedUntil > Date.now()) {
        throw rateLimitError(apiRateLimitedUntil - Date.now());
      }
      await handleAuthFailure();
      throw new ApiError(401, "Sesión expirada. Inicia sesión de nuevo.");
    }
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (authToken) headers["Authorization"] = `Bearer ${authToken}`;

  const csrf = getCsrfToken();
  // Use the same-origin Vercel rewrite for normal browser API calls. Direct
  // Render requests bypass that proxy and fail CORS when Render returns errors.
  const apiBase = baseUrl ?? API_URL;
  if (
    csrf &&
    options.method &&
    options.method !== "GET" &&
    shouldAttachCsrf(apiBase)
  ) {
    headers["X-CSRF-Token"] = csrf;
  }

  const cooldownRemaining = apiRateLimitedUntil - Date.now();
  if (cooldownRemaining > 0) {
    throw rateLimitError(cooldownRemaining);
  }

  // Render Free may return 503 while the service wakes or reconnects to its database.
  // Retry only auth requests; don't replay general mutations.
  const authRetryDelaysMs = [1_000, 2_000, 4_000, 8_000];
  let response = await fetch(`${apiBase}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });
  for (
    let retry = 0;
    isAuthAttempt &&
      retry < authRetryDelaysMs.length &&
      (response.status === 502 || response.status === 503 || response.status === 504);
    retry += 1
  ) {
    await new Promise((resolve) => setTimeout(resolve, authRetryDelaysMs[retry]));
    response = await fetch(`${apiBase}${path}`, {
      ...options,
      headers,
      credentials: "include",
    });
  }

  if (response.status === 429) {
    const retryAfterMs = retryAfterMilliseconds(response);
    apiRateLimitedUntil = Math.max(apiRateLimitedUntil, Date.now() + retryAfterMs);
    throw rateLimitError(retryAfterMs);
  }

  if (response.status === 502 || response.status === 503 || response.status === 504) {
    apiUnavailableUntil = Math.max(apiUnavailableUntil, Date.now() + SERVICE_UNAVAILABLE_COOLDOWN_MS);
    const error = await response.json().catch(() => null);
    const message = parseApiErrorMessage(error, response.status);
    throw new ApiError(
      response.status,
      message !== `HTTP ${response.status}`
        ? message
        : isAuthAttempt
          ? "El servidor de autenticación está iniciando o no puede conectarse a la base de datos. Se hicieron varios reintentos; vuelve a intentar en unos segundos."
          : "La API no esta disponible temporalmente. Intentalo de nuevo en unos segundos.",
      SERVICE_UNAVAILABLE_COOLDOWN_MS,
    );
  }

  if (response.status === 401 && !isAuthAttempt && path !== "/api/v1/auth/refresh") {
    if (allowAuthRetry) {
      const refreshed = await tryRefreshToken();
      if (refreshed) {
        return request<T>(path, options, refreshed, baseUrl, false, responseMode);
      }
    }
    if (apiUnavailableUntil > Date.now()) {
      throw new ApiError(
        503,
        "El servidor no pudo renovar la sesion. Se conservara mientras vuelve a estar disponible.",
        apiUnavailableUntil - Date.now(),
      );
    }
    if (apiRateLimitedUntil > Date.now()) {
      throw rateLimitError(apiRateLimitedUntil - Date.now());
    }
    await handleAuthFailure();
    throw new ApiError(401, "Sesión expirada. Inicia sesión de nuevo.");
  }

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "Request failed" }));
    const message = parseApiErrorMessage(error, response.status);
    throw new ApiError(response.status, message);
  }

  if (responseMode === "blob") return response.blob() as Promise<T>;
  return response.json();
}

const ACCESS_TOKEN_KEY = "ss_access_token";

let memoryAccessToken: string | null = null;

export function setAccessToken(token: string | null) {
  memoryAccessToken = token;
  if (typeof window === "undefined") return;
  if (token) {
    sessionStorage.setItem(ACCESS_TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  }
}

export function getAccessToken(): string | null {
  if (memoryAccessToken) return memoryAccessToken;
  if (typeof window === "undefined") return null;
  const stored = sessionStorage.getItem(ACCESS_TOKEN_KEY);
  if (stored) memoryAccessToken = stored;
  return stored;
}

let authFailureInFlight = false;
let sessionTerminated = false;

/** Call after successful login so API requests resume. */
export function resetAuthSessionState(): void {
  sessionTerminated = false;
  authFailureInFlight = false;
}

async function syncAuthTokenToStore(token: string): Promise<void> {
  setAccessToken(token);
  const { useAuthStore } = await import("@/stores/authStore");
  useAuthStore.getState().setTokens(token);
}

async function handleAuthFailure(): Promise<void> {
  if (sessionTerminated || authFailureInFlight) return;
  authFailureInFlight = true;
  sessionTerminated = true;

  setAccessToken(null);
  const { useAuthStore } = await import("@/stores/authStore");
  useAuthStore.getState().logout();

  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("streamshield:session-expired"));
  const path = window.location.pathname;
  if (!path.startsWith("/login") && !path.startsWith("/register")) {
    window.location.replace("/login?session=expired");
  }
}

let refreshInFlight: Promise<string | null> | null = null;

/** Silently renew access token using HttpOnly refresh cookie (single-flight). */
export async function refreshAccessToken(): Promise<string | null> {
  if (!hasRefreshSessionHint()) return null;
  if (apiRateLimitedUntil > Date.now() || apiUnavailableUntil > Date.now()) return null;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const attempt = async () => {
        const headers: Record<string, string> = { "Content-Type": "application/json" };

        return fetch(`${API_URL}/api/v1/auth/refresh`, {
          method: "POST",
          credentials: "include",
          headers,
        });
      };

      const response = await attempt();
      if (response.status === 429) {
        apiRateLimitedUntil = Math.max(
          apiRateLimitedUntil,
          Date.now() + retryAfterMilliseconds(response),
        );
        return null;
      }
      if (response.status >= 500) {
        apiUnavailableUntil = Math.max(apiUnavailableUntil, Date.now() + SERVICE_UNAVAILABLE_COOLDOWN_MS);
        return null;
      }
      if (!response.ok) return null;
      const data = (await response.json()) as { access_token: string };
      await syncAuthTokenToStore(data.access_token);
      sessionTerminated = false;
      return data.access_token;
    } catch {
      apiUnavailableUntil = Math.max(apiUnavailableUntil, Date.now() + SERVICE_UNAVAILABLE_COOLDOWN_MS);
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function tryRefreshToken(): Promise<string | null> {
  return refreshAccessToken();
}

let bootstrapInFlight: Promise<string | null> | null = null;

/** Validate bearer without triggering login redirect (used during bootstrap). */
async function probeAccessToken(token: string): Promise<"valid" | "invalid" | "rate_limited" | "unavailable"> {
  try {
    const response = await fetch(`${API_URL}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: "include",
    });
    if (response.status === 401) return "invalid";
    if (response.status === 429) {
      apiRateLimitedUntil = Math.max(
        apiRateLimitedUntil,
        Date.now() + retryAfterMilliseconds(response),
      );
      return "rate_limited";
    }
    if (response.status >= 500) {
      apiUnavailableUntil = Math.max(apiUnavailableUntil, Date.now() + SERVICE_UNAVAILABLE_COOLDOWN_MS);
      return "unavailable";
    }
    return response.ok ? "valid" : "invalid";
  } catch {
    apiUnavailableUntil = Math.max(apiUnavailableUntil, Date.now() + SERVICE_UNAVAILABLE_COOLDOWN_MS);
    return "unavailable";
  }
}

/**
 * Restore a valid access token before dashboard queries run (single-flight).
 * Refresh first (HttpOnly cookie); validate existing bearer only if needed.
 */
export async function bootstrapAuthSession(): Promise<string | null> {
  if (bootstrapInFlight) return bootstrapInFlight;

  bootstrapInFlight = (async () => {
    try {
      resetAuthSessionState();

      const refreshed = await refreshAccessToken();
      if (refreshed) return refreshed;

      const existing = getAccessToken();
      if (!existing) return null;

      if (isApiTemporarilyUnavailable()) {
        await syncAuthTokenToStore(existing);
        return existing;
      }

      const status = await probeAccessToken(existing);
      if (status === "valid") {
        await syncAuthTokenToStore(existing);
        return existing;
      }
      if (status === "rate_limited" || status === "unavailable") {
        await syncAuthTokenToStore(existing);
        return existing;
      }

      setAccessToken(null);
      return null;
    } finally {
      bootstrapInFlight = null;
    }
  })();

  return bootstrapInFlight;
}


export type IncidentCaseState = "new" | "triaged" | "investigating" | "contained" | "resolved" | "false_positive" | "closed";
export interface IncidentCaseRow {
  id: string; stream_id: string; channel?: string; platform: string;
  state: IncidentCaseState; severity: number; confidence: number;
  created_at: string; resolved_at?: string | null;
}
export interface IncidentCaseDetail extends IncidentCaseRow {
  correlation_id: string; attack_ids: string[]; alert_ids: string[];
  assignee_id?: string | null; queue?: string | null;
}
export interface IncidentCaseAssignee { id: string; username: string; email: string; role: string; }
export interface IncidentCaseEvent {
  id: string; type: string; created_at: string; actor_id?: string | null;
  details: Record<string, unknown>;
}

export const api = {
  cases: {
    assignees: (token: ApiAuthToken) => request<{ users: IncidentCaseAssignee[] }>("/api/v1/cases/directory/assignees", {}, token),
    list: (token: ApiAuthToken, state?: IncidentCaseState) =>
      request<{ count: number; cases: IncidentCaseRow[] }>(
        `/api/v1/cases${state ? `?state=${encodeURIComponent(state)}` : ""}`, {}, token),
    get: (token: ApiAuthToken, caseId: string) =>
      request<IncidentCaseDetail>(`/api/v1/cases/${caseId}`, {}, token),
    create: (token: ApiAuthToken, body: { stream_id: string; correlation_id: string; severity: number; confidence: number; attack_ids?: string[]; alert_ids?: string[] }) =>
      request<{ id: string; created: boolean; state: IncidentCaseState }>(
        "/api/v1/cases", { method: "POST", body: JSON.stringify(body) }, token),
    changeState: (token: ApiAuthToken, caseId: string, state: IncidentCaseState, reason: string) =>
      request<{ id: string; state: IncidentCaseState }>(`/api/v1/cases/${caseId}/state`, {
        method: "PATCH", body: JSON.stringify({ state, reason }),
      }, token),
    assign: (token: ApiAuthToken, caseId: string, body: { assignee_id?: string | null; queue?: string | null }) =>
      request<{ id: string; assigned: boolean }>(`/api/v1/cases/${caseId}/assignment`, {
        method: "PATCH", body: JSON.stringify(body),
      }, token),
    addNote: (token: ApiAuthToken, caseId: string, body: string, customerVisible = false) =>
      request<{ created: boolean }>(`/api/v1/cases/${caseId}/notes`, {
        method: "POST", body: JSON.stringify({ body, customer_visible: customerVisible }),
      }, token),
    addEvidence: (token: ApiAuthToken, caseId: string, evidence: { source: string; reference: string; description: string }) =>
      request<{ created: boolean; sha256: string }>(`/api/v1/cases/${caseId}/evidence`, {
        method: "POST", body: JSON.stringify(evidence),
      }, token),
    timeline: (token: ApiAuthToken, caseId: string) =>
      request<{ case_id: string; events: IncidentCaseEvent[] }>(`/api/v1/cases/${caseId}/timeline`, {}, token),
    recommendations: (token: ApiAuthToken, caseId: string) =>
      request<{ case_id: string; advisory_only: boolean; automatic_moderation: boolean; recommendations: { id: string; title: string; description: string; risk: string; requires_human_approval: boolean; executable: boolean }[] }>(`/api/v1/cases/${caseId}/recommendations`, {}, token),
    decide: (token: ApiAuthToken, caseId: string, recommendation_id: string, decision: "approved" | "rejected", reason: string) =>
      request<{ recorded: boolean; executed: boolean; message: string }>(`/api/v1/cases/${caseId}/response-decisions`, {
        method: "POST", body: JSON.stringify({ recommendation_id, decision, reason }),
      }, token),
    report: (token: ApiAuthToken, caseId: string) =>
      request<Record<string, unknown>>(`/api/v1/cases/${caseId}/report`, {}, token),
  },
  auth: {
    login: async (email: string, password: string) => {
      const data = await request<{
        access_token: string;
        expires_in: number;
        mfa_required?: boolean;
        mfa_token?: string;
      }>(
        "/api/v1/auth/login",
        { method: "POST", body: JSON.stringify({ email, password }) },
        undefined,
        API_URL,
      );
      if (!data.mfa_required) setAccessToken(data.access_token);
      return data;
    },
    verifyMfa: async (mfaToken: string, code: string) => {
      const data = await request<{ access_token: string }>(
        "/api/v1/auth/mfa/verify",
        { method: "POST", body: JSON.stringify({ mfa_token: mfaToken, code }) },
        undefined,
        API_URL,
      );
      setAccessToken(data.access_token);
      return data;
    },
    register: async (body: {
      email: string;
      username: string;
      password: string;
      tenant_name: string;
    }) => {
      const data = await request<{ access_token: string }>(
        "/api/v1/auth/register",
        { method: "POST", body: JSON.stringify(body) },
        undefined,
        API_URL,
      );
      setAccessToken(data.access_token);
      return data;
    },
    logout: async (token: ApiAuthToken) => {
      await request("/api/v1/auth/logout", { method: "POST" }, token, API_URL);
      setAccessToken(null);
    },
    me: (token: ApiAuthToken) =>
      request<{ id: string; email: string; username: string; role: string }>(
        "/api/v1/auth/me",
        {},
        token,
      ),
  },
  dashboard: {
    stats: (token: ApiAuthToken, streamId?: string) =>
      request<DashboardStats>(
        `/api/v1/streams/dashboard/stats${streamId ? `?stream_id=${streamId}` : ""}`,
        {},
        token,
      ),
    charts: (token: ApiAuthToken, streamId?: string) =>
      request<DashboardCharts>(
        `/api/v1/streams/dashboard/charts${streamId ? `?stream_id=${streamId}` : ""}`,
        {},
        token,
      ),
  },
  assistant: {
    chat: (
      token: ApiAuthToken,
      body: { message: string; history: { role: "user" | "assistant"; content: string }[]; stream_id?: string; attack_id?: string },
    ) =>
      request<{ answer: string; source: string; disclaimer: string }>(
        "/api/v1/assistant/chat",
        { method: "POST", body: JSON.stringify(body) },
        token,
        body.stream_id || body.attack_id ? undefined : SPRING_API_URL || undefined,
      ),
  },
  powerBiAnalytics: {
    exportExecutiveReport: (token: ApiAuthToken, hours = 168) =>
      request<Blob>(
        `/api/v1/analytics/exports/executive-report?hours=${encodeURIComponent(String(hours))}`,
        {},
        token,
        DIRECT_API_URL,
        true,
        "blob",
      ),
    dashboardData: (token: ApiAuthToken, hours = 168) =>
      request<PowerBiDashboardData>(
        `/api/v1/analytics/dashboard-data?hours=${hours}`,
        {},
        token,
        DIRECT_API_URL,
      ),
    exportFile: (token: ApiAuthToken, kind: "json" | "excel" | "powerbi-package", hours = 168) =>
      request<Blob>(
        `/api/v1/analytics/exports/${kind}?hours=${encodeURIComponent(String(hours))}`,
        {},
        token,
        DIRECT_API_URL,
        true,
        "blob",
      ),
    exportPublishedReport: (token: ApiAuthToken, format: "pdf" | "pptx" | "pbix") =>
      request<Blob>(
        `/api/v1/analytics/exports/powerbi-report?format=${format}`,
        {},
        token,
        DIRECT_API_URL,
        true,
        "blob",
      ),
    syncBigQuery: (token: ApiAuthToken) =>
      request<{
        enabled: boolean;
        configured: boolean;
        project_id?: string;
        dataset?: string;
        tables_loaded?: { table: string; rows: number }[];
      }>(
        "/api/v1/analytics/bigquery/sync",
        { method: "POST" },
        token,
      ),
    bigQueryConfig: (token: ApiAuthToken) =>
      request<{
        enabled: boolean;
        configured: boolean;
        project_id?: string | null;
        dataset?: string | null;
        location: string;
        tables: string[];
      }>("/api/v1/analytics/bigquery/config", {}, token),
    overview: (token: ApiAuthToken, hours = 168) =>
      request<PowerBiOverview>(
        `/api/v1/analytics/overview?hours=${hours}`,
        {},
        token,
      ),
    liveMetrics: (token: ApiAuthToken, hours = 24) =>
      request<PowerBiLiveMetrics>(
        `/api/v1/analytics/live-metrics?hours=${hours}`,
        {},
        token,
      ),
    suspiciousActivity: (token: ApiAuthToken, hours = 72) =>
      request<PowerBiSuspiciousActivity>(
        `/api/v1/analytics/suspicious-activity?hours=${hours}`,
        {},
        token,
      ),
    streamAnalytics: (token: ApiAuthToken, hours = 168) =>
      request<PowerBiStreamAnalytics>(
        `/api/v1/analytics/stream-analytics?hours=${hours}`,
        {},
        token,
      ),
    aiAnalytics: (token: ApiAuthToken, hours = 168) =>
      request<PowerBiAiAnalytics>(
        `/api/v1/analytics/ai-analytics?hours=${hours}`,
        {},
        token,
      ),
    engagementAnalytics: (token: ApiAuthToken, hours = 168) =>
      request<PowerBiEngagementAnalytics>(
        `/api/v1/analytics/engagement-analytics?hours=${hours}`,
        {},
        token,
      ),
    attackAnalytics: (token: ApiAuthToken, hours = 168) =>
      request<PowerBiAttackAnalytics>(
        `/api/v1/analytics/attack-analytics?hours=${hours}`,
        {},
        token,
      ),
    metadata: (token: ApiAuthToken, hours = 168) =>
      request<PowerBiMetadata>(
        `/api/v1/analytics/powerbi/metadata?hours=${hours}`,
        {},
        token,
      ),
    executiveReport: (token: ApiAuthToken, hours = 168) =>
      request<PowerBiExecutiveReport>(
        `/api/v1/analytics/executive-report?hours=${hours}`,
        {},
        token,
      ),
    sync: (token: ApiAuthToken, hours = 168) =>
      request<PowerBiSyncResult>(
        `/api/v1/analytics/powerbi/sync?hours=${hours}`,
        { method: "POST" },
        token,
      ),
  },
  viewerFlow: {
    overview: (token: ApiAuthToken) =>
      request<ViewerFlowOverview>("/api/v1/viewer-flow/overview", {}, token),
    stream: (token: ApiAuthToken, streamId: string) =>
      request<ViewerFlowStreamSnapshot & { enabled?: boolean }>(
        `/api/v1/viewer-flow/streams/${streamId}`,
        {},
        token,
      ),
    scan: (token: ApiAuthToken, streamId: string) =>
      request<{ ok: boolean; sync: Record<string, unknown>; flow: unknown }>(
        `/api/v1/viewer-flow/scan/${streamId}`,
        { method: "POST" },
        token,
      ),
    crossPlatform: (token: ApiAuthToken, username: string) =>
      request<{ username: string; cross_platform_hits: number; coordinated_risk: boolean }>(
        `/api/v1/viewer-flow/cross-platform?username=${encodeURIComponent(username)}`,
        {},
        token,
      ),
  },
  operationsResearch: {
    optimizeReviewQueue: (token: ApiAuthToken, input: ReviewOptimizationInput) =>
      request<ReviewOptimizationResult>(
        "/api/v1/operations-research/review-queue/optimize",
        { method: "POST", body: JSON.stringify(input) },
        token,
      ),
  },
  platformHealth: {
    overview: (token: ApiAuthToken) =>
      request<PlatformHealthOverview>("/api/v1/platform-health/overview", {}, token),
    streams: (token: ApiAuthToken) =>
      request<{ enabled: boolean; streams: PlatformHealthStream[]; count: number }>(
        "/api/v1/platform-health/streams",
        {},
        token,
      ),
    integrations: (token: ApiAuthToken) =>
      request<{ enabled: boolean; integrations: IntegrationProbe[] }>(
        "/api/v1/platform-health/integrations",
        {},
        token,
      ),
    audit: (token: ApiAuthToken) =>
      request<PlatformHealthOverview>(
        "/api/v1/platform-health/audit",
        { method: "POST" },
        token,
      ),
    monitorsStatus: (token: ApiAuthToken) =>
      request<PlatformMonitorHealthStatus>(
        "/api/v1/platform-health/monitors/status",
        {},
        token,
      ),
  },
  twitchbots: {
    overview: (token: ApiAuthToken) =>
      request<TwitchBotsOverview>("/api/v1/twitchbots/overview", {}, token),
    detections: (token: ApiAuthToken, limit = 40) =>
      request<{ enabled: boolean; detections: TwitchBotsDetection[]; count: number }>(
        `/api/v1/twitchbots/detections?limit=${limit}`,
        {},
        token,
      ),
    verify: (
      token: ApiAuthToken,
      body: { username?: string; platform_user_id?: string; stream_id?: string },
    ) =>
      request<{ result: Record<string, unknown>; verdict: Record<string, unknown> }>(
        "/api/v1/twitchbots/verify",
        { method: "POST", body: JSON.stringify(body) },
        token,
      ),
    verifyBatch: (
      token: ApiAuthToken,
      users: { username?: string; platform_user_id?: string }[],
      streamId?: string,
      applySessions = false,
    ) =>
      request<{
        status: string;
        verified?: number;
        known_bots?: number;
        job_id?: string;
        count?: number;
      }>(
        "/api/v1/twitchbots/verify/batch",
        {
          method: "POST",
          body: JSON.stringify({
            users,
            stream_id: streamId,
            apply_sessions: applySessions,
          }),
        },
        token,
      ),
  },
  botRegistry: {
    stats: (token: ApiAuthToken) =>
      request<BotRegistryStats>("/api/v1/bot-registry/stats", {}, token),
    search: (
      token: ApiAuthToken,
      platform: "twitch" | "kick" | "all" = "all",
      q = "",
      limit = 50,
    ) => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (platform !== "all") params.set("platform", platform);
      if (q.trim()) params.set("q", q.trim());
      return request<BotRegistrySearchResult>(
        `/api/v1/bot-registry?${params.toString()}`,
        {},
        token,
      );
    },
    syncTwitchInsights: (token: ApiAuthToken) =>
      request<{ status: string; platform: string; source: string; synced: number }>(
        "/api/v1/bot-registry/sync/twitchinsights",
        { method: "POST" },
        token,
      ),
    registerKick: (
      token: ApiAuthToken,
      body: { username: string; bot_type: "service" | "viewbot" | "spam" | "unknown"; confidence: number; evidence: string },
    ) =>
      request<{ status: string; platform: string; username: string; source: string }>(
        "/api/v1/bot-registry/kick",
        { method: "POST", body: JSON.stringify(body) },
        token,
      ),
  },
  soc: {
    overview: (token: ApiAuthToken) =>
      request<{ stats: DashboardStats; soc: SocOverview }>(
        "/api/v1/soc/overview",
        {},
        token,
      ),
    feed: (token: ApiAuthToken, limit = 50) =>
      request<{ events: SocLiveFeedEvent[] }>(
        `/api/v1/soc/feed?limit=${limit}`,
        {},
        token,
      ),
    refresh: (token: ApiAuthToken) =>
      request<{ ok: boolean; soc: SocOverview }>(
        "/api/v1/soc/refresh",
        { method: "POST" },
        token,
      ),
    monitorsStatus: (token: ApiAuthToken) =>
      request<{
        enabled: boolean;
        running: boolean;
        active_monitors: string[];
        count: number;
        max_streams: number;
      }>("/api/v1/soc/monitors/status", {}, token),
  },
  liveIntelligence: {
    overview: (token: ApiAuthToken) =>
      request<LiveIntelOverviewResponse>("/api/v1/live-intelligence/overview", {}, token),
    streams: (token: ApiAuthToken) =>
      request<{ streams: LiveIntelStreamRow[]; count: number }>(
        "/api/v1/live-intelligence/streams",
        {},
        token,
      ),
    stream: (token: ApiAuthToken, streamId: string) =>
      request<{ stream_id: string; snapshot: LiveStreamSnapshot | null; history: unknown[] }>(
        `/api/v1/live-intelligence/streams/${streamId}`,
        {},
        token,
      ),
    history: (token: ApiAuthToken, streamId: string, limit = 200) =>
      request<{ stream_id: string; points: LiveIntelHistoryPoint[]; count: number }>(
        `/api/v1/live-intelligence/streams/${streamId}/history?limit=${limit}`,
        {},
        token,
      ),
    compare: (token: ApiAuthToken, streamIds: string[]) =>
      request<{ rows: StreamComparisonRow[]; insights: string[] }>(
        "/api/v1/live-intelligence/compare",
        {
          method: "POST",
          body: JSON.stringify({ stream_ids: streamIds }),
        },
        token,
      ),
    anomalies: (token: ApiAuthToken, limit = 40) =>
      request<{ anomalies: LiveIntelAnomaly[]; count: number }>(
        `/api/v1/live-intelligence/anomalies?limit=${limit}`,
        {},
        token,
      ),
    status: (token: ApiAuthToken) =>
      request<{ enabled: boolean; running: boolean; cached_snapshots: number }>(
        "/api/v1/live-intelligence/status",
        {},
        token,
      ),
  },
  streamingIntelligence: {
    overview: (token: ApiAuthToken) =>
      request<ThreatIntelOverviewResponse>("/api/v1/streaming-intelligence/overview", {}, token),
    stream: (token: ApiAuthToken, streamId: string) =>
      request<ThreatIntelStreamResponse>(
        `/api/v1/streaming-intelligence/streams/${streamId}`,
        {},
        token,
      ),
    engagement: (token: ApiAuthToken, streamId: string) =>
      request<{ stream_id: string; engagement: EngagementMetrics; source: string }>(
        `/api/v1/streaming-intelligence/streams/${streamId}/engagement`,
        {},
        token,
      ),
    graph: (token: ApiAuthToken, streamId: string) =>
      request<{ stream_id: string; graph: ThreatGraphSnapshot }>(
        `/api/v1/streaming-intelligence/streams/${streamId}/graph`,
        {},
        token,
      ),
    topEntities: (token: ApiAuthToken, limit = 50) =>
      request<{ entities: ThreatEntitySummary[]; count: number }>(
        `/api/v1/streaming-intelligence/entities/top?limit=${limit}`,
        {},
        token,
      ),
    crossPlatform: (token: ApiAuthToken, username: string) =>
      request<{ username: string; matches: CrossPlatformMatch[] }>(
        `/api/v1/streaming-intelligence/cross-platform?username=${encodeURIComponent(username)}`,
        {},
        token,
      ),
  },
  attacks: {
    list: (token: ApiAuthToken, status?: string, streamId?: string) => {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (streamId) params.set("stream_id", streamId);
      const q = params.toString();
      return request<Attack[]>(`/api/v1/attacks${q ? `?${q}` : ""}`, {}, token);
    },
    mitigate: (
      token: ApiAuthToken,
      attackId: string,
      data: { targets?: { type: string; value: string }[]; full_mitigation?: boolean },
    ) =>
      request<{
        action: string;
        bans_created: number;
        targets: number;
        full_mitigation?: boolean;
        acknowledge_only?: boolean;
        message?: string | null;
      }>(`/api/v1/attacks/${attackId}/mitigate`, {
        method: "POST",
        body: JSON.stringify(data),
      }, token),
  },
  alerts: {
    list: (
      token: ApiAuthToken,
      filters: { status?: string; streamId?: string } = {},
    ) => {
      const params = new URLSearchParams();
      if (filters.status) params.set("status", filters.status);
      if (filters.streamId) params.set("stream_id", filters.streamId);
      const query = params.toString();
      return request<Alert[]>(`/api/v1/alerts${query ? `?${query}` : ""}`, {}, token);
    },
    acknowledge: (token: ApiAuthToken, alertId: string) =>
      request(`/api/v1/alerts/${alertId}/acknowledge`, { method: "PATCH" }, token),
    dismiss: (token: ApiAuthToken, alertId: string) =>
      request(`/api/v1/alerts/${alertId}/dismiss`, { method: "PATCH" }, token),
  },
  bans: {
    list: (token: ApiAuthToken) => request<Ban[]>("/api/v1/bans", {}, token),
  },
  fingerprints: {
    list: (
      token: ApiAuthToken,
      params?: {
        stream_id?: string;
        q?: string;
        min_risk?: number;
        limit?: number;
      },
    ) => {
      const search = new URLSearchParams();
      if (params?.stream_id) search.set("stream_id", params.stream_id);
      if (params?.q) search.set("q", params.q);
      if (params?.min_risk != null) search.set("min_risk", String(params.min_risk));
      if (params?.limit != null) search.set("limit", String(params.limit));
      const qs = search.toString();
      return request<{ fingerprints: Fingerprint[]; count: number }>(
        `/api/v1/fingerprints${qs ? `?${qs}` : ""}`,
        {},
        token,
      );
    },
    analyzeAdvanced: (token: ApiAuthToken, body: object) =>
      request<AdvancedFingerprintResult>(
        "/api/v1/detection/fingerprint/advanced",
        { method: "POST", body: JSON.stringify(body) },
        token,
      ),
  },
  ips: {
    list: (token: ApiAuthToken) => request<SuspiciousIP[]>("/api/v1/ips", {}, token),
    analyze: (token: ApiAuthToken, ip: string, forceRefresh = false) => {
      if (forceRefresh) {
        return request<ThreatIntelReport>(
          `/api/v1/threat-intel/analyze?ip_address=${encodeURIComponent(ip)}&force_refresh=true`,
          {},
          token,
        );
      }
      return request<ThreatIntelReport>(
        `/api/v1/detection/analyze-ip?ip_address=${encodeURIComponent(ip)}`,
        { method: "POST" },
        token,
      );
    },
  },
  streams: {
    list: (token: ApiAuthToken) =>
      request<Stream[]>("/api/v1/streams", {}, token),
    watch: (
      token: ApiAuthToken,
      login: string,
      platform: "twitch" | "kick" | "youtube" | "tiktok" = "twitch",
    ) =>
      request<Stream>("/api/v1/streams/watch", {
        method: "POST",
        body: JSON.stringify({ login, platform }),
      }, token),
    unwatch: (token: ApiAuthToken, streamId: string) =>
      request<{ status: string }>(`/api/v1/streams/watch/${streamId}`, { method: "DELETE" }, token),
    sync: (token: ApiAuthToken, streamId: string) =>
      request<Stream>(`/api/v1/streams/${streamId}/sync`, { method: "POST" }, token),
    syncPlatform: (token: ApiAuthToken, streamId: string) =>
      request<{
        status: string;
        platform: string;
        is_live: boolean;
        viewer_count: number;
        chatters_synced: number;
        source: string;
        chat_subscription?: "configured" | "failed" | "partial" | null;
        chat_activity_window_minutes?: number;
        live_status_error?: string;
      }>(
        `/api/v1/streams/${streamId}/sync/platform`,
        { method: "POST" },
        token,
        resolveDirectApiBaseUrl(),
      ),
    ingestEvent: (token: ApiAuthToken, streamId: string, body: object) =>
      request<{ event_id: string; risk_score: number; attack_created: boolean }>(
        `/api/v1/streams/${streamId}/events`,
        { method: "POST", body: JSON.stringify(body) },
        token,
      ),
    viewers: (token: ApiAuthToken, streamId: string, filter: "all" | "talking" | "suspected" = "all") =>
      request<Viewer[]>(
        `/api/v1/streams/${streamId}/viewers?filter=${filter}`,
        {},
        token,
        API_URL,
      ),
    screenViewers: (token: ApiAuthToken, streamId: string) =>
      request<{
        status: string;
        screened: number;
        flagged: number;
        review_required?: number;
        twitch_insights_matched?: number;
        twitch_insights_db_size?: number;
      }>(
        `/api/v1/streams/${streamId}/viewers/screen`,
        { method: "POST" },
        token,
      ),
    loadFullViewers: (token: ApiAuthToken, streamId: string) =>
      request<{
        status: string;
        message?: string;
        viewer_count?: number;
        chatters_synced?: number;
        talking_count?: number;
        suspected_count?: number;
        silent_viewers_estimate?: number;
        chat_coverage_percent?: number;
        has_broadcaster_oauth?: boolean;
        source?: string;
        helix_chatters?: number;
      }>(
        `/api/v1/streams/${streamId}/viewers/load-full`,
        { method: "POST" },
        token,
        resolveDirectApiBaseUrl(),
      ),
    syncQuick: (token: ApiAuthToken, streamId: string) =>
      request<{
        status: string;
        viewer_count?: number;
        chatters_synced?: number;
        suspected_count?: number;
        talking_count?: number;
        sync_mode?: string;
        note?: string;
        message?: string;
      }>(
        `/api/v1/streams/${streamId}/sync/quick`,
        { method: "POST" },
        token,
        resolveDirectApiBaseUrl(),
      ),
    monitor: (token: ApiAuthToken, streamId: string) =>
      request<{
        status: string;
        chatters_synced?: number;
        suspected_count?: number;
        attack_created?: boolean;
        message?: string;
      }>(
        `/api/v1/streams/${streamId}/monitor`,
        { method: "POST" },
        token,
        resolveDirectApiBaseUrl(),
      ),
    monitorStatus: (token: ApiAuthToken, streamId: string) =>
      request<{
        is_live: boolean;
        viewer_count: number;
        active_viewers_tracked: number;
        talking_count: number;
        suspected_bots: number;
        proxy_ips_detected: number;
        viewers_not_identifiable: number;
        active_attacks: number;
        last_monitor?: string;
        last_quick_sync?: string;
        has_broadcaster_oauth: boolean;
        monitor_mode: boolean;
        note: string;
      }>(`/api/v1/streams/${streamId}/monitor/status`, {}, token),
    channelInvite: (token: ApiAuthToken, streamId: string) =>
      request<{
        invite_url: string;
        invite_token: string;
        channel_login: string;
        oauth_start_url: string;
      }>(`/api/v1/streams/${streamId}/channel-invite`, { method: "POST" }, token),
    widgetEmbed: (token: ApiAuthToken, streamId: string) =>
      request<{
        stream: Stream;
        ingest_key: string;
        script_url: string;
        api_url: string;
        embed_html: string;
        obs_browser_source_html: string;
        instructions: string[];
      }>(`/api/v1/streams/${streamId}/widget/embed`, {}, token),
    widgetRegenerateKey: (token: ApiAuthToken, streamId: string) =>
      request<{ ingest_key: string; status: string }>(
        `/api/v1/streams/${streamId}/widget/key`,
        { method: "POST" },
        token,
      ),
    blockViewer: (
      token: ApiAuthToken,
      streamId: string,
      viewerId: string,
      body: {
        reason?: string;
        action?: "timeout" | "ban";
        duration_seconds?: number | null;
        duration_hours?: number | null;
        apply_twitch_ban?: boolean;
      },
    ) =>
      request<{
        blocked: boolean;
        action: "timeout" | "ban";
        message: string;
        local_only?: boolean;
        username?: string;
        twitch_ban?: { ok: boolean; status?: number; detail?: string } | null;
        kick_ban?: { ok: boolean; status?: number; detail?: string } | null;
      }>(
        `/api/v1/streams/${streamId}/viewers/${viewerId}/block`,
        { method: "POST", body: JSON.stringify(body) },
        token,
      ),
    banSuspected: (
      token: ApiAuthToken,
      streamId: string,
      params?: { apply_twitch_ban?: boolean; duration_hours?: number },
    ) => {
      const q = new URLSearchParams();
      if (params?.apply_twitch_ban !== undefined) {
        q.set("apply_twitch_ban", String(params.apply_twitch_ban));
      }
      if (params?.duration_hours !== undefined) {
        q.set("duration_hours", String(params.duration_hours));
      }
      const qs = q.toString();
      return request<{
        status: string;
        targets: number;
        bans_created: number;
        twitch_bans_applied: number;
        attack_id: string;
      }>(
        `/api/v1/streams/${streamId}/viewers/ban-suspected${qs ? `?${qs}` : ""}`,
        { method: "POST" },
        token,
      );
    },
  },
  ai: {
    attackInsight: (token: ApiAuthToken, attackId: string) =>
      request<AIInsight>(`/api/v1/ai/attacks/${attackId}/insight`, {}, token),
    moderationMode: (token: ApiAuthToken, streamId: string) =>
      request<{ stream_id: string; mode: "monitor" | "assisted" | "automatic"; automatic_available: boolean; can_manage: boolean }>(
        `/api/v1/ai/streams/${streamId}/moderation-mode`,
        {},
        token,
      ),
    setModerationMode: (token: ApiAuthToken, streamId: string, mode: "monitor" | "assisted" | "automatic") =>
      request<{ stream_id: string; mode: "monitor" | "assisted" | "automatic" }>(
        `/api/v1/ai/streams/${streamId}/moderation-mode`,
        { method: "PUT", body: JSON.stringify({ mode }) },
        token,
      ),
    usage: (token: ApiAuthToken) =>
      request<{
        days: number;
        request_count: number;
        input_tokens: number;
        output_tokens: number;
        estimated_cost_usd: number | null;
        cost_estimation_configured: boolean;
        openai_configured: boolean;
      }>("/api/v1/ai/usage", {}, token),
  },
  mfa: {
    status: (token: ApiAuthToken) =>
      request<{ enabled: boolean; required_for_role: boolean }>("/api/v1/auth/mfa/status", {}, token),
    setup: (token: ApiAuthToken) =>
      request<{ secret: string; provisioning_uri: string; qr_code_base64: string }>(
        "/api/v1/auth/mfa/setup",
        { method: "POST" },
        token,
      ),
    enable: (token: ApiAuthToken, code: string) =>
      request("/api/v1/auth/mfa/enable", { method: "POST", body: JSON.stringify({ code }) }, token),
    disable: (token: ApiAuthToken, code: string) =>
      request("/api/v1/auth/mfa/disable", { method: "POST", body: JSON.stringify({ code }) }, token),
  },
  users: {
    list: (token: ApiAuthToken) => request<TenantUser[]>("/api/v1/users", {}, token),
    updateRole: (token: ApiAuthToken, userId: string, role: string) =>
      request<TenantUser>(`/api/v1/users/${userId}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      }, token),
    updateStatus: (token: ApiAuthToken, userId: string, isActive: boolean) =>
      request<TenantUser>(`/api/v1/users/${userId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: isActive }),
      }, token),
  },
  threatIntel: {
    analyze: (token: ApiAuthToken, ip: string, forceRefresh = false) =>
      request<ThreatIntelReport>(
        `/api/v1/threat-intel/analyze?ip_address=${encodeURIComponent(ip)}&force_refresh=${forceRefresh}`,
        {},
        token,
      ),
    analyzeBatch: (token: ApiAuthToken, ips: string[]) =>
      request<{ results: ThreatIntelReport[]; count: number }>(
        "/api/v1/threat-intel/analyze/batch",
        { method: "POST", body: JSON.stringify({ ip_addresses: ips }) },
        token,
      ),
  },
  security: {
    dashboard: (
      token: string,
      opts?: { hours?: number; streamId?: string },
    ) => {
      const params = new URLSearchParams();
      if (opts?.hours) params.set("hours", String(opts.hours));
      if (opts?.streamId) params.set("stream_id", opts.streamId);
      const q = params.toString();
      return request<SecurityDashboard>(
        `/api/v1/security/dashboard${q ? `?${q}` : ""}`,
        {},
        token,
      );
    },
  },
  webhooks: {
    deliveries: (token: ApiAuthToken, limit = 10) =>
      request<{
        total: number;
        items: {
          id: string;
          platform: string;
          delivery_id: string;
          event_type: string;
          status: string;
          attempts: number;
          received_at: string | null;
          processed_at: string | null;
          next_retry_at: string | null;
          last_error_code: string | null;
        }[];
      }>(`/api/v1/webhooks/deliveries?limit=${encodeURIComponent(String(limit))}`, {}, token),
  },
  twitch: {
    chatBotSettings: (token: ApiAuthToken, streamId: string) =>
      request<TwitchChatBotSettings>(`/api/v1/twitch/chat-bot/${streamId}`, {}, token),
    saveChatBotSettings: (token: ApiAuthToken, streamId: string, body: TwitchChatModerationConfig) =>
      request<{ saved: boolean; stream_id: string } & TwitchChatModerationConfig>(
        `/api/v1/twitch/chat-bot/${streamId}`,
        { method: "PUT", body: JSON.stringify(body) },
        token,
      ),
    authorizeChatBot: (token: ApiAuthToken, streamId: string) =>
      request<{ authorization_url: string }>(
        `/api/v1/twitch/chat-bot/${streamId}/authorize`,
        { method: "POST" },
        token,
      ),
    setupChatBot: (token: ApiAuthToken, streamId: string) =>
      request<{ moderator_status: "added" | "already_moderator"; eventsub_status: string; bot_login: string }>(
        `/api/v1/twitch/chat-bot/${streamId}/setup`,
        { method: "POST" },
        token,
      ),
    subscribeChatBot: (token: ApiAuthToken, streamId: string) =>
      request<{ status: string; existing: boolean }>(
        `/api/v1/twitch/chat-bot/${streamId}/subscribe`,
        { method: "POST" },
        token,
      ),
    disconnectChatBot: (token: ApiAuthToken, streamId: string) =>
      request<{ disconnected: boolean; moderator_removed: boolean }>(
        `/api/v1/twitch/chat-bot/${streamId}/bot`,
        { method: "DELETE" },
        token,
      ),
    status: (token: ApiAuthToken) =>
      request<{
        connected: boolean;
        configured: boolean;
        credentials_ok: boolean;
        redirect_uri: string;
        channels: {
          id: string;
          channel_name: string;
          external_id: string;
          is_live: boolean;
          has_oauth: boolean;
          connection_status?: string;
          connection_last_checked_at?: string | null;
          connection_error_code?: string | null;
          granted_scopes?: string[];
          token_expires_at?: string | null;
          can_disconnect: boolean;
          chat_events_ready: boolean;
          eventsub_subscriptions: Record<string, { status: string; message?: string }>;
        }[];
      }>("/api/v1/integrations/twitch/status", {}, token),
    setup: (token: ApiAuthToken) =>
      request<{
        redirect_uri: string;
        client_id_prefix: string;
        credentials_ok: boolean;
        client_id_equals_secret: boolean;
        register_at: string;
        hint: string;
      }>("/api/v1/integrations/twitch/setup", {}, token),
    authorize: (token: ApiAuthToken, streamId?: string, returnTo?: string) => {
      const params = new URLSearchParams();
      if (streamId) params.set("upgrade_stream_id", streamId);
      if (returnTo) params.set("return_to", returnTo);
      const query = params.toString();
      return request<{ authorization_url: string }>(
        `/api/v1/integrations/twitch/authorize${query ? `?${query}` : ""}`,
        {},
        token,
      );
    },
    subscribe: (token: ApiAuthToken, streamId: string) =>
      request<{
        subscriptions: Record<string, { status: string; message?: string }>;
      }>(`/api/v1/integrations/twitch/subscribe/${streamId}`, { method: "POST" }, token),
    disconnect: (token: ApiAuthToken, streamId: string) =>
      request<{ disconnected: boolean; provider_revoked: boolean }>(
        `/api/v1/integrations/twitch/disconnect/${streamId}`,
        { method: "DELETE" },
        token,
      ),
  },
  kick: {
    status: (token: ApiAuthToken) =>
      request<{
        connected: boolean;
        configured: boolean;
        redirect_uri: string;
        channels: {
          id: string;
          channel_name: string;
          external_id: string;
          is_live: boolean;
          has_oauth: boolean;
          connection_status?: string;
          connection_last_checked_at?: string | null;
          connection_error_code?: string | null;
          granted_scopes?: string[];
          token_expires_at?: string | null;
          can_disconnect: boolean;
        }[];
      }>("/api/v1/integrations/kick/status", {}, token),
    setup: (token: ApiAuthToken) =>
      request<{
        redirect_uri: string;
        credentials_ok: boolean;
        register_at: string;
        hint: string;
      }>("/api/v1/integrations/kick/setup", {}, token),
    authorize: (token: ApiAuthToken, streamId?: string) =>
      request<{ authorization_url: string }>(
        `/api/v1/integrations/kick/authorize${streamId ? `?upgrade_stream_id=${encodeURIComponent(streamId)}` : ""}`,
        {},
        token,
      ),
    disconnect: (token: ApiAuthToken, streamId: string) =>
      request<{ disconnected: boolean; provider_revoked: boolean }>(
        `/api/v1/integrations/kick/disconnect/${streamId}`,
        { method: "DELETE" },
        token,
      ),
    botSettings: (token: ApiAuthToken, streamId: string) =>
      request<KickBotSettings>(`/api/v1/kick/bot/${streamId}`, {}, token),
    saveBotSettings: (token: ApiAuthToken, streamId: string, body: KickBotSettings) =>
      request<KickBotSettings>(
        `/api/v1/kick/bot/${streamId}`,
        { method: "PUT", body: JSON.stringify(body) },
        token,
      ),
    sendBotMessage: (token: ApiAuthToken, streamId: string, content: string) =>
      request<{ sent: boolean; channel_name: string }>(
        `/api/v1/kick/bot/${streamId}/message`,
        { method: "POST", body: JSON.stringify({ content }) },
        token,
      ),
  },
  youtube: {
    status: (token: ApiAuthToken) =>
      request<{
        connected: boolean;
        configured: boolean;
        redirect_uri: string;
        api_key_set: boolean;
        channels: {
          id: string;
          channel_name: string;
          external_id: string;
          is_live: boolean;
          has_oauth: boolean;
          connection_status?: string;
          connection_last_checked_at?: string | null;
          connection_error_code?: string | null;
          granted_scopes?: string[];
          token_expires_at?: string | null;
          can_disconnect: boolean;
        }[];
      }>("/api/v1/integrations/youtube/status", {}, token),
    setup: (token: ApiAuthToken) =>
      request<{
        redirect_uri: string;
        credentials_ok: boolean;
        register_at: string;
        hint: string;
      }>("/api/v1/integrations/youtube/setup", {}, token),
    authorize: (token: ApiAuthToken) =>
      request<{ authorization_url: string }>("/api/v1/integrations/youtube/authorize", {}, token),
    disconnect: (token: ApiAuthToken, streamId: string) =>
      request<{ disconnected: boolean; provider_revoked: boolean }>(
        `/api/v1/integrations/youtube/disconnect/${streamId}`,
        { method: "DELETE" },
        token,
      ),
  },
  tiktok: {
    setup: (token: ApiAuthToken) =>
      request<{
        configured: boolean;
        redirect_uri: string;
        register_at: string;
        scope: string;
        live_monitoring_available: boolean;
        live_moderation_available: boolean;
        hint: string;
      }>("/api/v1/integrations/tiktok/setup", {}, token),
    status: (token: ApiAuthToken) =>
      request<{
        configured: boolean;
        connected: boolean;
        channels: { id: string; channel_name: string; external_id: string; has_oauth: boolean; live_monitoring_available: boolean; live_moderation_available: boolean }[];
        live_capabilities: string;
      }>("/api/v1/integrations/tiktok/status", {}, token),
    authorize: (token: ApiAuthToken) =>
      request<{ authorization_url: string }>("/api/v1/integrations/tiktok/authorize", {}, token),
  },
  aiIntel: {
    health: (token: ApiAuthToken) =>
      request<{
        status: string;
        models_loaded: string[];
        model_version: string;
        mode: string;
      }>("/api/v1/ai-intel/health", {}, token),
    predictions: (token: ApiAuthToken) =>
      request<{
        predictions: AIPredictionEntry[];
        count: number;
      }>("/api/v1/ai-intel/predictions", {}, token),
    streamPrediction: (token: ApiAuthToken, streamId: string) =>
      request<{ stream_id: string; prediction: AIAssessment | null }>(
        `/api/v1/ai-intel/streams/${streamId}/prediction`,
        {},
        token,
      ),
    feedback: (
      token: ApiAuthToken,
      body: {
        stream_id: string;
        was_true_positive: boolean;
        classification?: string;
        notes?: string;
        features?: Record<string, number>;
      },
    ) =>
      request<{ status: string; total_samples: number }>(
        "/api/v1/ai-intel/feedback",
        { method: "POST", body: JSON.stringify(body) },
        token,
      ),
    train: (token: ApiAuthToken) =>
      request<Record<string, unknown>>(
        "/api/v1/ai-intel/train",
        { method: "POST" },
        token,
      ),
  },
  wekaJ48: {
    health: (token: ApiAuthToken) =>
      request<{
        enabled: boolean;
        model_loaded: boolean;
        backend: string | null;
        weka_runtime: boolean;
        weka_python_available?: boolean;
        weka_python_installed?: boolean;
        weka_python_enabled?: boolean;
        java_available?: boolean;
        jvm_started?: boolean;
        weka_runtime_ready?: boolean;
        last_error?: string | null;
        trained_at?: string | null;
        training_samples?: number | null;
        meta?: Record<string, unknown>;
        model_path?: string;
      }>("/api/v1/ml/weka-j48/health", {}, token),
    startJvm: (token: ApiAuthToken) =>
      request<{
        ok: boolean;
        jvm_started?: boolean;
        error?: string;
        already_running?: boolean;
      }>(
        "/api/v1/ml/weka-j48/jvm/start",
        { method: "POST" },
        token,
        resolveDirectApiBaseUrl(),
      ),
    predictStream: (token: ApiAuthToken, streamId: string, limit = 500) =>
      request<{
        stream_id: string;
        count: number;
        predicted_bots: number;
        predictions: WekaJ48Prediction[];
      }>(
        `/api/v1/ml/weka-j48/predict/stream/${streamId}?limit=${limit}`,
        {},
        token,
      ),
    preview: (
      token: ApiAuthToken,
      source: "registered_bots" | "channel_flow" | "mixed" = "mixed",
      includeTwitchInsights = true,
    ) =>
      request<{
        source: string;
        rows: number;
        bots: number;
        humans: number;
        ready: boolean;
        min_required: number;
        preview_limit: number;
        twitch_insights_db_size?: number;
      }>(
        `/api/v1/ml/weka-j48/dataset/preview?source=${source}&include_twitch_insights=${includeTwitchInsights}`,
        {},
        token,
        API_URL,
      ),
    train: (
      token: ApiAuthToken,
      opts?: {
        limit?: number;
        source?: "registered_bots" | "channel_flow" | "mixed";
        includeTwitchInsights?: boolean;
      },
    ) => {
      const limit = opts?.limit ?? 5000;
      const source = opts?.source ?? "mixed";
      const ti = opts?.includeTwitchInsights ?? true;
      return request<{
        ok: boolean;
        samples?: number;
        bots?: number;
        humans?: number;
        training?: Record<string, unknown>;
        dataset?: Record<string, unknown>;
        error?: string;
        hint?: string;
      }>(
        `/api/v1/ml/weka-j48/train?limit=${limit}&source=${source}&include_twitch_insights=${ti}`,
        { method: "POST" },
        token,
        resolveDirectApiBaseUrl(),
      );
    },
  },
};

export interface Attack {
  id: string;
  attack_type: string;
  severity: string;
  status: string;
  risk_score: number;
  confidence: number;
  correlation_id: string;
  source_ips: string[];
  fingerprints: string[];
  mitigation_action: string;
  evidence: Record<string, unknown>;
  created_at: string;
}

export interface Alert {
  id: string;
  title: string;
  message: string;
  severity: string;
  status: string;
  created_at: string;
}

export interface Ban {
  id: string;
  target_type: string;
  target_value: string;
  ban_type: string;
  reason: string;
  is_active: boolean;
  is_automated: boolean;
  created_at: string;
}

export interface FingerprintChannelRef {
  stream_id: string;
  channel_name: string;
  platform: string;
}

export interface Fingerprint {
  hash: string;
  risk_score: number;
  is_headless: boolean;
  is_blocked: boolean;
  occurrence_count: number;
  automation_flags: string[];
  event_count?: number;
  channels?: FingerprintChannelRef[];
  channel_count?: number;
}

export interface ThreatIntelReport {
  ip_address: string;
  reputation_score: number;
  risk_score: number;
  confidence: number;
  is_vpn: boolean;
  is_proxy: boolean;
  is_tor: boolean;
  is_datacenter: boolean;
  is_residential_proxy: boolean;
  is_botnet: boolean;
  is_malicious: boolean;
  asn: {
    number: number | null;
    organization: string | null;
    is_datacenter: boolean;
    is_hosting: boolean;
    risk_keywords: string[];
  };
  geo: {
    country_code: string | null;
    country_name: string | null;
    city: string | null;
    region: string | null;
    latitude: number | null;
    longitude: number | null;
    timezone: string | null;
  };
  abuse_reports: number;
  threat_categories: string[];
  flags: string[];
  sources: string[];
  recommended_action: string;
  cached: boolean;
  analyzed_at: string | null;
}

export interface AdvancedFingerprintResult {
  device_hash: string;
  fingerprint_hash: string;
  session_key: string;
  trust_score: number;
  risk_score: number;
  confidence_score: number;
  is_automation: boolean;
  is_headless: boolean;
  is_blocked: boolean;
  automation_flags: string[];
  signals: Record<string, unknown>;
  correlated_sessions: string[];
  correlation_strength: number;
  correlation: Record<string, unknown>;
  recommended_action: string;
}

export interface SuspiciousIP {
  ip_address: string;
  reputation_score: number;
  risk_score: number;
  is_proxy: boolean;
  is_vpn: boolean;
  is_tor: boolean;
  is_datacenter: boolean;
  is_residential_proxy: boolean;
  is_botnet: boolean;
  is_blocked: boolean;
  country_code: string | null;
  asn: number | null;
  asn_organization: string | null;
  abuse_reports: number;
  flags: string[];
  sources: string[];
  recommended_action: string;
  analyzed_at: string | null;
}

export interface DashboardStats {
  active_attacks: number;
  total_alerts: number;
  blocked_ips: number;
  suspected_bots: number;
  live_viewers: number;
  risk_score_avg: number;
  attacks_last_24h: number;
  mitigations_applied: number;
}

export interface DashboardCharts {
  timeline: { time: string; attacks: number; mitigated: number }[];
  heatmap: { hour: string; risk: number; events: number }[];
  updated_at: string;
}

export interface PowerBiGlobalMetrics {
  viewers_monitoreados: number;
  viewers_sospechosos: number;
  ataques_detectados: number;
  streams_activos: number;
  bots_detectados: number;
  follows_sospechosos: number;
  engagement_score: number;
  threat_score: number;
  riesgo_global: number;
}

export interface PowerBiRealtimeMetrics {
  viewers_por_minuto: number;
  follows_por_minuto: number;
  mensajes_por_minuto: number;
  spikes_sospechosos: number;
  raids_activas: number;
  anomalias: number;
}

export interface PowerBiThreatScoreRow {
  stream_id: string;
  platform_key: string;
  channel_name: string;
  viewer_count: number;
  suspicious_viewers: number;
  suspicious_ratio: number;
  active_attacks: number;
  attack_frequency: number;
  avg_attack_risk: number;
  max_attack_risk: number;
  proxy_event_ratio: number;
  engagement_score: number;
  ai_risk_score: number;
  threat_score: number;
  threat_level: string;
  updated_at: string;
}

export interface PowerBiStreamerRow {
  streamer_id: string;
  tenant_id: string;
  email: string;
  username: string;
  role: string;
  streams_total: number;
  streams_live: number;
  viewer_count: number;
  suspicious_viewers: number;
  active_attacks: number;
  updated_at: string;
}

export interface PowerBiOverview {
  updated_at: string;
  window_hours: number;
  metrics_globales: PowerBiGlobalMetrics;
  metricas_tiempo_real: PowerBiRealtimeMetrics;
  kpis: {
    porcentaje_engagement_real: number;
    porcentaje_bots: number;
    streams_mas_sospechosos: PowerBiThreatScoreRow[];
    plataformas_mas_atacadas: { platform: string; attacks: number }[];
    top_ataques: { attack_type: string; count: number }[];
    top_streamers_monitoreados: PowerBiStreamerRow[];
  };
}

export interface PowerBiLiveMetrics {
  updated_at: string;
  window_hours: number;
  global: {
    streams_live: number;
    viewers_current: number;
    active_attacks: number;
    suspicious_viewers: number;
  };
  velocities: {
    viewers_per_minute: number;
    follows_per_minute: number;
    messages_per_minute: number;
  };
  anomalies: {
    count: number;
    high_risk: number;
    items: Record<string, unknown>[];
  };
  top_streams: PowerBiThreatScoreRow[];
}

export interface PowerBiStreamRow {
  stream_id: string;
  tenant_id: string;
  streamer_id: string;
  platform_key: string;
  platform_name: string;
  channel_name: string;
  external_id: string;
  is_live: boolean;
  viewer_count: number;
  monitor_mode: boolean;
  auto_mitigate: boolean;
  force_monitor: boolean;
  created_at: string;
  updated_at: string;
  engagement_percent: number;
  engagement_score: number;
  threat_score: number;
  suspicious_ratio: number;
}

export interface PowerBiPlatformSummary {
  platform_key: string;
  platform_name: string;
  streams_total: number;
  streams_live: number;
  viewer_count: number;
  suspicious_viewers: number;
  active_attacks: number;
  engagement_score: number;
  threat_score: number;
  updated_at: string;
}

export interface PowerBiStreamAnalytics {
  updated_at: string;
  count: number;
  streams: PowerBiStreamRow[];
  platform_summary: PowerBiPlatformSummary[];
  streamers: PowerBiStreamerRow[];
}

export interface PowerBiSuspiciousViewerRow {
  viewer_session_id: string;
  stream_id: string;
  platform_key: string;
  channel_name: string;
  platform_username: string;
  risk_score: number;
  bot_probability: number;
  confidence: number;
  reason: string;
  source: string;
  chat_messages: number;
  joined_at: string;
}

export interface PowerBiSuspiciousActivity {
  updated_at: string;
  count: number;
  by_platform: { platform: string; count: number }[];
  by_source: { source: string; count: number }[];
  top_viewers: PowerBiSuspiciousViewerRow[];
  top_streams: PowerBiThreatScoreRow[];
}

export interface PowerBiAiPredictionRow {
  stream_id: string;
  platform_key: string;
  channel_name: string;
  risk_score: number;
  attack_probability: number;
  bot_probability: number;
  anomaly_score: number;
  viewbot_probability: number;
  automation_probability: number;
  coordination_score: number;
  classification: string;
  threat_level: string;
  recommended_action: string;
  model_version: string;
  updated_at: string;
}

export interface PowerBiBotProfileRow {
  bot_profile_key: string;
  canonical_username: string;
  platform_key: string;
  stream_id: string;
  channel_name: string;
  threat_score: number;
  bot_probability: number;
  trust_score: number;
  source: string;
  flags: string;
  updated_at: string;
}

export interface PowerBiAiAnalytics {
  updated_at: string;
  summary: {
    predictions_total: number;
    bot_probability_avg: number;
    anomaly_score_avg: number;
    threat_score_avg: number;
    viewers_coordinados: number;
    comportamiento_sintetico: number;
  };
  predictions: PowerBiAiPredictionRow[];
  bot_profiles: PowerBiBotProfileRow[];
}

export interface PowerBiEngagementMetricsRow {
  stream_id: string;
  platform_key: string;
  channel_name: string;
  viewers_total: number;
  viewers_suspected: number;
  viewers_real_estimate: number;
  engagement_percent: number;
  active_chatters: number;
  unique_chatters: number;
  messages_per_minute: number;
  viewer_to_chat_ratio: number;
  engagement_health_score: number;
  growth_anomaly: boolean;
  lexical_diversity: number;
  synthetic_engagement_score: number;
  updated_at: string;
}

export interface PowerBiEngagementAnalytics {
  updated_at: string;
  summary: {
    engagement_rate_avg: number;
    engagement_score_avg: number;
    follows_total: number;
    chat_messages_total: number;
  };
  engagement_metrics: PowerBiEngagementMetricsRow[];
  follows: Record<string, unknown>[];
  chat_activity: {
    activity_key: string;
    stream_id: string;
    platform_key: string;
    channel_name: string;
    bucket_start: string;
    messages: number;
    unique_users: number;
    suspicious_messages: number;
    message_risk_avg: number;
  }[];
}

export interface PowerBiAttackRow {
  attack_id: string;
  stream_id: string;
  platform_key: string;
  channel_name: string;
  attack_type: string;
  severity: string;
  status: string;
  risk_score: number;
  confidence: number;
  affected_users: number;
  source_ip_count: number;
  fingerprint_count: number;
  mitigation_action: string;
  created_at: string;
  mitigated_at: string | null;
  resolved_at: string | null;
}

export interface PowerBiAttackAnalytics {
  updated_at: string;
  summary: {
    total: number;
    active: number;
    critical: number;
    avg_risk: number;
  };
  by_type: { attack_type: string; count: number }[];
  by_platform: { platform: string; count: number }[];
  by_severity: { severity: string; count: number; rank: number }[];
  timeline: { bucket: string; attacks: number; avg_risk: number }[];
  attacks: PowerBiAttackRow[];
}

export interface PowerBiReportPage {
  page: string;
  purpose: string;
  visuals: { type: string; title: string; measure?: string; table?: string }[];
  slicers: string[];
}

export interface PowerBiMetadata {
  generated_at: string;
  window_hours: number;
  data_source: {
    type: string;
    relational_connection: string;
    viewer_flow_tables: string[];
    tenant_scoped: boolean;
    dashboard_refresh_seconds: number;
    optional_nosql_connection: string;
  };
  dataset_name: string;
  tables: { name: string; rows: number; columns: { name: string; dataType: string }[] }[];
  relationships: { fromTable: string; fromColumn: string; toTable: string; toColumn: string }[];
  measures: Record<string, string>;
  report_pages: PowerBiReportPage[];
  powerbi_service: {
    enabled: boolean;
    configured: boolean;
    group_id?: string;
    dataset_name: string;
  };
}

export interface PowerBiExecutiveReport {
  generated_at: string;
  window_hours: number;
  executive_summary: {
    posture: string;
    recommendation: string;
    global_risk: number;
    global_threat_score: number;
    real_engagement_percentage: number;
    bot_percentage: number;
    active_attacks: number;
    monitored_viewers: number;
    suspicious_viewers: number;
  };
  realtime_operations: Record<string, number>;
  ai_intelligence: PowerBiAiAnalytics["summary"];
  highest_risk_streams: PowerBiStreamRow[];
  top_attack_types: { attack_type: string; count: number }[];
  powerbi: {
    dataset_name: string;
    tables: { name: string; rows: number }[];
    measures: string[];
    report_pages: PowerBiReportPage[];
    service: PowerBiMetadata["powerbi_service"];
  };
}

export interface PowerBiSyncResult {
  generated_at: string;
  window_hours: number;
  enabled: boolean;
  configured: boolean;
  message?: string;
  dataset_id?: string;
  dataset_name?: string;
  tables_pushed?: { table: string; rows: number }[];
}

export interface PowerBiDashboardData {
  overview: PowerBiOverview;
  live: PowerBiLiveMetrics;
  streams: PowerBiStreamAnalytics;
  attacks: PowerBiAttackAnalytics;
  ai: PowerBiAiAnalytics;
  engagement: PowerBiEngagementAnalytics;
  viewer_flow: {
    source: string;
    updated_at: string;
    entries: number;
    exits: number;
    active_viewers: number;
    by_channel: Array<{
      stream_id: string;
      channel_name: string;
      platform_key: string;
      entries: number;
      exits: number;
      suspicious: number;
    }>;
    timeline: Array<{ bucket_start: string; entries: number; exits: number }>;
  };
  suspicious: PowerBiSuspiciousActivity;
  metadata: PowerBiMetadata;
  executive: PowerBiExecutiveReport;
}

export interface SocPlatformMetrics {
  live_streams: number;
  viewers: number;
  suspected: number;
  events_1h: number;
  active_attacks: number;
}

export interface SocOverview {
  platforms: Record<string, SocPlatformMetrics>;
  threat_score: number;
  threat_level: "low" | "medium" | "high" | "critical";
  global: {
    live_viewers: number;
    suspected_bots: number;
    active_attacks: number;
  };
  updated_at: string;
}

export interface ReviewOptimizationInput {
  capacity_minutes: number;
  minutes_per_review: number;
  false_positive_budget: number;
  false_positive_cost: number;
  stream_id?: string;
  max_candidates: number;
}

export interface ReviewOptimizationResult {
  solver: string;
  candidate_count: number;
  eligible_count: number;
  selected_count: number;
  max_review_count: number;
  capacity_minutes: number;
  minutes_per_review: number;
  used_minutes: number;
  unused_minutes: number;
  false_positive_budget: number;
  estimated_exposure_points: number;
  objective_value: number;
  recommendation: string;
  data_source: string;
  truncated: boolean;
  assumptions: string[];
  selected: Array<{
    session_id: string;
    stream_name: string;
    username: string;
    risk_score: number;
    priority_proxy: number;
  }>;
}

export interface ViewerFlowMetrics {
  stream_id: string;
  platform: "twitch" | "kick" | "youtube" | "tiktok";
  channel_name?: string;
  is_live?: boolean;
  viewers_current?: number;
  viewers_per_minute?: number;
  viewers_new_estimated?: number;
  viewers_lost_estimated?: number;
  messages_per_minute?: number;
  follows_per_minute?: number;
  engagement_ratio?: number;
  growth_velocity?: number;
  suspicious_growth_score?: number;
  bot_probability?: number;
  trust_score?: number;
  threat_score?: number;
  raid_likelihood?: number;
  suspicious_score?: number;
  active_chatters?: number;
  silent_viewers_estimated?: number;
  ai_flags?: string[];
  updated_at?: string;
}

export interface ViewerFlowTimelinePoint {
  ts: string;
  kind: string;
  label: string;
  value?: number;
  username?: string | null;
  severity?: string;
  metadata?: Record<string, unknown>;
}

export interface SuspiciousViewerFlowRow {
  username: string;
  platform_user_id?: string | null;
  platform: string;
  stream_id: string;
  bot_probability?: number;
  suspicious_score: number;
  trust_score?: number;
  reasons: string[];
  message_count?: number;
  is_silent?: boolean;
  cross_platform_hits?: number;
}

export interface ViewerFlowStreamSnapshot {
  metrics: ViewerFlowMetrics;
  timeline: ViewerFlowTimelinePoint[];
  suspicious_viewers: SuspiciousViewerFlowRow[];
  viewer_history: { t?: string; count?: number }[];
}

export interface ViewerFlowOverview {
  enabled: boolean;
  message?: string;
  tenant_id?: string;
  streams?: ViewerFlowMetrics[];
  global_threat_score?: number;
  active_streams?: number;
  active_non_twitch?: number;
  total_suspicious?: number;
  attack_feed?: ViewerFlowTimelinePoint[];
}

export interface PlatformHealthSystem {
  redis_ok?: boolean;
  redis_latency_ms?: number | null;
  redis_message?: string;
  realtime_pubsub_ok?: boolean;
  worker_alive?: boolean;
  worker_last_seen?: string | null;
  orchestrator_running?: boolean;
  active_monitors?: number;
  api_process?: string;
}

export interface IntegrationProbe {
  platform: "kick" | "youtube" | "tiktok";
  ok: boolean;
  available?: boolean;
  latency_ms?: number | null;
  circuit_state?: string;
  message?: string;
  checked_at?: string;
}

export interface PlatformHealthStream {
  stream_id: string;
  platform: "kick" | "youtube" | "tiktok";
  channel_name?: string;
  slug?: string;
  status: string;
  is_live?: boolean;
  viewer_count?: number;
  messages_per_min?: number;
  viewers_per_min?: number;
  events_total?: number;
  last_poll_at?: string | null;
  last_event_at?: string | null;
  socket_connected?: boolean;
  socket_transport?: string;
  reconnect_count?: number;
  error_count?: number;
  recent_error_count?: number | null;
  last_error?: string | null;
  ai_anomaly_score?: number;
  ai_flags?: string[];
  uptime_seconds?: number;
}

export interface PlatformHealthOverview {
  enabled: boolean;
  message?: string;
  system?: PlatformHealthSystem;
  integrations?: IntegrationProbe[];
  streams?: PlatformHealthStream[];
  issues?: { message?: string; flag?: string; at?: string; severity?: string }[];
  summary?: Record<string, number>;
  updated_at?: string;
}

export interface PlatformMonitorHealthStatus {
  enabled: boolean;
  health_enabled?: boolean;
  running: boolean;
  active_monitors: string[];
  count: number;
  max_streams: number;
  worker_alive?: boolean;
  worker_last_seen?: string | null;
  redis_ok?: boolean;
  redis_latency_ms?: number | null;
}

export interface KickBotCommand {
  command: string;
  response: string;
  enabled: boolean;
}

export interface KickBotSettings {
  stream_id?: string;
  channel_name?: string;
  is_live?: boolean;
  enabled: boolean;
  commands: KickBotCommand[];
}

export interface BotRegistryStats {
  total: number;
  twitch: number;
  kick: number;
  sources: { twitchinsights: number; kick_manual_reviewed: number };
}

export interface BotRegistryEntry {
  platform: "twitch" | "kick";
  username: string;
  source: string;
  bot_type: string;
  confidence: number;
  channel_count: number;
  last_seen_at?: string | null;
  evidence?: string | null;
}

export interface BotRegistrySearchResult {
  total: number;
  limit: number;
  offset: number;
  items: BotRegistryEntry[];
}

export interface TwitchBotsOverview {
  enabled: boolean;
  mongodb?: boolean;
  mongodb_configured?: boolean;
  message?: string;
  known_bots_detected?: number;
  total_verifications?: number;
  global_profiles_cached?: number;
  top_bot_types?: { bot_type: string; count: number }[];
  updated_at?: string;
}

export interface TwitchBotsDetection {
  username: string;
  twitch_id?: string;
  bot_type?: string;
  threat_level: "low" | "medium" | "high" | "critical";
  suspicious_score: number;
  stream_id?: string;
  detected_at?: string;
}

export interface LiveStreamSnapshot {
  stream_id: string;
  tenant_id: string;
  platform: string;
  channel_name: string;
  is_live: boolean;
  title?: string;
  viewers: number;
  messages_per_minute: number;
  viewers_per_minute: number;
  follows_per_minute: number;
  engagement_score: number;
  growth_velocity: number;
  organic_engagement_score: number;
  suspicious_activity_score: number;
  synthetic_audience_probability: number;
  live_trust_score: number;
  bot_probability: number;
  viewbot_probability: number;
  suspicious_growth: boolean;
  flags: string[];
}

export interface StreamRankingEntry {
  stream_id: string;
  channel_name: string;
  platform: string;
  rank: number;
  score: number;
  metric: string;
  is_live: boolean;
}

export interface LiveIntelOverview {
  tenant_id: string;
  live_count: number;
  monitored_count: number;
  suspicious_live: number;
  avg_engagement: number;
  rankings_suspicious: StreamRankingEntry[];
  rankings_organic: StreamRankingEntry[];
  rankings_anomaly_growth: StreamRankingEntry[];
  snapshots: LiveStreamSnapshot[];
  heatmap: { stream_id: string; channel: string; platform: string; intensity: number; viewers: number }[];
}

export interface LiveIntelOverviewResponse {
  enabled: boolean;
  overview?: LiveIntelOverview;
}

export interface LiveIntelStreamRow {
  stream_id: string;
  channel_name: string;
  platform: string;
  is_live: boolean;
  viewer_count: number;
  snapshot: LiveStreamSnapshot | null;
}

export interface LiveIntelHistoryPoint {
  ts: string;
  viewers: number;
  engagement_score: number;
  bot_probability: number;
}

export interface StreamComparisonRow {
  stream_id: string;
  channel_name: string;
  platform: string;
  viewers: number;
  messages_per_minute: number;
  engagement_score: number;
  growth_velocity: number;
  bot_probability: number;
}

export interface LiveIntelAnomaly {
  stream_id: string;
  type: string;
  viewbot_probability?: number;
  channel_name?: string;
  created_at?: string;
}

export interface EngagementMetrics {
  stream_id: string;
  viewers_total: number;
  identified_viewers: number;
  viewer_count_source: "platform" | "event_sample" | "unavailable";
  viewers_suspected: number;
  viewers_real_estimate: number;
  engagement_percent: number;
  active_chatters: number;
  unique_chatters: number;
  messages_per_minute: number;
  viewer_to_chat_ratio: number;
  measurement_window_seconds: number;
  data_coverage_percent: number;
  data_quality_score: number;
  signals: string[];
  engagement_health_score: number;
  growth_anomaly: boolean;
  lexical_diversity: number;
  synthetic_engagement_score: number;
  updated_at?: string;
}

export interface ThreatGraphNode {
  id: string;
  label: string;
  threat_score: number;
  bot_probability: number;
  platform?: string;
  cluster_id?: number;
}

export interface ThreatGraphEdge {
  source: string;
  target: string;
  weight: number;
  relation: string;
}

export interface ThreatGraphSnapshot {
  stream_id: string;
  nodes: ThreatGraphNode[];
  edges: ThreatGraphEdge[];
  bot_clusters: string[][];
  coordination_score: number;
}

export interface ThreatIntelAssessment {
  entity_key?: string;
  bot_probability: number;
  attack_severity: number;
  coordination_score: number;
  spam_probability: number;
  raid_likelihood: number;
  flags: string[];
  ai_insights: string[];
  engagement?: EngagementMetrics;
  graph?: ThreatGraphSnapshot;
  cross_platform_matches?: CrossPlatformMatch[];
}

export interface ThreatEntitySummary {
  entity_key: string;
  username?: string;
  platform?: string;
  threat_score: number;
  trust_score?: number;
  bot_probability: number;
  engagement_score?: number;
  flags: string[];
}

export interface ThreatIntelOverviewResponse {
  enabled: boolean;
  message?: string;
  global?: { entities: number; high_threat: number; cross_platform: number };
  top_threats?: ThreatEntitySummary[];
}

export interface ThreatIntelStreamResponse {
  stream_id: string;
  cached?: { updated_at: number; assessment: Record<string, unknown> };
  engagement?: EngagementMetrics;
  graph_edge_count: number;
}

export interface CrossPlatformMatch {
  canonical_username: string;
  platforms: string[];
  entity_keys: string[];
  multi_platform: boolean;
}

export interface SocLiveFeedEvent {
  id: string;
  platform: string;
  channel_name: string;
  event_type: string;
  platform_username?: string;
  risk_score: number;
  created_at: string;
  is_proxy?: boolean;
}

export interface AIInsight {
  summary: string;
  severity_assessment: string;
  recommended_action: string;
  recommendation: string;
  confidence: number;
  source: string;
}

export interface AIAssessment {
  risk_score: number;
  attack_probability: number;
  threat_level: string;
  classification: string;
  early_warning: boolean;
  confidence: number;
  false_positive_likelihood: number;
  anomaly_score: number;
  bot_probability: number;
  raid_probability: number;
  viewbot_probability: number;
  automation_probability: number;
  coordination_score: number;
  flags: string[];
  recommended_action: string;
  recommendations: string[];
  auto_mitigate: boolean;
  model_version: string;
  inference_ms: number;
}

export interface AIPredictionEntry {
  stream_id: string;
  channel_name: string;
  platform: string;
  prediction: AIAssessment;
}

export interface Stream {
  id: string;
  platform: string;
  external_id?: string;
  channel_name: string;
  is_live: boolean;
  viewer_count: number;
  monitor_mode?: boolean;
  is_owned?: boolean;
  login?: string;
  has_broadcaster_oauth?: boolean;
  can_manage?: boolean;
}

export interface TwitchChatModerationConfig {
  enabled: boolean;
  observe_only: boolean;
  links_enabled: boolean;
  allowed_domains: string[];
  link_action: "delete" | "timeout" | "ban";
  repeated_messages_enabled: boolean;
  repeat_limit: number;
  repeat_window_seconds: number;
  repeat_action: "timeout" | "ban";
  blocked_words: string[];
  word_action: "delete" | "timeout" | "ban";
  timeout_seconds: number;
}

export interface TwitchChatBotSettings extends TwitchChatModerationConfig {
  stream_id: string;
  channel_name: string;
  oauth_connected: boolean;
  bot_connected: boolean;
  bot_login?: string | null;
  bot_user_id?: string | null;
  bot_moderator_status: string;
  eventsub_status: string;
}

export interface TenantUser {
  id: string;
  email: string;
  username: string;
  role: string;
  is_active: boolean;
  mfa_enabled: boolean;
  last_login: string | null;
}

export interface SecurityDashboard {
  hours: number;
  stream_id: string | null;
  summary: {
    blocks_429: number;
    blocks_403: number;
    blocks_widget: number;
    blocks_replay: number;
    proxy_detections: number;
    vpn_detections: number;
    tor_detections: number;
    datacenter_detections: number;
    high_risk_events: number;
    automation_signals: number;
    security_attacks: number;
    total_events: number;
  };
  gateway: {
    timeline: { time: string; blocks: number }[];
    top_reasons: { reason: string; count: number }[];
    blocks_429: number;
    blocks_403: number;
    blocks_widget: number;
    blocks_replay: number;
    blocks_payload: number;
  };
  timeline: { time: string; events: number; high_risk: number; proxy: number }[];
  top_flags: { flag: string; count: number }[];
  per_stream: {
    stream_id: string;
    channel_name: string;
    events: number;
    proxy: number;
    vpn: number;
    high_risk: number;
  }[];
  recent_signals: {
    stream_id: string;
    ip_address: string;
    risk_score: number;
    is_proxy: boolean;
    is_vpn: boolean;
    flags: string[];
    created_at: string | null;
  }[];
}

export interface Viewer {
  id: string;
  platform_user_id?: string;
  platform_username: string;
  ip_address: string;
  fingerprint_hash?: string;
  risk_score: number;
  is_suspected_bot: boolean;
  is_active: boolean;
  chat_messages?: number;
  behavior_metrics?: Record<string, unknown>;
  j48_is_bot?: boolean | null;
  j48_probability?: number | null;
  j48_backend?: string | null;
}

export interface WekaJ48Prediction {
  enabled: boolean;
  session_id?: string | null;
  platform_username?: string | null;
  is_bot: boolean | null;
  probability: number | null;
  class_label?: string | null;
  backend?: string | null;
  error?: string | null;
}
