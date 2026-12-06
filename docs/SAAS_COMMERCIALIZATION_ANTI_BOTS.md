# Anti-Bots SaaS commercialization — first release

This increment adds tenant-scoped plan visibility and a server-side channel quota.

## Plans (technical defaults; not final pricing)

| Plan | Channels | Seats | Monthly events |
|---|---:|---:|---:|
| Basic | 1 | 1 | 10,000 |
| Professional | 5 | 5 | 100,000 |
| Enterprise | 25 | 25 | 1,000,000 |

Plan selection is stored under `tenants.settings.saas.plan`. Unknown or missing plan values fail closed to Basic. Existing tenant data is preserved; plan enforcement does not delete or downgrade existing channels.

## Enforcement status

- Channel creation through both the direct stream endpoint and channel-watch workflow is checked server-side while holding the tenant row lock.
- Seat and monthly event usage are displayed as informational values only. Seat invitations and monthly event hard limits are not yet implemented.
- The subscription state machine is provider-neutral and is not persisted.
- Billing remains `setup_required`; no payment provider, checkout, live charge or refund is enabled.

## Customer-facing capabilities already in the product

The existing tenant-scoped platform includes alert and attack triage, stream/channel inventory, user roles, incident management routes, security and threat dashboards, and report/analytics views. Integrations must remain labeled configured/connected only when provider authorization and delivery are verified.

## Release gates still required

Before advertising paid plans or activating billing, complete seat/event metering, persisted subscription records, signed and idempotent billing webhooks, customer onboarding/invitations, export/deletion workflows, retention controls, pricing approval, and cross-tenant integration tests. Keep the existing Neon database and credentials; no schema migration is required by this increment.
