"""Pure incident case lifecycle rules for Phase 7."""
from __future__ import annotations

from typing import Final

CASE_STATES: Final[frozenset[str]] = frozenset({
    "new", "triaged", "investigating", "contained",
    "resolved", "false_positive", "closed",
})

_ALLOWED_TRANSITIONS: Final[dict[str, frozenset[str]]] = {
    "new": frozenset({"triaged", "false_positive"}),
    "triaged": frozenset({"investigating", "false_positive"}),
    "investigating": frozenset({"contained", "resolved", "false_positive"}),
    "contained": frozenset({"investigating", "resolved"}),
    "resolved": frozenset({"closed"}),
    "false_positive": frozenset({"closed"}),
    "closed": frozenset(),
}


class InvalidCaseTransition(ValueError):
    """Raised when a case transition is not part of the lifecycle."""


def validate_case_transition(current: str, target: str) -> str:
    if current not in CASE_STATES:
        raise InvalidCaseTransition("unknown_current_state")
    if target not in CASE_STATES:
        raise InvalidCaseTransition("unknown_target_state")
    if target not in _ALLOWED_TRANSITIONS[current]:
        raise InvalidCaseTransition("transition_not_allowed")
    return target


def state_from_legacy_status(status: str) -> str:
    """Map the legacy incident enum to the richer case lifecycle."""
    return {
        "active": "new",
        "mitigated": "contained",
        "escalated": "investigating",
        "resolved": "resolved",
    }.get(status, "new")


def response_recommendations(severity: float, platform: str) -> list[dict]:
    """Return advisory-only actions; never calls a platform API."""
    items = [
        {
            "id": "preserve_evidence",
            "title": "Preservar evidencia",
            "description": "Guardar referencias y hashes de eventos relevantes.",
            "risk": "low",
            "requires_human_approval": True,
            "executable": False,
        },
        {
            "id": "review_connection",
            "title": "Revisar conexión de la plataforma",
            "description": "Verificar permisos, estado OAuth y eventos recientes.",
            "risk": "low",
            "requires_human_approval": True,
            "executable": False,
        },
    ]
    if severity >= 0.7:
        items.append({
            "id": "moderation_review",
            "title": "Revisión humana de moderación",
            "description": (
                f"Revisar manualmente las capacidades y permisos disponibles en {platform}; "
                "no se ejecutará timeout ni ban desde este playbook."
            ),
            "risk": "high",
            "requires_human_approval": True,
            "executable": False,
        })
    return items
