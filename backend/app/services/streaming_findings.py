"""Versioned, privacy-minimized explanations for the existing streaming scorer."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

FINDING_SCHEMA_VERSION = "1"
SCORER_VERSION = "streaming-defense-v1"

_SIGNAL_SOURCES = {
    "viewer_spike": ("platform_observation", "observed"),
    "viewer_spike_moderate": ("platform_observation", "observed"),
    "viewer_chat_imbalance": ("platform_observation", "inference"),
    "follow_burst": ("verified_platform_events", "observed"),
    "coordinated_raid": ("verified_platform_events", "inference"),
    "chat_spam_burst": ("verified_platform_events", "inference"),
    "known_bot_accounts": ("known_account_registry", "matched_indicator"),
    "malicious_links": ("public_threat_feed", "matched_indicator"),
    "corroboration": ("multiple_independent_signals", "inference"),
}


def build_explainable_finding(
    *,
    tenant_id: UUID | str,
    stream_id: UUID | str,
    platform: str,
    event_type: str,
    assessment: dict[str, Any],
    known_account_matches: list[str] | None = None,
    malicious_link_matches: list[dict[str, str]] | None = None,
    observed_at: datetime | None = None,
    window_seconds: int = 60,
) -> dict[str, Any]:
    """Build a stable finding envelope without storing raw usernames or URLs.

    The scorer remains the single source of risk scores. This function only
    packages its contributions, provenance and bounded evidence for review.
    """
    observed = observed_at or datetime.now(timezone.utc)
    if observed.tzinfo is None:
        observed = observed.replace(tzinfo=timezone.utc)
    else:
        observed = observed.astimezone(timezone.utc)
    window = max(1, min(int(window_seconds), 3600))
    window_start = observed - timedelta(seconds=window)

    contributions = []
    provenance = []
    for signal in assessment.get("signals", []):
        code = str(signal.get("code", "unknown"))[:80]
        source, interpretation = _SIGNAL_SOURCES.get(
            code, ("streaming_defense_engine", "inference")
        )
        weight = signal.get("weight", 0)
        try:
            weight = float(weight)
        except (TypeError, ValueError):
            weight = 0.0
        if not 0 <= weight <= 100:
            weight = 0.0
        contributions.append({
            "signal_id": code,
            "weight": round(weight, 1),
            "explanation": str(signal.get("detail", ""))[:240],
            "interpretation": interpretation,
        })
        provenance.append({"signal_id": code, "source": source})

    # Stable for identical tenant/stream/window/scorer/contribution inputs.
    identity = {
        "tenant_id": str(tenant_id),
        "stream_id": str(stream_id),
        "window_start": window_start.isoformat(),
        "window_seconds": window,
        "scorer_version": SCORER_VERSION,
        "signals": [(item["signal_id"], item["weight"]) for item in contributions],
    }
    finding_id = hashlib.sha256(
        json.dumps(identity, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()[:32]

    return {
        "finding_id": finding_id,
        "schema_version": FINDING_SCHEMA_VERSION,
        "scorer_version": SCORER_VERSION,
        "tenant_id": str(tenant_id),
        "stream_id": str(stream_id),
        "platform": str(platform)[:32],
        "event_type": str(event_type)[:40],
        "observed_at": observed.isoformat(),
        "observation_window": {
            "starts_at": window_start.isoformat(),
            "ends_at": observed.isoformat(),
            "seconds": window,
        },
        "risk": {
            "score": max(0.0, min(100.0, float(assessment.get("risk_score", 0) or 0))),
            "severity": str(assessment.get("severity", "low"))[:16],
            "classification": str(assessment.get("classification", "insufficient_evidence"))[:40],
            "confidence": max(0.0, min(1.0, float(assessment.get("confidence", 0) or 0))),
            "confidence_type": "heuristic_not_calibrated",
        },
        "signal_contributions": contributions,
        "signal_provenance": provenance,
        "evidence_summary": {
            "known_account_match_count": min(len(known_account_matches or []), 1000),
            "malicious_link_match_count": min(len(malicious_link_matches or []), 1000),
            "raw_usernames_included": False,
            "raw_urls_included": False,
            "raw_chat_content_included": False,
        },
        "recommendation": str(assessment.get("recommendation", "manual_review"))[:40],
        "advisory_only": True,
        "automatic_moderation_allowed": False,
    }
