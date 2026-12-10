"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Menu, Wifi, WifiOff, ShieldCheck } from "lucide-react";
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
      if (!hasSessionHint) {
        router.replace("/login");
        return;
      }

      const token = await bootstrapAuthSession();
      if (cancelled) return;
      if (token) {
        setTokens(token);
        setAuthReady(true);
        return;
      }

      logout();
      router.replace("/login?session=expired");
    }

    const run = () => void ensureSession();
    if (useAuthStore.persist.hasHydrated()) {
      run();
    } else {
      const unsub = useAuthStore.persist.onFinishHydration(() => {
        unsub();
        run();
      });
      return () => {
        cancelled = true;
        unsub();
      };
    }

    return () => {
      cancelled = true;
    };
  }, [setTokens, logout, router]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  if (!authReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-cyber-bg px-5 text-sm text-cyber-muted" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-cyber-border bg-cyber-surface px-8 py-7 text-center shadow-2xl shadow-black/10">
          <span className="grid h-12 w-12 place-items-center rounded-2xl border border-cyber-accent/20 bg-cyber-accent/10 text-cyber-accent"><ShieldCheck size={24}/></span>
          <span className="font-semibold text-cyber-text">Anti-Bots AI</span>
          <span>Restaurando tu sesión segura…</span>
          <span className="h-1 w-32 overflow-hidden rounded-full bg-cyber-surface-elevated"><span className="block h-full w-1/2 animate-pulse rounded-full bg-cyber-accent"/></span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-cyber-bg">
      <Sidebar mobileOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-[4.5rem] shrink-0 items-center justify-between gap-3 border-b border-cyber-border/80 bg-cyber-bg/90 px-3 backdrop-blur-2xl sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Abrir navegación principal"
              aria-controls="primary-navigation"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen(true)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-cyber-border bg-cyber-surface text-cyber-muted transition-colors hover:border-cyber-accent/40 hover:text-cyber-text focus-visible:outline-offset-2 md:hidden"
            >
              <Menu size={19} />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-cyber-text">{getDashboardPageTitle(pathname)}</p>
              <p className="hidden text-[11px] text-cyber-muted sm:block">Centro de operaciones de seguridad</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span className="inline-flex min-h-9 items-center gap-2 rounded-full border border-cyber-border bg-cyber-surface px-2.5 text-[11px] font-medium text-cyber-muted sm:px-3" role="status" aria-live="polite">
              <span className={connected ? "h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,.6)]" : "h-2 w-2 rounded-full bg-amber-400"} />
              <span className="hidden sm:inline">{connected ? "Conexión en vivo" : "Reconectando"}</span>
              <span className="sm:hidden">{connected ? "En vivo" : "Conectando"}</span>
              {connected ? <Wifi size={13} className="text-emerald-400"/> : <WifiOff size={13}/>}
            </span>
            <ThemeToggle />
          </div>
        </header>
        <main id="main-content" className="w-full min-w-0 flex-1 px-3 py-5 sm:px-6 sm:py-7 xl:px-8">
          <div className="mx-auto w-full max-w-[1680px] min-w-0">{children}</div>
        </main>
      </div>
    </div>
  );
}
