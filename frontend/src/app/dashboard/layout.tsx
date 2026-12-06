"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bell, Menu, Search, ShieldCheck, Wifi, WifiOff } from "lucide-react";
import { Sidebar, getDashboardPageTitle } from "@/components/Sidebar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useWebSocketContext } from "@/contexts/WebSocketContext";
import { bootstrapAuthSession, getAccessToken } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { setTokens, logout } = useAuthStore();
  const { connected } = useWebSocketContext();
  const [authReady, setAuthReady] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function ensureSession() {
      const stored = getAccessToken();
      if (stored) setTokens(stored);
      const hasSessionHint = !!useAuthStore.getState().user || !!getAccessToken();
      if (!hasSessionHint) { router.replace("/login"); return; }
      const token = await bootstrapAuthSession();
      if (cancelled) return;
      if (token) { setTokens(token); setAuthReady(true); return; }
      logout();
      router.replace("/login?session=expired");
    }
    const run = () => void ensureSession();
    if (useAuthStore.persist.hasHydrated()) run();
    else {
      const unsub = useAuthStore.persist.onFinishHydration(() => { unsub(); run(); });
      return () => { cancelled = true; unsub(); };
    }
    return () => { cancelled = true; };
  }, [setTokens, logout, router]);

  if (!authReady) {
    return (
      <div className="grid-pattern flex min-h-screen items-center justify-center px-5 text-sm text-cyber-muted" role="status" aria-live="polite">
        <div className="flex items-center gap-3 rounded-2xl border border-cyber-border bg-cyber-surface px-5 py-4 shadow-xl">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-cyber-accent/10 text-cyber-accent"><ShieldCheck size={18} /></span>
          Restaurando tu sesión segura…
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cyber-bg">
      <Sidebar mobileOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
      <div className="min-h-screen md:pl-64">
        <header className="sticky top-0 z-30 border-b border-cyber-border/80 bg-cyber-bg/90 backdrop-blur-2xl">
          <div className="mx-auto flex h-[4.5rem] max-w-[1800px] items-center justify-between gap-4 px-4 sm:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <button type="button" aria-label="Abrir navegación principal" aria-controls="primary-navigation" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(true)} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-cyber-border bg-cyber-surface text-cyber-muted hover:text-cyber-text md:hidden">
                <Menu size={18} />
              </button>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-cyber-text">{getDashboardPageTitle(pathname)}</p>
                <p className="hidden text-[11px] text-cyber-muted sm:block">StreamShield · Centro de operaciones</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="hidden min-h-9 items-center gap-2 rounded-xl border border-cyber-border bg-cyber-surface px-3 text-xs text-cyber-muted lg:inline-flex"><Search size={14} /> Consola de seguridad</span>
              <span className="inline-flex h-10 items-center gap-2 rounded-xl border border-cyber-border bg-cyber-surface px-3 text-xs font-medium text-cyber-muted" role="status" aria-live="polite">
                {connected ? <Wifi size={14} className="text-cyber-accent" /> : <WifiOff size={14} />}
                <span className="hidden sm:inline">{connected ? "En tiempo real" : "Reconectando"}</span>
              </span>
              <button type="button" aria-label="Alertas" onClick={() => router.push("/dashboard/alerts")} className="grid h-10 w-10 place-items-center rounded-xl border border-cyber-border bg-cyber-surface text-cyber-muted transition-colors hover:text-cyber-accent"><Bell size={17} /></button>
              <ThemeToggle />
            </div>
          </div>
        </header>
        <main id="main-content" className="mx-auto w-full max-w-[1800px] px-4 py-6 sm:px-7 sm:py-8 xl:px-9">
          {children}
        </main>
      </div>
    </div>
  );
}