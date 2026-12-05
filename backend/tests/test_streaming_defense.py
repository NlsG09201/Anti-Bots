from app.services.streaming_defense import score_streaming_event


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
