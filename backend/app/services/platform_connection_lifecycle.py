"""Tenant-scoped platform connection lifecycle persistence."""

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.database.models import (
    ConnectionStatus,
    Platform,
    PlatformConnection,
)


async def record_platform_connection(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    platform: Platform,
    external_account_id: str,
    account_display_name: str | None,
    granted_scopes: list[str] | None,
    token_expires_at: datetime | None,
    status: ConnectionStatus = ConnectionStatus.CONNECTED,
    error_code: str | None = None,
    metadata: dict | None = None,
) -> PlatformConnection:
    """Upsert non-secret connection metadata for one tenant/provider account."""
    if not external_account_id or len(external_account_id) > 255:
        raise ValueError("invalid_external_account_id")
    connection = await db.scalar(
        select(PlatformConnection)
        .where(
            PlatformConnection.tenant_id == tenant_id,
            PlatformConnection.platform == platform,
            PlatformConnection.external_account_id == external_account_id,
        )
        .with_for_update()
    )
    now = datetime.now(timezone.utc)
    if connection is None:
        connection = PlatformConnection(
            tenant_id=tenant_id,
            platform=platform,
            external_account_id=external_account_id,
        )
        db.add(connection)
    connection.account_display_name = (account_display_name or "")[:255] or None
    connection.status = status.value
    raw_scopes = granted_scopes or []
    if isinstance(raw_scopes, str):
        raw_scopes = raw_scopes.split()
    connection.granted_scopes = sorted({str(scope) for scope in raw_scopes if scope})
    connection.token_expires_at = token_expires_at
    connection.last_checked_at = now
    connection.last_error_code = (error_code or "")[:80] or None
    connection.connection_metadata = {
        **(connection.connection_metadata or {}),
        **(metadata or {}),
    }
    if status == ConnectionStatus.CONNECTED and connection.connected_at is None:
        connection.connected_at = now
    await db.flush()
    return connection


async def set_platform_connection_status(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    platform: Platform,
    external_account_id: str,
    status: ConnectionStatus,
    error_code: str | None = None,
) -> PlatformConnection | None:
    connection = await db.scalar(
        select(PlatformConnection).where(
            PlatformConnection.tenant_id == tenant_id,
            PlatformConnection.platform == platform,
            PlatformConnection.external_account_id == external_account_id,
        )
    )
    if connection is None:
        return None
    connection.status = status.value
    connection.last_checked_at = datetime.now(timezone.utc)
    connection.last_error_code = (error_code or "")[:80] or None
    await db.flush()
    return connection
