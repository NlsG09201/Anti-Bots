# Phase 4 — Production resilience, security assurance and observability

## Starting point

Phase 4 is based on the Phase 3 branch `phase3/connection-lifecycle-webhook-ledger-v2`.
Phase 3 remains an open draft PR and is not merged. This phase must not be treated as a production release.

The current code already contains several security and operations primitives:
- `SecurityGatewayMiddleware` applies request-size/query bounds, header validation, client-IP handling and rate limiting.
- `SecurityHeadersMiddleware` adds browser security headers.
- `/health` and `/readyz` are present; readiness includes database availability.
- Prometheus request counters and latency histograms are declared.
- `AuditLog` exists and is used by selected workflows.
- Tenant identifiers are present in core domain models and authorization paths.

These are implementation starting points, not evidence that every route, environment or tenant boundary has been fully verified.

## Phase 4 objectives

### 1. Tenant isolation assurance
- Inventory every tenant-owned API resource and mutation.
- Verify list, detail, update, delete, export, background-job and webhook-history paths scope reads and writes by the authenticated tenant.
- Add cross-tenant negative tests for IDs supplied in URL, query, body and webhook metadata.
- Ensure worker jobs carry an explicit tenant context and reject ambiguous/missing ownership.
- Never treat provider delivery IDs, stream IDs or UUID secrecy as authorization.

Acceptance:
- A tenant A identity cannot read or mutate tenant B records through any covered endpoint.
- Tests cover both successful same-tenant access and denied cross-tenant access.
- No test relies only on random UUIDs as a security boundary.

### 2. API abuse controls
- Review middleware registration and ordering so request limits, trusted-host, CORS, CSRF and authentication are consistent.
- Verify distributed rate limits use a trusted client identity and document the local fallback's per-process limitation.
- Add endpoint-specific policies for login, registration, token refresh, OAuth callbacks, webhook intake and expensive analytics.
- Return stable 429 responses with bounded Retry-After values; never expose internal exception details.
- Add tests for malformed Content-Length, oversized bodies, spoofed forwarding headers and Redis outage behavior.

Acceptance:
- Security middleware is registered once in a documented order.
- Auth and high-cost routes have explicit limits and regression tests.
- Redis degradation behavior is intentional, observable and tested.

### 3. Session and credential lifecycle
- Review refresh-token rotation, replay detection, revocation and logout semantics.
- Verify password reset, MFA and account disablement invalidate relevant sessions.
- Verify OAuth disconnect/revocation clears or disables the encrypted provider credential and updates the Phase 3 connection state.
- Ensure logs and API responses never include passwords, access/refresh tokens, authorization headers, webhook signatures or raw sensitive provider payloads.

Acceptance:
- Refresh-token replay and revoked-token tests pass.
- Disconnect and reauthorization transitions are covered for supported providers.
- Secret-leak tests inspect representative logs and API error responses.

### 4. Observability and operational recovery
- Make liveness and readiness semantics explicit; readiness must fail when required dependencies are unavailable, while optional dependencies are reported separately.
- Expose bounded-cardinality metrics for API latency/errors, queue depth/age, webhook outcomes, worker heartbeats and platform connection health.
- Do not use tenant IDs, user IDs, stream IDs, raw paths or provider delivery IDs as Prometheus labels.
- Add structured correlation IDs across API request, webhook receipt and worker job; avoid logging raw payloads.
- Define retry/backoff, dead-letter inspection and operator recovery procedures.

Acceptance:
- Metrics have bounded label cardinality and tests prevent identifiers from becoming labels.
- Readiness/dependency tests cover DB and Redis up/down scenarios.
- A failed worker or stale queue can be detected without claiming that a moderation action ran.

### 5. Auditability of moderation
- Record who requested, approved and executed each moderation action, target, provider, result, timestamp and correlation ID.
- Keep detection recommendations separate from executed actions.
- Do not auto-ban as part of this phase; destructive moderation remains explicit-confirmation only.
- Tenant-filter all audit queries and redact credentials and unnecessary personal data.

Acceptance:
- Each supported moderation mutation creates a tenant-scoped audit record.
- Tests verify actor, tenant, outcome and redaction.
- Failed or merely proposed actions are not recorded as successful execution.

## Release gates and known blockers

- Phase 3 PR #39 and Phase 2 PR #35 are still open draft PRs; do not merge either as an implicit part of Phase 4.
- CI run #503 completed with frontend and deployment-tools jobs successful. Backend dependency audit, import-graph lint, Python compilation, the full backend test step, and both backend image builds succeeded. The backend image vulnerability scan failed.
- The scan reported HIGH `setuptools 70.3.0`, CVE-2025-47273 (fixed version reported by the scanner: 78.1.1). A remediation is now committed to both backend Dockerfiles: stale setuptools package metadata is removed from the runtime site-packages, `setuptools==80.9.0` is force-installed after copying application dependencies, and the resulting version is asserted during image build. This is a proposed fix, not yet verified; the next CI run must pass Trivy on both API and worker images. The scan also reported OS-package findings, which must be triaged from the new scan output.
- Vercel deployment checks were previously blocked by an account-level provider restriction. Do not claim a deployment or live integration test until provider checks and production health checks succeed.
- The Alembic history has a missing/inconsistent baseline and a legacy schema conflict. Do not run production migrations. First reconcile the migration chain and validate it against a clean database and a restored schema copy.
- No production secrets, OAuth credentials, webhook replay, production database writes, migration, merge or deployment are authorized by this phase plan.

## Work sequence

1. Baseline and map existing middleware, tenant-owned routes, token lifecycle, audit coverage and worker context.
2. Add regression tests before changing security behavior.
3. Implement tenant isolation and auth/session fixes in small independently testable commits.
4. Add bounded observability and recovery tests.
5. Complete the moderation audit trail and operator runbook.
6. Resolve the backend image vulnerability scan with a verified base-image/package fix, then re-run the complete CI matrix, security scans and migration validation; only then request review for release.

## Definition of done

Phase 4 is ready for review only when all acceptance criteria above are backed by passing tests, all CI/security scans are green, migration validation is complete, and deployment-provider restrictions are resolved. A green build alone is not production readiness.
