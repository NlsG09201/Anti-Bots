"""Threat intelligence and behavioral detection for live-stream attacks.

Only public, defensive threat feeds are ingested. The module never connects to
bot-selling services or attempts to acquire malicious automation.
"""
from __future__ import annotations

import csv
import io
import ipaddress
import math
from datetime import datetime, timedelta, timezone
from statistics import median
from typing import Any
from urllib.parse import urlparse

import httpx
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.database.models import ThreatIndicator, StreamThreatEvent, Attack, AttackType, Alert, AlertSeverity, MitigationAction, Stream

FEEDS = {
    "urlhaus": "https://urlhaus.abuse.ch/downloads/csv_recent/",
    "feodotracker": "https://feodotracker.abuse.ch/downloads/ipblocklist_recommended.txt",
    "spamhaus_drop": "https://www.spamhaus.org/drop/drop.txt",
}
FEED_TIMEOUT = 20.0
MAX_FEED_BYTES = 8_000_000
MAX_INDICATORS_PER_FEED = 20_000


def _normalize_domain(value: str) -> str:
    host = (urlparse(value if "://" in value else f"https://{value}").hostname or "").lower().strip(".")
    return host


def _indicator_rows(source: str, body: str) -> list[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    rows: dict[tuple[str, str], dict[str, Any]] = {}
    if source == "urlhaus":
        for raw in csv.reader(io.StringIO(body)):
            if not raw or raw[0].lstrip().startswith("#") or len(raw) < 2:
                continue
            url = raw[2].strip() if len(raw) > 2 else ""
            if not url.startswith(("http://", "https://")):
                continue
            host = _normalize_domain(url)
            for kind, value in (("url", url[:2048]), ("domain", host[:255])):
                if value:
                    rows[(kind, value)] = {
                        "indicator_type": kind, "value": value, "source": source,
                        "confidence": 0.95, "first_seen_at": now, "last_seen_at": now,
                        "expires_at": now + timedelta(days=7),
                        "indicator_metadata": {"feed": FEEDS[source], "threat": raw[4][:100] if len(raw) > 4 else "malicious_url"},
                        "is_active": True,
                    }
    else:
        for line in body.splitlines():
            value = line.split("#", 1)[0].split(";", 1)[0].strip()
            if not value:
                continue
            try:
                network = ipaddress.ip_network(value, strict=False)
            except ValueError:
                continue
            kind = "ip" if network.prefixlen == network.max_prefixlen else "cidr"
            normalized = str(network)
            rows[(kind, normalized)] = {
                "indicator_type": kind, "value": normalized, "source": source,
                "confidence": 0.9 if source == "feodotracker" else 0.85,
                "first_seen_at": now, "last_seen_at": now,
                "expires_at": now + timedelta(hours=24),
                "indicator_metadata": {"feed": FEEDS[source]}, "is_active": True,
            }
            if len(rows) >= MAX_INDICATORS_PER_FEED:
                break
    return list(rows.values())


async def sync_public_feeds(db: AsyncSession) -> dict[str, Any]:
    """Fetch, normalize and upsert public URLhaus, Feodo and Spamhaus feeds."""
    dialect = db.bind.dialect.name if db.bind is not None else "postgresql"
    insert_fn = pg_insert if dialect == "postgresql" else sqlite_insert
    report: dict[str, Any] = {"sources": {}, "total_upserted": 0}
    async with httpx.AsyncClient(timeout=FEED_TIMEOUT, follow_redirects=True) as client:
        for source, url in FEEDS.items():
            try:
                response = await client.get(url, headers={"User-Agent": "AntiBots-ThreatIntel/1.0"})
                response.raise_for_status()
                if len(response.content) > MAX_FEED_BYTES:
                    raise ValueError("feed_too_large")
                rows = _indicator_rows(source, response.text)
                for offset in range(0, len(rows), 500):
                    batch = rows[offset:offset + 500]
                    stmt = insert_fn(ThreatIndicator).values(batch)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=[ThreatIndicator.indicator_type, ThreatIndicator.value, ThreatIndicator.source],
                        set_={
                            "confidence": stmt.excluded.confidence,
                            "last_seen_at": stmt.excluded.last_seen_at,
                            "expires_at": stmt.excluded.expires_at,
                            "is_active": True,
                        },
                    )
                    await db.execute(stmt)
                report["sources"][source] = {"status": "ok", "count": len(rows)}
                report["total_upserted"] += len(rows)
            except Exception as exc:
                report["sources"][source] = {"status": "error", "error": type(exc).__name__}
    await db.commit()
    report["synced_at"] = datetime.now(timezone.utc).isoformat()
    return report


def _safe_int(value: Any) -> int:
    """Coerce untrusted event data to a non-negative int; bad input becomes 0."""
    try:
        number = float(value or 0)
    except (TypeError, ValueError):
        return 0
    if number != number or number in (float("inf"), float("-inf")):
        return 0
    return max(0, int(number))


def _safe_ratio(value: Any) -> float:
    try:
        number = float(value or 0)
    except (TypeError, ValueError):
        return 0.0
    if not math.isfinite(number):
        return 0.0
    return min(1.0, max(0.0, number))


def _viewer_baseline(values: list[Any]) -> int:
    """Return a robust baseline only after at least three valid observations."""
    history = [_safe_int(value) for value in values]
    history = [value for value in history if value > 0]
    return round(median(history[:10])) if len(history) >= 3 else 0


def score_streaming_event(sample: dict[str, Any], known_bot_count: int = 0,
                          malicious_link_count: int = 0) -> dict[str, Any]:
    """Explainable 0-100 heuristic score; never labels a viewer from one weak signal."""
    # Counts may come from external feeds or callers; malformed/negative values
    # must never inflate or invert the risk score.
    known_bot_count = _safe_int(known_bot_count)
    malicious_link_count = _safe_int(malicious_link_count)
    score = 0.0
    signals: list[dict[str, Any]] = []
    viewers = _safe_int(sample.get("viewer_count"))
    baseline = _safe_int(sample.get("viewer_baseline"))
    follows = _safe_int(sample.get("follows_last_minute"))
    raid_joiners = _safe_int(sample.get("raid_joiners"))
    chatters = _safe_int(sample.get("unique_chatters_last_minute"))
    messages = _safe_int(sample.get("messages_last_minute"))
    duplicate_ratio = _safe_ratio(sample.get("duplicate_message_ratio"))
    synchronized = _safe_int(sample.get("synchronized_accounts"))

    if baseline >= 20 and viewers >= 50:
        spike = (viewers - baseline) / max(1, baseline)
        if spike >= 3.0 and viewers - baseline >= 100:
            score += 28
            signals.append({"code": "viewer_spike", "weight": 28, "detail": f"Aumento de {spike:.1%} sobre la línea base"})
        elif spike >= 1.5 and viewers - baseline >= 50:
            score += 14
            signals.append({"code": "viewer_spike_moderate", "weight": 14, "detail": "Aumento de audiencia inusual"})
        # Lurker-heavy channels are normal; the ratio only matters alongside a
        # real audience jump (at least a doubling), never on modest growth.
        if spike >= 1.0 and viewers / max(chatters, 1) >= 25 and viewers - baseline >= 50:
            score += 12
            signals.append({"code": "viewer_chat_imbalance", "weight": 12, "detail": "Relación viewers/chat muy superior a la referencia"})
    if follows >= 30:
        weight = min(25, 10 + (follows - 30) / 4)
        score += weight
        signals.append({"code": "follow_burst", "weight": round(weight, 1), "detail": f"{follows} follows en un minuto"})
    if raid_joiners >= 100 and synchronized >= 10:
        score += 22
        signals.append({"code": "coordinated_raid", "weight": 22, "detail": f"{raid_joiners} entradas y {synchronized} cuentas sincronizadas"})
    if messages >= 20 and duplicate_ratio >= 0.6:
        # Base 22, up to +13 as duplication and volume grow.
        weight = round(22 + min(8.0, (duplicate_ratio - 0.6) / 0.4 * 8) + min(5.0, messages / 20), 1)
        score += weight
        signals.append({"code": "chat_spam_burst", "weight": weight, "detail": f"{duplicate_ratio:.0%} de mensajes duplicados"})
    if known_bot_count:
        weight = min(35, known_bot_count * 7)
        score += weight
        signals.append({"code": "known_bot_accounts", "weight": weight, "detail": f"{known_bot_count} cuentas coinciden con registros atribuidos"})
    if malicious_link_count:
        weight = min(30, malicious_link_count * 15)
        score += weight
        signals.append({"code": "malicious_links", "weight": weight, "detail": f"{malicious_link_count} enlaces coinciden con feeds públicos"})
    # Independent signals that agree are stronger than any one alone.
    if len(signals) >= 3:
        score += 10
        signals.append({"code": "corroboration", "weight": 10, "detail": f"{len(signals)} señales independientes coinciden"})
    score = round(min(100.0, score), 1)
    category = "coordinated" if any(s["code"] == "coordinated_raid" for s in signals) else (
        "spam" if any(s["code"] in ("chat_spam_burst", "malicious_links") for s in signals) else (
            "followbot" if any(s["code"] == "follow_burst" for s in signals) else "viewbot"
        )
    )
    return {
        "risk_score": score,
        "confidence": round(min(0.99, 0.25 + len(signals) * 0.14), 2),
        "classification": category if score >= 35 else "insufficient_evidence",
        "severity": "critical" if score >= 85 else "high" if score >= 65 else "medium" if score >= 40 else "low",
        "signals": signals,
        "recommendation": "manual_review" if score >= 35 else "continue_monitoring",
        "automatic_ban_allowed": False,
    }


async def count_known_accounts(db: AsyncSession, platform: str, usernames: list[str]) -> tuple[int, list[str]]:
    normalized = sorted({u.strip().lower().lstrip("@") for u in usernames if u.strip()})
    if not normalized:
        return 0, []
    from app.infrastructure.database.models import KnownBotAccount
    result = await db.execute(
        select(KnownBotAccount.normalized_username).where(
            KnownBotAccount.platform == platform,
            KnownBotAccount.is_active.is_(True),
            KnownBotAccount.normalized_username.in_(normalized),
        )
    )
    matches = list(result.scalars().all())
    return len(matches), matches


async def count_malicious_links(db: AsyncSession, links: list[str]) -> tuple[int, list[dict[str, str]]]:
    hosts = sorted({_normalize_domain(link) for link in links if _normalize_domain(link)})
    exact_urls = sorted({link.strip() for link in links if link.strip().startswith(("http://", "https://"))})
    if not hosts and not exact_urls:
        return 0, []
    from sqlalchemy import or_
    predicates = []
    if hosts:
        predicates.append((ThreatIndicator.indicator_type == "domain") & ThreatIndicator.value.in_(hosts))
    if exact_urls:
        predicates.append((ThreatIndicator.indicator_type == "url") & ThreatIndicator.value.in_(exact_urls))
    result = await db.execute(
        select(ThreatIndicator.value, ThreatIndicator.source).where(
            ThreatIndicator.is_active.is_(True),
            ThreatIndicator.expires_at > datetime.now(timezone.utc),
            or_(*predicates),
        )
    )
    matches = [{"indicator": value, "source": source} for value, source in result.all()]
    return len(matches), matches


async def record_live_platform_event(
    db: AsyncSession, stream: Stream, event_type: str, actor_id: str | None,
    username: str | None, metadata: dict,
) -> dict[str, Any]:
    """Persist and correlate verified Twitch/Kick/YouTube/TikTok event deliveries."""
    now = datetime.now(timezone.utc)
    raw_time = metadata.get("timestamp")
    event_at = now
    if isinstance(raw_time, str):
        try:
            parsed = datetime.fromisoformat(raw_time.replace("Z", "+00:00"))
            event_at = parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed.astimezone(timezone.utc)
        except ValueError:
            pass
    content = metadata.get("content")
    if not content and isinstance(metadata.get("message"), dict):
        content = metadata["message"].get("text")
    content = str(content or "")[:2000]
    normalized_type = event_type.lower()
    db.add(StreamThreatEvent(
        stream_id=stream.id, platform=stream.platform.value, event_type=normalized_type,
        actor_id=str(actor_id or "")[:255] or None,
        actor_username=str(username or "")[:100] or None,
        message_text=content or None, event_metadata=metadata, event_at=event_at,
    ))
    await db.flush()

    cutoff = now - timedelta(seconds=60)
    recent = list((await db.scalars(
        select(StreamThreatEvent).where(
            StreamThreatEvent.stream_id == stream.id,
            StreamThreatEvent.event_at >= cutoff,
            StreamThreatEvent.event_type.in_(["follow", "raid", "chat_message"]),
        ).order_by(StreamThreatEvent.event_at.desc()).limit(300)
    )).all())
    follows = [item for item in recent if item.event_type == "follow"]
    raids = [item for item in recent if item.event_type == "raid"]
    messages = [item for item in recent if item.event_type == "chat_message" and item.message_text]
    message_values = [item.message_text.strip().casefold() for item in messages if item.message_text.strip()]
    duplicate_ratio = 0.0 if len(message_values) < 2 else 1 - (len(set(message_values)) / len(message_values))
    usernames = sorted({item.actor_username for item in recent if item.actor_username})
    unique_chatters = len({item.actor_id or item.actor_username for item in messages})
    raid_joiners = 0
    for item in raids:
        event_meta = item.event_metadata or {}
        raid_joiners += _safe_int(event_meta.get("viewers") or event_meta.get("viewer_count") or event_meta.get("raid_viewers"))
    # A single legitimate raid plus unrelated chat activity is not a coordinated raid.
    # Count distinct raid-origin accounts, not everyone who happened to chat nearby.
    synchronized = len({item.actor_id or item.actor_username for item in raids if item.actor_id or item.actor_username})
    links = []
    import re
    for item in messages:
        links.extend(re.findall(r"https?://[^\s<>()]+", item.message_text or "", flags=re.IGNORECASE))
    known_count, known_matches = await count_known_accounts(db, stream.platform.value, usernames)
    malicious_count, malicious_matches = await count_malicious_links(db, links[:50])
    viewer_samples = list((await db.scalars(
        select(StreamThreatEvent).where(
            StreamThreatEvent.stream_id == stream.id,
            StreamThreatEvent.event_type == "viewer_sample",
            StreamThreatEvent.event_at >= now - timedelta(hours=2),
        ).order_by(StreamThreatEvent.event_at.desc()).limit(10)
    )).all())
    viewer_baseline = _viewer_baseline([
        (row.event_metadata or {}).get("viewer_count") for row in viewer_samples
    ])
    assessment = score_streaming_event({
        "viewer_count": _safe_int(stream.viewer_count),
        "viewer_baseline": viewer_baseline,
        "follows_last_minute": len(follows),
        "raid_joiners": raid_joiners,
        "unique_chatters_last_minute": unique_chatters,
        "messages_last_minute": len(messages),
        "duplicate_message_ratio": duplicate_ratio,
        "synchronized_accounts": synchronized,
    }, known_count, malicious_count)
    if assessment["risk_score"] < 35:
        return {"stored": True, "alert_created": False, "risk_score": assessment["risk_score"]}

    minute_key = now.strftime("%Y%m%d%H%M")
    correlation_id = f"stream-defense-event:{stream.id}:{minute_key}"
    existing = await db.scalar(select(Attack).where(Attack.correlation_id == correlation_id))
    if existing:
        return {"stored": True, "alert_created": False, "attack_id": str(existing.id), "risk_score": assessment["risk_score"]}
    type_map = {
        "viewbot": AttackType.VIEWBOT, "followbot": AttackType.FOLLOWBOT,
        "spam": AttackType.SPAM, "coordinated": AttackType.COORDINATED,
    }
    attack = Attack(
        stream_id=stream.id, attack_type=type_map[assessment["classification"]],
        severity=AlertSeverity(assessment["severity"]), status="active",
        risk_score=assessment["risk_score"], confidence=assessment["confidence"],
        source_ips=[], fingerprints=[], affected_users=len(usernames),
        correlation_id=correlation_id,
        evidence={"assessment": assessment, "known_accounts": known_matches,
                  "malicious_links": malicious_matches, "window_seconds": 60,
                  "source": "verified_platform_events"},
        mitigation_action=MitigationAction.NONE,
    )
    db.add(attack)
    await db.flush()
    db.add(Alert(
        tenant_id=stream.tenant_id, attack_id=attack.id,
        title=f"{assessment['classification']} detectado en {stream.channel_name}",
        message="; ".join(signal["detail"] for signal in assessment["signals"])[:2000],
        severity=AlertSeverity(assessment["severity"]), status="open",
        source="streaming_defense",
        alert_metadata={"stream_id": str(stream.id), "risk_score": assessment["risk_score"]},
    ))
    await db.flush()
    return {"stored": True, "alert_created": True, "attack_id": str(attack.id), "risk_score": assessment["risk_score"]}


async def record_viewer_sample(
    db: AsyncSession, stream: Stream, chatters_count: int, talking_count: int = 0,
) -> dict[str, Any]:
    """Correlate live viewer counts against the channel's recent observed baseline."""
    now = datetime.now(timezone.utc)
    previous = list((await db.scalars(
        select(StreamThreatEvent).where(
            StreamThreatEvent.stream_id == stream.id,
            StreamThreatEvent.event_type == "viewer_sample",
            StreamThreatEvent.event_at >= now - timedelta(hours=2),
        ).order_by(StreamThreatEvent.event_at.desc()).limit(10)
    )).all())
    history = [
        _safe_int((row.event_metadata or {}).get("viewer_count"))
        for row in previous
        if _safe_int((row.event_metadata or {}).get("viewer_count")) > 0
    ]
    current = int(stream.viewer_count or 0)
    db.add(StreamThreatEvent(
        stream_id=stream.id, platform=stream.platform.value,
        event_type="viewer_sample", actor_id=None, actor_username=None,
        message_text=None,
        event_metadata={"viewer_count": current, "chatters_count": max(0, chatters_count),
                        "talking_count": max(0, talking_count)},
        event_at=now,
    ))
    await db.flush()
    if len(history) < 3:
        return {"sampled": True, "baseline_ready": False, "alert_created": False}
    # Median resists contamination from one prior viewbot spike.
    baseline = _viewer_baseline(history)
    assessment = score_streaming_event({
        "viewer_count": current, "viewer_baseline": baseline,
        "unique_chatters_last_minute": max(0, chatters_count),
    })
    if assessment["risk_score"] < 35:
        return {"sampled": True, "baseline_ready": True, "alert_created": False,
                "risk_score": assessment["risk_score"]}
    minute_key = now.strftime("%Y%m%d%H%M")
    correlation_id = f"stream-defense-viewers:{stream.id}:{minute_key}"
    existing = await db.scalar(select(Attack).where(Attack.correlation_id == correlation_id))
    if existing:
        return {"sampled": True, "baseline_ready": True, "alert_created": False,
                "attack_id": str(existing.id), "risk_score": assessment["risk_score"]}
    attack = Attack(
        stream_id=stream.id, attack_type=AttackType.VIEWBOT,
        severity=AlertSeverity(assessment["severity"]), status="active",
        risk_score=assessment["risk_score"], confidence=assessment["confidence"],
        source_ips=[], fingerprints=[], affected_users=0,
        correlation_id=correlation_id,
        evidence={"assessment": assessment, "viewer_count": current,
                  "viewer_baseline": baseline, "chatters_count": chatters_count,
                  "source": "rolling_platform_samples"},
        mitigation_action=MitigationAction.NONE,
    )
    db.add(attack)
    await db.flush()
    db.add(Alert(
        tenant_id=stream.tenant_id, attack_id=attack.id,
        title=f"Anomalía de audiencia detectada en {stream.channel_name}",
        message="; ".join(signal["detail"] for signal in assessment["signals"])[:2000],
        severity=AlertSeverity(assessment["severity"]), status="open",
        source="streaming_defense",
        alert_metadata={"stream_id": str(stream.id), "risk_score": assessment["risk_score"]},
    ))
    await db.flush()
    return {"sampled": True, "baseline_ready": True, "alert_created": True,
            "attack_id": str(attack.id), "risk_score": assessment["risk_score"]}
