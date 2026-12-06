import Link from "next/link";

const plans = [
  { name: "Basic", description: "For individual streamers validating channel security.", includes: ["Channel monitoring", "Detection review", "Tenant audit history"] },
  { name: "Professional", description: "For active teams requiring broader moderation operations.", includes: ["All Basic capabilities", "Team roles", "Analytics and reports"] },
  { name: "Enterprise", description: "For organizations requiring custom policies and operations.", includes: ["All Professional capabilities", "Custom security policies", "Enterprise API and webhooks"] },
];

export default function PricingPage() {
  return (
    <main className="min-h-screen bg-cyber-bg px-5 py-16 text-cyber-text">
      <div className="mx-auto max-w-6xl">
        <Link href="/" className="text-sm text-cyber-accent">Anti-Bots AI</Link>
        <h1 className="mt-6 text-4xl font-semibold">Plans</h1>
        <p className="mt-3 max-w-2xl text-cyber-muted">
          Plan availability and billing activation are configured by the organization. No paid integration is implied until a billing provider is configured.
        </p>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {plans.map((plan) => (
            <article key={plan.name} className="rounded-2xl border border-cyber-border bg-cyber-surface p-6">
              <h2 className="text-xl font-semibold">{plan.name}</h2>
              <p className="mt-3 text-sm leading-6 text-cyber-muted">{plan.description}</p>
              <ul className="mt-5 space-y-2 text-sm text-cyber-text">
                {plan.includes.map((item) => <li key={item}>- {item}</li>)}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </main>
  );
}
