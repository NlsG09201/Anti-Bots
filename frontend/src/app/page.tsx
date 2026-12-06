import Link from "next/link";
import { Activity, ArrowRight, ArrowUpRight, Eye, Fingerprint, RadioTower, ShieldCheck, Zap, LockKeyhole, ScanSearch, ChartNoAxesCombined } from "lucide-react";

const platforms = ["Twitch", "Kick", "YouTube Live"];
const capabilities = [
  { icon: Activity, number: "01", title: "Supervisión en tiempo real", description: "Centraliza actividad de canales, señales de audiencia y eventos de moderación en un solo espacio." },
  { icon: Fingerprint, number: "02", title: "Detección de patrones sospechosos", description: "Investiga señales de riesgo, espectadores sospechosos y eventos con contexto verificable." },
  { icon: Eye, number: "03", title: "Moderación con control", description: "Consulta alertas y evidencias antes de decidir cómo responder en tus comunidades." },
];

export default function Home() {
  return <main className="min-h-screen overflow-hidden bg-cyber-bg text-cyber-text">
    <a href="#main-content" className="sr-only z-50 rounded-md bg-cyber-surface px-4 py-2 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Saltar al contenido</a>
    <header className="relative z-10 border-b border-cyber-border/70 bg-cyber-bg/80 backdrop-blur-xl">
      <nav aria-label="Navegación principal" className="mx-auto flex h-[4.75rem] max-w-7xl items-center justify-between px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl border border-cyber-accent/20 bg-cyber-accent/10 text-cyber-accent"><ShieldCheck size={21}/></span><span><span className="block text-sm font-bold tracking-tight">Anti-Bots <span className="text-cyber-accent">AI</span></span><span className="block text-[9px] font-semibold uppercase tracking-[.2em] text-cyber-muted">Live security platform</span></span></Link>
        <div className="hidden items-center gap-8 text-xs font-medium text-cyber-muted md:flex"><a href="#protection" className="hover:text-cyber-text">Protección</a><a href="#platforms" className="hover:text-cyber-text">Plataformas</a><a href="#workflow" className="hover:text-cyber-text">Cómo funciona</a></div>
        <Link href="/login" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-cyber-border bg-cyber-surface px-4 text-xs font-semibold transition-colors hover:border-cyber-accent/50 hover:text-cyber-accent">Acceder <ArrowUpRight size={15}/></Link>
      </nav>
    </header>

    <section id="main-content" className="relative isolate">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_65%_50%_at_70%_0%,rgb(var(--cyber-accent-rgb)_/_0.14),transparent_70%)]"/>
      <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-16 sm:px-8 sm:pb-28 sm:pt-24 lg:grid-cols-[1.04fr_.96fr] lg:gap-20">
        <div>
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-cyber-accent/20 bg-cyber-accent/[.07] px-3 py-2 text-[10px] font-bold uppercase tracking-[.14em] text-cyber-accent"><span className="h-1.5 w-1.5 rounded-full bg-cyber-accent shadow-[0_0_10px_rgb(var(--cyber-accent-rgb))]"/> Seguridad inteligente para comunidades en vivo</div>
          <h1 className="max-w-3xl text-4xl font-semibold leading-[1.06] tracking-[-.045em] sm:text-5xl lg:text-[4.1rem]">Tu comunidad merece una <span className="bg-gradient-to-r from-cyber-accent to-sky-300 bg-clip-text text-transparent">defensa más inteligente.</span></h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-cyber-muted sm:text-lg">Detecta actividad sospechosa, entiende las señales de amenaza y administra la moderación de tus canales desde una consola de seguridad unificada.</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/login" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-cyber-accent px-5 text-sm font-bold text-cyber-on-accent shadow-xl shadow-cyber-accent/15 transition-all hover:-translate-y-0.5 hover:brightness-110">Entrar a mi consola <ArrowRight size={16}/></Link>
            <a href="#protection" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-cyber-border bg-cyber-surface/70 px-5 text-sm font-semibold hover:border-cyber-accent/40">Explorar capacidades <ScanSearch size={16}/></a>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-[11px] text-cyber-muted"><span className="inline-flex items-center gap-2"><LockKeyhole size={14} className="text-cyber-accent"/> Control de acceso</span><span className="inline-flex items-center gap-2"><Zap size={14} className="text-cyber-accent"/> Señales centralizadas</span><span className="inline-flex items-center gap-2"><ChartNoAxesCombined size={14} className="text-cyber-accent"/> Analítica operativa</span></div>
        </div>
        <div className="relative mx-auto w-full max-w-xl">
          <div aria-hidden="true" className="absolute -inset-8 -z-10 rounded-full bg-cyber-info/10 blur-3xl"/>
          <div className="overflow-hidden rounded-2xl border border-cyber-border bg-cyber-surface/90 shadow-2xl shadow-black/30">
            <div className="flex items-center justify-between border-b border-cyber-border bg-cyber-surface-elevated/50 px-5 py-4"><div><p className="text-xs font-bold">Security Operations Center</p><p className="mt-1 text-[10px] text-cyber-muted">Vista conceptual de la plataforma</p></div><span className="inline-flex items-center gap-2 rounded-full border border-cyber-accent/20 bg-cyber-accent/10 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-cyber-accent"><span className="h-1.5 w-1.5 rounded-full bg-cyber-accent"/> SOC</span></div>
            <div className="grid grid-cols-2 gap-3 p-5">
              <div className="col-span-2 rounded-xl border border-cyber-border bg-cyber-bg/80 p-4"><div className="flex items-center justify-between"><span className="text-[10px] font-semibold uppercase tracking-widest text-cyber-muted">Estado de protección</span><ShieldCheck size={17} className="text-cyber-accent"/></div><div className="mt-4 flex items-end justify-between"><div><p className="text-2xl font-semibold tracking-tight">Visibilidad</p><p className="mt-1 text-[10px] text-cyber-muted">Canales, eventos y alertas</p></div><span className="rounded-lg border border-cyber-accent/20 bg-cyber-accent/10 px-2 py-1 text-[10px] font-semibold text-cyber-accent">Unificada</span></div><div className="mt-4 h-1.5 overflow-hidden rounded-full bg-cyber-surface-elevated"><div className="h-full w-[78%] rounded-full bg-gradient-to-r from-cyber-accent to-sky-300"/></div></div>
              {[{icon:Activity,title:"Monitor",desc:"Actividad y salud"},{icon:Fingerprint,title:"Investigar",desc:"Señales de amenaza"},{icon:Eye,title:"Revisar",desc:"Alertas y evidencias"},{icon:RadioTower,title:"Conectar",desc:"Plataformas en vivo"}].map(({icon:Icon,title,desc})=><div key={title} className="rounded-xl border border-cyber-border bg-cyber-bg/70 p-3.5"><Icon size={17} className="text-cyber-accent"/><p className="mt-3 text-xs font-semibold">{title}</p><p className="mt-1 text-[10px] text-cyber-muted">{desc}</p></div>)}
            </div>
            <div className="border-t border-cyber-border px-5 py-3 text-[10px] text-cyber-muted">Los indicadores reales dependen de la conexión y configuración de cada integración.</div>
          </div>
        </div>
      </div>
    </section>

    <section id="platforms" className="border-y border-cyber-border bg-cyber-surface/45">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-6 sm:px-8 md:flex-row md:items-center md:justify-between"><p className="text-[10px] font-bold uppercase tracking-[.17em] text-cyber-muted">Integraciones contempladas</p><ul className="flex flex-wrap gap-2" aria-label="Plataformas"><li className="sr-only">Plataformas de streaming:</li>{platforms.map(p=><li key={p} className="rounded-lg border border-cyber-border bg-cyber-bg px-4 py-2 text-xs font-semibold">{p}</li>)}</ul><p className="max-w-lg text-[10px] leading-5 text-cyber-muted">La disponibilidad depende de permisos, credenciales y servicios habilitados. No se muestran integraciones como activas antes de configurarlas.</p></div>
    </section>

    <section id="protection" className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-24">
      <div className="max-w-2xl"><p className="text-[10px] font-bold uppercase tracking-[.18em] text-cyber-accent">Una consola. Más contexto.</p><h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Seguridad que convierte señales en decisiones.</h2><p className="mt-4 text-sm leading-7 text-cyber-muted sm:text-base">Una experiencia centralizada para supervisar, investigar y responder sin perder de vista la evidencia.</p></div>
      <div className="mt-10 grid gap-4 md:grid-cols-3">{capabilities.map(({icon:Icon,number,title,description})=><article key={number} className="group rounded-2xl border border-cyber-border bg-cyber-surface p-6 transition-all hover:-translate-y-1 hover:border-cyber-accent/40 hover:shadow-xl hover:shadow-cyber-accent/[.04]"><div className="flex items-center justify-between"><span className="grid h-11 w-11 place-items-center rounded-xl border border-cyber-accent/20 bg-cyber-accent/10 text-cyber-accent"><Icon size={20}/></span><span className="font-mono text-xs text-cyber-muted">{number}</span></div><h3 className="mt-6 text-base font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-cyber-muted">{description}</p></article>)}</div>
    </section>

    <section id="workflow" className="border-y border-cyber-border bg-cyber-surface/45"><div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[.8fr_1.2fr] lg:items-center"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-cyber-accent">Puesta en marcha</p><h2 className="mt-3 text-3xl font-semibold tracking-tight">De la conexión a la respuesta.</h2><p className="mt-4 text-sm leading-7 text-cyber-muted">Configura tus canales, define las opciones de supervisión y utiliza la consola para revisar los eventos disponibles.</p><Link href="/login" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl border border-cyber-border bg-cyber-surface px-4 text-xs font-semibold hover:border-cyber-accent/50 hover:text-cyber-accent">Comenzar ahora <ArrowRight size={15}/></Link></div><ol className="grid gap-3 sm:grid-cols-3">{[["01","Conecta","Vincula un canal con el flujo de autorización disponible."],["02","Configura","Ajusta las opciones de supervisión y moderación."],["03","Supervisa","Investiga alertas y revisa la actividad de tus canales."]].map(([n,t,d])=><li key={n} className="rounded-2xl border border-cyber-border bg-cyber-surface p-5"><span className="font-mono text-xs font-bold text-cyber-accent">{n} / 03</span><h3 className="mt-5 text-sm font-semibold">{t}</h3><p className="mt-2 text-xs leading-5 text-cyber-muted">{d}</p></li>)}</ol></div></section>
    <footer className="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-8 text-[11px] text-cyber-muted sm:flex-row sm:items-center sm:justify-between sm:px-8"><p>Anti-Bots AI · Plataforma de seguridad para comunidades en vivo</p><Link href="/login" className="font-semibold hover:text-cyber-accent">Acceder a mi consola</Link></footer>
  </main>;
}
