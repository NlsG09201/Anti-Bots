"""Cross-platform known bot registry (Twitch Insights + reviewed Kick entries)."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import AdminUser, AnalystUser, get_db
from app.integrations.twitchinsights.bot_database import (
    TI_ATTRIBUTION,
    get_twitch_insights_db,
)
from app.infrastructure.database.models import KnownBotAccount

router = APIRouter(prefix="/bot-registry", tags=["Known Bot Registry"])


class KickBotRegistration(BaseModel):
    username: str = Field(min_length=2, max_length=100)
    bot_type: Literal["service", "viewbot", "spam", "unknown"] = "unknown"
    confidence: float = Field(default=0.9, ge=0.5, le=1.0)
    evidence: str = Field(min_length=10, max_length=1000)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        value = value.strip().lstrip("@")
        if not value or any(ch.isspace() for ch in value):
            raise ValueError("El nombre de usuario no es válido.")
        return value


def _upsert_statement(rows: list[dict], dialect_name: str):
    insert_fn = pg_insert if dialect_name == "postgresql" else sqlite_insert
    stmt = insert_fn(KnownBotAccount).values(rows)
    return stmt.on_conflict_do_update(
        index_elements=[
            KnownBotAccount.platform,
            KnownBotAccount.normalized_username,
            KnownBotAccount.source,
        ],
        set_={
            "username": stmt.excluded.username,
            "bot_type": stmt.excluded.bot_type,
            "confidence": stmt.excluded.confidence,
            "channel_count": stmt.excluded.channel_count,
            "last_seen_at": stmt.excluded.last_seen_at,
            "evidence": stmt.excluded.evidence,
            "is_active": True,
            "updated_at": func.now(),
        },
    )


async def persist_twitchinsights_registry(db: AsyncSession) -> int:
    """Import the public Twitch Insights bot dataset into the shared SQL registry."""
    cache = get_twitch_insights_db()
    loaded = await cache.ensure_loaded()
    if not loaded or cache.size == 0:
        raise HTTPException(
            status_code=503,
            detail="La fuente externa Twitch Insights no está disponible temporalmente.",
            headers={"Retry-After": "300"},
        )
    rows = []
    for record in cache.iter_records():
        if not record.username:
            continue
        last_seen = (
            datetime.fromtimestamp(record.last_seen_ts, tz=timezone.utc)
            if record.last_seen_ts > 0
            else None
        )
        rows.append({
            "platform": "twitch",
            "username": record.username[:100],
            "normalized_username": record.username.lower()[:100],
            "source": "twitchinsights",
            "bot_type": "viewerlist_bot",
            "confidence": 0.95,
            "channel_count": max(0, int(record.channel_count)),
            "last_seen_at": last_seen,
            "evidence": TI_ATTRIBUTION,
            "is_active": True,
        })
    if not rows:
        return 0
    dialect = db.bind.dialect.name if db.bind is not None else "postgresql"
    for offset in range(0, len(rows), 500):
        await db.execute(_upsert_statement(rows[offset:offset + 500], dialect))
    await db.commit()
    return len(rows)


@router.get("")
async def search_bot_registry(
    _user: AnalystUser,
    platform: Optional[Literal["twitch", "kick"]] = None,
    q: Optional[str] = Query(None, min_length=1, max_length=100),
    source: Optional[str] = Query(None, max_length=40),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(KnownBotAccount).where(KnownBotAccount.is_active.is_(True))
    if platform:
        stmt = stmt.where(KnownBotAccount.platform == platform)
    if source:
        stmt = stmt.where(KnownBotAccount.source == source)
    if q:
        stmt = stmt.where(KnownBotAccount.normalized_username.ilike(f"%{q.strip().lower()}%"))
    total_stmt = select(func.count()).select_from(stmt.subquery())
    total = int(await db.scalar(total_stmt) or 0)
    result = await db.execute(
        stmt.order_by(KnownBotAccount.platform, KnownBotAccount.normalized_username)
        .offset(offset).limit(limit)
    )
    items = [{
        "platform": row.platform,
        "username": row.username,
        "source": row.source,
        "bot_type": row.bot_type,
        "confidence": row.confidence,
        "channel_count": row.channel_count,
        "last_seen_at": row.last_seen_at.isoformat() if row.last_seen_at else None,
        "evidence": row.evidence,
    } for row in result.scalars().all()]
    return {"total": total, "limit": limit, "offset": offset, "items": items}


@router.get("/stats")
async def bot_registry_stats(_user: AnalystUser, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(KnownBotAccount.platform, func.count(KnownBotAccount.id))
        .where(KnownBotAccount.is_active.is_(True))
        .group_by(KnownBotAccount.platform)
    )
    counts = {platform: count for platform, count in result.all()}
    return {
        "total": sum(counts.values()),
        "twitch": counts.get("twitch", 0),
        "kick": counts.get("kick", 0),
        "sources": {
            "twitchinsights": await db.scalar(
                select(func.count(KnownBotAccount.id)).where(
                    KnownBotAccount.is_active.is_(True),
                    KnownBotAccount.source == "twitchinsights",
                )
            ) or 0,
            "kick_manual_reviewed": await db.scalar(
                select(func.count(KnownBotAccount.id)).where(
                    KnownBotAccount.is_active.is_(True),
                    KnownBotAccount.source == "kick_manual_reviewed",
                )
            ) or 0,
        },
    }


@router.post("/sync/twitchinsights")
async def sync_twitchinsights(
    _admin: AdminUser,
    db: AsyncSession = Depends(get_db),
):
    synced = await persist_twitchinsights_registry(db)
    return {"status": "ok", "platform": "twitch", "source": "twitchinsights", "synced": synced}


@router.post("/kick")
async def register_kick_bot(
    body: KickBotRegistration,
    _admin: AdminUser,
    db: AsyncSession = Depends(get_db),
):
    username = body.username.strip()
    row = {
        "platform": "kick",
        "username": username,
        "normalized_username": username.lower(),
        "source": "kick_manual_reviewed",
        "bot_type": body.bot_type,
        "confidence": body.confidence,
        "channel_count": 0,
        "last_seen_at": None,
        "evidence": body.evidence.strip(),
        "is_active": True,
    }
    dialect = db.bind.dialect.name if db.bind is not None else "postgresql"
    await db.execute(_upsert_statement([row], dialect))
    await db.commit()
    return {"status": "registered", "platform": "kick", "username": username, "source": row["source"]}
