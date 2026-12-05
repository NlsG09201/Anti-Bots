# Anti-Bots — SaaS release and subscriptions roadmap

**Target preparation date:** 2026-12-05  
**Branch:** `release/2026-12-05-external-users`

## Release objective

Prepare the application for external streamer/customer accounts while keeping tenant data isolated, limiting privilege escalation, and preserving the current platform integrations. A release is not considered production-ready until CI, database readiness, OAuth, webhook delivery, and smoke tests pass.

## Access model

| Role | Scope | Capabilities |
| --- | --- | --- |
| `super_admin` | Whole service | Global operations, tenant support, platform configuration, security review, role governance |
| `admin` | Own tenant | Manage tenant users, streams, integrations, moderation settings and reports |
| `analyst` | Own tenant | Review detections, evidence, incidents and analytics |
| `streamer` | Own tenant | Connect channels, monitor streams, configure approved moderation actions |
| `viewer` | Own tenant | Read-only dashboards and reports |

- Public self-registration must always create a `streamer`, never an `admin`.
- Roles are not subscription plans. Paying for a plan must never grant administrative privileges.
- All user, stream, event, integration and report queries must remain tenant-scoped.
- Privileged accounts should enable MFA before production use.
- Role assignment must be performed only after verifying the account identity. The SQL bootstrap script is intentionally manual and aborts if either identity is missing, duplicated, or resolves to the same account.
- The requested mapping is: `nelsondavid1954@gmail.com` → `super_admin`; `NlsGamerTV` → `admin`. The bootstrap also downgrades all other existing `admin`/`super_admin` accounts to `streamer`. Verify that `NlsGamerTV` is the exact application username before running the bootstrap SQL.

## External-user onboarding

1. Public registration creates a tenant and a least-privilege `streamer` user.
2. User signs in and completes account security setup.
3. User connects Twitch/Kick/YouTube/TikTok using the provider's OAuth flow.
4. User selects a channel and explicitly enables monitoring.
5. The application provisions only the provider subscriptions/scopes supported by that channel.
6. Dashboard, alerts, detection history and moderation are scoped to that tenant.
7. Tenant administrators can invite/manage users within their tenant; only service super-admins can perform global support operations.

## Detection and integrations

- Twitch EventSub: follow v2 and raid v1; preserve source/target broadcaster IDs and raid viewer count.
- Follow/raid bursts are risk signals, not proof by themselves. A normal single raid must not trigger an attack classification.
- Twitch raid notifications do not disclose the identities of every viewer in the raid; correlate raid counts with viewer-flow, chat, join timing, known-bot registries and other available evidence.
- TwitchInsights and TwitchBots.info are enrichment sources; a known bot account may be a legitimate moderation/chat bot and must not be auto-banned based on registry membership alone.
- AbuseIPDB, Spamhaus and abuse.ch are IP/IOC reputation enrichment only, not viewer-account databases. Respect API quotas, data licensing, privacy and retention.
- Keep automated bans disabled by default; use alert/quarantine/review until confidence and false-positive rates are validated.

## Subscription system — future update (not enabled in this release)

### Proposed plans (feature/limits to be finalized after usage and cost measurements)

| Plan | Intended user | Proposed entitlements |
| --- | --- | --- |
| Free | Trial and small streamers | One channel, basic alerts, limited event retention |
| Creator | Individual creators | More channels, realtime detection, longer history |
| Pro | Professional streamers | Advanced analytics, custom rules, integrations and exports |
| Agency | Teams/agencies | Multi-user seats, multiple channels, consolidated SOC and priority support |

Do not publish prices or promise quotas until infrastructure and provider costs have been measured.

### Data model to add

- `plans`: stable plan key, display name, active flag, feature/limit definition, version.
- `subscriptions`: tenant, provider, provider customer/subscription IDs, status, current period, trial and cancellation timestamps.
- `subscription_items` or entitlements: feature key, limit, effective period and override source.
- `usage_records`: tenant, meter, quantity, event window, idempotency key.
- `billing_webhook_events`: provider event ID, signature validation result, processing state and timestamps.

### Billing lifecycle

1. Select a plan and create a checkout session through the chosen provider.
2. Verify signed billing webhooks server-side; never trust a browser redirect as payment confirmation.
3. Process webhook events idempotently and update subscription status/entitlements.
4. Support trial, active, past-due, paused, canceled and expired states.
5. Apply feature limits in backend services, not only in frontend UI.
6. Add invoices/receipts, cancellation, plan changes, grace periods and customer portal.
7. Reconcile provider state periodically and audit every entitlement change.

### Provider evaluation

Evaluate Stripe and Colombia-supported providers such as Mercado Pago or Wompi for recurring payments, webhook reliability, tax/invoice needs, fees, chargebacks and payout availability. Select only after confirming current commercial terms and account eligibility.

## Release gate for 2026-12-05

- [ ] Review changes on this branch and merge only after code review.
- [ ] Python unit/integration tests and frontend lint/build pass.
- [ ] CI, CodeQL and dependency/security scans complete successfully.
- [ ] Verify registration creates `streamer` and cannot submit a role.
- [ ] Verify tenant A cannot read or modify tenant B resources.
- [ ] Verify role changes are blocked for non-admins and admins cannot grant global roles.
- [ ] Verify Twitch EventSub follow/raid subscriptions and webhook signature/idempotency handling.
- [ ] Verify a legitimate single raid is not classified as malicious.
- [ ] Verify queue/worker, Redis and PostgreSQL readiness.
- [ ] Verify Twitch/Kick/YouTube integrations with test accounts and granted scopes.
- [ ] Verify no secrets are committed and all production environment variables are configured.
- [ ] Deploy only after CI passes and platform quota allows it; confirm deployment READY and run production smoke tests.

## Operational caveats

- Vercel is suitable for the frontend and compatible API routes, but long-running workers, Redis consumers and continuous channel monitoring need a persistent worker/runtime. Do not assume those processes run reliably inside short-lived serverless functions.
- Existing Twitch connections may need the new EventSub subscription to be re-created through the app's subscription flow.
- This roadmap does not activate billing, charge users, create payment credentials or claim a production deployment.
