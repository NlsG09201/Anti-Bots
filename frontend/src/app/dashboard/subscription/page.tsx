"use client";

import { useEffect, useState } from "react";
import { CreditCard } from "lucide-react";
import { api, getAccessToken } from "@/lib/api";

type SubscriptionStatus = {
  plan: string;
  billing_provider: string;
  status: string;
  activation_required: boolean;
  limitations: string[];
};

export default function SubscriptionPage() {
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.enterprise.subscriptionStatus(getAccessToken())
      .then(setStatus)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "No se pudo consultar la suscripción."));
  }, []);

  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-cyber-border bg-cyber-surface p-6">
        <div className="flex items-center gap-3">
          <CreditCard className="text-cyber-accent" />
          <div>
            <h1 className="text-2xl font-semibold text-cyber-text">Suscripción</h1>
            <p className="text-sm text-cyber-muted">Estado comercial configurado en el tenant.</p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-cyber-danger/30 bg-cyber-danger/10 p-4 text-sm text-cyber-danger">
          {error}
        </div>
      )}

      {status && (
        <div className="grid gap-4 md:grid-cols-2">
          <article className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
            <p className="text-xs uppercase tracking-widest text-cyber-muted">Plan</p>
            <p className="mt-2 text-xl font-semibold text-cyber-text">{status.plan}</p>
          </article>
          <article className="rounded-xl border border-cyber-border bg-cyber-surface p-5">
            <p className="text-xs uppercase tracking-widest text-cyber-muted">Proveedor de cobro</p>
            <p className="mt-2 text-xl font-semibold text-cyber-text">{status.billing_provider}</p>
          </article>
          {status.limitations.map((limitation) => (
            <div key={limitation} className="rounded-xl border border-cyber-border bg-cyber-surface p-5 md:col-span-2">
              <p className="text-sm text-cyber-muted">{limitation}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
