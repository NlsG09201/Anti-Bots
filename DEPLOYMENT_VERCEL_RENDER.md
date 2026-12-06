# Anti-Bots deployment: Vercel + Render + existing Neon

## Architecture

- Vercel hosts the Next.js frontend.
- Render service **Anti-Bots** runs the FastAPI API from `backend/Dockerfile`.
- Render background worker **anti-bots-worker** runs `backend/Dockerfile.worker`.
- Render Key Value **anti-bots-keyvalue** provides native Redis for ARQ and event queues.
- The existing Neon PostgreSQL database is retained. This configuration does not create, migrate, or delete a PostgreSQL database.

## Vercel

The Vercel project root is `frontend`. Set `API_PROXY_TARGET=https://anti-bots-wb2d.onrender.com` for Production, then redeploy. The Next.js rewrite proxies `/api/*` to the Render API. Keep the Render host in the Twitch/Kick developer-console callback and webhook configuration.

## Render

The existing API service is **Anti-Bots** at `https://anti-bots-wb2d.onrender.com`. Keep its existing secrets and database connection unchanged. Set its `REDIS_URL` to the internal connection string from the Key Value instance; never use Upstash REST credentials for ARQ.

The Blueprint defines only the dedicated worker and Key Value resource. Worker credentials and the existing Neon URL are read from the existing API service via `fromService`; no secret values are stored in Git.

The worker uses the smallest available always-on background-worker compute plan (`0.5c-512mb`), which is paid. Do not approve or provision it until its price is reviewed and explicitly accepted. The Key Value resource is on the Free plan (25 MB, no persistence), so Redis queue contents may be lost if that instance restarts.

## Neon quota

A Neon quota-exceeded response prevents DB-dependent registration and background jobs. The worker retries DB initialization once per minute instead of crash-looping. This does not bypass or reset Neon quotas. Restore Neon availability before expecting registration and DB jobs to work.

## OAuth callback URLs

Use the current Render host `https://anti-bots-wb2d.onrender.com` for Twitch and Kick OAuth callbacks and webhook URLs, and update each provider console if it still references the older Render hostname.
