# Phase 5 — SaaS commercialization and customer operations

## Dependency and scope

Phase 5 is stacked on `phase4/production-resilience-security-observability`.
Phase 4 remains an open draft and must pass its security, tenant-isolation, migration and CI gates before Phase 5 can be considered release-ready.

The goal is to make Anti-Bots commercially operable as a multi-tenant SaaS for creators, agencies and streaming teams without representing integrations, billing providers or automated moderation as active until configured and verified.

## Workstreams

### 1. Plans, entitlements and limits
- Define versioned Basic, Professional and Enterprise plan entitlements in server-side configuration/database records.
- Enforce entitlements in backend services, not only by hiding frontend controls.
- Add tenant-level limits for connected channels, protected streams, seats, event retention, API usage and alert history.
- Make limit behavior explicit: block, warn, or allow temporary overage according to plan policy.
- Provide an internal admin override with actor, reason, expiry and audit record.
- Never silently downgrade or delete customer data when a plan changes.

Acceptance:
- Backend tests prove one tenant cannot use another tenant's entitlement or quota.
- Plan changes recalculate effective access deterministically.
- Limit responses are documented and do not expose another tenant's usage.

### 2. Subscription and billing lifecycle
- Implement a provider-neutral subscription state machine: trialing, active, past_due, grace_period, canceled, incomplete and suspended.
- Add webhook signature verification, idempotent event processing, replay protection and tenant-safe subscription mapping.
- Keep payment-provider credentials and customer payment data out of application logs and ordinary tenant APIs.
- Provide billing portal/status UI only when a provider is configured.
- Add sandbox integration tests before enabling any live payment provider.

Acceptance:
- Duplicate/out-of-order billing events cannot regress subscription state incorrectly.
- Billing events are tenant-bound and audited.
- No live charge, refund or subscription cancellation is performed in development/CI.
- If no billing provider is configured, the UI clearly reports setup required and does not imply payment is enabled.

### 3. Customer onboarding and activation
- Build an organization onboarding flow: create workspace, invite teammates, choose plan, register protected channels, connect supported platforms, configure alert preferences and run a safe test.
- Show a readiness checklist with explicit states: not configured, pending authorization, connected, degraded and action required.
- Separate platform authorization from subscription activation and from actual live event delivery.
- Provide sample/demo data only when clearly labeled as demonstration.

Acceptance:
- A new tenant can complete setup without seeing another tenant's resources.
- Onboarding progress persists and can be resumed.
- No integration is labeled active until callback, scopes and event subscription checks pass.

### 4. Usage metering and customer visibility
- Record auditable usage events for protected streams, processed events, alert delivery and team seats.
- Aggregate usage asynchronously with idempotent processing and bounded retention.
- Display current-period usage, plan allowance, forecast/threshold warnings and prior invoices when available.
- Prevent unbounded high-cardinality metrics and avoid exposing raw provider payloads.

Acceptance:
- Metering is idempotent and tenant-scoped.
- Usage totals reconcile against source events in tests.
- Customers can understand which limit they are approaching and what happens next.

### 5. Customer trust, data rights and support operations
- Add tenant-controlled export and deletion request workflows with confirmation, authorization and audit history.
- Define retention schedules for webhook receipts, moderation events, audit logs and security telemetry.
- Provide a support diagnostics bundle that excludes secrets, tokens, raw private messages and unnecessary personal data.
- Add customer-facing incident/status messaging and an internal support escalation record.
- Document service boundaries, supported platform capabilities, known limitations and response expectations.

Acceptance:
- Export/deletion requests cannot cross tenant boundaries and are auditable.
- Retention jobs are dry-run tested before production activation.
- Support bundles are redacted by automated tests.
- Platform capability claims match verified API permissions and provider approval.

## Commercial readiness gates

- Phase 4 security and resilience gates must pass first, including cross-tenant tests, backend image scan, token lifecycle checks and migration reconciliation.
- Vercel account-level deployment restrictions must be resolved and deployment health verified before production activation.
- A payment provider must be configured in sandbox and pass signature/idempotency tests before the billing UI can be presented as operational.
- Pricing, tax, refund, cancellation, privacy and terms policies require owner approval before launch.
- No production payment credentials, live charges, customer-data deletion, database migration, merge or deployment are authorized by this plan.

## Work sequence

1. Inventory existing organization, plan, subscription, usage and onboarding models/routes.
2. Design entitlements and subscription state transitions with tests before wiring UI.
3. Implement metering and idempotent billing-event handling.
4. Build onboarding and account/billing visibility around verified backend states.
5. Add export/deletion, retention and redacted support workflows.
6. Run cross-tenant, billing sandbox, security, accessibility and end-to-end tests.
7. Request release approval only after Phase 4 gates and the commercial readiness gates are satisfied.

## Definition of done

Phase 5 is ready for review when plan enforcement, subscription state, metering, onboarding, data-rights workflows and customer-facing status are implemented with passing tests; all provider capabilities are accurately labeled; and Phase 4 release blockers are closed. Creating a pricing screen or passing CI alone does not constitute a commercially ready SaaS.


## Implementation progress (2026-12-06)

The first backend increment is committed on `phase5/saas-commercialization`:

- Added versioned Basic / Professional / Enterprise entitlement defaults in `backend/app/services/saas/entitlements.py`.
- Added tenant-authenticated `GET /api/v1/saas/overview`, which reports plan allowances, active seats, registered channels, monthly event usage and explicitly reports billing as `setup_required`.
- Added a server-side channel allowance check to `POST /api/v1/streams`. The tenant row is locked while the quota is checked to serialize concurrent channel creation.
- Added a provider-neutral subscription state transition function and unit tests. It performs no payment-provider calls and does not persist subscriptions.
- Added unit tests for plan resolution and state transitions.

### Remaining work before this increment is complete

- The current channel limit check covers `POST /streams`; the channel watch/monitor creation path and other resource creation paths still need the same enforcement.
- Seat and monthly-event allowances are displayed but not yet enforced.
- Plan defaults are technical starting values only; commercial pricing and final allowances require owner approval.
- Subscription state is currently a pure transition contract, not a persisted subscription record. Signed billing webhooks, durable idempotency, event ordering and sandbox provider integration remain unimplemented.
- Customer onboarding persistence/UI, data export/deletion, retention jobs and redacted support bundles remain pending.
- No database migration, production payment setup, deployment or merge has been performed.

The Phase 4 backend image scan is still a release blocker: the latest scan no longer reports the prior setuptools HIGH finding, but reports two HIGH Python package metadata findings (`jaraco.context` CVE-2026-23949 and `wheel` CVE-2026-24049). The API and worker image scan must pass before release readiness can be claimed.
