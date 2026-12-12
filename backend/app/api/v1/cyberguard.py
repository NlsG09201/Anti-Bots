from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import AdminUser, AnalystUser, get_db
from app.infrastructure.database.models import (
    AuditLog,
    ForensicCase,
    ForensicEvidence,
    IdentityRiskProfile,
    InvestigationAction,
    SecurityAsset,
)

router = APIRouter(prefix="/cyberguard", tags=["CyberGuard Suite"])


class AssetRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    asset_type: str = Field(min_length=1, max_length=50)
    identifier: str = Field(min_length=1, max_length=255)
    owner: Optional[str] = Field(default=None, max_length=255)
    criticality: str = Field(default="medium")
    risk_score: float = Field(default=0, ge=0, le=100)
    status: str = Field(default="unknown", max_length=20)
    metadata: dict = Field(default_factory=dict)


class IdentityRiskRequest(BaseModel):
    external_identity: str = Field(min_length=1, max_length=255)
    display_name: Optional[str] = Field(default=None, max_length=255)
    risk_score: float = Field(default=0, ge=0, le=100)
    risk_factors: list[str] = Field(default_factory=list)
    investigation_status: str = Field(default="open", max_length=30)
    last_seen_at: Optional[datetime] = None
    metadata: dict = Field(default_factory=dict)


class ForensicCaseRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: Optional[str] = None
    severity: str = Field(default="medium", max_length=20)
    status: str = Field(default="open", max_length=30)
    metadata: dict = Field(default_factory=dict)


class EvidenceRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    source: str = Field(min_length=1, max_length=255)
    sha256: str = Field(min_length=64, max_length=64)
    collected_at: datetime
    collected_by: str = Field(min_length=1, max_length=255)
    metadata: dict = Field(default_factory=dict)

    @field_validator("sha256")
    @classmethod
    def validate_sha256(cls, value: str) -> str:
        value = value.lower()
        if any(ch not in "0123456789abcdef" for ch in value):
            raise ValueError("sha256 must contain hexadecimal characters")
        return value


class InvestigationActionRequest(BaseModel):
    action_type: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=1)
    performed_by: str = Field(min_length=1, max_length=255)
    evidence: dict = Field(default_factory=dict)


def _audit(db: AsyncSession, tenant_id: UUID, user_id: UUID, action: str, resource_type: str, resource_id: str, details: dict) -> None:
    db.add(AuditLog(
        tenant_id=tenant_id,
        user_id=user_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        details=details,
    ))


@router.get("/assets")
async def list_assets(
    current_user: AnalystUser,
    asset_type: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    query = select(SecurityAsset).where(SecurityAsset.tenant_id == current_user.tenant_id)
    if asset_type:
        query = query.where(SecurityAsset.asset_type == asset_type)
    assets = (await db.scalars(query.order_by(desc(SecurityAsset.updated_at)).limit(500))).all()
    return {"count": len(assets), "assets": [
        {
            "id": str(asset.id),
            "name": asset.name,
            "asset_type": asset.asset_type,
            "identifier": asset.identifier,
            "owner": asset.owner,
            "criticality": asset.criticality,
            "risk_score": asset.risk_score,
            "status": asset.status,
            "last_observed_at": asset.last_observed_at.isoformat() if asset.last_observed_at else None,
            "metadata": asset.metadata_json,
            "updated_at": asset.updated_at.isoformat(),
        } for asset in assets
    ]}


@router.post("/assets", status_code=201)
async def create_asset(
    payload: AssetRequest,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    asset = SecurityAsset(tenant_id=current_user.tenant_id, **payload.model_dump())
    db.add(asset)
    await db.flush()
    _audit(db, current_user.tenant_id, current_user.id, "security_asset_created", "security_asset", str(asset.id), {"asset_type": asset.asset_type})
    await db.commit()
    return {"id": str(asset.id), "name": asset.name, "risk_score": asset.risk_score}


@router.get("/identities")
async def list_identity_risk(
    current_user: AnalystUser,
    status: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    query = select(IdentityRiskProfile).where(IdentityRiskProfile.tenant_id == current_user.tenant_id)
    if status:
        query = query.where(IdentityRiskProfile.investigation_status == status)
    profiles = (await db.scalars(query.order_by(desc(IdentityRiskProfile.risk_score)).limit(500))).all()
    return {"count": len(profiles), "identities": [
        {
            "id": str(profile.id),
            "external_identity": profile.external_identity,
            "display_name": profile.display_name,
            "risk_score": profile.risk_score,
            "risk_factors": profile.risk_factors,
            "investigation_status": profile.investigation_status,
            "last_seen_at": profile.last_seen_at.isoformat() if profile.last_seen_at else None,
            "metadata": profile.metadata_json,
            "updated_at": profile.updated_at.isoformat(),
        } for profile in profiles
    ]}


@router.post("/identities", status_code=201)
async def upsert_identity_risk(
    payload: IdentityRiskRequest,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    profile = await db.scalar(
        select(IdentityRiskProfile).where(
            IdentityRiskProfile.tenant_id == current_user.tenant_id,
            IdentityRiskProfile.external_identity == payload.external_identity,
        )
    )
    if profile:
        for key, value in payload.model_dump().items():
            setattr(profile, "metadata_json" if key == "metadata" else key, value)
    else:
        profile = IdentityRiskProfile(
            tenant_id=current_user.tenant_id,
            external_identity=payload.external_identity,
            display_name=payload.display_name,
            risk_score=payload.risk_score,
            risk_factors=payload.risk_factors,
            investigation_status=payload.investigation_status,
            last_seen_at=payload.last_seen_at,
            metadata_json=payload.metadata,
        )
        db.add(profile)
    await db.flush()
    _audit(db, current_user.tenant_id, current_user.id, "identity_risk_saved", "identity_risk_profile", str(profile.id), {"risk_score": profile.risk_score})
    await db.commit()
    return {"id": str(profile.id), "risk_score": profile.risk_score, "risk_factors": profile.risk_factors}


@router.get("/cases")
async def list_cases(
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    cases = (await db.scalars(
        select(ForensicCase)
        .where(ForensicCase.tenant_id == current_user.tenant_id)
        .order_by(desc(ForensicCase.updated_at))
        .limit(500)
    )).all()
    return {"count": len(cases), "cases": [
        {
            "id": str(case.id),
            "title": case.title,
            "description": case.description,
            "status": case.status,
            "severity": case.severity,
            "conclusions": case.conclusions,
            "recommendations": case.recommendations,
            "created_at": case.created_at.isoformat(),
            "updated_at": case.updated_at.isoformat(),
        } for case in cases
    ]}


@router.post("/cases", status_code=201)
async def create_case(
    payload: ForensicCaseRequest,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    case = ForensicCase(tenant_id=current_user.tenant_id, metadata_json=payload.metadata, **payload.model_dump(exclude={"metadata"}))
    db.add(case)
    await db.flush()
    _audit(db, current_user.tenant_id, current_user.id, "forensic_case_created", "forensic_case", str(case.id), {"severity": case.severity})
    await db.commit()
    return {"id": str(case.id), "title": case.title, "status": case.status}


@router.get("/cases/{case_id}")
async def get_case(
    case_id: UUID,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    case = await db.scalar(select(ForensicCase).where(ForensicCase.id == case_id, ForensicCase.tenant_id == current_user.tenant_id))
    if not case:
        raise HTTPException(status_code=404, detail="Forensic case not found")
    evidence = (await db.scalars(select(ForensicEvidence).where(ForensicEvidence.case_id == case.id, ForensicEvidence.tenant_id == current_user.tenant_id).order_by(desc(ForensicEvidence.collected_at)))).all()
    actions = (await db.scalars(select(InvestigationAction).where(InvestigationAction.case_id == case.id, InvestigationAction.tenant_id == current_user.tenant_id).order_by(desc(InvestigationAction.created_at)))).all()
    return {
        "id": str(case.id),
        "title": case.title,
        "description": case.description,
        "status": case.status,
        "severity": case.severity,
        "conclusions": case.conclusions,
        "recommendations": case.recommendations,
        "metadata": case.metadata_json,
        "evidence": [{
            "id": str(item.id),
            "name": item.name,
            "source": item.source,
            "sha256": item.sha256,
            "collected_at": item.collected_at.isoformat(),
            "collected_by": item.collected_by,
            "chain_of_custody": item.chain_of_custody,
        } for item in evidence],
        "timeline": [{
            "id": str(item.id),
            "action_type": item.action_type,
            "description": item.description,
            "performed_by": item.performed_by,
            "created_at": item.created_at.isoformat(),
            "evidence": item.evidence,
        } for item in actions],
    }


@router.post("/cases/{case_id}/evidence", status_code=201)
async def add_evidence(
    case_id: UUID,
    payload: EvidenceRequest,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    case = await db.scalar(select(ForensicCase).where(ForensicCase.id == case_id, ForensicCase.tenant_id == current_user.tenant_id))
    if not case:
        raise HTTPException(status_code=404, detail="Forensic case not found")
    evidence = ForensicEvidence(
        tenant_id=current_user.tenant_id,
        case_id=case.id,
        chain_of_custody=[{"event": "created", "actor": payload.collected_by, "at": datetime.now(timezone.utc).isoformat()}],
        metadata_json=payload.metadata,
        **payload.model_dump(exclude={"metadata"}),
    )
    db.add(evidence)
    await db.flush()
    _audit(db, current_user.tenant_id, current_user.id, "forensic_evidence_added", "forensic_evidence", str(evidence.id), {"case_id": str(case.id), "sha256": evidence.sha256})
    await db.commit()
    return {"id": str(evidence.id), "sha256": evidence.sha256}


@router.post("/cases/{case_id}/actions", status_code=201)
async def add_action(
    case_id: UUID,
    payload: InvestigationActionRequest,
    current_user: AnalystUser,
    db: AsyncSession = Depends(get_db),
):
    case = await db.scalar(select(ForensicCase).where(ForensicCase.id == case_id, ForensicCase.tenant_id == current_user.tenant_id))
    if not case:
        raise HTTPException(status_code=404, detail="Forensic case not found")
    action = InvestigationAction(tenant_id=current_user.tenant_id, case_id=case.id, **payload.model_dump())
    db.add(action)
    await db.flush()
    _audit(db, current_user.tenant_id, current_user.id, "investigation_action_added", "investigation_action", str(action.id), {"case_id": str(case.id), "action_type": action.action_type})
    await db.commit()
    return {"id": str(action.id), "action_type": action.action_type}
