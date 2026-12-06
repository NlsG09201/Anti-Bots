"""Durable idempotency ledger for verified provider webhook deliveries."""

from datetime import datetime, timedelta, timezone
import hashlib
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.database.models import (
    Platform,
    WebhookDelivery,
    WebhookDeliveryStatus,
)


_MAX_DELIVERY_ATTEMPTS = 10

_FINAL_STATES = {
    WebhookDeliveryStatus.PROCESSED.value,
    WebhookDeliveryStatus.IGNORED.value,
    WebhookDeliveryStatus.DEAD_LETTER.value,
}


async def claim_webhook_delivery(
    db: AsyncSession,
    *,
    platform: Platform,
    delivery_id: str,
    event_type: str,
    raw_body: bytes,
    tenant_id: UUID | None = None,
    stream_id: UUID | None = None,
) -> tuple[WebhookDelivery | None, bool]:
    """Claim a signed delivery once; failed/retrying deliveries can be reclaimed."""
    digest = hashlib.sha256(raw_body).hexdigest()
    existing = await db.scalar(
        select(WebhookDelivery)
        .where(
            WebhookDelivery.platform == platform,
            WebhookDelivery.delivery_id == delivery_id,
        )
        .with_for_update()
    )
    if existing is not None:
        if existing.payload_sha256 != digest or existing.event_type != event_type:
            raise ValueError("provider_delivery_id_payload_mismatch")
        if existing.status in _FINAL_STATES:
            return existing, False
        if existing.status == WebhookDeliveryStatus.PROCESSING.value:
            updated_at = existing.updated_at
            if updated_at is not None and updated_at.tzinfo is None:
                updated_at = updated_at.replace(tzinfo=timezone.utc)
            if updated_at is not None and datetime.now(timezone.utc) - updated_at < timedelta(minutes=5):
                return existing, False
        if existing.attempts >= _MAX_DELIVERY_ATTEMPTS:
            existing.status = WebhookDeliveryStatus.DEAD_LETTER.value
            await db.commit()
            return existing, False
        existing.status = WebhookDeliveryStatus.PROCESSING.value
        existing.attempts += 1
        existing.last_error_code = None
        existing.next_retry_at = None
        if tenant_id is not None:
            existing.tenant_id = tenant_id
        if stream_id is not None:
            existing.stream_id = stream_id
        await db.commit()
        await db.refresh(existing)
        return existing, True

    receipt = WebhookDelivery(
        platform=platform,
        delivery_id=delivery_id,
        idempotency_key=hashlib.sha256(delivery_id.encode('utf-8')).hexdigest(),
        event_type=event_type,
        tenant_id=tenant_id,
        stream_id=stream_id,
        status=WebhookDeliveryStatus.PROCESSING.value,
        attempts=1,
        payload_sha256=digest,
        received_at=datetime.now(timezone.utc),
    )
    db.add(receipt)
    try:
        await db.commit()
        await db.refresh(receipt)
        return receipt, True
    except IntegrityError:
        await db.rollback()
        raced = await db.scalar(
            select(WebhookDelivery).where(
                WebhookDelivery.platform == platform,
                WebhookDelivery.delivery_id == delivery_id,
            )
        )
        if raced is not None and raced.payload_sha256 != digest:
            raise ValueError("provider_delivery_id_payload_mismatch")
        return raced, False


async def finish_webhook_delivery(
    db: AsyncSession,
    receipt_id: UUID,
    *,
    succeeded: bool,
    ignored: bool = False,
    error_code: str | None = None,
    tenant_id: UUID | None = None,
    stream_id: UUID | None = None,
) -> None:
    receipt = await db.scalar(
        select(WebhookDelivery).where(WebhookDelivery.id == receipt_id).with_for_update()
    )
    if receipt is None:
        return
    if tenant_id is not None:
        receipt.tenant_id = tenant_id
    if stream_id is not None:
        receipt.stream_id = stream_id
    if ignored:
        receipt.status = WebhookDeliveryStatus.IGNORED.value
    elif succeeded:
        receipt.status = WebhookDeliveryStatus.PROCESSED.value
        receipt.processed_at = datetime.now(timezone.utc)
        receipt.last_error_code = None
    else:
        receipt.status = WebhookDeliveryStatus.FAILED.value
        receipt.last_error_code = (error_code or "processing_failed")[:80]
    await db.commit()
