export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-cyber-bg px-5 py-16 text-cyber-text">
      <article className="mx-auto max-w-3xl">
        <h1 className="text-4xl font-semibold">Privacy</h1>
        <p className="mt-5 leading-7 text-cyber-muted">
          Anti-Bots stores tenant-scoped security events, account connections and audit records required for moderation and reporting. Secrets are kept outside frontend code. Private viewer information is not exposed or inferred beyond authorized platform data.
        </p>
      </article>
    </main>
  );
}
