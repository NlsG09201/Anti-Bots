"""TikTok Login Kit account connection.

This authorizes only the official user.info.basic profile scope. It does not
claim TikTok LIVE chat, viewer-roster, EventSub, or moderation access.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Query
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import CurrentUser
from app.core.config import get_settings
from app.core.security import encrypt_value
from app.infrastructure.cache.redis_client import RedisCache
from app.infrastructure.database.models import Platform, Stream
from app.infrastructure.database.session import get_db
from app.infrastructure.repositories.stream_repository import StreamRepository

router = APIRouter(prefix="/integrations/tiktok", tags=["TikTok Integration"])
settings = get_settings()
TIKTOK_AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/"
TIKTOK_TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/"
TIKTOK_USER_INFO_URL = "https://open.tiktokapis.com/v2/user/info/"


def _redirect(path: str) -> RedirectResponse:
    return RedirectResponse(f"{settings.app_frontend_url.rstrip('/')}{path}")


def _redirect_uri() -> str:
    configured = (settings.tiktok_redirect_uri or "").strip()
    if configured:
        return configured
    return f"{settings.app_public_url.rstrip('/')}/api/v1/integrations/tiktok/callback"


def _credentials_valid() -> bool:
    key = (settings.tiktok_client_key or "").strip()
    secret = (settings.tiktok_client_secret or "").strip()
    return bool(key and secret and key != secret)


@router.get("/setup")
async def tiktok_setup(_user: CurrentUser):
    return {
        "configured": _credentials_valid(),
        "redirect_uri": _redirect_uri(),
        "register_at": "https://developers.tiktok.com/",
        "scope": "user.info.basic",
        "live_monitoring_available": False,
        "live_moderation_available": False,
        "hint": "Activa Login Kit, registra la Redirect URI exacta y solicita user.info.basic. Esto conecta el perfil, no habilita TikTok LIVE.",
    }


@router.get("/authorize")
async def tiktok_authorize(current_user: CurrentUser):
    if not _credentials_valid():
        return _redirect("/dashboard/settings?tiktok_error=credentials_missing")
    state = secrets.token_urlsafe(32)
    cache = RedisCache(prefix="oauth")
    await cache.set(
        f"tiktok_state:{state}",
        {"user_id": str(current_user.id), "tenant_id": str(current_user.tenant_id)},
        ttl=900,
    )
    params = {
        "client_key": settings.tiktok_client_key,
        "response_type": "code",
        "scope": "user.info.basic",
        "redirect_uri": _redirect_uri(),
        "state": state,
    }
    return {"authorization_url": f"{TIKTOK_AUTHORIZE_URL}?{urlencode(params)}"}


@router.get("/callback")
async def tiktok_callback(
    code: str | None = Query(None),
    state: str | None = Query(None),
    error: str | None = Query(None),
    error_description: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    if error:
        return _redirect(f"/dashboard/settings?tiktok_error={error[:80]}")
    if not code or not state:
        return _redirect("/dashboard/settings?tiktok_error=missing_params")

    cache = RedisCache(prefix="oauth")
    stored = await cache.get(f"tiktok_state:{state}")
    if not stored:
        return _redirect("/dashboard/settings?tiktok_error=invalid_state")
    await cache.delete(f"tiktok_state:{state}")

    async with httpx.AsyncClient(timeout=20.0) as client:
        token_response = await client.post(
            TIKTOK_TOKEN_URL,
            data={
                "client_key": settings.tiktok_client_key,
                "client_secret": settings.tiktok_client_secret,
                "code": code,
                "grant_type": "authorization_code",
                "redirect_uri": _redirect_uri(),
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        token_response.raise_for_status()
        token_data = token_response.json()
        access_token = token_data.get("access_token")
        open_id = token_data.get("open_id")
        if not access_token or not open_id:
            return _redirect("/dashboard/settings?tiktok_error=token_exchange_failed")

        profile_response = await client.get(
            TIKTOK_USER_INFO_URL,
            params={"fields": "open_id,display_name,avatar_url"},
            headers={"Authorization": f"Bearer {access_token}"},
        )
        profile_response.raise_for_status()
        profile_payload = profile_response.json()

    profile = (profile_payload.get("data") or {}).get("user") or {}
    if profile_payload.get("error", {}).get("code") not in (None, "", "ok"):
        return _redirect("/dashboard/settings?tiktok_error=profile_unavailable")
    display_name = str(profile.get("display_name") or open_id)[:255]
    tenant_id = UUID(stored["tenant_id"])
    user_id = UUID(stored["user_id"])

    await StreamRepository(db).lock_identity(tenant_id, Platform.TIKTOK, str(open_id))
    result = await db.execute(
        select(Stream).where(
            Stream.tenant_id == tenant_id,
            Stream.platform == Platform.TIKTOK,
            Stream.external_id == str(open_id),
        )
    )
    stream = result.scalar_one_or_none()
    now = datetime.now(timezone.utc)
    expires = now + timedelta(seconds=max(60, int(token_data.get("expires_in") or 7200)))
    refresh_expires = now + timedelta(seconds=max(60, int(token_data.get("refresh_expires_in") or 15_552_000)))
    metadata = {
        "login": display_name,
        "tiktok_open_id": str(open_id),
        "tiktok_avatar_url": str(profile.get("avatar_url") or "")[:2048],
        "tiktok_scopes": str(token_data.get("scope") or "user.info.basic"),
        "tiktok_access_expires_at": expires.isoformat(),
        "tiktok_refresh_expires_at": refresh_expires.isoformat(),
        "tiktok_refresh_token_encrypted": encrypt_value(str(token_data.get("refresh_token") or "")) if token_data.get("refresh_token") else None,
        "tiktok_account_connected": True,
        "live_monitoring_available": False,
        "live_moderation_available": False,
        "monitor_mode": False,
        "soc_monitor": False,
        "force_monitor": False,
    }
    if stream:
        stream.channel_name = display_name
        stream.oauth_token_encrypted = encrypt_value(access_token)
        merged = dict(stream.settings or {})
        merged.update(metadata)
        stream.settings = merged
    else:
        stream = Stream(
            tenant_id=tenant_id,
            owner_id=user_id,
            platform=Platform.TIKTOK,
            external_id=str(open_id),
            channel_name=display_name,
            is_live=False,
            viewer_count=0,
            oauth_token_encrypted=encrypt_value(access_token),
            settings=metadata,
        )
        db.add(stream)
    await db.commit()
    return _redirect("/dashboard/settings?tiktok=connected")


@router.get("/status")
async def tiktok_status(current_user: CurrentUser, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Stream).where(
            Stream.tenant_id == current_user.tenant_id,
            Stream.platform == Platform.TIKTOK,
            Stream.oauth_token_encrypted.is_not(None),
        )
    )
    channels = result.scalars().all()
    return {
        "configured": _credentials_valid(),
        "connected": bool(channels),
        "channels": [
            {
                "id": str(stream.id),
                "channel_name": stream.channel_name,
                "external_id": stream.external_id,
                "has_oauth": bool(stream.oauth_token_encrypted),
                "live_monitoring_available": False,
                "live_moderation_available": False,
            }
            for stream in channels
        ],
        "live_capabilities": "unavailable_without_tiktok_approved_live_api_access",
    }
