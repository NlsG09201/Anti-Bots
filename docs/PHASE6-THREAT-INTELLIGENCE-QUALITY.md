# Phase 6 — Threat intelligence quality, explainability and analyst feedback

## Dependency and scope

Phase 6 is stacked on `phase5/saas-commercialization`. It is a separate draft and does not merge Phase 5 or earlier phases.

Phase 2 already introduced advisory streaming threat scoring, corroborating signals, synthetic detection scenarios and an explicit no-automatic-ban boundary. Phase 6 must extend that foundation rather than create a second competing scoring engine.

The goal is to improve detection quality and operator trust through explainable findings, analyst feedback, campaign correlation, evaluation against labeled scenarios and tenant-safe intelligence sharing controls.

## Workstreams

### 1. Detection evidence and explainability
- Define a versioned finding schema containing tenant, stream, observation window, risk level, signal identifiers, evidence summaries, confidence/calibration metadata and scorer version.
- Explain why a finding was raised using bounded, non-sensitive evidence; never expose raw private chat content by default.
- Preserve source provenance and distinguish observed facts, heuristic inferences and unavailable signals.
- Keep scores deterministic for identical inputs and scorer versions.

Acceptance:
- Every finding has reproducible signal contributions and a scorer version.
- Missing, malformed or stale inputs cannot increase risk.
- Tenant APIs return only the caller's findings and evidence permitted by policy.

### 2. Analyst feedback and false-positive management
- Add tenant-scoped feedback labels such as confirmed threat, benign activity, needs review and insufficient evidence.
- Capture reviewer, timestamp, reason code and finding version in an append-only audit trail.
- Use feedback to evaluate and propose threshold changes; do not silently alter production thresholds from a single label.
- Add suppression/allowlist workflows with scope, expiry, reason and audit history.

Acceptance:
- Feedback cannot modify or erase original evidence.
- Suppressions are tenant-scoped, time-bounded and auditable.
- Feedback endpoints enforce role permissions and prevent cross-tenant access.

### 3. Coordinated campaign correlation
- Correlate repeated indicators across streams only when policy and tenant boundaries permit.
- Detect bursts, synchronized account behavior and repeated malicious-link indicators using bounded time windows.
- Use pseudonymous, minimized indicators; do not create a global cross-customer identity graph.
- Make correlation output advisory and show the evidence that links events.

Acceptance:
- Correlation jobs are idempotent, bounded and tenant-isolated by default.
- Cross-tenant sharing is disabled unless an explicit, documented consent and privacy review authorizes it.
- Tests cover legitimate raids, organic growth and other benign lookalikes.

### 4. Evaluation and calibration
- Maintain a versioned synthetic and reviewed scenario corpus for bot spikes, spam, follow bursts, raids, organic growth, lurker-heavy channels and malformed inputs.
- Report precision/recall and false-positive rate only when ground-truth labels and adequate sample sizes exist.
- Add threshold comparison and shadow evaluation before promoting a scorer version.
- Record model/rule version, dataset version and evaluation timestamp.

Acceptance:
- CI runs deterministic regression scenarios and score-bound tests.
- No accuracy claim is made from synthetic-only data.
- A new scorer version cannot become active without review and rollback capability.

### 5. Operator workflow and safe response
- Add an investigation view with timeline, evidence, related findings, reviewer notes and resolution status.
- Provide recommended next steps with confidence and official-platform capability status.
- Keep all destructive moderation actions behind explicit human confirmation and permission checks.
- Never automate bans, timeouts or message deletion from a risk score alone.

Acceptance:
- UI clearly separates detection, recommendation and action.
- Every moderation action is independently authorized and audited.
- Unsupported platform capabilities are labeled unavailable or setup required.

## Implementation sequence

1. Inventory the existing Phase 2 scorer, event models, tenant authorization, audit trail and frontend streaming-defense page.
2. Agree on finding/evidence and feedback schemas without creating a competing scoring implementation.
3. Add tenant-scoped feedback and immutable audit records with tests.
4. Add bounded correlation and scenario evaluation.
5. Add explainable investigation UI and shadow scorer comparison.
6. Run cross-tenant, privacy, performance, false-positive regression and official-platform boundary tests.

## Release gates

- Phase 4 tenant isolation, resilience, migrations and security gates remain prerequisites.
- Phase 5 entitlements must be enforced before Phase 6 endpoints or storage consume tenant resources.
- Backend API and worker image scans must pass; current Phase 4/5 scan results include HIGH Python package metadata findings for `jaraco.context` and `wheel`.
- No production deployment, database migration, external threat-intelligence subscription, cross-tenant intelligence sharing or automatic moderation is authorized by this plan.
- External threat feeds may be added only after source licensing, provenance, freshness, abuse resistance and privacy review.
- Any production threshold/model change requires reviewed evidence and rollback plan.

## Definition of done

Phase 6 is ready for review when explainable findings, audited analyst feedback, tenant-safe correlation, scenario evaluation and the investigation workflow are implemented with passing tests. Detection remains advisory, evidence is privacy-minimized, and all moderation actions require explicit authorization.

## Implementation progress (2026-12-06)

First backend increment committed on `phase6/threat-intelligence-detection-quality`:

- Added `backend/app/services/streaming_findings.py`, a pure versioned finding builder that wraps the existing Phase 2 `score_streaming_event` output. It does not create or activate a second scorer.
- Findings carry a stable identifier, schema/scorer versions, bounded observation window, risk/severity/classification, per-signal contribution, source provenance and explicit heuristic-not-calibrated confidence metadata.
- Evidence summaries expose aggregate match counts only; raw usernames, URLs and chat text are not included in the finding envelope.
- `POST /api/v1/streaming-defense/analyze` now returns the explainable finding and stores the minimized finding envelope in new Attack evidence instead of copying raw matched usernames and malicious URLs into that new record.
- Added deterministic and privacy-minimization tests, plus bounds and advisory-only assertions.

### Not implemented yet

- Analyst feedback endpoints and append-only review audit workflow.
- Expiring tenant-scoped suppressions.
- Bounded campaign correlation and idempotent jobs.
- Versioned scenario corpus, shadow evaluation and threshold promotion/rollback.
- Investigation UI and role-specific workflows.
- Tenant quotas for Phase 6 resource consumption.

### Important limitations

- This increment does not migrate or rewrite historical Attack evidence; old records may retain their existing evidence format.
- Existing live event worker paths still need the same finding envelope and privacy review.
- Confidence is explicitly heuristic and is not calibrated accuracy.
- No new database table, migration, external feed subscription, cross-tenant sharing, merge or production deployment was performed.
- CI must run and pass before this increment can be considered validated. Phase 4 security and Phase 5 entitlement gates remain unresolved.
