"""Enterprise platform APIs: multi-platform sync, anomaly, network policy."""

from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import AdminUser, AnalystUser, get_db
from app.infrastructure.database.models import Stream, Tenant
from app.infrastructure.security.ip_analysis import analyze_client_ip
from app.services.detection.anomaly_intelligence import AnomalyIntelligenceService
from app.services.platforms.registry import get_platform_adapter
from app.services.platforms.sync_service import PlatformSyncService
from app.services.security.network_policy import NetworkPolicyEngine
from sqlalchemy import text
from app.core.config import get_settings
from app.infrastructure.cache.redis_client import get_redis
from app.infrastructure.mongodb.client import get_mongo_db

router = APIRouter(prefix="/enterprise", tags=["Enterprise"])


@router.get("/data-services/status")
async def get_data_services_status(
    current_user: AdminUser,
    db: AsyncSession = Depends(get_db),
):
    """Report configured free/provider-backed data services without exposing secrets."""
    postgres_status = "connected"
    try:
        await db.execute(text("SELECT 1"))
    except Exception:
        postgres_status = "unavailable"

    redis_status = "not_configured"
    try:
        redis = await get_redis()
        await redis.ping()
        redis_status = "connected"
    except Exception:
        redis_status = "unavailable"

    mongo_status = "not_configured"
    settings = get_settings()
    if settings.mongodb_uri:
        try:
            mongo_status = "connected" if await get_mongo_db() is not None else "unavailable"
        except Exception:
            mongo_status = "unavailable"

    return {
        "tenant_id": str(current_user.tenant_id),
        "services": {
            "postgresql": {
                "status": postgres_status,
                "role": "primary transactional database",
            },
            "redis": {
                "status": redis_status,
                "role": "cache, queue and realtime pub/sub",
            },
            "mongodb": {
                "status": mongo_status,
                "role": "optional AI feature archive and supplemental analytics",
            },
        },
    }


@router.get("/platforms")
async def list_platform_capabilities(_user: AnalystUser):
    """Supported platforms and adapter capabilities."""
    from app.infrastructure.database.models import Platform

    items = []
    for platform in (Platform.TWITCH, Platform.KICK, Platform.YOUTUBE, Platform.TIKTOK):
        adapter = get_platform_adapter(platform)
        official_access = platform != Platform.TIKTOK
        items.append({
            "platform": platform.value,
            "oauth": await adapter.supports_oauth(),
            "live_status": official_access,
            "viewer_sync": official_access,
            "moderation": official_access,
            "status": "available" if official_access else "requires_approved_official_api",
            "limitation": (
                None
                if official_access
                else "TikTok LIVE status, chat and moderation require approved official API access."
            ),
        })
    return {"platforms": items}


@router.get("/subscription/status")
async def get_subscription_status(
    current_user: AdminUser,
    db: AsyncSession = Depends(get_db),
):
    """Return persisted tenant subscription configuration, not a billing claim."""
    tenant = await db.get(Tenant, current_user.tenant_id)
    settings = dict(tenant.settings or {}) if tenant else {}
    plan = str(settings.get("subscription_plan") or "basic")
    provider = str(settings.get("billing_provider") or "not_configured")
    persisted_status = str(settings.get("subscription_status") or "")
    status = persisted_status or (
        "configured" if provider == "not_configured" else "unverified"
    )
    return {
        "plan": plan,
        "billing_provider": provider,
        "status": status,
        "activation_required": provider == "not_configured",
        "limitations": (
            ["Configure an approved billing provider before enabling paid subscriptions."]
            if provider == "not_configured"
            else []
        ),
    }


@router.post("/streams/{stream_id}/sync/platform")
async def sync_platform_viewers(
    stream_id: UUID,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    """Sync viewers via platform adapter (Twitch / Kick / YouTube)."""
    result = await db.execute(
        select(Stream).where(
            Stream.id == stream_id,
            Stream.tenant_id == current_user.tenant_id,
        )
    )
    stream = result.scalar_one_or_none()
    if not stream:
        raise HTTPException(status_code=404, detail="Stream not found")

    summary = await PlatformSyncService(db).sync_viewers(stream)
    await db.commit()
    return summary


@router.post("/network-policy/evaluate")
async def evaluate_network_policy(
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
    ip_address: Optional[str] = None,
    automation_detected: bool = False,
):
    """Evaluate VPN/proxy/TOR/datacenter policy for an IP."""
    intel = {}
    if ip_address:
        intel = await analyze_client_ip(db, ip_address)
    result = NetworkPolicyEngine().evaluate(
        ip_intel=intel.get("enrichment") or intel,
        automation_detected=automation_detected,
    )
    return result.to_dict()


@router.post("/streams/{stream_id}/anomaly/assess")
async def assess_stream_anomaly(
    stream_id: UUID,
    current_user: AnalystUser,
    joins_per_minute: float = 0,
    unique_ip_ratio: float = 1.0,
    proxy_ratio: float = 0,
    fingerprint_collision_ratio: float = 0,
    chat_participation_ratio: float = 0.5,
):
    """Score current behavioral window against stream baseline."""
    svc = AnomalyIntelligenceService()
    assessment = await svc.assess_window(
        str(stream_id),
        joins_per_minute=joins_per_minute,
        unique_ip_ratio=unique_ip_ratio,
        proxy_ratio=proxy_ratio,
        fingerprint_collision_ratio=fingerprint_collision_ratio,
        chat_participation_ratio=chat_participation_ratio,
    )
    return assessment.to_dict()
