# Phase 7 — Incident response, case management and operational workflows

## Dependency and release boundary

Phase 7 is a planning and implementation branch stacked on `phase6/threat-intelligence-detection-quality`. It does not merge Phase 6, Phase 5 or earlier work.

Phase 6 is not yet complete: analyst feedback, expiring suppressions, bounded campaign correlation, shadow evaluation and the investigation UI remain outstanding. The current CI run has passed the frontend, Spring, deployment-tools and backend test/audit/compile stages, but the backend worker image build and final image scan/Prometheus validation were still running at the time this plan was written.

Phase 4 tenant-isolation/security gates and Phase 5 quota/billing entitlements remain release prerequisites. The known Alembic baseline/schema inconsistency must be reconciled before any production migration.

No production deployment, migration, external integration activation, destructive action or customer-data change is authorized by this plan.

## Goal

Provide a tenant-safe operational workflow that turns validated alerts and explainable findings into traceable incidents, supports human-led investigation and response, and produces auditable closure and customer-facing reports.

The system must distinguish an alert, an investigation and a confirmed incident. A risk score alone must never create an automatic enforcement action.

## Workstreams

### 1. Incident lifecycle and case records
- Define explicit states: new, triaged, investigating, contained, resolved, false_positive and closed.
- Create a tenant-scoped incident record linked to one or more alerts/findings.
- Record severity, category, owner, timestamps, SLA target, resolution reason and immutable lifecycle history.
- Support deduplication/linking of related alerts without deleting source evidence.

Acceptance:
- Every read and mutation is tenant-scoped and role-authorized.
- State transitions are validated and audited.
- Repeated requests are idempotent; closed cases cannot silently reopen or overwrite their history.

### 2. Investigation timeline and evidence custody
- Build a chronological timeline from alerts, findings, analyst feedback, platform connection status, webhooks and moderation audit events.
- Store evidence references and integrity digests, not unnecessary raw secrets or private chat payloads.
- Track evidence source, observed time, ingestion time, schema version and access history.
- Redact sensitive values in exports and support views.

Acceptance:
- Evidence records are append-only; corrections are represented as new events.
- Tenant users cannot read evidence belonging to another tenant.
- Evidence export is permission-checked, scoped and auditable.

### 3. Human-approved response playbooks
- Provide configurable, non-executing response recommendations for common cases: bot spike, spam campaign, malicious link, suspicious raid and compromised integration.
- Separate proposed action, required permissions, platform capability, human confirmation and provider result.
- Require explicit confirmation for timeout/ban or other destructive actions.
- Record rejected, failed, expired and successful actions without claiming provider success prematurely.

Acceptance:
- No playbook executes destructive actions automatically.
- Actions require tenant permission, current platform connection and official API support.
- Duplicate submissions cannot repeat an action unintentionally.

### 4. SLA, assignment and collaboration
- Assign incidents to a tenant team member or queue.
- Add internal notes, handoff records, due dates, escalation policies and acknowledgement timestamps.
- Provide configurable SLA policies by plan only after Phase 5 entitlements are fully enforced.
- Avoid exposing internal notes in customer reports unless explicitly marked shareable.

Acceptance:
- Every collaboration object is tenant-scoped and permission-checked.
- SLA calculations use UTC timestamps and documented business-calendar rules.
- Escalations are idempotent and rate-limited.

### 5. Reports and customer communication
- Generate incident summaries, timeline, affected assets, actions taken, evidence references and closure rationale.
- Provide PDF/CSV exports with tenant branding only after access control and redaction checks.
- Distinguish observed facts, analyst conclusions and heuristic recommendations.
- Avoid unsupported claims about threat attribution, accuracy or regulatory compliance.

Acceptance:
- Exports cannot include another tenant's records or secrets.
- Every export is logged with requester, scope and timestamp.
- Reports preserve the distinction between detected, suspected and confirmed incidents.

### 6. Operational readiness
- Add metrics for open incidents, acknowledgement/triage time, resolution time, backlog and action outcomes with bounded-cardinality labels.
- Add health checks for queues, notification delivery and scheduled SLA jobs.
- Define retention and deletion behavior in coordination with Phase 5 customer data controls.
- Document backup/restore and incident recovery procedures.

Acceptance:
- Metrics and logs contain no raw secrets or high-cardinality customer identifiers.
- Background jobs are retry-safe and observable.
- Retention is enforced only after approved policy and tested recovery.

## Implementation sequence

1. Inspect existing Alert, Attack, AuditLog, tenant-role and notification models; document reusable fields and migration risks.
2. Agree on an additive incident schema and state machine; add pure transition logic and tests first.
3. Add tenant-scoped API endpoints with negative cross-tenant authorization tests.
4. Add timeline/evidence references and append-only audit events.
5. Add analyst UI for assignment, triage, notes and case status.
6. Add human-approved playbook recommendations, preserving existing official-platform action boundaries.
7. Add scoped reports/exports, redaction tests and audit logging.
8. Add operational metrics, job retry tests and recovery documentation.

## Release gates

- Phase 6 finding schema and analyst feedback contract must be stable before incidents depend on them.
- Phase 4 tenant isolation, session security, audit completeness and backend image scans must pass.
- Phase 5 channel/seat/event entitlements must be enforced before incident storage and job workloads are enabled for paying tenants.
- Alembic baseline/schema conflicts must be reconciled and migration rehearsed on clean and restored databases.
- No automatic bans/timeouts, no cross-tenant evidence access, no unapproved threat-feed sharing.
- No production migration or deployment until CI, security scans, tenant isolation tests, sandbox action tests and rollback procedures pass.

## Definition of done

Phase 7 is ready for review when incident lifecycle, tenant-safe evidence timeline, human-approved response workflow, assignment/SLA, redacted exports and operational monitoring are implemented with passing tests. No destructive action occurs without explicit authorization and audit.

## Initial progress

- Created branch `phase7/incident-response-case-management` from the Phase 6 branch.
- Added this implementation and acceptance plan only.
- No application code, database schema, migrations, deployment configuration or production resources have been changed in Phase 7 yet.

## Implementation progress — 2026-12-06

Implemented on this branch:
- Added a pure case lifecycle state machine with explicit allowed transitions and terminal closure.
- Added tenant-scoped case API endpoints for creation, listing, details, state changes, assignment, internal/customer-visible notes, evidence references, timeline, recommendations, response decisions and a redacted JSON report.
- Reused the existing Incident, Stream, User and AuditLog tables. Case events are appended to tenant-scoped audit records; no new database tables or migrations were introduced.
- Evidence references receive a SHA-256 digest over their canonical metadata. The API stores references rather than uploading or copying raw evidence payloads.
- Response recommendations are advisory-only. Recording an approval/rejection does not execute bans, timeouts or platform API calls.
- Registered the new router and added Phase 7 to CI branch triggers.
- Added unit tests for valid transitions, terminal closure, invalid states, legacy status mapping and non-executable recommendations.

Known limitations / remaining implementation:
- The existing schema does not yet have dedicated incident assignment, SLA, evidence, or collaboration tables; these are represented as append-only AuditLog events for this additive first increment.
- The JSON report is not a signed PDF/CSV export. Evidence reference strings are internal-only and are not included in the customer report.
- SLA due-date scheduling, acknowledgement timers, escalation policies, notifications and an analyst-facing frontend are not implemented in this increment.
- Response decisions are recorded but do not execute provider actions. Provider-specific capability verification and a separate explicit confirmation workflow remain future work.
- Cross-tenant API integration tests, full CI, dependency/image security scans and Prometheus validation must pass before this phase is considered ready.
- Phase 4 security, Phase 5 entitlements, Phase 6 completion and Alembic baseline reconciliation remain independent release gates.
- No production migration, deployment, merge or external moderation action was performed.

### Follow-up: CI remediation and analyst workspace

- Reviewed backend CI run 557's predecessor failure: backend tests, import validation, Python dependency audit and API/worker image builds passed; Trivy failed the runtime image scan with Debian 13 OS findings (58 HIGH) and stale Python metadata findings for `jaraco.context` and `wheel` (2 HIGH). Prometheus validation was skipped because the image scan failed.
- Updated both API and worker Dockerfiles to upgrade Debian runtime packages and explicitly upgrade/verify the runtime `wheel` and `jaraco.context` distributions, in addition to the existing setuptools remediation.
- Added a Spanish-language analyst workspace at `/dashboard/cases` with incident queue, severity/state summary, case creation, lifecycle controls, internal/customer-visible notes, evidence references, advisory response decisions and chronological timeline.
- Added navigation entry and typed frontend API methods for the case endpoints.
- Tightened customer report projection to include only approved event types and fields; it omits assignment and response-decision internals, internal notes, evidence reference URIs and analyst state-change reasons.
- CI reruns are queued/in progress for the new commits. The security fix is a candidate remediation only until both API and worker image scans complete successfully.
