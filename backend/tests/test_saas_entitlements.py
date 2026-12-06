from app.services.saas.entitlements import PLANS, get_tenant_plan


def test_unknown_or_missing_plan_fails_closed_to_basic():
    assert get_tenant_plan(None) == PLANS["basic"]
    assert get_tenant_plan({}) == PLANS["basic"]
    assert get_tenant_plan({"saas": {"plan": "unexpected"}}) == PLANS["basic"]


def test_plan_is_resolved_from_tenant_settings():
    assert get_tenant_plan({"saas": {"plan": "professional"}}) == PLANS["professional"]
    assert get_tenant_plan({"saas": {"plan": "enterprise"}}) == PLANS["enterprise"]


def test_plan_limits_are_positive_and_monotonic():
    ordered = [PLANS["basic"], PLANS["professional"], PLANS["enterprise"]]
    for plan in ordered:
        assert plan.max_channels > 0
        assert plan.max_seats > 0
        assert plan.monthly_events > 0
    assert ordered[0].max_channels < ordered[1].max_channels < ordered[2].max_channels
