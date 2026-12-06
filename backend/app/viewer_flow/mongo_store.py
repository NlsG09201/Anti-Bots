"""MongoDB persistence for viewer flow snapshots (optional)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.logging import get_logger
from app.infrastructure.mongodb.client import get_mongo_db
from app.viewer_flow.schemas import ViewerFlowMetrics, ViewerFlowStreamSnapshot

logger = get_logger(__name__)

COL_SNAPSHOTS = "viewer_flow_snapshots"
COL_EVENTS = "viewer_flow_events"
COL_ENTITIES = "viewer_flow_entities"


async def ensure_viewer_flow_indexes() -> None:
    db = await get_mongo_db()
    if db is None:
        return
    await db[COL_SNAPSHOTS].create_index(
        [("tenant_id", 1), ("stream_id", 1)], unique=True
    )
    await db[COL_EVENTS].create_index(
        [("tenant_id", 1), ("stream_id", 1), ("ts", -1)]
    )
    await db[COL_ENTITIES].create_index(
        [("tenant_id", 1), ("canonical_username", 1)]
    )
    logger.info("viewer_flow_mongo_indexes_ready")


class ViewerFlowMongoStore:
    async def upsert_snapshot(
        self,
        tenant_id: str,
        snapshot: ViewerFlowStreamSnapshot,
    ) -> None:
        db = await get_mongo_db()
        if db is None:
            return
        doc = {
            "tenant_id": tenant_id,
            "stream_id": snapshot.metrics.stream_id,
            "platform": snapshot.metrics.platform,
            "metrics": snapshot.metrics.model_dump(),
            "suspicious_count": len(snapshot.suspicious_viewers),
            "snapshot": snapshot.model_dump(),
            "updated_at": datetime.now(timezone.utc),
        }
        await db[COL_SNAPSHOTS].update_one(
            {"tenant_id": tenant_id, "stream_id": snapshot.metrics.stream_id},
            {"$set": doc},
            upsert=True,
        )

    async def get_snapshot(
        self, tenant_id: str, stream_id: str
    ) -> Optional[ViewerFlowStreamSnapshot]:
        db = await get_mongo_db()
        if db is None:
            return None
        doc = await db[COL_SNAPSHOTS].find_one(
            {"tenant_id": tenant_id, "stream_id": stream_id}
        )
        if not doc:
            return None
        stored = doc.get("snapshot")
        if isinstance(stored, dict):
            try:
                return ViewerFlowStreamSnapshot.model_validate(stored)
            except Exception as exc:
                logger.warning("viewer_flow_snapshot_restore_failed", error=str(exc)[:150])
        # Backward compatibility with documents written before full snapshots.
        metrics = doc.get("metrics")
        if metrics:
            try:
                return ViewerFlowStreamSnapshot(
                    metrics=ViewerFlowMetrics.model_validate(metrics)
                )
            except Exception as exc:
                logger.warning("viewer_flow_legacy_snapshot_restore_failed", error=str(exc)[:150])
        return None

    async def list_full_snapshots(
        self, tenant_id: str
    ) -> List[ViewerFlowStreamSnapshot]:
        db = await get_mongo_db()
        if db is None:
            return []
        cursor = db[COL_SNAPSHOTS].find({"tenant_id": tenant_id}).limit(50)
        out: List[ViewerFlowStreamSnapshot] = []
        async for doc in cursor:
            stored = doc.get("snapshot")
            if isinstance(stored, dict):
                try:
                    out.append(ViewerFlowStreamSnapshot.model_validate(stored))
                    continue
                except Exception as exc:
                    logger.warning("viewer_flow_snapshot_restore_failed", error=str(exc)[:150])
            metrics = doc.get("metrics")
            if metrics:
                try:
                    out.append(
                        ViewerFlowStreamSnapshot(
                            metrics=ViewerFlowMetrics.model_validate(metrics)
                        )
                    )
                except Exception as exc:
                    logger.warning("viewer_flow_legacy_snapshot_restore_failed", error=str(exc)[:150])
        return out

    async def list_snapshots(self, tenant_id: str) -> List[ViewerFlowMetrics]:
        snapshots = await self.list_full_snapshots(tenant_id)
        return [snapshot.metrics for snapshot in snapshots]

    async def cross_platform_usernames(
        self, tenant_id: str, username: str
    ) -> int:
        db = await get_mongo_db()
        if db is None:
            return 0
        key = username.lower().strip()
        count = await db[COL_ENTITIES].count_documents(
            {"tenant_id": tenant_id, "canonical_username": key}
        )
        return int(count)

    async def upsert_entity_cross(
        self,
        tenant_id: str,
        *,
        username: str,
        platform: str,
        stream_id: str,
    ) -> None:
        db = await get_mongo_db()
        if db is None:
            return
        key = username.lower().strip()
        await db[COL_ENTITIES].update_one(
            {"tenant_id": tenant_id, "canonical_username": key},
            {
                "$addToSet": {
                    "platforms": platform,
                    "stream_ids": stream_id,
                },
                "$set": {"updated_at": datetime.now(timezone.utc)},
                "$setOnInsert": {"canonical_username": key, "tenant_id": tenant_id},
            },
            upsert=True,
        )
