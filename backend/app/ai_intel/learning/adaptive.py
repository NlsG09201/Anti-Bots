"""Tenant-scoped adaptive threshold tuning from analyst feedback."""

from __future__ import annotations

from typing import Dict

from app.ai_intel.learning.feedback import FeedbackStore
from app.infrastructure.cache.redis_client import RedisCache


class AdaptiveLearner:
    """Adjusts a tenant's early-warning threshold using only its feedback."""

    def __init__(self) -> None:
        self._cache = RedisCache(prefix="ss:ai:adapt")
        self._feedback = FeedbackStore()

    @staticmethod
    def _key(tenant_id: str) -> str:
        normalized = str(tenant_id).strip()
        if not normalized or len(normalized) > 128:
            raise ValueError("A valid tenant identifier is required")
        return f"tenant:{normalized}:ew_threshold"

    async def get_early_warning_threshold(
        self, tenant_id: str, default: float
    ) -> float:
        raw = await self._cache.get(self._key(tenant_id))
        return float(raw) if raw is not None else default

    async def tune_from_feedback(self, *, tenant_id: str) -> Dict[str, float]:
        samples = await self._feedback.get_training_samples(tenant_id=tenant_id, limit=500)
        if len(samples) < 20:
            return {"adjusted": False, "reason": "insufficient_samples"}

        tp = sum(1 for sample in samples if sample.get("label") == 1)
        fp = len(samples) - tp
        precision = tp / len(samples) if samples else 0.5

        threshold = 0.65
        if precision < 0.6:
            threshold = min(0.85, threshold + 0.05)
        elif precision > 0.85:
            threshold = max(0.45, threshold - 0.03)

        await self._cache.set(self._key(tenant_id), threshold, ttl=86400 * 7)
        return {
            "adjusted": True,
            "early_warning_threshold": threshold,
            "precision_estimate": round(precision, 3),
            "samples": len(samples),
            "false_positives": fp,
        }
