from datetime import datetime, timezone
from uuid import UUID

from app.services.streaming_findings import build_explainable_finding
from app.services.streaming_defense import score_streaming_event


def test_explainable_finding_is_versioned_deterministic_and_privacy_minimized():
    tenant_id = UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
    stream_id = UUID("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb")
    observed_at = datetime(2026, 12, 6, 12, 0, tzinfo=timezone.utc)
    assessment = score_streaming_event({
        "viewer_count": 800,
        "viewer_baseline": 100,
        "follows_last_minute": 80,
        "raid_joiners": 300,
        "synchronized_accounts": 40,
    }, known_bot_count=2, malicious_link_count=1)
    known_matches = ["private-user-one", "private-user-two"]
    link_matches = [{"indicator": "https://private.example/path", "source": "urlhaus"}]

    first = build_explainable_finding(
        tenant_id=tenant_id, stream_id=stream_id, platform="twitch",
        event_type="mixed", assessment=assessment,
        known_account_matches=known_matches,
        malicious_link_matches=link_matches, observed_at=observed_at,
    )
    second = build_explainable_finding(
        tenant_id=tenant_id, stream_id=stream_id, platform="twitch",
        event_type="mixed", assessment=assessment,
        known_account_matches=known_matches,
        malicious_link_matches=link_matches, observed_at=observed_at,
    )

    assert first["schema_version"] == "1"
    assert first["scorer_version"] == "streaming-defense-v1"
    assert first["finding_id"] == second["finding_id"]
    assert first["risk"]["score"] == assessment["risk_score"]
    assert first["signal_contributions"]
    assert first["evidence_summary"]["known_account_match_count"] == 2
    assert first["evidence_summary"]["malicious_link_match_count"] == 1
    serialized = str(first)
    assert "private-user-one" not in serialized
    assert "private.example" not in serialized
    assert first["advisory_only"] is True
    assert first["automatic_moderation_allowed"] is False


def test_finding_clamps_window_and_score_and_marks_confidence_uncalibrated():
    finding = build_explainable_finding(
        tenant_id="tenant", stream_id="stream", platform="kick",
        event_type="raid",
        assessment={"risk_score": 140, "confidence": 0.8, "signals": []},
        observed_at=datetime(2026, 12, 6, tzinfo=timezone.utc),
        window_seconds=999999,
    )
    assert finding["risk"]["score"] == 100
    assert finding["risk"]["confidence_type"] == "heuristic_not_calibrated"
    assert finding["observation_window"]["seconds"] == 3600


def test_detects_coordinated_raid_and_follow_burst():
    result = score_streaming_event({
        "viewer_count": 800, "viewer_baseline": 100,
        "follows_last_minute": 80, "raid_joiners": 300,
        "synchronized_accounts": 40, "unique_chatters_last_minute": 10,
        "messages_last_minute": 0, "duplicate_message_ratio": 0,
    })
    assert result["risk_score"] >= 65
    assert result["classification"] == "coordinated"
    assert result["automatic_ban_allowed"] is False


def test_does_not_flag_silent_viewers_without_correlated_signals():
    result = score_streaming_event({
        "viewer_count": 1500, "viewer_baseline": 1400,
        "unique_chatters_last_minute": 8,
    })
    assert result["risk_score"] == 0
    assert result["classification"] == "insufficient_evidence"


def test_detects_repeated_chat_and_known_bot_matches():
    result = score_streaming_event({
        "messages_last_minute": 100, "duplicate_message_ratio": 0.9,
    }, known_bot_count=2, malicious_link_count=1)
    assert result["risk_score"] >= 65
    assert result["classification"] == "spam"


def test_urlhaus_csv_parser_extracts_url_and_domain_from_documented_columns():
    from app.services.streaming_defense import _indicator_rows

    csv_row = '123,"2026-12-01 00:00:00","https://malicious.example/path","online","malware","tag","https://urlhaus.abuse.ch/url/123/","reporter"'
    rows = _indicator_rows("urlhaus", csv_row)
    values = {(row["indicator_type"], row["value"]) for row in rows}
    assert ("url", "https://malicious.example/path") in values
    assert ("domain", "malicious.example") in values


def test_single_raid_with_many_chatters_is_not_classified_as_coordinated():
    result = score_streaming_event({
        "viewer_count": 900,
        "viewer_baseline": 100,
        "raid_joiners": 900,
        "synchronized_accounts": 1,
        "unique_chatters_last_minute": 30,
        "messages_last_minute": 30,
        "duplicate_message_ratio": 0.1,
    })
    assert result["classification"] != "coordinated"
    assert "coordinated_raid" not in {signal["code"] for signal in result["signals"]}


def test_multiple_raid_origins_can_trigger_coordinated_raid_signal():
    result = score_streaming_event({
        "viewer_count": 900,
        "viewer_baseline": 100,
        "raid_joiners": 900,
        "synchronized_accounts": 12,
    })
    assert result["classification"] == "coordinated"
    assert result["automatic_ban_allowed"] is False
