# Phase 3 — Connection lifecycle and webhook delivery ledger

## Scope

This phase introduces the persistence contract for integration health and durable webhook receipt tracking, and wires the Twitch/Kick webhook intake and Twitch/Kick/YouTube OAuth lifecycle to these records. It does not claim that production schema migrations have been applied.

## Platform connection lifecycle

`platform_connections` is tenant-scoped and uniquely identifies an external account by tenant, provider and provider account ID. The seven states are:

| State | Meaning |
|---|---|
| `not_configured` | Provider credentials or account setup are absent |
| `pending_authorization` | OAuth authorization has started but has not completed |
| `connected` | Credentials are present and the latest verification succeeded |
| `degraded` | The connection exists but a capability or provider check is temporarily failing |
| `reauthorization_required` | Provider rejected/expired credentials or required scopes |
| `disconnected` | The tenant or user explicitly disconnected the account |
| `error` | A non-recoverable setup or provider error needs operator attention |

Only status, granted scopes, provider account identity, expiry/check timestamps and non-secret metadata are stored. OAuth access and refresh tokens remain in the existing encrypted token store; they are not duplicated in this table.

## Webhook delivery ledger

`webhook_deliveries` stores a durable receipt with:
- provider and provider delivery ID;
- required provider-scoped idempotency key;
- event type, optional tenant/stream association and SHA-256 payload digest;
- processing state, attempt count, receive/process timestamps, retry time and sanitized error code.

Unique constraints on `(platform, idempotency_key)` and `(platform, delivery_id)` make duplicate claims detectable across API instances. Raw payloads and authorization headers are deliberately not stored in this ledger.

Delivery states: `received`, `processing`, `processed`, `retrying`, `failed`, `ignored`, and `dead_letter`.

## Safety and rollout

- Unknown/unmatched deliveries may be recorded without tenant or stream association; once a stream is resolved, the receipt can be associated with its tenant.
- All reads and state changes exposed to tenants must filter by `tenant_id`; provider delivery IDs are not authorization credentials.
- Duplicate unique-key conflicts must be treated as already claimed, not as a reason to process the same event twice.
- Twitch EventSub notifications and Kick webhook deliveries now claim this ledger after signature/timestamp verification. Duplicate final or active deliveries are acknowledged without repeating intake; failed deliveries can be retried, abandoned processing claims are reclaimable after a five-minute lease, and receipts move to dead-letter after ten attempts.
- Kick receipts are marked processed once the signed event has been persisted and handed to the durable Kick event queue; this is intake/dispatch completion, not proof that a moderation action was executed.
- Twitch/Kick/YouTube OAuth callbacks now upsert tenant-scoped connection status, scopes, token expiry and non-secret capability metadata; status endpoints expose lifecycle details only to the authenticated tenant, and disconnect endpoints mark the corresponding connection disconnected.
- `GET /api/v1/webhooks/deliveries` provides tenant-filtered receipt history with status, attempts and timestamps; it never returns payload bodies or payload hashes.
- TikTok LIVE remains explicitly unavailable without an approved official API capability; this schema does not imply that TikTok is connected or that its moderation actions are active.
- OAuth errors before provider identity is known do not create a fake account record. A pending-authorization UI transition is still a follow-up.
- The current application still has legacy startup DDL and an unreconciled Alembic baseline. These new tables are additive ORM metadata, but production schema rollout is blocked until a versioned migration is tested against both a clean database and a restored schema copy.
- No production migration, OAuth token change, webhook replay or deployment is performed by this PR.
