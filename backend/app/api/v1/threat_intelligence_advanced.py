"""Threat Intelligence API endpoints."""

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import AnalystUser
from app.core.logging import get_logger
from app.infrastructure.database.models import (
    Alert,
    Attack,
    AuditLog,
    Incident,
    Stream,
    ViewerSession,
)
from app.infrastructure.database.session import get_db
from app.services.threat_correlation import ThreatCorrelationEngine
from app.integrations.threat_intel.aggregator import IPIntelligenceAggregator
from app.ai_intel.reputation.network_score import NetworkReputationScorer
from app.events.realtime import publish_realtime

logger = get_logger(__name__)

router = APIRouter(prefix="/threat-intelligence-advanced", tags=["threat-intelligence"])

# Initialize engines
_correlation_engine = ThreatCorrelationEngine()
_ip_aggregator = IPIntelligenceAggregator()
_reputation_scorer = NetworkReputationScorer()

# WebSocket connections for real-time updates
active_connections: Dict[str, List[WebSocket]] = {}


@router.post("/assess-stream/{stream_id}")
async def assess_stream_threat(
    stream_id: UUID,
    viewers_data: List[Dict[str, Any]],
    recent_messages: Optional[List[Dict[str, Any]]] = None,
    current_user: AnalystUser = None,
    db: AsyncSession = Depends(get_db),
):
    """Assess overall threat level for a stream."""
    try:
        stream = await db.scalar(
            select(Stream).where(
                Stream.id == stream_id,
                Stream.tenant_id == current_user.tenant_id,
            )
        )
        if not stream:
            raise HTTPException(status_code=404, detail="Stream not found")

        current_viewer_count = len(viewers_data)
        
        assessment = await _correlation_engine.assess_stream_threat(
            stream_id=stream_id,
            tenant_id=current_user.tenant_id,
            current_viewer_count=current_viewer_count,
            viewers_data=viewers_data,
            recent_messages=recent_messages,
        )

        # Publish to WebSocket subscribers
        await publish_realtime(
            f"stream:{stream_id}:threat",
            assessment,
        )

        return assessment
    except Exception as exc:
        logger.error("assess_stream_threat_failed", error_type=type(exc).__name__)
        return {
            "error": "internal_error",
            "overall_risk_score": 0,
        }


@router.post("/assess-ip")
async def assess_ip(
    ip_address: str = Query(..., description="IP address to assess"),
    use_cache: bool = Query(True, description="Use cached results"),
):
    """Comprehensive IP threat assessment."""
    try:
        assessment = await _ip_aggregator.assess_ip(ip_address, use_cache=use_cache)
        return assessment
    except Exception as exc:
        logger.error("assess_ip_failed", ip=ip_address, error_type=type(exc).__name__)
        return {"error": "internal_error", "ip_address": ip_address}


@router.post("/assess-ips")
async def assess_ips(
    ip_addresses: List[str],
    use_cache: bool = Query(True),
):
    """Batch IP threat assessment."""
    try:
        assessments = await _ip_aggregator.batch_assess(ip_addresses)
        return {
            "total": len(ip_addresses),
            "assessed": len(assessments),
            "results": assessments,
        }
    except Exception as exc:
        logger.error("assess_ips_failed", count=len(ip_addresses), error_type=type(exc).__name__)
        return {"error": "internal_error"}


@router.get("/reputation/{ip_address}")
async def get_ip_reputation(
    ip_address: str,
    vpn_score: Optional[float] = None,
    proxy_score: Optional[float] = None,
    datacenter_score: Optional[float] = None,
    tor_score: Optional[float] = None,
):
    """Calculate network reputation score."""
    try:
        reputation = await _reputation_scorer.calculate_reputation_score(
            ip_address=ip_address,
            vpn_score=vpn_score,
            proxy_score=proxy_score,
            datacenter_score=datacenter_score,
            tor_score=tor_score,
        )
        return reputation
    except Exception as exc:
        logger.error("calculate_reputation_failed", ip=ip_address, error_type=type(exc).__name__)
        return {"error": "internal_error"}


@router.post("/stream-metrics/{stream_id}")
async def get_stream_metrics(
    stream_id: UUID,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    """Get comprehensive threat metrics for a stream."""
    stream = await db.scalar(
        select(Stream).where(
            Stream.id == stream_id,
            Stream.tenant_id == current_user.tenant_id,
        )
    )
    if not stream:
        raise HTTPException(status_code=404, detail="Stream not found")

    total_viewers = await db.scalar(
        select(func.count(ViewerSession.id)).where(
            ViewerSession.stream_id == stream_id
        )
    )
    suspicious_viewers = await db.scalar(
        select(func.count(ViewerSession.id)).where(
            ViewerSession.stream_id == stream_id,
            ViewerSession.is_suspected_bot.is_(True),
        )
    )
    total = int(total_viewers or 0)
    suspicious = int(suspicious_viewers or 0)

    return {
        "stream_id": str(stream_id),
        "tenant_id": str(current_user.tenant_id),
        "status": "live" if stream.is_live else "offline",
        "metrics": {
            "total_viewers": total,
            "suspicious_viewers": suspicious,
            "vpn_users": 0,
            "proxy_users": 0,
            "datacenter_users": 0,
            "tor_users": 0,
            "bot_probability": round((suspicious / total) * 100, 2) if total else 0,
        },
        "metric_availability": {
            "vpn_users": "unavailable",
            "proxy_users": "unavailable",
            "datacenter_users": "unavailable",
            "tor_users": "unavailable",
        },
    }


@router.get("/threat-timeline/{stream_id}")
async def get_threat_timeline(
    stream_id: UUID,
    limit: int = Query(100, ge=10, le=1000),
    current_user: AnalystUser = None,
    db: AsyncSession = Depends(get_db),
):
    """Get attack timeline for a stream."""
    stream = await db.scalar(
        select(Stream).where(
            Stream.id == stream_id,
            Stream.tenant_id == current_user.tenant_id,
        )
    )
    if not stream:
        raise HTTPException(status_code=404, detail="Stream not found")

    attacks = (
        await db.execute(
            select(Attack)
            .where(Attack.stream_id == stream_id)
            .order_by(desc(Attack.created_at))
            .limit(limit)
        )
    ).scalars().all()
    incidents = (
        await db.execute(
            select(Incident)
            .where(Incident.stream_id == stream_id)
            .order_by(desc(Incident.created_at))
            .limit(limit)
        )
    ).scalars().all()

    events = [
        {
            "id": str(attack.id),
            "type": "attack",
            "created_at": attack.created_at.isoformat(),
            "category": attack.attack_type.value,
            "severity": attack.severity.value,
            "risk_score": attack.risk_score,
            "confidence": attack.confidence,
            "status": attack.status,
        }
        for attack in attacks
    ] + [
        {
            "id": str(incident.id),
            "type": "incident",
            "created_at": incident.created_at.isoformat(),
            "category": "incident",
            "severity": incident.severity,
            "risk_score": incident.severity * 100,
            "confidence": incident.confidence,
            "status": incident.status.value,
        }
        for incident in incidents
    ]
    events.sort(key=lambda item: item["created_at"], reverse=True)

    return {
        "stream_id": str(stream_id),
        "events": events[:limit],
        "total": len(events),
    }


@router.websocket("/ws/stream-threat/{stream_id}")
async def websocket_stream_threat(
    websocket: WebSocket,
    stream_id: str,
    tenant_id: str,
):
    """WebSocket connection for real-time stream threat updates."""
    await websocket.accept()
    
    # Add to active connections
    channel = f"stream:{stream_id}:threat"
    if channel not in active_connections:
        active_connections[channel] = []
    active_connections[channel].append(websocket)

    try:
        while True:
            # Keep connection alive
            data = await websocket.receive_text()
            # Could process client messages here
    except WebSocketDisconnect:
        active_connections[channel].remove(websocket)
        if not active_connections[channel]:
            del active_connections[channel]


@router.get("/alerts/{stream_id}")
async def get_stream_alerts(
    stream_id: UUID,
    limit: int = Query(50, ge=10, le=500),
    severity: Optional[str] = Query(None, pattern="^(CRITICAL|HIGH|MEDIUM|LOW)$"),
    current_user: AnalystUser = None,
    db: AsyncSession = Depends(get_db),
):
    """Get active alerts for a stream."""
    stream = await db.scalar(
        select(Stream).where(
            Stream.id == stream_id,
            Stream.tenant_id == current_user.tenant_id,
        )
    )
    if not stream:
        raise HTTPException(status_code=404, detail="Stream not found")

    query = (
        select(Alert)
        .join(Attack, Alert.attack_id == Attack.id, isouter=True)
        .where(
            Alert.tenant_id == current_user.tenant_id,
            Alert.status != "dismissed",
        )
        .where(Attack.stream_id == stream_id)
        .limit(limit)
    )
    if severity:
        from app.infrastructure.database.models import AlertSeverity
        query = query.where(Alert.severity == AlertSeverity(severity.lower()))

    alerts = (await db.execute(query)).scalars().all()
    return {
        "stream_id": str(stream_id),
        "alerts": [
            {
                "id": str(alert.id),
                "title": alert.title,
                "message": alert.message,
                "severity": alert.severity.value,
                "status": alert.status,
                "source": alert.source,
            }
            for alert in alerts
        ],
        "total": len(alerts),
    }


@router.post("/alerts/dismiss")
async def dismiss_alert(
    alert_id: str,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    """Dismiss an active alert."""
    try:
        alert_uuid = UUID(alert_id)
        alert = await db.scalar(
            select(Alert).where(
                Alert.id == alert_uuid,
                Alert.tenant_id == current_user.tenant_id,
            )
        )
        if not alert:
            raise HTTPException(status_code=404, detail="Alert not found")
        alert.status = "dismissed"
        alert.acknowledged_at = datetime.now(timezone.utc)
        alert.acknowledged_by = current_user.id
        db.add(AuditLog(
            tenant_id=current_user.tenant_id,
            user_id=current_user.id,
            action="dismiss_alert",
            resource_type="alert",
            resource_id=str(alert.id),
            details={"status": "dismissed"},
        ))
        await db.commit()
        return {"alert_id": alert_id, "status": "dismissed"}
    except Exception as exc:
        logger.error("dismiss_alert_failed", alert_id=alert_id, error_type=type(exc).__name__)
        return {"error": "internal_error"}


@router.get("/dashboard-summary/{tenant_id}")
async def get_dashboard_summary(
    tenant_id: UUID,
    time_range: str = Query("24h", pattern="^(1h|6h|24h|7d|30d)$"),
    current_user: AnalystUser = None,
    db: AsyncSession = Depends(get_db),
):
    """Get SOC dashboard summary."""
    if tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=403, detail="Tenant mismatch")

    hours = {"1h": 1, "6h": 6, "24h": 24, "7d": 168, "30d": 720}[time_range]
    cutoff = datetime.now(timezone.utc) - timedelta(hours=hours)

    active_threats = await db.scalar(
        select(func.count(Attack.id))
        .join(Stream, Attack.stream_id == Stream.id)
        .where(Stream.tenant_id == tenant_id, Attack.status == "active")
    )
    attacks_detected = await db.scalar(
        select(func.count(Attack.id))
        .join(Stream, Attack.stream_id == Stream.id)
        .where(Stream.tenant_id == tenant_id, Attack.created_at >= cutoff)
    )
    viewers_analyzed = await db.scalar(
        select(func.count(ViewerSession.id))
        .join(Stream, ViewerSession.stream_id == Stream.id)
        .where(Stream.tenant_id == tenant_id, ViewerSession.joined_at >= cutoff)
    )
    suspicious_accounts = await db.scalar(
        select(func.count(ViewerSession.id))
        .join(Stream, ViewerSession.stream_id == Stream.id)
        .where(
            Stream.tenant_id == tenant_id,
            ViewerSession.joined_at >= cutoff,
            ViewerSession.is_suspected_bot.is_(True),
        )
    )
    avg_threat_score = await db.scalar(
        select(func.avg(Attack.risk_score))
        .join(Stream, Attack.stream_id == Stream.id)
        .where(Stream.tenant_id == tenant_id, Attack.created_at >= cutoff)
    )

    return {
        "tenant_id": str(tenant_id),
        "time_range": time_range,
        "summary": {
            "active_threats": int(active_threats or 0),
            "total_viewers_analyzed": int(viewers_analyzed or 0),
            "attacks_detected": int(attacks_detected or 0),
            "suspicious_accounts": int(suspicious_accounts or 0),
            "avg_threat_score": round(float(avg_threat_score or 0), 2),
        },
    }


@router.get("/threat-analysis/{stream_id}")
async def get_detailed_threat_analysis(
    stream_id: UUID,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    """Get detailed threat analysis for a stream."""
    stream = await db.scalar(
        select(Stream).where(
            Stream.id == stream_id,
            Stream.tenant_id == current_user.tenant_id,
        )
    )
    if not stream:
        raise HTTPException(status_code=404, detail="Stream not found")

    attacks = (
        await db.execute(
            select(Attack)
            .where(Attack.stream_id == stream_id)
            .order_by(desc(Attack.created_at))
            .limit(100)
        )
    ).scalars().all()
    suspicious = (
        await db.execute(
            select(ViewerSession)
            .where(
                ViewerSession.stream_id == stream_id,
                ViewerSession.is_suspected_bot.is_(True),
            )
            .limit(100)
        )
    ).scalars().all()

    return {
        "stream_id": str(stream_id),
        "analysis": {
            "ip_threats": {
                "source_ips_observed": sorted({
                    ip
                    for attack in attacks
                    for ip in (attack.source_ips or [])
                }),
                "persisted_evidence": True,
            },
            "behavioral_patterns": [
                {
                    "viewer_id": str(viewer.id),
                    "username": viewer.platform_username,
                    "risk_score": viewer.risk_score,
                    "chat_messages": viewer.chat_messages,
                }
                for viewer in suspicious
            ],
            "chat_analysis": {
                "status": "available" if attacks else "no_persisted_attack_evidence",
                "evidence_count": sum(len(attack.evidence or {}) for attack in attacks),
            },
            "graph_correlations": [
                {
                    "correlation_id": attack.correlation_id,
                    "attack_type": attack.attack_type.value,
                    "fingerprints": attack.fingerprints or [],
                }
                for attack in attacks
                if attack.correlation_id
            ],
        },
    }
