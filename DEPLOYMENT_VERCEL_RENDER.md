# Anti-Bots deployment: Vercel + Render + existing Neon

## Architecture

- Vercel hosts the Next.js frontend.
- Render service **Anti-Bots** runs the FastAPI API from `backend/Dockerfile`.
- Render background worker **anti-bots-worker** runs `backend/Dockerfile.worker`.
- Render Key Value provides native Redis for ARQ and event queues.
- The existing Neon PostgreSQL database is retained. This Blueprint does not create, migrate, or delete a PostgreSQL database.

## Vercel settings

Set the Vercel project Root Directory to `frontend` and Framework Preset to Next.js.
Set this environment variable for Production (and Preview if those deployments should call production):

- `API_PROXY_TARGET=https://anti-bots-wb2d.onrender.com`

Redeploy the Vercel project after changing the variable. The Next.js rewrite proxies `/api/*` to Render.

## Render Blueprint settings

Sync `render.yaml` from the `main` branch after reviewing this pull request.
The existing API is named **Anti-Bots** in Render, so the Blueprint preserves that exact service name to avoid creating a duplicate API.
The worker uses the dedicated Dockerfile and runs as a separate background process.

For both the API and worker, provide the same existing Neon connection string as `DATABASE_URL`, plus the same existing `APP_SECRET_KEY`, `JWT_SECRET_KEY`, and `AES_ENCRYPTION_KEY`. Do not create a new Neon project or database. Keep secrets in Render Environment, never in Git.

The Blueprint creates a Redis-compatible Render Key Value resource and injects its native `REDIS_URL` into the API and worker. Do not use an Upstash REST URL for ARQ.

**Cost note:** Render background workers require a paid compute instance (the Blueprint uses the Starter plan). Review Render's displayed price before syncing/creating the worker. The API remains on its existing Free plan; Key Value is configured on the Free plan.

## Neon quota recovery

If Neon reports `quota exceeded`, the API registration endpoints cannot complete database operations. The worker now retries database initialization once per minute rather than crash-looping. This does not bypass or reset Neon quotas. Restore Neon availability before expecting registration and background processing to work.

## OAuth callback URLs

Update the Twitch and Kick developer-console callback/webhook URLs to the current Render service URL shown above if they still point to the old `anti-bots.onrender.com` host.
