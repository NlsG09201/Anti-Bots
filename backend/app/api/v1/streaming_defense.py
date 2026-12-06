""""Tenant-scoped streaming threat detection and verified moderation actions."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import AdminUser, AnalystUser, get_db
from app.core.config import get_settings
from app.infrastructure.database.models import (
    Alert, AlertSeverity, Attack, AttackType, AuditLog, Ban, MitigationAction,
    Platform, Stream, ThreatIndicator,
)
from app.services.streaming_defense import (
    count_known_accounts, count_malicious_links, score_streaming_event,
    sync_public_feeds,
)
from app.services.streaming_findings import build_explainable_finding
from app.services.platforms.oauth_tokens import get_stream_access_token

router = APIRouter(prefix="/streaming-defense", tags=["Streaming Defense"])


class AnalyzeRequest(BaseModel):
    stream_id: UUID
    event_type: Literal["viewer_sample", "follow_burst", "raid", "chat_batch", "mixed"]
    viewer_count: int = Field(default=0, ge=0, le=100_000_000)
    viewer_baseline: int = Field(default=0, ge=0, le=100_000_000)
    follows_last_minute: int = Field(default=0, ge=0, le=1_000_000)
    raid_joiners: int = Field(default=0, ge=0, le=1_000_000)
    unique_chatters_last_minute: int = Field(default=0, ge=0, le=1_000_000)
    messages_last_minute: int = Field(default=0, ge=0, le=1_000_000)
    duplicate_message_ratio: float = Field(default=0, ge=0, le=1)
    synchronized_accounts: int = Field(default=0, ge=0, le=1_000_000)
    usernames: list[str] = Field(default_factory=list, max_length=100)
    links: list[str] = Field(default_factory=list, max_length=50)
    evidence: dict = Field(default_factory=dict)


class MitigateRequest(BaseModel):
    confirmed: bool
    action: Literal["timeout", "ban"]
    target_user_id: str = Field(min_length=1, max_length=100)
    duration_seconds: int = Field(default=600, ge=1, le=1_209_600)
    reason: str = Field(default="Anti-Bots: actividad maliciosa confirmada", max_length=400)


@router.get("/status")
async def status(current_user: AnalystUser, db: AsyncSession = Depends(get_db)):
    now = datetime.now(timezone.utc)
    counts = await db.execute(
        select(ThreatIndicator.source, func.count(ThreatIndicator.id))
        .where(ThreatIndicator.is_active.is_(True), ThreatIndicator.expires_at > now)
        .group_by(ThreatIndicator.source)
    )
    return {
        "enabled": True,
        "tenant_id": str(current_user.tenant_id),
        "feeds": [{"source": source, "active_indicators": count} for source, count in counts.all()],
        "total_indicators": int(await db.scalar(select(func.count(ThreatIndicator.id)).where(
            ThreatIndicator.is_active.is_(True), ThreatIndicator.expires_at > now
        )) or 0),
        "supported_platforms": ["twitch", "kick", "youtube"],
        "profile_connection_platforms": ["tiktok"],
        "tiktok_moderation": "not_available_without_official_approved_api_access",
        "automatic_bans": False,
        "last_sync": await db.scalar(select(func.max(ThreatIndicator.last_seen_at))),
    }


@router.post("/feeds/sync")
async def sync_feeds(_admin: AdminUser, db: AsyncSession = Depends(get_db)):
    return await sync_public_feeds(db)


@router.post("/analyze")
async def analyze_event(body: AnalyzeRequest, current_user: AnalystUser, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Stream).where(
        Stream.id == body.stream_id, Stream.tenant_id == current_user.tenant_id
    ))
    stream = result.scalar_one_or_none()
    if not stream:
        raise HTTPException(status_code=404, detail="Stream not found")
    known_count, known_matches = await count_known_accounts(db, stream.platform.value, body.usernames)
    malicious_count, malicious_matches = await count_malicious_links(db, body.links)
    sample = body.model_dump()
    assessment = score_streaming_event(sample, known_count, malicious_count)
    assessment["known_account_match_count"] = len(known_matches)
    assessment["malicious_link_match_count"] = len(malicious_matches)
    assessment["stream_id"] = str(stream.id)
    assessment["platform"] = stream.platform.value
    assessment["event_type"] = body.event_type
    finding = build_explainable_finding(
        tenant_id=current_user.tenant_id,
        stream_id=stream.id,
        platform=stream.platform.value,
        event_type=body.event_type,
        assessment=assessment,
        known_account_matches=known_matches,
        malicious_link_matches=malicious_matches,
    )
    assessment["finding"] = finding

    if assessment["risk_score"] >= 35:
        type_map = {
            "viewbot": AttackType.VIEWBOT,
            "followbot": AttackType.FOLLOWBOT,
            "spam": AttackType.SPAM,
            "coordinated": AttackType.COORDINATED,
        }
        attack = Attack(
            stream_id=stream.id,
            attack_type=type_map[assessment["classification"]],
            severity=AlertSeverity(assessment["severity"]),
            status="active",
            risk_score=assessment["risk_score"],
            confidence=assessment["confidence"],
            source_ips=[],
            fingerprints=[],
            affected_users=len(set(body.usernames)),
            correlation_id=f"stream-defense:{stream.id}:{body.event_type}:{int(datetime.now(timezone.utc).timestamp())}",
            evidence={
                "finding": finding,
                "sample": body.model_dump(exclude={"usernames", "links", "evidence"}),
                "source": "streaming_defense_engine",
            },
            mitigation_action=MitigationAction.NONE,
        )
        db.add(attack)
        await db.flush()
        db.add(Alert(
            tenant_id=current_user.tenant_id,
            attack_id=attack.id,
            title=f"{assessment['classification']} detectado en {stream.channel_name}",
            message="; ".join(item["detail"] for item in assessment["signals"])[:2000],
            severity=AlertSeverity(assessment["severity"]),
            status="open",
            source="streaming_defense",
            alert_metadata={"stream_id": str(stream.id), "risk_score": assessment["risk_score"]},
        ))
        await db.flush()
        assessment["attack_id"] = str(attack.id)
        assessment["alert_created"] = True
    else:
        assessment["alert_created"] = False
    await db.commit()
    return assessment


@router.post("/attacks/{attack_id}/mitigate")
async def mitigate_attack(attack_id: UUID, body: MitigateRequest, current_user: AnalystUser,
                          db: AsyncSession = Depends(get_db)):
    if not body.confirmed:
        raise HTTPException(status_code=400, detail="Explicit confirmation is required")
    result = await db.execute(
        select(Attack, Stream).join(Stream, Stream.id == Attack.stream_id).where(
            Attack.id == attack_id, Stream.tenant_id == current_user.tenant_id
        )
    )
    row = result.first()
    if not row:
        raise HTTPException(status_code=404, detail="Attack not found")
    attack, stream = row
    target_id = body.target_user_id.strip()
    if stream.platform in (Platform.TWITCH, Platform.KICK) and not target_id.isdigit():
        raise HTTPException(status_code=422, detail="Twitch and Kick require a numeric platform user ID")
    if stream.platform == Platform.YOUTUBE and not __import__("re").fullmatch(r"[A-Za-z0-9_-]{10,100}", target_id):
        raise HTTPException(status_code=422, detail="YouTube requires the user's channel ID")
    if stream.platform == Platform.TIKTOK:
        raise HTTPException(status_code=409, detail="TikTok LIVE moderation is unavailable without an approved official API capability")
    token = await get_stream_access_token(stream)
    if not token:
        raise HTTPException(status_code=409, detail="Reconnect the platform account before moderating")
    reason = body.reason.strip()[:400]
    duration = min(body.duration_seconds, 1_209_600)
    result_payload: dict
    try:
        if stream.platform == Platform.TWITCH:
            from app.integrations.twitch.moderation import ban_user_on_twitch
            result_payload = await ban_user_on_twitch(
                stream.external_id, token, target_id, reason=reason,
                duration_seconds=None if body.action == "ban" else duration,
                moderator_id=stream.external_id,
            )
            if not result_payload.get("ok"):
                raise HTTPException(status_code=502, detail="Twitch rejected the moderation action")
        elif stream.platform == Platform.KICK:
            from app.integrations.kick.client import KickAPIClient
            result_payload = await KickAPIClient(token).moderate_user(
                stream.external_id, target_id, reason=reason,
                duration_minutes=None if body.action == "ban" else max(1, duration // 60),
            )
        elif stream.platform == Platform.YOUTUBE:
            live_chat_id = (stream.settings or {}).get("live_chat_id") or (stream.settings or {}).get("active_live_chat_id")
            if not live_chat_id:
                raise HTTPException(status_code=409, detail="No active YouTube live chat ID is stored for this channel")
            async with httpx.AsyncClient(timeout=15.0) as client:
                response = await client.post(
                    "https://www.googleapis.com/youtube/v3/liveChat/bans",
                    params={"part": "id"},
                    headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                    json={"snippet": {
                        "liveChatId": live_chat_id,
                        "type": "permanent" if body.action == "ban" else "temporary",
                        **({} if body.action == "ban" else {"banDurationSeconds": duration}),
                        }, "bannedUserDetails": {"channelId": target_id}},
                )
                if response.status_code >= 400:
                    raise HTTPException(status_code=502, detail="YouTube rejected the moderation action")
                result_payload = response.json()
        else:
            raise HTTPException(status_code=409, detail="TikTok LIVE moderation is unavailable without an approved official API capability")
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Platform moderation request failed") from exc

    now = datetime.now(timezone.utc)
    attack.status = "mitigated"
    attack.mitigation_action = MitigationAction.BAN if body.action == "ban" else MitigationAction.TIMEOUT
    attack.mitigated_at = now
    db.add(Ban(
        stream_id=stream.id, tenant_id=current_user.tenant_id, target_type="user",
        target_value=target_id, reason=reason, ban_type=body.action,
        expires_at=None if body.action == "ban" else now + timedelta(seconds=duration),
        created_by=current_user.id, is_automated=False,
        evidence={"attack_id": str(attack.id), "platform": stream.platform.value, "provider_result": "accepted"},
    ))
    db.add(AuditLog(
        tenant_id=current_user.tenant_id, user_id=current_user.id,
        action="streaming_defense.mitigation_executed", resource_type="attack",
        resource_id=str(attack.id), details={
            "platform": stream.platform.value, "action": body.action,
            "target_user_id": target_id, "provider_accepted": True,
        },
    ))
    await db.commit()
    return {"executed": True, "platform": stream.platform.value, "action": body.action,
            "target_user_id": target_id, "provider_accepted": True, "attack_id": str(attack.id)}
"