# Streaming Threat Defense

This feature adds a tenant-scoped detection API for viewbot spikes, follow bursts,
coordinated raids, duplicate chat spam, known account matches and malicious links.

## Public intelligence feeds
- URLhaus recent malicious URLs (abuse.ch)
- Feodo Tracker recommended botnet IP blocklist (abuse.ch)
- Spamhaus DROP network list

The feed sync is administrator-triggered at POST /api/v1/streaming-defense/feeds/sync.
Indicators are stored in PostgreSQL in the threat_indicators table with source,
expiry and confidence metadata. Feeds are enrichment, not proof that a streaming
account is malicious.

## Detection and response
POST /api/v1/streaming-defense/analyze stores tenant-scoped Attack and Alert records.
Signals are explainable and conservative; silent viewers alone do not trigger a
bot verdict. The API never auto-bans. A moderator must explicitly confirm
POST /api/v1/streaming-defense/attacks/{id}/mitigate. Twitch, Kick and YouTube
moderation are attempted through official APIs and the channel's authorized OAuth.
TikTok moderation is not claimed unless the account has an approved official
moderation capability; this endpoint currently returns HTTP 409 for TikTok.

## Deployment configuration
No new secret is required. Existing database and platform OAuth credentials are
reused. The database table is created by the application's existing SQLAlchemy
metadata startup initialization.
