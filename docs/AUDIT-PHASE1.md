# Phase 1 — Architecture and Security Audit

Date: 2026-12-06. Scope: repository at commit `da32196` (main). Everything below was
observed in the checked-out code or produced by running the listed commands. Items marked
**not verified** were not inspected or could not be reached from the audit environment.

## 1. Baseline (before any change)

| Check | Result |
|---|---|
| Backend tests (Python 3.11, Weka wrapper excluded) | 274 passed, 3 failed, 1 skipped |
| Frontend typecheck | clean |
| Frontend lint | 0 errors, 2 warnings (`BotRegistryPanel` unused import, `WebSocketContext` hook dep) |
| Frontend production build | passes, 28 routes |
| Frontend tests | 6/6 pass when run by glob; `npm test` fails on Node 22 only (`node --test tests` is read as a module path). CI pins Node 20. |
| Live API / frontend health | **not verified** (production URLs are outside the audit network allowlist) |

## 2. After Phase 1 fixes (branch `audit/phase1-compliance-fixes`)

Backend: **277 passed, 0 failed, 1 skipped** (includes 1 new guard test).

## 3. Findings fixed in this phase

1. **Private Kick endpoints (compliance).** `KickPlatformAdapter.fetch_viewers` called
   `kick.com/api/v2/channels/...` and `web.kick.com/.../active-chatters` with browser-spoofed
   `User-Agent`/`Origin`/`Referer` headers. Removed; Kick chat participants now come only from
   verified `chat.message.sent` webhooks. Guard test `test_source_contains_no_private_platform_endpoints`
   fails the build if a banned hostname reappears under `backend/app`.
2. **YouTube stale live id (functional bug).** When the cached `live_video_id` had ended, the
   adapter returned "offline" without searching for a newer stream, so a channel could stay
   offline in the platform after its next broadcast started. It now falls through to discovery.
3. **Stale test doubles.** `FakeYouTubeClient` lacked `get_video_statistics`; the screening fake
   lacked the `registry_verdicts` parameter.

## 4. Open findings (not yet fixed)

| # | Severity | Finding | Evidence |
|---|---|---|---|
| A | High | Backend cannot run as a Vercel Python function as built: installed dependencies are about 630 MB (Vercel's limit is about 250 MB unzipped). `vercel.json` only runs `compileall` for the API project, so the build does not prove it deploys. | `du` of a clean 3.11 install without Weka |
| B | High | Serverless-incompatible runtime assumptions: `main.py` lifespan runs `create_all` + ad-hoc DDL on every cold start, an embedded arq worker, and an infinite channel-monitor loop. Vercel will not keep these alive. No cron configuration exists. | `main.py` lifespan, `infrastructure/database/migrations.py` |
| C | High | No plan/entitlement enforcement anywhere in the backend. No `Organization`, membership, plan or subscription models. | grep of `api/`, `services/`, `models.py` |
| D | High | AI assistant has no prompt-injection handling for chat messages or other untrusted event text. | grep of `services/assistant/` |
| E | Medium | Schema management is split between `create_all`, startup DDL and only 3 Alembic files (002–004; no 001). Not a safe migration story for Neon. | `backend/alembic/versions` |
| F | Medium | Missing tables from the required list: detection rules, behavioral observations, threat indicators, suspicious-account assessments, bot-network clusters, attack predictions, moderation actions, platform connections, webhook deliveries, detection model versions. Some data may live in MongoDB (`threat_intel_engine/mongo_store.py`, `viewer_flow/mongo_store.py`); Mongo is optional and not part of the stated Vercel + Neon stack. Needs a decision. | `models.py` has 21 models |
| G | Medium | `.env.example` documents `TIKTOK_SESSION_ID` (a session cookie). The code path is disabled and a test forbids scraping, but the variable invites the practice. Remove it. | `.env.example` |
| H | Medium | Default `redis_url` in `config.py` embeds a literal password. A validator exists at line 319; confirm it rejects the default in production. | `core/config.py:81` |
| I | Low | Third-party bot lists (`twitchinsights`, `twitchbots_info`) are public lists of unofficial origin. They are not private Twitch endpoints, but their terms and accuracy need review before being used for enforcement. | `integrations/` |
| J | Low | `npm test` breaks on Node 22; 2 lint warnings. | see baseline |

## 5. Already in place (verified present, depth not audited)

CSRF middleware, security gateway, rate limiter, replay protection, security headers, trusted hosts,
Twitch and Kick webhook HMAC verification (`hmac.compare_digest`), encrypted OAuth tokens, refresh
token rotation tests, tenant-isolation tests for alerts, bans, streams and viewer flow, TikTok
LIVE explicitly reported as unavailable, CodeQL / dependency scan / secret scan workflows,
Redis-stream event pipeline with idempotency tests, 22 dashboard pages.

## 6. PR #33

`feature/streaming-threat-defense`, **open, not merged**, 16 files (+1318 / −2): URLhaus, Feodo and
Spamhaus DROP feeds with attribution and expiry, Twitch/Kick event correlation, raid-vs-chatter
baseline using the median, tenant-scoped incidents and alerts, timeout/ban through official APIs.
Main does not contain it. Its code was not reviewed in this phase.

## 7. Decisions (owner, 2026-12-06)

- **API hosting: slim API for Vercel.** Split a lightweight ingest/read API for Vercel Functions
  (no scikit-learn/scipy/pandas/Weka/Celery in its bundle) plus Vercel Cron for scheduled work;
  heavy ML scoring and long-running workers must run outside Vercel functions (external queue or
  worker) and are called asynchronously. Consequence: finding A and B are fixed by this split, not
  by shrinking the current monolith.
- **Data stores: keep MongoDB for high-volume events.** Entities, audit, billing and tenancy go to
  Neon PostgreSQL with Alembic. Mongo remains required for event data, so `MONGODB_URI` becomes a
  documented production dependency and tenant scoping must be enforced in every Mongo query.

## 8. Proposed plan

1. Phase 2 (independent of hosting): detection tests and hardening using synthetic data, including
   false-positive cases. Review and rebase PR #33 first.
2. Phase 2: adapt PR #33 detectors, add viewbot / follow-bot / spam / raid / link tests with
   synthetic data and false-positive cases.
3. Phase 3: connection-status model with the seven required states; webhook delivery table with
   idempotency keys.
4. Phase 4–6 as in the master prompt, each behind simulation mode with confidence thresholds.
5. Phase 7: Organization, membership, plan and entitlement tables with a backend dependency that
   gates features; billing stays disabled until provider credentials exist.
6. Phase 8: real Alembic baseline, CI gates, deployment checks.

## 9. Blockers

- **No push access.** The Claude GitHub App is not installed on `NlsG09201/Anti-Bots`, so nothing can
  be pushed, opened as a PR, or deployed from this session. Work is committed locally only.
- **Production unreachable from here**, so health, OAuth callbacks and Vercel logs cannot be checked.
- **Platform credentials and approvals** (Twitch, Kick, Google, TikTok Login Kit, Stripe or other
  payment provider, Neon connection string) are not available to this session.

## 10. Phase 2 — PR #33 review and detection hardening

PR #33 (`feature/streaming-threat-defense`) is based directly on main's tip (`da32196`) and
already contains its own versions of the Kick private-endpoint removal and the YouTube stale
live-id fix (`39f9f84`, `4773d88`). Those two fixes in section 3 therefore overlap with it; this
branch is stacked on PR #33 and keeps PR #33's implementation.

Defects found in PR #33 and fixed on `phase2/streaming-defense-hardening`:

1. **Application could not start.** `channel_monitor.py` had an `async with` with no body
   (`ed74fbb`), so `app.main` raised `IndentationError` and no backend test could be collected.
   Fixed; the last viewer-sample call is also wrapped in a savepoint like its siblings.
2. **Scorer calibration.** Two of PR #33's own tests failed once the app imported. A viewers-to-chat
   ratio alone scored a 7% audience rise as suspicious (false positive in lurker-heavy channels);
   corroborated spam (heavy duplication + known-bot matches + malicious link) scored only 51.
   The ratio now needs a real spike (>= 2x); spam weight scales with intensity; three or more
   independent signals add a visible `corroboration` signal.
3. **Untrusted input crashed the scorer.** Non-numeric or NaN event fields raised `ValueError`.
   They now count as 0.
4. **Frontend lint error** in `streaming-defense/page.tsx` (setState inside an effect). Main had
   0 lint errors; PR #33 introduced 1.

Added: 22 synthetic scenario tests (`test_detection_scenarios.py`) and the private-endpoint guard.

Results on this branch: backend 306 passed, 1 skipped, 0 failed; frontend typecheck clean, lint 0
errors / 2 warnings, build passes (30 routes).

Still open from section 4: A, C, D, E, F, G, H. Finding B is partly addressed by PR #33's
`1d57ad8` (serverless-safe init); not yet verified against Vercel.

Calibration note: the score weights are heuristics set by judgment, not fitted to labeled data.
Treat the thresholds as defaults to tune per channel, not as measured accuracy.
