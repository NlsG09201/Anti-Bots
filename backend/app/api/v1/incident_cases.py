"""Tenant-scoped incident case management API (Phase 7)."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import AnalystUser
from app.infrastructure.database.models import (
    AuditLog, Attack, Incident, IncidentStatus, Stream, User, UserRole,
)
from app.infrastructure.database.session import get_db
from app.services.incident.case_management import (
    InvalidCaseTransition, response_recommendations,
    state_from_legacy_status, validate_case_transition,
)

router = APIRouter(prefix="/cases", tags=["Incident Case Management"])


class CaseCreate(BaseModel):
    stream_id: UUID
    correlation_id: str = Field(min_length=1, max_length=255)
    severity: float = Field(default=0.0, ge=0.0, le=1.0)
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    attack_ids: list[UUID] = Field(default_factory=list, max_length=100)
    alert_ids: list[str] = Field(default_factory=list, max_length=100)


class StateChange(BaseModel):
    state: Literal["triaged", "investigating", "contained", "resolved", "false_positive", "closed"]
    reason: str = Field(min_length=3, max_length=1000)


class AssignmentChange(BaseModel):
    assignee_id: UUID | None = None
    queue: str | None = Field(default=None, max_length=100)


class CaseNote(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
    customer_visible: bool = False


class EvidenceReference(BaseModel):
    source: str = Field(min_length=1, max_length=100)
    reference: str = Field(min_length=1, max_length=512)
    observed_at: datetime | None = None
    description: str = Field(default="", max_length=1000)


class ResponseDecision(BaseModel):
    recommendation_id: Literal["preserve_evidence", "review_connection", "moderation_review"]
    decision: Literal["approved", "rejected"]
    reason: str = Field(min_length=3, max_length=1000)


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def _get_case(db: AsyncSession, tenant_id: UUID, case_id: UUID):
    result = await db.execute(
        select(Incident, Stream)
        .join(Stream, Stream.id == Incident.stream_id)
        .where(Incident.id == case_id, Stream.tenant_id == tenant_id)
    )
    row = result.first()
    if not row:
        raise HTTPException(status_code=404, detail="Case not found")
    return row[0], row[1]


async def _current_case_state(db: AsyncSession, tenant_id: UUID, case: Incident) -> str:
    result = await db.execute(
        select(AuditLog.details)
        .where(
            AuditLog.tenant_id == tenant_id,
            AuditLog.resource_type == "incident_case",
            AuditLog.resource_id == str(case.id),
            AuditLog.action == "incident_case.state_changed",
        )
        .order_by(desc(AuditLog.created_at))
        .limit(1)
    )
    details = result.scalar_one_or_none()
    if details and details.get("to_state") in {
        "new", "triaged", "investigating", "contained", "resolved", "false_positive", "closed"
    }:
        return details["to_state"]
    return state_from_legacy_status(case.status.value)


def _audit(tenant_id: UUID, user_id: UUID, action: str, case_id: UUID, details: dict):
    return AuditLog(
        tenant_id=tenant_id,
        user_id=user_id,
        action=action,
        resource_type="incident_case",
        resource_id=str(case_id),
        details=details,
    )


@router.post("", status_code=201)
async def create_case(
    body: CaseCreate,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    stream_result = await db.execute(select(Stream).where(
        Stream.id == body.stream_id, Stream.tenant_id == current_user.tenant_id
    ))
    stream = stream_result.scalar_one_or_none()
    if not stream:
        raise HTTPException(status_code=404, detail="Stream not found")

    existing_result = await db.execute(select(Incident).where(
        Incident.stream_id == stream.id,
        Incident.correlation_id == body.correlation_id,
    ))
    existing = existing_result.scalar_one_or_none()
    if existing:
        return {"id": str(existing.id), "created": False, "state": await _current_case_state(db, current_user.tenant_id, existing)}

    if body.attack_ids:
        attack_result = await db.execute(
            select(Attack.id).join(Stream, Stream.id == Attack.stream_id).where(
                Attack.id.in_(body.attack_ids), Stream.tenant_id == current_user.tenant_id,
                Attack.stream_id == stream.id,
            )
        )
        found = {row[0] for row in attack_result.all()}
        if found != set(body.attack_ids):
            raise HTTPException(status_code=404, detail="One or more attacks were not found")

    case = Incident(
        stream_id=stream.id,
        correlation_id=body.correlation_id,
        status=IncidentStatus.ACTIVE,
        severity=body.severity,
        confidence=body.confidence,
        attack_ids=[str(item) for item in body.attack_ids],
        alert_ids=body.alert_ids,
        notes=None,
    )
    db.add(case)
    await db.flush()
    db.add(_audit(current_user.tenant_id, current_user.id, "incident_case.created", case.id, {
        "state": "new", "stream_id": str(stream.id), "platform": stream.platform.value,
        "attack_count": len(body.attack_ids), "alert_count": len(body.alert_ids),
    }))
    await db.commit()
    return {"id": str(case.id), "created": True, "state": "new"}


@router.get("")
async def list_cases(
    current_user: AnalystUser,
    state: str | None = Query(default=None, pattern="^(new|triaged|investigating|contained|resolved|false_positive|closed)$"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
):
    query = select(Incident, Stream).join(Stream, Stream.id == Incident.stream_id).where(
        Stream.tenant_id == current_user.tenant_id
    ).order_by(desc(Incident.created_at)).limit(limit).offset(offset)
    rows = (await db.execute(query)).all()
    cases = []
    for case, stream in rows:
        current_state = await _current_case_state(db, current_user.tenant_id, case)
        if state and current_state != state:
            continue
        cases.append({
            "id": str(case.id), "stream_id": str(stream.id),
            "channel": stream.channel_name, "platform": stream.platform.value,
            "state": current_state, "severity": case.severity,
            "confidence": case.confidence, "created_at": case.created_at.isoformat(),
            "resolved_at": case.resolved_at.isoformat() if case.resolved_at else None,
        })
    return {"count": len(cases), "cases": cases}


@router.get("/directory/assignees")
async def list_case_assignees(current_user: AnalystUser, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(
        User.tenant_id == current_user.tenant_id, User.is_active.is_(True),
        User.role.in_([UserRole.ANALYST, UserRole.ADMIN, UserRole.SUPER_ADMIN]),
    ).order_by(User.username.asc()).limit(200))
    return {"users": [{
        "id": str(user.id), "username": user.username,
        "email": user.email, "role": user.role.value,
    } for user in result.scalars().all()]}

@router.get("/{case_id}")
async def get_case(case_id: UUID, current_user: AnalystUser, db: AsyncSession = Depends(get_db)):
    case, stream = await _get_case(db, current_user.tenant_id, case_id)
    state = await _current_case_state(db, current_user.tenant_id, case)
    events = (await db.execute(
        select(AuditLog).where(
            AuditLog.tenant_id == current_user.tenant_id,
            AuditLog.resource_type == "incident_case",
            AuditLog.resource_id == str(case.id),
        ).order_by(desc(AuditLog.created_at)).limit(100)
    )).scalars().all()
    assignment = next((e.details for e in events if e.action == "incident_case.assigned"), {})
    return {
        "id": str(case.id), "stream_id": str(stream.id), "channel": stream.channel_name,
        "platform": stream.platform.value, "state": state, "severity": case.severity,
        "confidence": case.confidence, "correlation_id": case.correlation_id,
        "attack_ids": case.attack_ids or [], "alert_ids": case.alert_ids or [],
        "assignee_id": assignment.get("assignee_id"), "queue": assignment.get("queue"),
        "created_at": case.created_at.isoformat(),
    }


@router.patch("/{case_id}/state")
async def change_case_state(
    case_id: UUID, body: StateChange, current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    case, _ = await _get_case(db, current_user.tenant_id, case_id)
    current = await _current_case_state(db, current_user.tenant_id, case)
    try:
        target = validate_case_transition(current, body.state)
    except InvalidCaseTransition as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    legacy_status = {
        "new": IncidentStatus.ACTIVE, "triaged": IncidentStatus.ACTIVE,
        "investigating": IncidentStatus.ESCALATED, "contained": IncidentStatus.MITIGATED,
        "resolved": IncidentStatus.RESOLVED, "false_positive": IncidentStatus.RESOLVED,
        "closed": IncidentStatus.RESOLVED,
    }
    case.status = legacy_status[target]
    if target in {"resolved", "false_positive", "closed"}:
        case.resolved_at = _now()
    db.add(_audit(current_user.tenant_id, current_user.id, "incident_case.state_changed", case.id, {
        "from_state": current, "to_state": target, "reason": body.reason,
    }))
    await db.commit()
    return {"id": str(case.id), "state": target}


@router.patch("/{case_id}/assignment")
async def assign_case(
    case_id: UUID, body: AssignmentChange, current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    case, _ = await _get_case(db, current_user.tenant_id, case_id)
    if body.assignee_id:
        result = await db.execute(select(User.id).where(
            User.id == body.assignee_id, User.tenant_id == current_user.tenant_id,
            User.is_active.is_(True),
            User.role.in_([UserRole.ANALYST, UserRole.ADMIN, UserRole.SUPER_ADMIN]),
        ))
        if result.scalar_one_or_none() is None:
            raise HTTPException(status_code=404, detail="Assignee not found")
    db.add(_audit(current_user.tenant_id, current_user.id, "incident_case.assigned", case.id, {
        "assignee_id": str(body.assignee_id) if body.assignee_id else None,
        "queue": body.queue,
    }))
    await db.commit()
    return {"id": str(case.id), "assigned": True}


@router.post("/{case_id}/notes", status_code=201)
async def add_case_note(
    case_id: UUID, body: CaseNote, current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    case, _ = await _get_case(db, current_user.tenant_id, case_id)
    db.add(_audit(current_user.tenant_id, current_user.id, "incident_case.note_added", case.id, {
        "body": body.body, "customer_visible": body.customer_visible,
    }))
    await db.commit()
    return {"created": True}


@router.post("/{case_id}/evidence", status_code=201)
async def add_evidence_reference(
    case_id: UUID, body: EvidenceReference, current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    case, _ = await _get_case(db, current_user.tenant_id, case_id)
    payload = {
        "source": body.source, "reference": body.reference,
        "observed_at": body.observed_at.isoformat() if body.observed_at else None,
        "description": body.description,
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    db.add(_audit(current_user.tenant_id, current_user.id, "incident_case.evidence_added", case.id, {
        **payload, "sha256": digest, "schema_version": "1",
    }))
    await db.commit()
    return {"created": True, "sha256": digest}


@router.get("/{case_id}/timeline")
async def case_timeline(
    case_id: UUID, current_user: AnalystUser,
    limit: int = Query(default=100, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
):
    case, _ = await _get_case(db, current_user.tenant_id, case_id)
    events = (await db.execute(
        select(AuditLog).where(
            AuditLog.tenant_id == current_user.tenant_id,
            AuditLog.resource_type == "incident_case",
            AuditLog.resource_id == str(case.id),
        ).order_by(AuditLog.created_at.asc()).limit(limit)
    )).scalars().all()
    return {"case_id": str(case.id), "events": [{
        "id": str(event.id), "type": event.action,
        "created_at": event.created_at.isoformat(), "actor_id": str(event.user_id) if event.user_id else None,
        "details": event.details or {},
    } for event in events]}


@router.get("/{case_id}/recommendations")
async def case_recommendations(case_id: UUID, current_user: AnalystUser, db: AsyncSession = Depends(get_db)):
    case, stream = await _get_case(db, current_user.tenant_id, case_id)
    return {
        "case_id": str(case.id), "advisory_only": True, "automatic_moderation": False,
        "recommendations": response_recommendations(case.severity, stream.platform.value),
    }


@router.post("/{case_id}/response-decisions")
async def record_response_decision(
    case_id: UUID, body: ResponseDecision, current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    case, _ = await _get_case(db, current_user.tenant_id, case_id)
    db.add(_audit(current_user.tenant_id, current_user.id, "incident_case.response_decision", case.id, {
        "recommendation_id": body.recommendation_id, "decision": body.decision,
        "reason": body.reason, "execution_status": "not_executed",
    }))
    await db.commit()
    return {
        "recorded": True, "decision": body.decision,
        "executed": False,
        "message": "La decisión quedó auditada; esta API no ejecuta acciones de moderación.",
    }


@router.get("/{case_id}/report")
async def case_report(case_id: UUID, current_user: AnalystUser, db: AsyncSession = Depends(get_db)):
    case, stream = await _get_case(db, current_user.tenant_id, case_id)
    events = (await db.execute(
        select(AuditLog).where(
            AuditLog.tenant_id == current_user.tenant_id,
            AuditLog.resource_type == "incident_case",
            AuditLog.resource_id == str(case.id),
        ).order_by(AuditLog.created_at.asc())
    )).scalars().all()
    safe_events = []
    customer_actions = {
        "incident_case.created", "incident_case.state_changed",
        "incident_case.note_added", "incident_case.evidence_added",
    }
    for event in events:
        if event.action not in customer_actions:
            continue
        details = dict(event.details or {})
        if event.action == "incident_case.note_added" and not details.get("customer_visible", False):
            continue
        if event.action == "incident_case.state_changed":
            details = {
                "from_state": details.get("from_state"),
                "to_state": details.get("to_state"),
            }
        elif event.action == "incident_case.evidence_added":
            details = {
                "source": details.get("source"),
                "description": details.get("description"),
                "observed_at": details.get("observed_at"),
                "sha256": details.get("sha256"),
            }
        elif event.action == "incident_case.created":
            details = {
                "state": details.get("state"),
                "platform": details.get("platform"),
                "attack_count": details.get("attack_count"),
                "alert_count": details.get("alert_count"),
            }
        safe_events.append({
            "type": event.action, "created_at": event.created_at.isoformat(),
            "details": details,
        })
    return {
        "report_version": "1", "case_id": str(case.id),
        "platform": stream.platform.value, "channel": stream.channel_name,
        "state": await _current_case_state(db, current_user.tenant_id, case),
        "severity": case.severity, "confidence": case.confidence,
        "attack_references": case.attack_ids or [], "alert_references": case.alert_ids or [],
        "events": safe_events,
        "disclaimer": "Incluye hechos registrados y recomendaciones; no implica atribución confirmada.",
    }
