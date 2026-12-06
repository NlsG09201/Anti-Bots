import pytest

from app.services.saas.billing import transition_subscription_state


def test_subscription_state_transition_accepts_valid_progression():
    assert transition_subscription_state("incomplete", "trialing") == "trialing"
    assert transition_subscription_state("trialing", "active") == "active"
    assert transition_subscription_state("active", "past_due") == "past_due"
    assert transition_subscription_state("past_due", "grace_period") == "grace_period"
    assert transition_subscription_state("grace_period", "active") == "active"


def test_duplicate_state_event_is_idempotent():
    assert transition_subscription_state("active", "active") == "active"


def test_canceled_subscription_cannot_be_reactivated_in_place():
    with pytest.raises(ValueError):
        transition_subscription_state("canceled", "active")


def test_unknown_state_is_rejected():
    with pytest.raises(ValueError):
        transition_subscription_state("unknown", "active")
