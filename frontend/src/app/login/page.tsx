"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Shield, Eye, EyeOff, Zap } from "lucide-react";
import { api, bootstrapAuthSession, isApiTemporarilyUnavailable, resetAuthSessionState } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";

const TWITCH_CALLBACK =
  "https://anti-bots.onrender.com/api/v1/integrations/twitch/callback";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setTokens, setUser } = useAuthStore();
  const [isRegister, setIsRegister] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [dismissedOAuthQuery, setDismissedOAuthQuery] = useState("");
  const [mfaStep, setMfaStep] = useState(false);
  const [mfaToken, setMfaToken] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [form, setForm] = useState({
    email: "",
    password: "",
    username: "",
    tenant_name: "",
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const token = await bootstrapAuthSession();
        if (cancelled) return;
        if (!token) {
          if (isApiTemporarilyUnavailable()) {
            setError("The server is temporarily busy. Please wait a few seconds before signing in.");
          }
          return;
        }
        setTokens(token);
        if (isApiTemporarilyUnavailable()) {
          setError("The server is temporarily busy. Your session will be preserved; please try again shortly.");
          return;
        }
        const user = await api.auth.me(token);
        if (cancelled) return;
        setUser(user);
        router.replace("/dashboard");
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Your session could not be validated with the server.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router, setTokens, setUser]);

  const oauthError = searchParams.get("session") === "expired"
    ? "Tu sesi\u00f3n expir\u00f3. Vuelve a iniciar sesi\u00f3n."
    : searchParams.get("error") === "redirect_mismatch"
      ? `Twitch: a\u00f1ade esta Redirect URI en dev.twitch.tv \u2192 OAuth Redirect URLs: ${TWITCH_CALLBACK}`
      : searchParams.get("error")
        ? searchParams.get("error_description") || `OAuth: ${searchParams.get("error")}`
        : "";
  const displayedError = error || (dismissedOAuthQuery === searchParams.toString() ? "" : oauthError);

  const finishLogin = async (accessToken: string) => {
    resetAuthSessionState();
    setTokens(accessToken);
    const user = await api.auth.me(accessToken);
    setUser(user);
    router.push("/dashboard");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setDismissedOAuthQuery(searchParams.toString());

    try {
      if (mfaStep) {
        const data = await api.auth.verifyMfa(mfaToken, mfaCode);
        await finishLogin(data.access_token);
        return;
      }

      if (isRegister) {
        const tokens = await api.auth.register({
          email: form.email,
          password: form.password,
          username: form.username,
          tenant_name: form.tenant_name,
        });
        await finishLogin(tokens.access_token);
      } else {
        const tokens = await api.auth.login(form.email, form.password);
        if (tokens.mfa_required && tokens.mfa_token) {
          setMfaToken(tokens.mfa_token);
          setMfaStep(true);
          setLoading(false);
          return;
        }
        await finishLogin(tokens.access_token);
      }
    } catch (err: unknown) {
      if (err instanceof TypeError) {
        setError(
          "Unable to connect to the API. Check that the backend is deployed and its environment variables and database are configured.",
        );
      } else {
        setError(err instanceof Error ? err.message : "Authentication error");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-[100svh] items-center justify-center overflow-hidden grid-pattern px-3 py-10 sm:px-6">
      <div className="scan-line absolute inset-0 pointer-events-none opacity-50" />

      <div className="relative z-10 w-full max-w-md px-4">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-gradient-to-br from-cyber-accent/20 to-cyber-info/10 border border-cyber-accent/30 mb-5 logo-pulse">
            <Shield className="w-10 h-10 text-cyber-accent" strokeWidth={1.5} />
          </div>
          <h1 className="text-4xl font-bold text-white tracking-tight">
            Stream<span className="text-cyber-accent">Shield</span>
          </h1>
          <p className="text-cyber-muted mt-2 flex items-center justify-center gap-2 text-sm">
            <Zap size={14} className="text-cyber-accent" />
            {mfaStep ? "Two-step verification" : "Bot protection for streamers"}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="cyber-card-glow space-y-4 border-cyber-accent/10 p-5 shadow-2xl shadow-black/20 sm:p-7">
          {displayedError && (
            <div className="p-3 rounded-lg bg-cyber-danger/10 border border-cyber-danger/40 text-red-400 text-sm">
              {displayedError}
            </div>
          )}

          {mfaStep ? (
            <>
              <p className="text-sm text-cyber-muted text-center">
                Enter the code from your authenticator app
              </p>
              <label className="sr-only" htmlFor="login-mfa-code">Authentication code</label>
              <input
                id="login-mfa-code"
                name="mfa_code"
                type="text"
                autoComplete="one-time-code"
                placeholder="000000"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="cyber-input text-center font-mono text-2xl tracking-[0.5em]"
                autoFocus
                required
              />
              <button
                type="button"
                onClick={() => { setMfaStep(false); setMfaCode(""); setMfaToken(""); }}
                className="w-full text-sm text-cyber-muted hover:text-cyber-accent"
              >
                ← Back to sign in
              </button>
            </>
          ) : (
            <>
              {isRegister && (
                <>
                  <label className="sr-only" htmlFor="register-username">Username</label>
                  <input
                    id="register-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    placeholder="Username"
                    value={form.username}
                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                    className="cyber-input"
                    required
                  />
                  <label className="sr-only" htmlFor="register-tenant-name">Channel or organization name</label>
                  <input
                    id="register-tenant-name"
                    name="tenant_name"
                    type="text"
                    autoComplete="organization"
                    placeholder="Nombre del canal / organización"
                    value={form.tenant_name}
                    onChange={(e) => setForm({ ...form, tenant_name: e.target.value })}
                    className="cyber-input"
                    required
                  />
                </>
              )}

              <label className="sr-only" htmlFor="auth-email">Email address</label>
              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="name@example.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="cyber-input"
                required
              />

              <div className="relative">
                <label className="sr-only" htmlFor="auth-password">Password</label>
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  placeholder={isRegister ? "Password (at least 12 characters)" : "Password"}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="cyber-input pr-12"
                  required
                  minLength={isRegister ? 12 : 8}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setIsRegister(!isRegister)}
                className="w-full text-sm text-cyber-muted hover:text-cyber-accent transition-colors"
              >
                {isRegister ? "Already have an account? Sign in" : "New streamer? Create a free account"}
              </button>
            </>
          )}

          <button
            type="submit"
            disabled={loading || (mfaStep && mfaCode.length !== 6)}
            className="w-full cyber-btn-primary py-3.5 text-base disabled:opacity-50 disabled:shadow-none"
          >
            {loading ? "Processing..." : mfaStep ? "Verify" : isRegister ? "Create account" : "Open dashboard"}
          </button>
        </form>

        <p className="text-center text-xs text-slate-600 mt-6">
          Twitch · Kick · YouTube Live
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<p className="text-cyber-muted p-8">Loading...</p>}>
      <LoginForm />
    </Suspense>
  );
}
