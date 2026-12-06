from datetime import datetime, timedelta, timezone
from uuid import uuid4
from unittest.mock import AsyncMock, patch

from httpx import AsyncClient

import pytest
from sqlalchemy import select

from app.infrastructure.database.models import (
    ConnectionStatus,
    Platform,
    PlatformConnection,
    Tenant,
    WebhookDelivery,
)
from app.services.platform_connection_lifecycle import (
    record_platform_connection,
    set_platform_connection_status,
)
from app.services.webhook_delivery_ledger import (
    claim_webhook_delivery,
    finish_webhook_delivery,
)


@pytest.mark.asyncio
async def test_webhook_ledger_claims_once_and_allows_retry_after_failure(db_session):
    kwargs = {
        "platform": Platform.TWITCH,
        "delivery_id": "twitch-event-001",
        "event_type": "channel.follow",
        "raw_body": b'{"event":{"user_id":"viewer-1"}}',
    }
    receipt, claimed = await claim_webhook_delivery(db_session, **kwargs)
    assert claimed is True
    assert receipt.attempts == 1
    assert receipt.status == "processing"

    duplicate, duplicate_claimed = await claim_webhook_delivery(db_session, **kwargs)
    assert duplicate_claimed is False
    assert duplicate.id == receipt.id

    await finish_webhook_delivery(
        db_session, receipt.id, succeeded=False, error_code="TemporaryError"
    )
    retry, retry_claimed = await claim_webhook_delivery(db_session, **kwargs)
    assert retry_claimed is True
    assert retry.attempts == 2
    assert retry.status == "processing"

    await finish_webhook_delivery(db_session, retry.id, succeeded=True)
    final_duplicate, final_claimed = await claim_webhook_delivery(db_session, **kwargs)
    assert final_claimed is False
    assert final_duplicate.status == "processed"
    assert final_duplicate.attempts == 2


@pytest.mark.asyncio
async def test_webhook_ledger_rejects_same_delivery_id_with_different_body(db_session):
    kwargs = {
        "platform": Platform.KICK,
        "delivery_id": "01ARZ3NDEKTSV4RRFFQ69G5FAV",
        "event_type": "chat.message.sent",
        "raw_body": b'{"content":"first"}',
    }
    await claim_webhook_delivery(db_session, **kwargs)
    with pytest.raises(ValueError, match="payload_mismatch"):
        await claim_webhook_delivery(
            db_session, **{**kwargs, "raw_body": b'{"content":"changed"}'}
        )


@pytest.mark.asyncio
async def test_webhook_ledger_recovers_abandoned_processing_lease(db_session):
    kwargs = {
        "platform": Platform.TWITCH,
        "delivery_id": "twitch-stale-event",
        "event_type": "channel.follow",
        "raw_body": b"{}",
    }
    receipt, claimed = await claim_webhook_delivery(db_session, **kwargs)
    assert claimed
    receipt.updated_at = datetime.now(timezone.utc) - timedelta(minutes=10)
    await db_session.commit()

    reclaimed, reclaimed_claimed = await claim_webhook_delivery(db_session, **kwargs)
    assert reclaimed_claimed
    assert reclaimed.id == receipt.id
    assert reclaimed.attempts == 2


@pytest.mark.asyncio
async def test_platform_connections_are_upserted_and_scoped_by_tenant(db_session):
    tenant_a = Tenant(name="Tenant A", slug=f"tenant-a-{uuid4().hex[:8]}")
    tenant_b = Tenant(name="Tenant B", slug=f"tenant-b-{uuid4().hex[:8]}")
    db_session.add_all([tenant_a, tenant_b])
    await db_session.flush()

    first = await record_platform_connection(
        db_session,
        tenant_id=tenant_a.id,
        platform=Platform.TWITCH,
        external_account_id="broadcaster-1",
        account_display_name="Channel A",
        granted_scopes=["user:read:email", "channel:read:subscriptions"],
        token_expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
    )
    await record_platform_connection(
        db_session,
        tenant_id=tenant_b.id,
        platform=Platform.TWITCH,
        external_account_id="broadcaster-1",
        account_display_name="Channel B",
        granted_scopes="user:read:email channel:read:subscriptions",
        token_expires_at=None,
    )
    await record_platform_connection(
        db_session,
        tenant_id=tenant_a.id,
        platform=Platform.TWITCH,
        external_account_id="broadcaster-1",
        account_display_name="Channel A Updated",
        granted_scopes=["user:read:email"],
        token_expires_at=None,
    )

    rows = (
        await db_session.scalars(
            select(PlatformConnection).where(
                PlatformConnection.platform == Platform.TWITCH,
                PlatformConnection.external_account_id == "broadcaster-1",
            )
        )
    ).all()
    assert len(rows) == 2
    tenant_a_row = next(row for row in rows if row.tenant_id == tenant_a.id)
    assert tenant_a_row.id == first.id
    assert tenant_a_row.account_display_name == "Channel A Updated"
    assert tenant_a_row.granted_scopes == ["user:read:email"]
    assert tenant_a_row.status == ConnectionStatus.CONNECTED.value

    changed = await set_platform_connection_status(
        db_session,
        tenant_id=tenant_a.id,
        platform=Platform.TWITCH,
        external_account_id="broadcaster-1",
        status=ConnectionStatus.DISCONNECTED,
    )
    assert changed.status == ConnectionStatus.DISCONNECTED.value
    assert changed.last_checked_at is not None


@pytest.mark.asyncio
async def test_signed_unsupported_kick_delivery_is_recorded_as_ignored(
    client: AsyncClient, db_session
):
    delivery_id = "01ARZ3NDEKTSV4RRFFQ69G5FAV"
    headers = {
        "Kick-Event-Message-Id": delivery_id,
        "Kick-Event-Message-Timestamp": datetime.now(timezone.utc).isoformat(),
        "Kick-Event-Signature": "verified-by-test",
        "Kick-Event-Type": "future.event.type",
        "Kick-Event-Version": "1",
        "Kick-Event-Subscription-Id": "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    }
    with patch(
        "app.api.v1.webhooks._verify_kick_signature",
        new=AsyncMock(return_value=True),
    ):
        first = await client.post(
            "/api/v1/webhooks/kick", content=b"{}", headers=headers
        )
        duplicate = await client.post(
            "/api/v1/webhooks/kick", content=b"{}", headers=headers
        )

    assert first.status_code == 204
    assert duplicate.status_code == 204
    receipt = await db_session.scalar(
        select(WebhookDelivery).where(
            WebhookDelivery.platform == Platform.KICK,
            WebhookDelivery.delivery_id == delivery_id,
        )
    )
    assert receipt is not None
    assert receipt.status == "ignored"
    assert receipt.attempts == 1
