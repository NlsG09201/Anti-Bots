# Anti-Bots — release preparation 2026-12-05

## Changes in this branch

- Public registration now assigns the least-privilege `streamer` role instead of granting every new signup tenant-admin permissions.
- Adds a manual, guarded SQL bootstrap for the two requested privileged identities:
  - `nelsondavid1954@gmail.com` → `super_admin`
  - `NlsGamerTV` → `admin`
- Adds a SaaS subscriptions roadmap for a future release; billing is not activated in this update.
- Retains the existing detection, Twitch bot registry, EventSub follow/raid and multi-platform monitoring architecture.

## Important role assignment procedure

Run `backend/sql/bootstrap_privileged_accounts.sql` only after confirming both accounts already exist and verifying ownership of the email and the exact application username. The script intentionally aborts if either lookup is missing, ambiguous, or resolves to the same account. Enable MFA on both privileged accounts before production use.

## Verification still required

- CI and security workflows must finish green.
- Test public registration, login, tenant isolation, role management, webhook delivery and raid/follow detection.
- Confirm Twitch follow subscription version 2 and raid subscription version 1 against the current Twitch docs.
- Confirm PostgreSQL migrations and Redis/worker availability.
- No production deployment is included or claimed by this branch.
