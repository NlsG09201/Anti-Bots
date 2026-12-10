# Anti-Bots AI

A cybersecurity platform for moderation and activity analysis across live streams. The repository combines a FastAPI API, an independent Spring service, a Next.js frontend, asynchronous workers, and data/observability infrastructure.

## Current architecture

- `backend/`: FastAPI API, security rules, Twitch/Kick/YouTube integrations, OpenAI analysis, PostgreSQL persistence, and background tasks.
- `backend-spring/`: independent Java 21 service, compiled and verified in CI.
- `frontend/`: Next.js application.
- `deploy/`: Render/VPS deployments, containers, and local configuration.
- `infrastructure/`: infrastructure and observability.
- `business-intelligence/`: analytics models, SQL, and artifacts.
- `docs/`: architecture decisions and operational guides.

Kick events are verified and persisted before processing. Redis/arq provides queueing and distribution when Redis TCP is available. Upstash REST supports cache commands, but it does not replace Redis TCP for arq, Redis Streams, or pub/sub. Twitch retains its independent integration.

## Development and verification

Requirements: Python 3.11 for the backend, Java 21 for Spring, Node.js 20 for the frontend, PostgreSQL, and Redis TCP for real-time queue features. Configure variables from `.env.example` in a local file ignored by Git. Replace all example keys and never share environment files.

From the repository root, npm scripts avoid changing directories for common tasks. Install frontend dependencies first with `npm ci --prefix frontend`. For the backend, create the environment used by VS Code and Pylance and install its dependencies:

```bash
uv venv backend/.venv --python 3.11
uv pip install --python backend/.venv/Scripts/python.exe -r backend/requirements.txt -r backend/requirements-dev.txt
```

On Linux/macOS, replace `backend/.venv/Scripts/python.exe` with `backend/.venv/bin/python`.

```bash
npm run dev            # Frontend
npm run lint           # Frontend ESLint
npm run typecheck      # TypeScript
npm run build          # Frontend production build
npm run test:backend   # Backend test suite
npm run stack:up       # Start local PostgreSQL, Redis, API, and worker
npm run stack:down     # Stop the stack without deleting its data
```

For Spring, run `mvn --batch-mode verify` from `backend-spring/`. Vercel installs the frontend with `npm ci` using its lockfile.

CI workflows are defined in `.github/workflows/ci.yml`. Multi-language static analysis uses `.github/workflows/codeql.yml`, and OSV dependency scanning runs on pull requests, merge queues, and weekly in `.github/workflows/dependency-scan.yml`. Both publish results to GitHub Code Scanning when enabled for the repository. The API exposes `/health`; this endpoint confirms that the process responds, but does not independently certify PostgreSQL, Redis, or external provider availability.

To start the local stack with PostgreSQL, Redis, API, and worker without loading Render deployment variables:

```bash
npm run stack:up
```

The API is available at `http://localhost:8000`. `/health` is a liveness check, while `/readyz` checks PostgreSQL and Redis TCP. Compose credentials are for local use only and must be replaced before sharing or exposing these services.

## Deployment

Delivery documentation is available in [Advanced Web Development](project-docs/DESARROLLO-WEB-AVANZADO.md), [Power BI Analytics](project-docs/POWERBI-ANALYTICS.md), [Final Methodological Report](project-docs/INFORME-METODOLOGICO-FINAL.md), and [Academic Delivery](project-docs/ENTREGA-ACADEMICA.md).

- Security reporting and incident response: [SECURITY.md](SECURITY.md).
- Docker: see [deploy/DOCKER.md](deploy/DOCKER.md) for development, tests, staging, and production.
- Render: see `render.yaml` and [docs/OPENAI_SETUP.md](docs/OPENAI_SETUP.md). Configure secrets in the Render dashboard or through the protected import workflow.
- VPS: follow [deploy/vps/README.md](deploy/vps/README.md).
- Platform integrations: [docs/KICK_WEBHOOKS.md](docs/KICK_WEBHOOKS.md) and [docs/PLATFORM_INTEGRATION_AUDIT.md](docs/PLATFORM_INTEGRATION_AUDIT.md).
- PostgreSQL schema and current Alembic boundaries: [docs/DATABASE_MIGRATIONS.md](docs/DATABASE_MIGRATIONS.md).
- PostgreSQL backup and isolated restore: [docs/DATABASE_BACKUP_RECOVERY.md](docs/DATABASE_BACKUP_RECOVERY.md).

Review [docs/ENGINEERING_PROGRESS.md](docs/ENGINEERING_PROGRESS.md) for architecture status, priorities, and outstanding verification work.
