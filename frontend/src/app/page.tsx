import Link from "next/link";
import { Activity, ArrowRight, Bot, Eye, Fingerprint, RadioTower, ShieldCheck, Zap } from "lucide-react";

const items = [
  { icon: Activity, title: "Supervisión en vivo", copy: "Centraliza la actividad y el estado de tus canales conectados." },
  { icon: Fingerprint, title: "Detección de patrones", copy: "Investiga señales de bots, spam y comportamientos coordinados." },
  { icon: Eye, title: "Moderación con contexto", copy: "Revisa evidencias y alertas antes de ejecutar acciones." },
];

export default function Home() {
  return (
    <main className="min-h-screen overflow-hidden bg-cyber-bg text-cyber-text">
      <header className="relative z-10 border-b border-cyber-border/80 bg-cyber-bg/80 backdrop-blur-xl">
        <nav aria-label="Navegación principal" className="mx-auto flex h-[4.75rem] max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyber-accent text-white shadow-lg shadow-cyber-accent/20"><ShieldCheck size={21} /></span>
            <span><span className="block text-sm font-bold tracking-tight">STREAM<span className="text-cyber-accent">SHIELD</span></span><span className="block text-[9px] font-semibold uppercase tracking-[.2em] text-cyber-muted">Live community security</span></span>
          </Link>
          <div className="hidden items-center gap-8 text-sm text-cyber-muted md:flex">
            <a href="#soluciones" className="hover:text-cyber-text">Soluciones</a>
            <a href="#plataformas" className="hover:text-cyber-text">Plataformas</a>
            <a href="#como-funciona" className="hover:text-cyber-text">Cómo funciona</a>
          </div>
          <Link href="/login" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-cyber-border bg-cyber-surface px-4 text-sm font-semibold transition-colors hover:border-cyber-accent/50 hover:text-cyber-accent">Ingresar <ArrowRight size={15} /></Link>
        </nav>
      </header>

      <section className="grid-pattern relative isolate">
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-[1.05fr_.95fr]">
          <div>
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-cyber-accent/25 bg-cyber-accent/10 px-3 py-1.5 text-xs font-semibold text-cyber-accent"><span className="h-2 w-2 rounded-full bg-cyber-accent shadow-[0_0_12px_currentColor]" /> SEGURIDAD PARA COMUNIDADES EN DIRECTO</div>
            <h1 className="max-w-3xl text-4xl font-semibold leading-[1.08] tracking-[-.045em] sm:text-5xl lg:text-6xl">Tu comunidad merece una <span className="text-cyber-accent">defensa inteligente.</span></h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-cyber-muted sm:text-lg">Detecta actividad sospechosa, entiende las amenazas y gestiona la moderación de tus transmisiones desde una sola plataforma.</p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link href="/login" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-cyber-accent px-5 text-sm font-bold text-white shadow-xl shadow-cyber-accent/20 transition hover:-translate-y-0.5 hover:bg-cyber-accent/90">Entrar al centro de seguridad <ArrowRight size={16} /></Link>
              <a href="#soluciones" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-cyber-border bg-cyber-surface px-5 text-sm font-semibold hover:border-cyber-muted/60">Explorar capacidades</a>
            </div>
            <p className="mt-4 text-xs text-cyber-muted">Las funciones en vivo dependen de las conexiones y permisos habilitados en cada plataforma.</p>
          </div>
          <div className="relative mx-auto w-full max-w-xl">
            <div aria-hidden="true" className="absolute -inset-8 -z-10 rounded-full bg-cyber-accent/10 blur-3xl" />
            <div className="overflow-hidden rounded-[1.6rem] border border-cyber-border bg-cyber-surface shadow-2xl shadow-black/30">
              <div className="flex items-center justify-between border-b border-cyber-border px-5 py-4">
                <div><p className="text-xs font-bold">CENTRO DE OPERACIONES</p><p className="mt-1 text-[10px] text-cyber-muted">Vista de seguridad · StreamShield</p></div>
                <span className="flex items-center gap-2 rounded-full border border-cyber-accent/25 bg-cyber-accent/10 px-3 py-1.5 text-[10px] font-semibold text-cyber-accent"><span className="h-1.5 w-1.5 rounded-full bg-cyber-accent" /> SISTEMA LISTO</span>
              </div>
              <div className="grid grid-cols-2 gap-3 p-5">
                <div className="rounded-2xl border border-cyber-border bg-cyber-bg p-4"><div className="flex items-center justify-between text-cyber-muted"><span className="text-[10px]">PROTECCIÓN</span><ShieldCheck size={16} className="text-cyber-accent" /></div><p className="mt-4 text-2xl font-semibold">360°</p><p className="mt-1 text-[10px] text-cyber-muted">Visibilidad centralizada</p></div>
                <div className="rounded-2xl border border-cyber-border bg-cyber-bg p-4"><div className="flex items-center justify-between text-cyber-muted"><span className="text-[10px]">ANÁLISIS</span><Fingerprint size={16} className="text-cyber-info" /></div><p className="mt-4 text-2xl font-semibold">IA</p><p className="mt-1 text-[10px] text-cyber-muted">Señales y patrones</p></div>
                <div className="col-span-2 rounded-2xl border border-cyber-border bg-cyber-bg p-4">
                  <div className="mb-4 flex items-center justify-between"><span className="text-xs font-semibold">Flujo de protección</span><span className="text-[10px] text-cyber-muted">MONITOREAR · ANALIZAR · RESPONDER</span></div>
                  <div className="grid grid-cols-3 gap-2">
                    {[{icon:RadioTower,label:"Monitor"},{icon:Bot,label:"Detectar"},{icon:Zap,label:"Responder"}].map(({icon:Icon,label},i)=><div key={label} className="flex flex-col items-center gap-2 rounded-xl border border-cyber-border bg-cyber-surface px-2 py-4"><Icon size={19} className={i===1?"text-cyber-info":"text-cyber-accent"}/><span className="text-[10px] font-semibold">{label}</span></div>)}
                  </div>
                </div>
              </div>
              <div className="border-t border-cyber-border px-5 py-3 text-[10px] text-cyber-muted">Panel ilustrativo · Los datos reales aparecen al conectar tus canales.</div>
            </div>
          </div>
        </div>
      </section>

      <section id="soluciones" className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
        <div className="mb-9 max-w-2xl"><p className="text-[10px] font-bold uppercase tracking-[.2em] text-cyber-accent">Una plataforma. Más control.</p><h2 className="mt-3 text-3xl font-semibold tracking-tight">Seguridad diseñada para el ritmo del directo.</h2><p className="mt-3 text-sm leading-6 text-cyber-muted">Herramientas para observar, investigar y responder sin perder el contexto de tu comunidad.</p></div>
        <div className="grid gap-4 md:grid-cols-3">
          {items.map(({icon:Icon,title,copy},i)=><article key={title} className="rounded-2xl border border-cyber-border bg-cyber-surface p-6 transition hover:-translate-y-1 hover:border-cyber-accent/40"><span className="grid h-11 w-11 place-items-center rounded-xl bg-cyber-accent/10 text-cyber-accent"><Icon size={20}/></span><h3 className="mt-5 text-base font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-cyber-muted">{copy}</p><span className="mt-6 block text-xs font-semibold text-cyber-accent">0{i+1} / CAPACIDAD</span></article>)}
        </div>
      </section>

      <section id="plataformas" className="border-y border-cyber-border bg-cyber-surface/60">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-9 sm:px-8 md:flex-row md:items-center md:justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-cyber-muted">Ecosistema</p><h2 className="mt-1 text-lg font-semibold">Tus canales, en un mismo lugar.</h2></div><div className="flex flex-wrap gap-2">{["Twitch","Kick","YouTube Live","TikTok Live"].map(p=><span key={p} className="rounded-xl border border-cyber-border bg-cyber-bg px-4 py-2.5 text-xs font-semibold text-cyber-text">{p}</span>)}</div></div>
      </section>
      <section id="como-funciona" className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-7 px-5 py-20 sm:px-8 md:flex-row md:items-center"><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-cyber-accent">Empieza ahora</p><h2 className="mt-3 max-w-xl text-3xl font-semibold tracking-tight">Recupera el control de tu espacio en directo.</h2><p className="mt-3 text-sm text-cyber-muted">Ingresa a tu cuenta y configura las conexiones disponibles.</p></div><Link href="/login" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-cyber-accent px-5 text-sm font-bold text-white shadow-lg shadow-cyber-accent/20 hover:bg-cyber-accent/90">Acceder a StreamShield <ArrowRight size={16}/></Link></section>
      <footer className="border-t border-cyber-border px-5 py-7 text-center text-xs text-cyber-muted">© {new Date().getFullYear()} StreamShield · Seguridad para comunidades en vivo.</footer>
    </main>
  );
}