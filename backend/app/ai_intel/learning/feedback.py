"""Tenant-isolated human-in-the-loop feedback for model retraining."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from app.infrastructure.cache.redis_client import RedisCache


class FeedbackStore:
    MAX_SAMPLES = 5000

    def __init__(self) -> None:
        self._cache = RedisCache(prefix="ss:ai:fb")

    @staticmethod
    def _tenant_key(tenant_id: str) -> str:
        normalized = str(tenant_id).strip()
        if not normalized or len(normalized) > 128:
            raise ValueError("A valid tenant identifier is required")
        return f"tenant:{normalized}"

    async def record(
        self,
        *,
        tenant_id: str,
        stream_id: str,
        assessment_id: Optional[str] = None,
        was_true_positive: bool,
        features: Dict[str, float],
        classification: str,
        notes: str = "",
    ) -> None:
        key = self._tenant_key(tenant_id)
        samples: List[Dict[str, Any]] = await self._cache.get(key) or []
        samples.append(
            {
                "stream_id": stream_id,
                "assessment_id": assessment_id,
                "label": 1 if was_true_positive else 0,
                "features": features,
                "classification": classification,
                # Notes are capped to avoid unbounded cache growth or sensitive dumps.
                "notes": notes[:500],
            }
        )
        await self._cache.set(key, samples[-self.MAX_SAMPLES :], ttl=86400 * 30)

    async def get_training_samples(
        self, *, tenant_id: str, limit: int = 2000
    ) -> List[Dict[str, Any]]:
        samples: List[Dict[str, Any]] = await self._cache.get(self._tenant_key(tenant_id)) or []
        return samples[-max(1, min(limit, self.MAX_SAMPLES)) :]

    async def count(self, *, tenant_id: str) -> int:
        return len(await self.get_training_samples(tenant_id=tenant_id))
