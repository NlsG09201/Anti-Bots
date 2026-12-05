"""Threat intelligence and behavioral detection for live-stream attacks.

Only public, defensive threat feeds are ingested. The module never connects to
bot-selling services or attempts to acquire malicious automation.
"""
from __future__ import annotations

import csv
import io
import ipaddress
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

import httpx
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.database.models import ThreatIndicator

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
            url = raw[1].strip()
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
                            "indicator_metadata": stmt.excluded.indicator_metadata,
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


def score_streaming_event(sample: dict[str, Any], known_bot_count: int = 0,
                          malicious_link_count: int = 0) -> dict[str, Any]:
    """Explainable 0-100 heuristic score; never labels a viewer from one weak signal."""
    score = 0.0
    signals: list[dict[str, Any]] = []
    viewers = max(0, int(sample.get("viewer_count") or 0))
    baseline = max(0, int(sample.get("viewer_baseline") or 0))
    follows = max(0, int(sample.get("follows_last_minute") or 0))
    raid_joiners = max(0, int(sample.get("raid_joiners") or 0))
    chatters = max(0, int(sample.get("unique_chatters_last_minute") or 0))
    messages = max(0, int(sample.get("messages_last_minute") or 0))
    duplicate_ratio = min(1.0, max(0.0, float(sample.get("duplicate_message_ratio") or 0)))
    synchronized = max(0, int(sample.get("synchronized_accounts") or 0))

    if baseline >= 20 and viewers >= 50:
        spike = (viewers - baseline) / max(1, baseline)
        if spike >= 3.0 and viewers - baseline >= 100:
            score += 28
            signals.append({"code": "viewer_spike", "weight": 28, "detail": f"Aumento de {spike:.1%} sobre la línea base"})
        elif spike >= 1.5 and viewers - baseline >= 50:
            score += 14
            signals.append({"code": "viewer_spike_moderate", "weight": 14, "detail": "Aumento de audiencia inusual"})
        if viewers / max(chatters, 1) >= 25 and viewers - baseline >= 50:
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
        score += 22
        signals.append({"code": "chat_spam_burst", "weight": 22, "detail": f"{duplicate_ratio:.0%} de mensajes duplicados"})
    if known_bot_count:
        weight = min(35, known_bot_count * 7)
        score += weight
        signals.append({"code": "known_bot_accounts", "weight": weight, "detail": f"{known_bot_count} cuentas coinciden con registros atribuidos"})
    if malicious_link_count:
        weight = min(30, malicious_link_count * 15)
        score += weight
        signals.append({"code": "malicious_links", "weight": weight, "detail": f"{malicious_link_count} enlaces coinciden con feeds públicos"})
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


async def count_malicious_links(db: AsyncSession, links: list[str]) -> tuple[int, list[str]]:
    hosts = sorted({_normalize_domain(link) for link in links if _normalize_domain(link)})
    if not hosts:
        return 0, []
    result = await db.execute(
        select(ThreatIndicator.value, ThreatIndicator.source).where(
            ThreatIndicator.is_active.is_(True),
            ThreatIndicator.expires_at > datetime.now(timezone.utc),
            ThreatIndicator.indicator_type.in_(["domain", "url"]),
        )
    )
    indicators = result.all()
    matches = []
    for value, source in indicators:
        normalized = _normalize_domain(value) if value.startswith(("http://", "https://")) else value.lower()
        if normalized in hosts:
            matches.append({"indicator": value, "source": source})
    return len(matches), matches
