# Anti-Bots Production Implementation Plan

## Summary

Convert the existing StreamShield implementation into a production-validated cybersecurity SaaS. This plan preserves the FastAPI/Next.js architecture and existing authorized platform integrations, and closes confirmed gaps in real-data reporting, RBAC, diagnostics, and commercial surfaces.

## Technical Context

- Backend: FastAPI, SQLAlchemy, PostgreSQL, Redis/ARQ.
- Frontend: Next.js 16, React 19, TypeScript.
- Platform integrations: official Twitch, Kick, and YouTube APIs.
- TikTok: explicitly unavailable until approved official live/chat APIs exist.
- Deployment: Render API/worker and Vercel frontend.

## Constitution Check

- Never simulate or hardcode live security metrics.
- Destructive moderation requires confirmation and permission checks.
- Tenant boundaries are mandatory.
- Platform credentials and secrets remain server-side.
- External authorization limitations remain visible rather than being bypassed.

## Applied Guidelines

- Real database-backed metrics; unavailable metrics return explicit status.
- Use existing repository patterns for SQLAlchemy, Pydantic, FastAPI dependencies, and Next.js API helpers.
- Preserve current working features and deployment architecture.

## Implementation Steps

### Step 1: Plan and baseline
- [x] T001 [G1] Inventory route, model, UI, and deployment surfaces against REQ-001–REQ-010.
- [x] T002 [G1] Run baseline backend and frontend validation.

### Step 2: Platform truth and diagnostics
- [x] T003 [G1] Correct enterprise platform capability reporting in `backend/app/api/v1/enterprise.py`.
- [x] T004 [G1] Keep TikTok live/chat status unavailable and never fall back to scraping.
- [x] T005 [G1] Validate OAuth and webhook diagnostics remain credential-backed.

### Step 3: Real threat and incident data
- [x] T006 [G2] Replace placeholder threat metrics in `backend/app/api/v1/threat_intelligence_advanced.py` with SQLAlchemy queries.
- [x] T007 [G2] Replace placeholder timelines and alerts with persisted Attack, Alert, and Incident records.
- [x] T008 [G2] Implement alert dismissal and audit persistence.

### Step 4: Team and organization
- [x] T009 [G3] Preserve tenant-scoped team list/update behavior in `backend/app/api/v1/users.py`.
- [x] T010 [G3] Add audit records to role/status changes.
- [x] T011 [G3] Ensure all team operations enforce owner/admin permissions.

### Step 5: Moderator and incident surfaces
- [x] T012 [G3] Add real incident and moderation history surfaces to the dashboard.
- [x] T013 [G3] Keep destructive actions behind confirmation and platform permission checks.

### Step 6: Commercial surfaces
- [x] T014 [G4] Add analytics and subscription-status UI without fabricated providers or customer claims.
- [x] T015 [G4] Clarify that paid billing activation requires provider configuration.

### Step 7: Validation and deployment
- [x] T016 [G5] Run backend tests, frontend lint/typecheck/build, and endpoint probes.
- [x] T017 [G5] Produce a factual implementation report and remaining limitations.

## Project Structure

- Backend APIs: `backend/app/api/v1`
- Detection: `backend/app/services/detection`
- Integrations: `backend/app/integrations`
- Database: `backend/app/infrastructure/database`
- Frontend dashboard: `frontend/src/app/dashboard`
- Deployment: `render.yaml`, `frontend/vercel.json`/Vercel configuration

## Requirement Mapping

| REQ ID | Description | Plan Items | Implementation Evidence |
|--------|-------------|------------|------------------------|
| REQ-001 | Official platform integrations | P2.1-P2.3 | enterprise.py, platform adapters, OAuth modules |
| REQ-002 | Bot detection | P3.1-P3.2 | detection services and Attack evidence |
| REQ-003 | Real AI assistant | P3.1-P3.2 | assistant service and AI usage records |
| REQ-004 | Live monitoring | P2.1-P3.2 | platform sync and dashboard |
| REQ-005 | Official moderation | P5.1-P5.2 | Twitch/Kick/YouTube moderation modules |
| REQ-006 | Moderator workspace/RBAC | P4.1-P5.2 | dependencies.py, users.py, dashboard |
| REQ-007 | Database analytics | P3.1-P6.1 | analytics.py and SQL-backed aggregators |
| REQ-008 | Tenant/security | P3.1-P4.3 | tenant filters and audit logs |
| REQ-009 | Commercial SaaS surfaces | P6.1-P6.2 | dashboard navigation and status UI |
| REQ-010 | Tests/deployment | P7.1-P7.2 | pytest, npm scripts, build/deploy configuration |
