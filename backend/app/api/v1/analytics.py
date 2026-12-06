from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import CurrentUser
from app.infrastructure.database.models import Alert, Attack, AttackType, Ban, Stream, ViewerSession
from app.infrastructure.database.session import get_db
from app.services.analytics.threat_aggregator import ThreatAnalyticsAggregator

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get("/database-overview")
async def get_analytics_overview(
    current_user: CurrentUser,
    period: str = Query("24h"),
    start: Optional[datetime] = Query(None),
    end: Optional[datetime] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """Database-backed tenant analytics for supported periods and custom ranges."""
    end_time = end or datetime.now(timezone.utc)
    if start:
        start_time = start
    else:
        hours = {"24h": 24, "7d": 168, "30d": 720}.get(period, 24)
        start_time = end_time - timedelta(hours=hours)
    if start_time.tzinfo is None:
        start_time = start_time.replace(tzinfo=timezone.utc)
    if end_time.tzinfo is None:
        end_time = end_time.replace(tzinfo=timezone.utc)
    if end_time < start_time:
        from app.core.exceptions import ValidationError
        raise ValidationError("End time must be after start time")

    stream_ids = (
        await db.execute(select(Stream.id).where(Stream.tenant_id == current_user.tenant_id))
    ).scalars().all()
    if not stream_ids:
        stream_ids = []

    total_attacks = await db.scalar(
        select(func.count(Attack.id)).where(
            Attack.stream_id.in_(stream_ids),
            Attack.created_at >= start_time,
            Attack.created_at <= end_time,
        )
    ) if stream_ids else 0
    viewbots = await db.scalar(
        select(func.count(Attack.id)).where(
            Attack.stream_id.in_(stream_ids),
            Attack.attack_type == AttackType.VIEWBOT,
            Attack.created_at >= start_time,
            Attack.created_at <= end_time,
        )
    ) if stream_ids else 0
    followbots = await db.scalar(
        select(func.count(Attack.id)).where(
            Attack.stream_id.in_(stream_ids),
            Attack.attack_type == AttackType.FOLLOWBOT,
            Attack.created_at >= start_time,
            Attack.created_at <= end_time,
        )
    ) if stream_ids else 0
    spam_attacks = await db.scalar(
        select(func.count(Attack.id)).where(
            Attack.stream_id.in_(stream_ids),
            Attack.attack_type == AttackType.SPAM,
            Attack.created_at >= start_time,
            Attack.created_at <= end_time,
        )
    ) if stream_ids else 0
    raids = await db.scalar(
        select(func.count(Attack.id)).where(
            Attack.stream_id.in_(stream_ids),
            Attack.attack_type.in_([AttackType.COORDINATED, AttackType.DISTRIBUTED]),
            Attack.created_at >= start_time,
            Attack.created_at <= end_time,
        )
    ) if stream_ids else 0
    accounts_banned = await db.scalar(
        select(func.count(Ban.id)).where(
            Ban.tenant_id == current_user.tenant_id,
            Ban.created_at >= start_time,
            Ban.created_at <= end_time,
        )
    )
    suspicious_viewers = await db.scalar(
        select(func.count(ViewerSession.id)).where(
            ViewerSession.stream_id.in_(stream_ids),
            ViewerSession.joined_at >= start_time,
            ViewerSession.joined_at <= end_time,
            ViewerSession.is_suspected_bot.is_(True),
        )
    ) if stream_ids else 0

    platform_rows = (
        await db.execute(
            select(Stream.platform, func.count(Attack.id))
            .join(Attack, Attack.stream_id == Stream.id)
            .where(
                Stream.tenant_id == current_user.tenant_id,
                Attack.created_at >= start_time,
                Attack.created_at <= end_time,
            )
            .group_by(Stream.platform)
        )
    ).all() if stream_ids else []

    return {
        "tenant_id": str(current_user.tenant_id),
        "range": {
            "period": period,
            "start": start_time.isoformat(),
            "end": end_time.isoformat(),
        },
        "metrics": {
            "total_attacks": int(total_attacks or 0),
            "viewbot_incidents": int(viewbots or 0),
            "followbot_incidents": int(followbots or 0),
            "spam_incidents": int(spam_attacks or 0),
            "coordinated_raid_incidents": int(raids or 0),
            "accounts_flagged": int(suspicious_viewers or 0),
            "accounts_banned": int(accounts_banned or 0),
            "malicious_links": 0,
            "messages_removed": 0,
            "average_detection_time_seconds": None,
            "average_response_time_seconds": None,
            "false_positive_rate": None,
        },
        "unavailable_metrics": [
            "malicious_links",
            "messages_removed",
            "average_detection_time_seconds",
            "average_response_time_seconds",
            "false_positive_rate",
        ],
        "platform_comparison": [
            {"platform": platform.value, "attacks": int(count)}
            for platform, count in platform_rows
        ],
    }


@router.get("/threats")
async def get_threat_analytics(
    current_user: CurrentUser,
    period: str = Query("30d", description="30d, 7d, 24h, etc."),
    db: AsyncSession = Depends(get_db),
):
    """Get threat intelligence analytics and trends."""

    aggregator = ThreatAnalyticsAggregator(db)
    trends = await aggregator.get_threat_trends(current_user.tenant_id, period=period)

    return {
        "tenant_id": str(current_user.tenant_id),
        **trends,
    }
