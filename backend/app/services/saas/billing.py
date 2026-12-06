"""Provider-neutral subscription state transitions.

This module has no payment SDK, persistence or network calls. A future billing
adapter must verify webhook signatures and enforce durable idempotency first.
"""
from __future__ import annotations

from typing import Final

SUBSCRIPTION_STATES: Final[frozenset[str]] = frozenset({
    "trialing", "active", "past_due", "grace_period", "canceled", "incomplete", "suspended",
})

_ALLOWED_TRANSITIONS: Final[dict[str, frozenset[str]]] = {
    "incomplete": frozenset({"trialing", "active", "past_due", "canceled", "suspended"}),
    "trialing": frozenset({"active", "past_due", "grace_period", "canceled", "suspended"}),
    "active": frozenset({"past_due", "grace_period", "canceled", "suspended"}),
    "past_due": frozenset({"active", "grace_period", "canceled", "suspended"}),
    "grace_period": frozenset({"active", "past_due", "canceled", "suspended"}),
    "suspended": frozenset({"active", "canceled"}),
    "canceled": frozenset(),
}


def transition_subscription_state(current: str, target: str) -> str:
    """Return the next valid state; repeated events for the same state are idempotent."""
    if current not in SUBSCRIPTION_STATES or target not in SUBSCRIPTION_STATES:
        raise ValueError("Unknown subscription state")
    if current == target:
        return current
    if target not in _ALLOWED_TRANSITIONS[current]:
        raise ValueError(f"Invalid subscription transition: {current} -> {target}")
    return target
