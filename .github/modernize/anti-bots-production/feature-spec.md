# Anti-Bots production implementation

## REQ-001 Official platform integrations
Support Twitch, Kick, and YouTube through official OAuth and APIs. Mark TikTok unavailable unless approved official access exists.

## REQ-002 Real bot and attack detection
Detect viewbot, followbot, chat spam, coordinated raids, and account reputation with risk and confidence evidence.

## REQ-003 Real AI assistant
Use configured AI providers and persisted application data; never invent metrics or execute confirmed actions without authorization.

## REQ-004 Live monitoring
Expose real stream status, viewer/chat/follower activity, incidents, alerts, timelines, and official embeds or links.

## REQ-005 Official moderation
Provide audited moderation actions through platform permissions and official APIs.

## REQ-006 Moderator workspace and RBAC
Provide live moderation, search, history, and role-based owner/admin/analyst/moderator/viewer access.

## REQ-007 Analytics
Persist and expose database-backed metrics for configurable periods.

## REQ-008 Tenant isolation and security
Every tenant-scoped operation must validate ownership and preserve audit records.

## REQ-009 Commercial SaaS surfaces
Provide onboarding, team management, subscription status, terms/privacy, and reporting without fabricated data.

## REQ-010 Testing and validation
Run backend tests, frontend tests/typecheck/lint/build, API probes, migrations, and deployment validation.

