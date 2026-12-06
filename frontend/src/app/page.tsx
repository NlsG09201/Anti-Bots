import Link from "next/link";
import {
  Activity, ArrowUpRight, Bell, Bot, Check, ChevronRight, CircleDot,
  Command, Fingerprint, Globe2, LockKeyhole, Radar, ShieldCheck,
  Signal, Sparkles, Users, Waves, Zap,
} from "lucide-react";

const platforms = [
  { name: "Twitch", short: "TW", color: "text-violet-300", bg: "bg-violet-400/10" },
  { name: "Kick", short: "K", color: "text-emerald-300", bg: "bg-emerald-400/10" },
  { name: "YouTube Live", short: "YT", color: "text-rose-300", bg: "bg-rose-400/10" },
];

const modules = [
  { icon: Radar, number: "01", title: "Detección inteligente", text: "Identifica patrones anómalos, spam coordinado y actividad automatizada con señales explicables." },
  { icon: Fingerprint, number: "02", title: "Identidad y comportamiento", text: "Relaciona señales de cuentas, sesiones y actividad para priorizar revisiones." },
  { icon: Bell, number: "03", title: "Respuesta y alertas", text: "Centraliza eventos, evidencias e incidentes para que tu equipo decida cómo actuar." },
];

const activity = [
  { label: "Actividad de audiencia", value: "En observación", tone: "text-sky-300", width: "76%" },
  { label: "Señales sospechosas", value: "Revisión manual", tone: "text-amber-300", width: "42%" },
  { label: "Estado de integraciones", value: "Configurable", tone: "text-emerald-300", width: "88%" },
];

export default function Home() {
  return (
    <main className="min-h-screen overflow-hidden bg-[#070b14] text-slate-100 selection:bg-cyan-300/25">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-0 opacity-50" style={{ backgroundImage: "linear-gradient(rgba(104,145,190,.055) 1px, transparent 1px), linear-gradient(90deg, rgba(104,145,190,.055) 1px, transparent 1px)", backgroundSize: "54px 54px", maskImage: "linear-gradient(to bottom, black, transparent 85%)" }} />
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-[-22rem] h-[42rem] w-[70rem] -translate-x-1/2 rounded-full bg-cyan-500/[0.12] blur-[130px]" />

      <header className="relative z-10 border-b border-white/[0.08] bg-[#080d18]/80 backdrop-blur-xl">
        <nav aria-label="Navegación principal" className="mx-auto flex h-[76px] max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="group flex items-center gap-3">
            <span className="relative grid h-10 w-10 place-items-center rounded-xl border border-cyan-300/25 bg-cyan-300/[0.08] text-cyan-200 shadow-[0_0_28px_rgba(34,211,238,.12)]">
              <ShieldCheck size={21} />
              <span className="absolute -bottom-1 -right-1 h-2.5 w-2.5 rounded-full border-2 border-[#080d18] bg-emerald-400" />
            </span>
            <span className="leading-tight">
              <span className="block text-[15px] font-bold tracking-[.08em] text-white">STREAM<span className="text-cyan-300">SHIELD</span></span>
              <span className="mt-1 block text-[9px] font-semibold uppercase tracking-[.23em] text-slate-500">Live security platform</span>
            </span>
          </Link>
          <div className="hidden items-center gap-8 text-[13px] font-medium text-slate-400 lg:flex">
            <a href="#plataformas" className="transition hover:text-white">Plataformas</a>
            <a href="#capacidades" className="transition hover:text-white">Capacidades</a>
            <a href="#como-funciona" className="transition hover:text-white">Cómo funciona</a>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/login" className="hidden min-h-10 items-center px-3 text-[13px] font-semibold text-slate-300 transition hover:text-white sm:inline-flex">Iniciar sesión</Link>
            <Link href="/login" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-cyan-200/25 bg-cyan-300 px-4 text-[13px] font-bold text-slate-950 shadow-[0_6px_24px_rgba(34,211,238,.14)] transition hover:bg-cyan-200">
              Entrar al panel <ArrowUpRight size={15} />
            </Link>
          </div>
        </nav>
      </header>

      <section className="relative z-10 mx-auto grid max-w-7xl items-center gap-14 px-5 pb-24 pt-20 sm:px-8 sm:pt-28 lg:grid-cols-[1.03fr_.97fr] lg:gap-16 lg:pb-32">
        <div>
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-300/[0.06] px-3.5 py-2 text-[10px] font-bold uppercase tracking-[.17em] text-cyan-200">
            <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-300 opacity-50" /><span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-300" /></span>
            Seguridad para comunidades en directo
          </div>
          <h1 className="max-w-3xl text-[clamp(2.8rem,6vw,5.3rem)] font-semibold leading-[.99] tracking-[-.055em] text-white">
            Tu comunidad en vivo. <span className="bg-gradient-to-r from-cyan-200 via-sky-300 to-blue-400 bg-clip-text text-transparent">Bajo control.</span>
          </h1>
          <p className="mt-7 max-w-xl text-[15px] leading-7 text-slate-400 sm:text-[17px]">
            Una central de seguridad para detectar comportamientos sospechosos, investigar amenazas y gestionar la moderación de tus canales desde un solo lugar.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link href="/login" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-cyan-300 px-6 text-sm font-bold text-slate-950 shadow-[0_8px_35px_rgba(34,211,238,.15)] transition hover:-translate-y-0.5 hover:bg-cyan-200">
              Acceder a mi espacio <ChevronRight size={17} />
            </Link>
            <a href="#capacidades" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.035] px-6 text-sm font-semibold text-slate-200 transition hover:border-cyan-200/30 hover:bg-white/[0.07]">
              Explorar la plataforma <Activity size={16} />
            </a>
          </div>
          <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 text-[11px] font-medium text-slate-500">
            <span className="inline-flex items-center gap-2"><LockKeyhole size={13} className="text-cyan-300" /> Control de acceso</span>
            <span className="inline-flex items-center gap-2"><Fingerprint size={13} className="text-cyan-300" /> Señales auditables</span>
            <span className="inline-flex items-center gap-2"><Zap size={13} className="text-cyan-300" /> Respuesta centralizada</span>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[570px]">
          <div aria-hidden="true" className="absolute -inset-8 rounded-[2rem] bg-cyan-400/[0.08] blur-3xl" />
          <div className="relative overflow-hidden rounded-2xl border border-slate-700/70 bg-[#0b1220]/95 shadow-[0_30px_100px_rgba(0,0,0,.55)]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-cyan-300/10 text-cyan-200"><Command size={17} /></span>
                <div><p className="text-xs font-bold text-white">Centro de operaciones</p><p className="mt-1 text-[10px] text-slate-500">Vista ilustrativa del espacio de trabajo</p></div>
              </div>
              <span className="rounded-md border border-slate-700 px-2 py-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">SOC / LIVE</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5 p-4 sm:p-5">
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3"><p className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">Canales</p><p className="mt-2 text-2xl font-semibold text-white">03</p><p className="mt-1 text-[9px] text-slate-500">Ejemplo visual</p></div>
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3"><p className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">Señales</p><p className="mt-2 text-2xl font-semibold text-cyan-200">12</p><p className="mt-1 text-[9px] text-slate-500">Datos de muestra</p></div>
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3"><p className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">Incidentes</p><p className="mt-2 text-2xl font-semibold text-amber-200">04</p><p className="mt-1 text-[9px] text-slate-500">Datos de muestra</p></div>
            </div>
            <div className="mx-4 rounded-xl border border-white/[0.07] bg-[#080e19] p-4 sm:mx-5">
              <div className="mb-4 flex items-center justify-between"><div><p className="text-xs font-bold text-white">Estado de protección</p><p className="mt-1 text-[10px] text-slate-500">Indicadores ilustrativos · no son datos en vivo</p></div><Waves size={17} className="text-cyan-300" /></div>
              <div className="space-y-4">
                {activity.map((item) => <div key={item.label}><div className="mb-2 flex items-center justify-between gap-3 text-[10px]"><span className="text-slate-400">{item.label}</span><span className={`font-semibold ${item.tone}`}>{item.value}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-blue-400" style={{ width: item.width }} /></div></div>)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 p-4 sm:p-5">
              <div className="rounded-xl border border-cyan-300/15 bg-cyan-300/[0.045] p-3.5"><div className="flex items-center gap-2 text-cyan-200"><Radar size={15} /><span className="text-[10px] font-bold">Threat intelligence</span></div><p className="mt-2 text-[10px] leading-5 text-slate-500">Contexto para investigar señales y eventos.</p></div>
              <div className="rounded-xl border border-blue-300/15 bg-blue-300/[0.045] p-3.5"><div className="flex items-center gap-2 text-blue-200"><Bot size={15} /><span className="text-[10px] font-bold">Bot detection</span></div><p className="mt-2 text-[10px] leading-5 text-slate-500">Revisión de patrones y comportamiento.</p></div>
            </div>
            <div className="flex items-center justify-between border-t border-white/[0.07] px-5 py-3.5"><span className="text-[9px] text-slate-600">Los datos reales aparecen al conectar tus servicios.</span><span className="inline-flex items-center gap-1.5 text-[9px] font-semibold text-cyan-200"><CircleDot size={9} /> Vista de producto</span></div>
          </div>
          <div className="absolute -bottom-5 -left-5 hidden items-center gap-2 rounded-xl border border-slate-700 bg-[#101a2a] px-4 py-3 shadow-xl sm:flex"><span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-400/10 text-emerald-300"><ShieldCheck size={16} /></span><span><span className="block text-[10px] font-bold text-white">Visibilidad centralizada</span><span className="mt-1 block text-[9px] text-slate-500">Un solo espacio de trabajo</span></span></div>
        </div>
      </section>

      <section id="plataformas" className="relative z-10 border-y border-white/[0.07] bg-white/[0.018]">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-7 sm:px-8 md:flex-row md:items-center md:justify-between">
          <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-slate-500">Diseñado para streaming</p><p className="mt-1 text-sm font-semibold text-slate-200">Conecta tus canales compatibles</p></div>
          <div className="flex flex-wrap gap-3">{platforms.map((platform) => <div key={platform.name} className="flex items-center gap-2.5 rounded-lg border border-white/[0.08] bg-[#0b1220] px-4 py-2.5"><span className={`grid h-7 w-7 place-items-center rounded-md text-[10px] font-black ${platform.bg} ${platform.color}`}>{platform.short}</span><span className="text-xs font-semibold text-slate-300">{platform.name}</span></div>)}</div>
          <p className="max-w-xs text-[10px] leading-5 text-slate-500">La disponibilidad depende de los permisos y de la configuración de cada integración.</p>
        </div>
      </section>

      <section id="capacidades" className="relative z-10 mx-auto max-w-7xl px-5 py-24 sm:px-8 sm:py-28">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl"><p className="text-[10px] font-bold uppercase tracking-[.22em] text-cyan-300">Una plataforma. Varias capas de defensa.</p><h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Seguridad que te ayuda a <span className="text-slate-500">entender y actuar.</span></h2></div>
          <p className="max-w-md text-sm leading-6 text-slate-400">De la primera señal a la gestión del incidente: herramientas para que moderadores y equipos de seguridad trabajen con contexto.</p>
        </div>
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {modules.map(({ icon: Icon, number, title, text }) => <article key={number} className="group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.045] to-white/[0.015] p-7 transition duration-300 hover:-translate-y-1 hover:border-cyan-200/25"><div className="flex items-center justify-between"><span className="grid h-11 w-11 place-items-center rounded-xl border border-cyan-300/15 bg-cyan-300/[0.06] text-cyan-200"><Icon size={20} /></span><span className="font-mono text-xs text-slate-600">{number} / 03</span></div><h3 className="mt-7 text-lg font-semibold text-white">{title}</h3><p className="mt-3 text-sm leading-6 text-slate-400">{text}</p><div className="mt-7 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-cyan-200 opacity-75 transition group-hover:opacity-100">Explorar herramientas <ArrowUpRight size={13} /></div></article>)}
        </div>
      </section>

      <section id="como-funciona" className="relative z-10 border-y border-white/[0.07] bg-[#0a111e]">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[.8fr_1.2fr] lg:items-center">
          <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300">Empieza en minutos</p><h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">De conectar un canal a tener contexto.</h2><p className="mt-4 text-sm leading-6 text-slate-400">Configura tu espacio, conecta las plataformas disponibles y revisa la actividad desde un panel unificado.</p><Link href="/login" className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-5 text-xs font-bold text-slate-950 transition hover:bg-cyan-100">Entrar a la plataforma <ArrowUpRight size={15} /></Link></div>
          <ol className="grid gap-3 sm:grid-cols-3">{[{n:"01",t:"Conecta",d:"Autoriza los canales y servicios que quieras proteger."},{n:"02",t:"Configura",d:"Ajusta las opciones, permisos y reglas de supervisión."},{n:"03",t:"Supervisa",d:"Analiza alertas, investiga señales y gestiona incidentes."}].map((step) => <li key={step.n} className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-5"><span className="font-mono text-xs text-cyan-300">{step.n}</span><h3 className="mt-4 text-sm font-bold text-white">{step.t}</h3><p className="mt-2 text-xs leading-5 text-slate-500">{step.d}</p></li>)}</ol>
        </div>
      </section>

      <footer className="relative z-10 mx-auto flex max-w-7xl flex-col gap-5 px-5 py-8 text-[10px] text-slate-600 sm:px-8 md:flex-row md:items-center md:justify-between">
        <span>© {new Date().getFullYear()} StreamShield · Seguridad para comunidades en directo.</span>
        <div className="flex flex-wrap gap-5"><span className="inline-flex items-center gap-1.5"><Globe2 size={12} /> Multi-plataforma</span><span className="inline-flex items-center gap-1.5"><Users size={12} /> Equipos y moderadores</span><span className="inline-flex items-center gap-1.5"><Check size={12} /> Evidencia y trazabilidad</span></div>
      </footer>
    </main>
  );
}
