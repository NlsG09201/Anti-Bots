from unittest.mock import AsyncMock, MagicMock

import pytest

from app.viewer_flow import mongo_store
from app.viewer_flow.mongo_store import ViewerFlowMongoStore
from app.viewer_flow.schemas import (
    ViewerFlowMetrics,
    ViewerFlowStreamSnapshot,
    ViewerFlowTimelinePoint,
)


@pytest.mark.asyncio
async def test_get_snapshot_restores_full_timeline_and_metrics(monkeypatch):
    snapshot = ViewerFlowStreamSnapshot(
        metrics=ViewerFlowMetrics(
            stream_id="stream-1",
            platform="twitch",
            viewers_current=321,
        ),
        timeline=[
            ViewerFlowTimelinePoint(
                ts="2026-12-02T12:00:00+00:00",
                kind="viewer_pulse",
                label="321 viewers",
                value=321,
            )
        ],
    )
    collection = MagicMock()
    collection.find_one = AsyncMock(
        return_value={
            "tenant_id": "tenant-1",
            "stream_id": "stream-1",
            "snapshot": snapshot.model_dump(),
        }
    )
    db = MagicMock()
    db.__getitem__.return_value = collection

    async def fake_get_mongo_db():
        return db

    monkeypatch.setattr(mongo_store, "get_mongo_db", fake_get_mongo_db)
    restored = await ViewerFlowMongoStore().get_snapshot("tenant-1", "stream-1")

    assert restored is not None
    assert restored.metrics.viewers_current == 321
    assert len(restored.timeline) == 1
    collection.find_one.assert_awaited_once_with(
        {"tenant_id": "tenant-1", "stream_id": "stream-1"}
    )


@pytest.mark.asyncio
async def test_upsert_snapshot_persists_timeline_and_suspicious_viewers(monkeypatch):
    snapshot = ViewerFlowStreamSnapshot(
        metrics=ViewerFlowMetrics(stream_id="stream-2", platform="kick"),
        timeline=[
            ViewerFlowTimelinePoint(
                ts="2026-12-02T12:00:00+00:00",
                kind="spike",
                label="Pico",
                value=40,
            )
        ],
    )
    collection = MagicMock()
    collection.update_one = AsyncMock()
    db = MagicMock()
    db.__getitem__.return_value = collection

    async def fake_get_mongo_db():
        return db

    monkeypatch.setattr(mongo_store, "get_mongo_db", fake_get_mongo_db)
    await ViewerFlowMongoStore().upsert_snapshot("tenant-2", snapshot)

    call = collection.update_one.await_args
    assert call.args[0] == {"tenant_id": "tenant-2", "stream_id": "stream-2"}
    assert call.kwargs["upsert"] is True
    assert call.args[1]["$set"]["snapshot"]["timeline"][0]["label"] == "Pico"
