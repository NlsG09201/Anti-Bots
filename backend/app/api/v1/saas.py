"""Tenant-facing plan and usage overview for the commercial workspace UI."""
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import CurrentUser
from app.infrastructure.database.models import Stream, StreamEvent, Tenant
from app.infrastructure.database.session import get_db
from app.services.saas.entitlements import (
    ENTITLEMENT_VERSION,
    get_tenant_plan,
    get_tenant_usage,
)

router = APIRouter(prefix="/saas", tags=["SaaS & Billing"])


@router.get("/overview")
async def saas_overview(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    """Return plan and usage for the authenticated tenant only."""
    tenant_id = UUID(str(current_user.tenant_id))
    tenant = await db.get(Tenant, tenant_id)
    if tenant is None or not tenant.is_active:
        raise HTTPException(status_code=404, detail="Workspace not found")

    plan = get_tenant_plan(tenant.settings)
    usage = await get_tenant_usage(db, tenant_id)
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    event_count = await db.scalar(
        select(func.count(StreamEvent.id))
        .join(Stream, Stream.id == StreamEvent.stream_id)
        .where(Stream.tenant_id == tenant_id, StreamEvent.created_at >= month_start)
    )
    event_usage = int(event_count or 0)

    return {
        "entitlement_version": ENTITLEMENT_VERSION,
        "workspace": {"id": str(tenant.id), "name": tenant.name},
        "plan": {
            "code": plan.code,
            "name": plan.name,
            "limits": {
                "channels": plan.max_channels,
                "seats": plan.max_seats,
                "monthly_events": plan.monthly_events,
            },
        },
        "usage": {**usage, "monthly_events": event_usage},
        "remaining": {
            "channels": max(0, plan.max_channels - usage["channels"]),
            "seats": max(0, plan.max_seats - usage["seats"]),
            "monthly_events": max(0, plan.monthly_events - event_usage),
        },
        "enforcement": {
            "channels": "hard",
            "seats": "display_only",
            "monthly_events": "display_only",
        },
        "billing": {
            "status": "setup_required",
            "provider_configured": False,
            "message": "La facturación aún no está configurada.",
        },
    }
