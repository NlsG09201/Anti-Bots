"""Provider-neutral subscription state transitions.

This module deliberately contains no payment SDK or network calls. A provider
adapter must verify signatures and persist idempotency before invoking it.
"""
from __future__ import annotations

from typing import Final


SUBSCRIPTION_STATES: Final[frozenset[str]] = frozenset({
    "trialing",
    "active",
    "past_due",
    "grace_period",
    "canceled",
    "incomplete",
    "suspended",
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
    """Return the next valid state; same-state events are idempotent."""
    if current not in SUBSCRIPTION_STATES:
        raise ValueError("Unknown current subscription state")
    if target not in SUBSCRIPTION_STATES:
        raise ValueError("Unknown target subscription state")
    if current == target:
        return current
    if target not in _ALLOWED_TRANSITIONS[current]:
        raise ValueError(f"Invalid subscription transition: {current} -> {target}")
    return target
