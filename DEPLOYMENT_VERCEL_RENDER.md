# Anti-Bots: Vercel + Render + Neon

Vercel serves the Next.js frontend. Render runs the FastAPI API and a dedicated worker. The existing Neon PostgreSQL database is retained; this Blueprint does not provision or migrate PostgreSQL.

## Vercel
Project root: `frontend`; framework: Next.js.
Set `API_PROXY_TARGET=https://anti-bots-wb2d.onrender.com` in Production (and Preview only if those previews intentionally use production API), then redeploy.

## Render
Sync this Blueprint after review. It preserves the existing API service name `Anti-Bots`, adds `anti-bots-worker`, and creates a free Render Key Value for native Redis/ARQ. The worker uses the Starter compute plan and incurs a recurring charge; verify its price in the dashboard before approving. API remains on its existing free plan.
Provide the same existing Neon connection string and application secrets to both API and worker using Render's Environment page. Secrets are never committed here.

## Neon
The application previously logged quota exhaustion. Retaining the existing database does not bypass that limit. Restore Neon quota/compute availability before expecting registration and worker database jobs to succeed. The worker retries startup every 60 seconds while Neon is unavailable.

## OAuth
Update Twitch and Kick developer-console callback/webhook URLs to the current Render API host if they still reference the old host.
