"""Scenario tests for the explainable streaming-threat scorer.

All inputs are synthetic. Each test states the behavior it protects; the
false-positive cases matter as much as the detections.
"""

import random

import pytest

from app.services.streaming_defense import score_streaming_event


def codes(result):
    return {signal["code"] for signal in result["signals"]}


# --- detections -----------------------------------------------------------


def test_viewbot_spike_with_silent_chat_is_flagged_for_review():
    result = score_streaming_event({
        "viewer_count": 3000, "viewer_baseline": 500,
        "unique_chatters_last_minute": 5,
    })
    assert {"viewer_spike", "viewer_chat_imbalance"} <= codes(result)
    assert result["classification"] == "viewbot"
    assert result["recommendation"] == "manual_review"
    assert result["automatic_ban_allowed"] is False


def test_follow_burst_alongside_audience_spike_is_followbot():
    result = score_streaming_event({
        "viewer_count": 400, "viewer_baseline": 100,
        "follows_last_minute": 90, "unique_chatters_last_minute": 40,
    })
    assert "follow_burst" in codes(result)
    assert result["classification"] == "followbot"


def test_repeated_chat_with_malicious_link_is_spam():
    result = score_streaming_event(
        {"messages_last_minute": 60, "duplicate_message_ratio": 0.8},
        malicious_link_count=1,
    )
    assert {"chat_spam_burst", "malicious_links"} <= codes(result)
    assert result["classification"] == "spam"


def test_corroborated_spam_reaches_high_severity():
    result = score_streaming_event(
        {"messages_last_minute": 100, "duplicate_message_ratio": 0.9},
        known_bot_count=2,
        malicious_link_count=1,
    )
    assert "corroboration" in codes(result)
    assert result["severity"] in {"high", "critical"}


def test_multi_origin_raid_with_flood_is_coordinated():
    result = score_streaming_event({
        "viewer_count": 1200, "viewer_baseline": 150,
        "raid_joiners": 900, "synchronized_accounts": 60,
        "messages_last_minute": 200, "duplicate_message_ratio": 0.85,
        "unique_chatters_last_minute": 20,
    })
    assert result["classification"] == "coordinated"
    assert result["severity"] in {"high", "critical"}


# --- false-positive prevention -------------------------------------------


def test_organic_growth_is_not_flagged():
    result = score_streaming_event({
        "viewer_count": 1200, "viewer_baseline": 1000,
        "unique_chatters_last_minute": 90, "messages_last_minute": 140,
        "duplicate_message_ratio": 0.05, "follows_last_minute": 4,
    })
    assert result["risk_score"] == 0
    assert result["classification"] == "insufficient_evidence"


def test_lurker_heavy_channel_with_small_growth_is_not_flagged():
    result = score_streaming_event({
        "viewer_count": 1500, "viewer_baseline": 1400,
        "unique_chatters_last_minute": 8,
    })
    assert result["risk_score"] == 0


def test_legitimate_raid_with_busy_chat_is_not_coordinated():
    result = score_streaming_event({
        "viewer_count": 900, "viewer_baseline": 600,
        "raid_joiners": 300, "synchronized_accounts": 1,
        "unique_chatters_last_minute": 120, "messages_last_minute": 300,
        "duplicate_message_ratio": 0.08,
    })
    assert "coordinated_raid" not in codes(result)
    assert result["classification"] == "insufficient_evidence"


@pytest.mark.parametrize(
    "sample, kwargs",
    [
        ({"follows_last_minute": 120}, {}),
        ({"messages_last_minute": 100, "duplicate_message_ratio": 0.9}, {}),
        ({}, {"malicious_link_count": 2}),
        ({}, {"known_bot_count": 3}),
    ],
)
def test_one_weak_signal_alone_is_never_classified(sample, kwargs):
    result = score_streaming_event(sample, **kwargs)
    assert result["classification"] == "insufficient_evidence"
    assert result["recommendation"] == "continue_monitoring"


# --- safety invariants ----------------------------------------------------


def test_scorer_never_authorizes_automatic_bans_and_stays_bounded():
    rng = random.Random(20261206)
    for _ in range(500):
        sample = {
            "viewer_count": rng.randint(0, 50000),
            "viewer_baseline": rng.randint(0, 50000),
            "follows_last_minute": rng.randint(0, 500),
            "raid_joiners": rng.randint(0, 5000),
            "synchronized_accounts": rng.randint(0, 200),
            "unique_chatters_last_minute": rng.randint(0, 2000),
            "messages_last_minute": rng.randint(0, 3000),
            "duplicate_message_ratio": rng.random(),
        }
        result = score_streaming_event(
            sample,
            known_bot_count=rng.randint(0, 10),
            malicious_link_count=rng.randint(0, 5),
        )
        assert 0 <= result["risk_score"] <= 100
        assert 0 < result["confidence"] <= 0.99
        assert result["automatic_ban_allowed"] is False


def test_scoring_is_deterministic():
    sample = {"viewer_count": 2000, "viewer_baseline": 300, "follows_last_minute": 50}
    assert score_streaming_event(sample) == score_streaming_event(dict(sample))


def test_viewer_only_anomaly_never_recommends_more_than_review():
    result = score_streaming_event({
        "viewer_count": 9000, "viewer_baseline": 500,
        "unique_chatters_last_minute": 2,
    })
    assert result["recommendation"] in {"manual_review", "continue_monitoring"}
    assert result["automatic_ban_allowed"] is False


@pytest.mark.parametrize(
    "bad",
    [None, "", "abc", -50, float("nan"), [], {}],
)
def test_malformed_numeric_input_does_not_crash(bad):
    result = score_streaming_event({
        "viewer_count": bad, "viewer_baseline": bad, "follows_last_minute": bad,
        "raid_joiners": bad, "synchronized_accounts": bad,
        "unique_chatters_last_minute": bad, "messages_last_minute": bad,
        "duplicate_message_ratio": bad,
    })
    assert 0 <= result["risk_score"] <= 100
    assert result["automatic_ban_allowed"] is False


@pytest.mark.parametrize("bad", [float("inf"), float("-inf")])
def test_infinite_ratio_input_is_treated_as_missing(bad):
    result = score_streaming_event({
        "messages_last_minute": 100,
        "duplicate_message_ratio": bad,
    })
    assert result["risk_score"] == 0
    assert result["classification"] == "insufficient_evidence"
    assert result["automatic_ban_allowed"] is False


@pytest.mark.parametrize("known, malicious", [(-1, 0), (0, -1), ("invalid", 0), (0, "invalid")])
def test_invalid_external_match_counts_cannot_change_risk(known, malicious):
    result = score_streaming_event({}, known_bot_count=known, malicious_link_count=malicious)
    assert result["risk_score"] == 0
    assert result["signals"] == []
    assert result["classification"] == "insufficient_evidence"


@pytest.mark.parametrize(
    "values, expected",
    [([100, 110], 0), ([100, 110, 120], 110), ([100, "bad", 120, 130], 120), ([0, -1, None], 0)],
)
def test_viewer_baseline_requires_three_valid_samples(values, expected):
    from app.services.streaming_defense import _viewer_baseline

    assert _viewer_baseline(values) == expected
