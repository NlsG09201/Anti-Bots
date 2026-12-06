import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
import httpx

from app.api.dependencies import CurrentUser, StreamModeratorUser
from app.core.config import get_settings
from app.core.exceptions import AuthorizationError, NotFoundError, ValidationError
from app.core.logging import get_logger
from app.api.oauth_errors import oauth_exchange_public_message
from app.core.security import encrypt_value
from app.infrastructure.cache.redis_client import RedisCache
from app.infrastructure.database.models import Platform, PlatformConnection, Stream, UserRole
from app.infrastructure.database.session import get_db
from app.infrastructure.repositories.stream_repository import StreamRepository
from app.integrations.twitch.oauth import (
    TwitchOAuth,
    resolve_twitch_redirect_uri,
    twitch_credentials_valid,
)
from app.integrations.twitch.eventsub import TwitchEventSubClient
from app.services.platform_connection_lifecycle import record_platform_connection, set_platform_connection_status
from app.infrastructure.database.models import ConnectionStatus

router = APIRouter(prefix="/integrations/twitch", tags=["Twitch Integration"])
settings = get_settings()
logger = get_logger(__name__)

EVENT_TYPES = [
    "channel.follow",
    "channel.raid",
    "stream.online",
    "stream.offline",
    "channel.chat.message",
]


@router.get("/setup")
async def twitch_setup(current_user: CurrentUser):
    """Diagnóstico: qué URI usa el servidor y si las credenciales son válidas."""
    cid = settings.twitch_client_id or ""
    return {
        "redirect_uri": resolve_twitch_redirect_uri(),
        "client_id_prefix": cid[:12] + "..." if len(cid) > 12 else cid,
        "credentials_ok": twitch_credentials_valid(),
        "client_id_equals_secret": bool(
            cid and cid == (settings.twitch_client_secret or "").strip()
        ),
        "register_at": "https://dev.twitch.tv/console/apps",
        "hint": (
            "En Twitch → OAuth Redirect URLs debe existir exactamente redirect_uri. "
            "Client ID y Client Secret deben ser distintos (app real en dev.twitch.tv)."
        ),
    }


async def _start_oauth(state_payload: dict, *, force_verify: bool = False) -> str:
    state = secrets.token_urlsafe(32)
    cache = RedisCache(prefix="oauth")
    await cache.set(f"state:{state}", state_payload, ttl=900)
    oauth = TwitchOAuth()
    return oauth.get_authorization_url(state, force_verify=force_verify)


async def _ensure_stream_eventsub(stream: Stream, access_token: str) -> dict:
    if not settings.twitch_eventsub_callback_url or not settings.twitch_webhook_secret:
        report = {
            event_type: {"status": "not_configured"}
            for event_type in EVENT_TYPES
        }
    else:
        eventsub = TwitchEventSubClient(access_token)
        report = {}
        for event_type in EVENT_TYPES:
            try:
                subscription_client = eventsub
                chat_user_id = None
                if event_type == "channel.chat.message":
                    from app.services.twitch_chat_moderation import get_twitch_bot_credentials

                    bot_token, bot_id, _ = await get_twitch_bot_credentials(stream)
                    if bot_token and bot_id:
                        subscription_client = TwitchEventSubClient(bot_token)
                        chat_user_id = bot_id
                result = await subscription_client.ensure_subscription(
                    event_type,
                    stream.external_id,
                    chat_user_id=chat_user_id,
                )
                item = result.get("data", [{}])[0]
                report[event_type] = {
                    "status": "enabled",
                    "id": item.get("id"),
                    "existing": bool(result.get("existing")),
                }
            except Exception as exc:
                report[event_type] = {
                    "status": "error",
                    "message": "No se pudo crear la suscripción. Revisa la configuración de Twitch y vuelve a intentarlo.",
                }
                logger.warning(
                    "twitch_eventsub_subscription_failed",
                    stream_id=str(stream.id),
                    event_type=event_type,
                    error_type=type(exc).__name__,
                )

    metadata = dict(stream.settings or {})
    metadata["eventsub_subscriptions"] = report
    stream.settings = metadata
    return report


@router.get("/authorize")
async def twitch_authorize(
    current_user: CurrentUser,
    upgrade_stream_id: Optional[UUID] = Query(None),
    return_to: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    if not settings.twitch_client_id:
        raise ValidationError("Twitch integration is not configured")
    if not twitch_credentials_valid():
        raise ValidationError(
            "Credenciales Twitch inválidas en el servidor: Client ID y Client Secret "
            "no pueden ser iguales. Crea una app en https://dev.twitch.tv/console/apps "
            "y actualiza TWITCH_CLIENT_ID y TWITCH_CLIENT_SECRET en Render."
        )

    if upgrade_stream_id:
        result = await db.execute(
            select(Stream).where(
                Stream.id == upgrade_stream_id,
                Stream.tenant_id == current_user.tenant_id,
                Stream.platform == Platform.TWITCH,
            )
        )
        stream = result.scalar_one_or_none()
        if not stream:
            raise NotFoundError("Twitch account")
        if stream.owner_id != current_user.id and current_user.role not in (
            UserRole.ADMIN,
            UserRole.SUPER_ADMIN,
        ):
            raise AuthorizationError("Only the account owner or a tenant administrator can reconnect it")

    payload = {
        "user_id": str(current_user.id),
        "tenant_id": str(current_user.tenant_id),
    }
    if upgrade_stream_id:
        payload["upgrade_stream_id"] = str(upgrade_stream_id)
    if return_to == "/dashboard/twitch-moderator":
        payload["return_to"] = return_to
    url = await _start_oauth(
        payload,
        force_verify=payload.get("return_to") == "/dashboard/twitch-moderator",
    )
    return {"authorization_url": url}


@router.get("/invite/{invite_token}/start")
async def start_invite_oauth(invite_token: str):
    """Inicio OAuth publico (sin login SOC) usando token de invitacion."""
    if not twitch_credentials_valid():
        raise ValidationError("Twitch no configurado en el servidor")

    cache = RedisCache(prefix="oauth")
    stored = await cache.get(f"invite:{invite_token}")
    if not stored:
        raise ValidationError("Invitacion invalida o expirada")

    url = await _start_oauth({
        "tenant_id": stored["tenant_id"],
        "upgrade_stream_id": stored["stream_id"],
        "invite": invite_token,
        "public_invite": True,
    })
    return RedirectResponse(url)


def _frontend_redirect(path: str) -> RedirectResponse:
    base = settings.app_frontend_url.rstrip("/")
    return RedirectResponse(f"{base}{path}")


def _oauth_error_redirect(
    provider: str,
    error_code: str,
    message: str,
    *,
    extra: str = "",
) -> RedirectResponse:
    prefix = f"/dashboard/settings?{provider}_error={quote(error_code)}&{provider}_msg={quote(message)}"
    if extra:
        prefix += f"&{extra}"
    return _frontend_redirect(prefix)


@router.get("/callback")
async def twitch_callback(
    code: Optional[str] = Query(None),
    state: Optional[str] = Query(None),
    error: Optional[str] = Query(None),
    error_description: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    if error:
        msg = quote((error_description or error)[:200])
        if state:
            cache = RedisCache(prefix="oauth")
            stored_error = await cache.get(f"state:{state}")
            if stored_error and stored_error.get("flow") == "twitch_chat_moderator_bot":
                await cache.delete(f"state:{state}")
                stream_id = quote(str(stored_error.get("stream_id") or ""))
                return _frontend_redirect(
                    f"/dashboard/twitch-moderator?stream={stream_id}"
                    f"&bot_error={quote(error)}&bot_msg={msg}"
                )
            if stored_error and stored_error.get("return_to") == "/dashboard/twitch-moderator":
                await cache.delete(f"state:{state}")
                stream_id = quote(str(stored_error.get("upgrade_stream_id") or ""))
                return _frontend_redirect(
                    f"/dashboard/twitch-moderator?stream={stream_id}"
                    "&bot_error=channel_scope_denied&bot_msg="
                    + quote("Debes autorizar channel:manage:moderators para añadir el bot desde StreamShield.")
                )
        return _frontend_redirect(f"/dashboard/settings?twitch_error={quote(error)}&twitch_msg={msg}")

    if not code or not state:
        return _frontend_redirect("/dashboard/settings?twitch_error=missing_params")

    cache = RedisCache(prefix="oauth")
    stored = await cache.get(f"state:{state}")
    if not stored:
        raise ValidationError("Invalid or expired OAuth state")

    await cache.delete(f"state:{state}")

    oauth = TwitchOAuth()
    try:
        token_data = await oauth.exchange_code(code)
    except httpx.HTTPStatusError as exc:
        logger.warning(
            "twitch_oauth_token_exchange_failed",
            error_type=type(exc).__name__,
            status_code=exc.response.status_code,
        )
        return _oauth_error_redirect(
            "twitch",
            "token_exchange_failed",
            oauth_exchange_public_message("Twitch", exc),
            extra=f"twitch_redirect_uri={quote(resolve_twitch_redirect_uri())}",
        )
    except httpx.HTTPError as exc:
        logger.warning("twitch_oauth_token_exchange_failed", error_type=type(exc).__name__)
        return _oauth_error_redirect(
            "twitch",
            "token_exchange_failed",
            oauth_exchange_public_message("Twitch", exc),
            extra=f"twitch_redirect_uri={quote(resolve_twitch_redirect_uri())}",
        )
    access_token = token_data["access_token"]
    refresh_token = token_data.get("refresh_token", "")
    token_expires_at = (
        datetime.now(timezone.utc)
        + timedelta(seconds=max(int(token_data.get("expires_in") or 14400), 60))
    ).isoformat()

    user_info = await _get_twitch_user(access_token)
    if not user_info:
        raise ValidationError("Could not fetch Twitch user profile")

    broadcaster_id = user_info["id"]
    login = user_info["login"]

    if stored.get("flow") == "twitch_chat_moderator_bot":
        granted_scopes = set(token_data.get("scope") or [])
        required_scopes = set(TwitchOAuth.CHAT_MODERATOR_SCOPES)
        if not required_scopes.issubset(granted_scopes):
            missing = ", ".join(sorted(required_scopes - granted_scopes))
            return _frontend_redirect(
                f"/dashboard/twitch-moderator?stream={quote(str(stored.get('stream_id') or ''))}"
                f"&bot_error=missing_scopes&bot_msg={quote('Faltan permisos de Twitch: ' + missing)}"
            )
        result = await db.execute(
            select(Stream).where(
                Stream.id == UUID(stored["stream_id"]),
                Stream.tenant_id == UUID(stored["tenant_id"]),
                Stream.platform == Platform.TWITCH,
            )
        )
        stream = result.scalar_one_or_none()
        if not stream:
            return _frontend_redirect("/dashboard/twitch-moderator?bot_error=channel_missing")
        if broadcaster_id == stream.external_id:
            return _frontend_redirect(
                f"/dashboard/twitch-moderator?stream={stream.id}&bot_error=same_account"
                "&bot_msg=Conecta+una+cuenta+separada+para+el+bot+moderador"
            )
        metadata = dict(stream.settings or {})
        metadata.update({
            "twitch_bot_access_token_encrypted": encrypt_value(access_token),
            "twitch_bot_refresh_token_encrypted": encrypt_value(refresh_token) if refresh_token else None,
            "twitch_bot_access_expires_at": token_expires_at,
            "twitch_bot_user_id": broadcaster_id,
            "twitch_bot_login": login,
        })
        stream.settings = metadata
        await db.flush()
        try:
            result = await TwitchEventSubClient(access_token).ensure_subscription(
                "channel.chat.message",
                stream.external_id,
                chat_user_id=broadcaster_id,
            )
            metadata = dict(stream.settings or {})
            metadata["twitch_bot_eventsub_status"] = "enabled"
            report = dict(metadata.get("eventsub_subscriptions", {}))
            item = result.get("data", [{}])[0]
            report["channel.chat.message"] = {
                "status": "enabled",
                "id": item.get("id"),
                "existing": bool(result.get("existing")),
            }
            metadata["eventsub_subscriptions"] = report
            stream.settings = metadata
        except Exception as exc:
            logger.warning(
                "twitch_moderator_bot_eventsub_failed",
                stream_id=str(stream.id),
                error_type=type(exc).__name__,
            )
            metadata = dict(stream.settings or {})
            metadata["twitch_bot_eventsub_status"] = "error"
            stream.settings = metadata
        await db.commit()
        return _frontend_redirect(f"/dashboard/twitch-moderator?stream={stream.id}&bot=connected")

    upgrade_id = stored.get("upgrade_stream_id")

    await StreamRepository(db).lock_identity(
        UUID(stored["tenant_id"]), Platform.TWITCH, broadcaster_id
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
        if stream and stream.external_id != broadcaster_id:
            expected = (stream.settings or {}).get("login", stream.channel_name)
            return _frontend_redirect(
                f"/dashboard/channels?twitch_error=wrong_account"
                f"&twitch_msg={quote(f'Debes conectar la cuenta @{expected}')}"
            )
        if (
            stream
            and stored.get("return_to") == "/dashboard/twitch-moderator"
            and "channel:manage:moderators" not in set(token_data.get("scope") or [])
        ):
            stream_id = quote(str(stream.id))
            message = quote(
                "Twitch no concedió channel:manage:moderators. Vuelve a autorizar este permiso para que StreamShield pueda añadir el bot."
            )
            return _frontend_redirect(
                f"/dashboard/twitch-moderator?stream={stream_id}"
                f"&bot_error=channel_scope_missing&bot_msg={message}"
            )

    if not stream:
        result = await db.execute(
            select(Stream).where(
                Stream.tenant_id == UUID(stored["tenant_id"]),
                Stream.platform == Platform.TWITCH,
                Stream.external_id == broadcaster_id,
            )
        )
        stream = result.scalar_one_or_none()

    owner_id = stored.get("user_id")
    if not owner_id and stream:
        owner_id = str(stream.owner_id)

    if stream:
        stream.channel_name = user_info.get("display_name", login)
        stream.oauth_token_encrypted = encrypt_value(access_token)
        meta = stream.settings or {}
        meta["refresh_token_encrypted"] = encrypt_value(refresh_token) if refresh_token else None
        meta["oauth_access_expires_at"] = token_expires_at
        meta["monitor_mode"] = False
        meta["is_owned"] = True
        meta["auto_mitigate"] = True
        stream.settings = meta
    else:
        if not owner_id:
            return _frontend_redirect("/dashboard/channels?twitch_error=missing_owner")
        stream = Stream(
            tenant_id=UUID(stored["tenant_id"]),
            owner_id=UUID(owner_id),
            platform=Platform.TWITCH,
            external_id=broadcaster_id,
            channel_name=user_info.get("display_name", login),
            oauth_token_encrypted=encrypt_value(access_token),
            settings={
                "refresh_token_encrypted": encrypt_value(refresh_token) if refresh_token else None,
                "oauth_access_expires_at": token_expires_at,
                "login": login,
                "monitor_mode": False,
                "is_owned": True,
                "auto_mitigate": True,
            },
        )
        db.add(stream)

    await db.flush()

    eventsub_report = await _ensure_stream_eventsub(stream, access_token)
    await record_platform_connection(
        db,
        tenant_id=stream.tenant_id,
        platform=Platform.TWITCH,
        external_account_id=broadcaster_id,
        account_display_name=user_info.get("display_name", login),
        granted_scopes=token_data.get("scope") or [],
        token_expires_at=datetime.fromisoformat(token_expires_at),
        status=(
            ConnectionStatus.CONNECTED
            if eventsub_report and all(
                item.get("status") == "enabled" for item in eventsub_report.values()
            )
            else ConnectionStatus.DEGRADED
        ),
        metadata={
            "eventsub_configured": bool(settings.twitch_eventsub_callback_url and settings.twitch_webhook_secret),
            "eventsub_subscription_count": sum(
                1 for item in eventsub_report.values()
                if item.get("status") == "enabled"
            ),
        },
    )
    await db.commit()

    if stored.get("return_to") == "/dashboard/twitch-moderator":
        return _frontend_redirect(
            f"/dashboard/twitch-moderator?stream={stream.id}&twitch=connected"
        )

    if stored.get("invite") or stored.get("upgrade_stream_id"):
        await cache.delete(f"invite:{stored['invite']}") if stored.get("invite") else None
        if upgrade_id:
            return _frontend_redirect("/dashboard/channels?twitch=connected")
        return _frontend_redirect("/dashboard/channels?twitch=connected")
    return _frontend_redirect("/dashboard/settings?twitch=connected")


@router.get("/status")
async def twitch_status(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Stream).where(
            Stream.tenant_id == current_user.tenant_id,
            Stream.platform == Platform.TWITCH,
        )
    )
    streams = result.scalars().all()
    connection_rows = (
        await db.scalars(
            select(PlatformConnection).where(
                PlatformConnection.tenant_id == current_user.tenant_id,
                PlatformConnection.platform == Platform.TWITCH,
            )
        )
    ).all()
    connections_by_account = {row.external_account_id: row for row in connection_rows}
    return {
        "connected": any(s.oauth_token_encrypted for s in streams),
        "configured": twitch_credentials_valid(),
        "redirect_uri": resolve_twitch_redirect_uri(),
        "credentials_ok": twitch_credentials_valid(),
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
                "chat_events_ready": (
                    (s.settings or {}).get("eventsub_subscriptions", {})
                    .get("channel.chat.message", {})
                    .get("status") == "enabled"
                ),
                "eventsub_subscriptions": (s.settings or {}).get(
                    "eventsub_subscriptions", {}
                ),
            }
            for s in streams
        ],
    }


@router.delete("/disconnect/{stream_id}")
async def disconnect_twitch_account(
    stream_id: UUID,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Stream).where(
            Stream.id == stream_id,
            Stream.tenant_id == current_user.tenant_id,
            Stream.platform == Platform.TWITCH,
        )
    )
    stream = result.scalar_one_or_none()
    if not stream:
        raise NotFoundError("Twitch account")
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
        platform=Platform.TWITCH,
        external_account_id=stream.external_id,
        status=ConnectionStatus.DISCONNECTED,
    )
    await db.commit()
    return response


@router.post("/subscribe/{stream_id}")
async def subscribe_events(
    stream_id: UUID,
    current_user: StreamModeratorUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Stream).where(
            Stream.id == stream_id,
            Stream.tenant_id == current_user.tenant_id,
            Stream.platform == Platform.TWITCH,
        )
    )
    stream = result.scalar_one_or_none()
    if not stream or not stream.oauth_token_encrypted:
        raise NotFoundError("Stream")
    if stream.owner_id != current_user.id and current_user.role not in (
        UserRole.ADMIN,
        UserRole.SUPER_ADMIN,
    ):
        raise AuthorizationError("Only the account owner or a tenant administrator can manage subscriptions")

    from app.services.platforms.oauth_tokens import get_stream_access_token

    access_token = await get_stream_access_token(stream)
    if not access_token:
        raise ValidationError("Vuelve a conectar Twitch para renovar sus permisos")
    report = await _ensure_stream_eventsub(stream, access_token)
    await db.flush()
    return {"subscriptions": report}


async def _get_twitch_user(access_token: str) -> Optional[dict]:
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(
                "https://api.twitch.tv/helix/users",
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Client-Id": settings.twitch_client_id,
                },
            )
            if response.status_code != 200:
                return None
            users = response.json().get("data", [])
            return users[0] if users else None
    except Exception:
        return None
