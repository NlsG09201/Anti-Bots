import pytest

from app.integrations.tiktok.webcast import UNAVAILABLE_REASON, fetch_tiktok_room
from app.integrations.kick.oauth import DEFAULT_SCOPES, KICK_WEBHOOK_EVENTS
from app.services.platforms.kick_adapter import KickPlatformAdapter
from app.services.platforms.tiktok_adapter import TikTokPlatformAdapter


@pytest.mark.asyncio
async def test_kick_chatters_are_ingested_from_webhooks_not_a_roster_endpoint():
    snapshots = await KickPlatformAdapter().fetch_viewers(stream=None)

    assert snapshots == []


@pytest.mark.asyncio
async def test_tiktok_live_status_is_explicitly_unavailable():
    with pytest.raises(RuntimeError, match="official TikTok API access"):
        await TikTokPlatformAdapter().fetch_live_status(stream=None)


@pytest.mark.asyncio
async def test_tiktok_room_lookup_does_not_fall_back_to_web_scraping():
    with pytest.raises(RuntimeError, match="official TikTok API access"):
        await fetch_tiktok_room("creator")

    assert "TikTok LIVE status and chat are unavailable" in UNAVAILABLE_REASON


def test_kick_webhook_catalog_and_oauth_scope_match_documented_contract():
    assert set(KICK_WEBHOOK_EVENTS) == {
        "chat.message.sent",
        "channel.followed",
        "channel.subscription.new",
        "channel.subscription.renewal",
        "channel.subscription.gifts",
        "livestream.status.updated",
        "livestream.metadata.updated",
        "moderation.banned",
        "channel.reward.redemption.updated",
        "kicks.gifted",
    }
    assert "events:subscribe" in DEFAULT_SCOPES.split()


def test_source_contains_no_private_platform_endpoints():
    """Only documented platform APIs may be called; no web-client endpoints."""
    from pathlib import Path

    banned = (
        "kick.com/api/v1",
        "kick.com/api/v2",
        "web.kick.com",
        "tiktok.com/api",
        "passport.twitch.tv",
        "gql.twitch.tv",
    )
    app_dir = Path(__file__).resolve().parents[1] / "app"
    offenders = [
        f"{path.relative_to(app_dir)}: {needle}"
        for path in app_dir.rglob("*.py")
        for needle in banned
        if needle in path.read_text(encoding="utf-8", errors="ignore")
    ]

    assert offenders == []
