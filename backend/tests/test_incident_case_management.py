from app.services.incident.case_management import (
    InvalidCaseTransition,
    response_recommendations,
    state_from_legacy_status,
    validate_case_transition,
)


def test_valid_case_lifecycle_transitions():
    assert validate_case_transition("new", "triaged") == "triaged"
    assert validate_case_transition("triaged", "investigating") == "investigating"
    assert validate_case_transition("investigating", "contained") == "contained"
    assert validate_case_transition("contained", "resolved") == "resolved"
    assert validate_case_transition("resolved", "closed") == "closed"


def test_closed_case_is_terminal():
    try:
        validate_case_transition("closed", "investigating")
    except InvalidCaseTransition as exc:
        assert str(exc) == "transition_not_allowed"
    else:
        raise AssertionError("closed cases must be terminal")


def test_false_positive_requires_triage_path_and_can_close():
    assert validate_case_transition("new", "false_positive") == "false_positive"
    assert validate_case_transition("false_positive", "closed") == "closed"


def test_unknown_states_fail_closed():
    try:
        validate_case_transition("active", "closed")
    except InvalidCaseTransition as exc:
        assert str(exc) == "unknown_current_state"
    else:
        raise AssertionError("unknown states must fail closed")


def test_legacy_status_mapping():
    assert state_from_legacy_status("active") == "new"
    assert state_from_legacy_status("mitigated") == "contained"


def test_recommendations_are_advisory_only():
    items = response_recommendations(0.9, "twitch")
    assert items
    assert all(item["executable"] is False for item in items)
    assert all(item["requires_human_approval"] is True for item in items)
    assert any(item["id"] == "moderation_review" for item in items)


def test_low_severity_omits_destructive_moderation_recommendation():
    items = response_recommendations(0.2, "kick")
    assert all(item["id"] != "moderation_review" for item in items)
