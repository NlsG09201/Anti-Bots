"""YouTube Live OAuth integration."""

from __future__ import annotations

import secrets
from typing import Optional
from urllib.parse import quote
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Query
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import CurrentUser
from app.api.oauth_errors import oauth_exchange_public_message
from app.core.config import get_settings
from app.core.exceptions import AuthorizationError, NotFoundError, ValidationError
from app.core.logging import get_logger
from app.core.security import encrypt_value
from app.infrastructure.cache.redis_client import RedisCache
from app.infrastructure.database.models import Platform, Stream, UserRole, ConnectionStatus, PlatformConnection
from app.infrastructure.database.session import get_db
from app.services.platform_connection_lifecycle import record_platform_connection, set_platform_connection_status
from app.infrastructure.repositories.stream_repository import StreamRepository
from app.integrations.youtube.constants import resolve_youtube_redirect_uri
from app.integrations.youtube.oauth import YouTubeOAuth, youtube_credentials_valid

router = APIRouter(prefix="/integrations/youtube", tags=["YouTube Integration"])
settings = get_settings()
logger = get_logger(__name__)


def _frontend_redirect(path: str) -> RedirectResponse:
    return RedirectResponse(f"{settings.app_frontend_url.rstrip('/')}{path}")


def _oauth_error_redirect(error_code: str, message: str, *, extra: str = "") -> RedirectResponse:
    path = (
        f"/dashboard/settings?youtube_error={quote(error_code)}"
        f"&youtube_msg={quote(message)}"
    )
    if extra:
        path += f"&{extra}"
    return _frontend_redirect(path)


@router.get("/setup")
async def youtube_setup(_user: CurrentUser):
    cid = settings.youtube_client_id or ""
    return {
        "redirect_uri": resolve_youtube_redirect_uri(),
        "client_id_prefix": cid[:20] + "..." if len(cid) > 20 else cid,
        "credentials_ok": youtube_credentials_valid(),
        "register_at": "https://console.cloud.google.com/apis/credentials",
        "hint": "Activa YouTube Data API v3 y añade la redirect URI exacta.",
    }


@router.get("/authorize")
async def youtube_authorize(
    current_user: CurrentUser,
    upgrade_stream_id: Optional[UUID] = Query(None),
):
    if not youtube_credentials_valid():
        raise ValidationError(
            "YouTube OAuth no configurado. Define YOUTUBE_CLIENT_ID y YOUTUBE_CLIENT_SECRET."
        )
    state = secrets.token_urlsafe(32)
    cache = RedisCache(prefix="oauth")
    payload = {
        "user_id": str(current_user.id),
        "tenant_id": str(current_user.tenant_id),
        "provider": "youtube",
    }
    if upgrade_stream_id:
        payload["upgrade_stream_id"] = str(upgrade_stream_id)
    await cache.set(f"youtube_state:{state}", payload, ttl=900)
    oauth = YouTubeOAuth()
    return {"authorization_url": oauth.get_authorization_url(state)}


@router.get("/callback")
async def youtube_callback(
    code: Optional[str] = Query(None),
    state: Optional[str] = Query(None),
    error: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    if error:
        return _frontend_redirect(
            f"/dashboard/settings?youtube_error={quote(error)}"
        )
    if not code or not state:
        return _frontend_redirect("/dashboard/settings?youtube_error=missing_params")

    cache = RedisCache(prefix="oauth")
    stored = await cache.get(f"youtube_state:{state}")
    if not stored:
        return _frontend_redirect(
            "/dashboard/settings?youtube_error=invalid_state"
            "&youtube_msg=OAuth+state+invalido+o+expirado.+Intenta+conectar+de+nuevo"
        )
    await cache.delete(f"youtube_state:{state}")

    oauth = YouTubeOAuth()
    try:
        token_data = await oauth.exchange_code(code)
    except httpx.HTTPStatusError as exc:
        logger.warning(
            "youtube_oauth_token_exchange_failed",
            error_type=type(exc).__name__,
            status_code=exc.response.status_code,
        )
        return _oauth_error_redirect(
            "token_exchange_failed",
            oauth_exchange_public_message("YouTube", exc),
            extra=f"youtube_redirect_uri={quote(resolve_youtube_redirect_uri())}",
        )
    except httpx.HTTPError as exc:
        logger.warning("youtube_oauth_token_exchange_failed", error_type=type(exc).__name__)
        return _oauth_error_redirect(
            "token_exchange_failed",
            oauth_exchange_public_message("YouTube", exc),
            extra=f"youtube_redirect_uri={quote(resolve_youtube_redirect_uri())}",
        )
    access_token = token_data["access_token"]
    refresh_token = token_data.get("refresh_token", "")

    channel = await _fetch_youtube_channel(access_token)
    channel_id = channel.get("id", "")
    title = channel.get("snippet", {}).get("title", channel_id)
    if not channel_id:
        return _frontend_redirect(
            "/dashboard/settings?youtube_error=no_channel"
            "&youtube_msg=Sin+canal+de+YouTube+en+esta+cuenta"
        )

    upgrade_id = stored.get("upgrade_stream_id")
    await StreamRepository(db).lock_identity(
        UUID(stored["tenant_id"]), Platform.YOUTUBE, channel_id
    )
    stream = None
    if upgrade_id:
        result = await db.execute(
            select(Stream).where(
                Stream.id == UUID(upgrade_id),
                Stream.tenant_id == UUID(stored["tenant_id"]),
            )
        )
        stream = result.scalar_one_or_none()

    if not stream:
        result = await db.execute(
            select(Stream).where(
                Stream.tenant_id == UUID(stored["tenant_id"]),
                Stream.platform == Platform.YOUTUBE,
                Stream.external_id == channel_id,
            )
        )
        stream = result.scalar_one_or_none()

    meta = {
        "login": title,
        "monitor_mode": False,
        "soc_monitor": True,
        "is_owned": True,
        "auto_mitigate": True,
        "force_monitor": True,
    }
    from datetime import datetime, timedelta, timezone
    expires_in = int(token_data.get("expires_in") or 3600)
    meta["oauth_access_expires_at"] = (
        datetime.now(timezone.utc) + timedelta(seconds=max(expires_in, 60))
    ).isoformat()
    if refresh_token:
        meta["refresh_token_encrypted"] = encrypt_value(refresh_token)

    if stream:
        stream.channel_name = title
        stream.external_id = channel_id
        stream.oauth_token_encrypted = encrypt_value(access_token)
        existing = dict(stream.settings or {})
        existing.update(meta)
        stream.settings = existing
    else:
        stream = Stream(
            tenant_id=UUID(stored["tenant_id"]),
            owner_id=UUID(stored["user_id"]),
            platform=Platform.YOUTUBE,
            external_id=channel_id,
            channel_name=title,
            oauth_token_encrypted=encrypt_value(access_token),
            settings=meta,
        )
        db.add(stream)

    await db.commit()
    expires_at = datetime.fromisoformat(meta["oauth_access_expires_at"])
    await record_platform_connection(
        db,
        tenant_id=stream.tenant_id,
        platform=Platform.YOUTUBE,
        external_account_id=channel_id,
        account_display_name=title,
        granted_scopes=token_data.get("scope") or [],
        token_expires_at=expires_at,
        status=ConnectionStatus.CONNECTED,
    )
    await db.commit()
    if upgrade_id:
        return _frontend_redirect(f"/dashboard/viewers?stream={upgrade_id}&youtube=connected")
    return _frontend_redirect("/dashboard/settings?youtube=connected")


@router.get("/status")
async def youtube_status(current_user: CurrentUser, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Stream).where(
            Stream.tenant_id == current_user.tenant_id,
            Stream.platform == Platform.YOUTUBE,
        )
    )
    streams = result.scalars().all()
    connection_rows = (
        await db.scalars(
            select(PlatformConnection).where(
                PlatformConnection.tenant_id == current_user.tenant_id,
                PlatformConnection.platform == Platform.YOUTUBE,
            )
        )
    ).all()
    connections_by_account = {row.external_account_id: row for row in connection_rows}
    return {
        "connected": any(s.oauth_token_encrypted for s in streams),
        "configured": youtube_credentials_valid(),
        "redirect_uri": resolve_youtube_redirect_uri(),
        "api_key_set": bool(settings.youtube_api_key),
        "channels": [
            {
                "id": str(s.id),
                "channel_name": s.channel_name,
                "external_id": s.external_id,
                "is_live": s.is_live,
                "has_oauth": bool(s.oauth_token_encrypted),
                "connection_status": (
                    connections_by_account[s.external_id].status
                    if s.external_id in connections_by_account
                    else (
                        ConnectionStatus.CONNECTED.value
                        if s.oauth_token_encrypted
                        else ConnectionStatus.NOT_CONFIGURED.value
                    )
                ),
                "connection_last_checked_at": (
                    connections_by_account[s.external_id].last_checked_at.isoformat()
                    if s.external_id in connections_by_account
                    and connections_by_account[s.external_id].last_checked_at
                    else None
                ),
                "connection_error_code": (
                    connections_by_account[s.external_id].last_error_code
                    if s.external_id in connections_by_account else None
                ),
                "granted_scopes": (
                    connections_by_account[s.external_id].granted_scopes
                    if s.external_id in connections_by_account else []
                ),
                "token_expires_at": (
                    connections_by_account[s.external_id].token_expires_at.isoformat()
                    if s.external_id in connections_by_account
                    and connections_by_account[s.external_id].token_expires_at
                    else None
                ),
                "can_disconnect": s.owner_id == current_user.id or current_user.role in (
                    UserRole.ADMIN,
                    UserRole.SUPER_ADMIN,
                ),
            }
            for s in streams
        ],
    }


@router.delete("/disconnect/{stream_id}")
async def disconnect_youtube_account(
    stream_id: UUID,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Stream).where(
            Stream.id == stream_id,
            Stream.tenant_id == current_user.tenant_id,
            Stream.platform == Platform.YOUTUBE,
        )
    )
    stream = result.scalar_one_or_none()
    if not stream:
        raise NotFoundError("YouTube account")
    if stream.owner_id != current_user.id and current_user.role not in (
        UserRole.ADMIN,
        UserRole.SUPER_ADMIN,
    ):
        raise AuthorizationError("Only the account owner or a tenant administrator can disconnect it")

    from app.services.platforms.oauth_revocation import disconnect_stream_account

    response = await disconnect_stream_account(stream)
    await set_platform_connection_status(
        db,
        tenant_id=stream.tenant_id,
        platform=Platform.YOUTUBE,
        external_account_id=stream.external_id,
        status=ConnectionStatus.DISCONNECTED,
    )
    await db.commit()
    return response


async def _fetch_youtube_channel(access_token: str) -> dict:
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(
            "https://www.googleapis.com/youtube/v3/channels",
            headers={"Authorization": f"Bearer {access_token}"},
            params={"part": "snippet", "mine": "true"},
        )
        if response.status_code != 200:
            return {}
        items = response.json().get("items", [])
        return items[0] if items else {}
