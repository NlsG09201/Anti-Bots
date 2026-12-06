"""Server-side SaaS entitlements for the first commercialization increment.

Plan values are versioned defaults, not advertised prices. Billing remains disabled
until a provider is configured and verified.
"""
from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.database.models import Stream, User


ENTITLEMENT_VERSION = 1


@dataclass(frozen=True)
class PlanEntitlements:
    code: str
    name: str
    max_channels: int
    max_seats: int
    monthly_events: int


PLANS: dict[str, PlanEntitlements] = {
    "basic": PlanEntitlements("basic", "Basic", 1, 1, 10_000),
    "professional": PlanEntitlements("professional", "Professional", 5, 5, 100_000),
    "enterprise": PlanEntitlements("enterprise", "Enterprise", 25, 25, 1_000_000),
}


def get_tenant_plan(settings: dict | None) -> PlanEntitlements:
    """Resolve a tenant's server-side plan; unknown values fail closed to Basic."""
    saas = (settings or {}).get("saas") or {}
    code = str(saas.get("plan", "basic")).strip().lower()
    return PLANS.get(code, PLANS["basic"])


async def get_tenant_usage(db: AsyncSession, tenant_id: UUID) -> dict[str, int]:
    channel_count = await db.scalar(
        select(func.count(Stream.id)).where(Stream.tenant_id == tenant_id)
    )
    seat_count = await db.scalar(
        select(func.count(User.id)).where(User.tenant_id == tenant_id, User.is_active.is_(True))
    )
    return {
        "channels": int(channel_count or 0),
        "seats": int(seat_count or 0),
    }


async def enforce_channel_entitlement(
    db: AsyncSession,
    tenant_id: UUID,
    tenant_settings: dict | None,
) -> None:
    plan = get_tenant_plan(tenant_settings)
    usage = await get_tenant_usage(db, tenant_id)
    if usage["channels"] >= plan.max_channels:
        raise HTTPException(
            status_code=402,
            detail={
                "code": "PLAN_LIMIT_REACHED",
                "resource": "channels",
                "plan": plan.code,
                "limit": plan.max_channels,
                "used": usage["channels"],
                "message": "Has alcanzado el límite de canales de tu plan.",
            },
        )


async def enforce_seat_entitlement(
    db: AsyncSession,
    tenant_id: UUID,
    tenant_settings: dict | None,
) -> None:
    plan = get_tenant_plan(tenant_settings)
    usage = await get_tenant_usage(db, tenant_id)
    if usage["seats"] >= plan.max_seats:
        raise HTTPException(
            status_code=402,
            detail={
                "code": "PLAN_LIMIT_REACHED",
                "resource": "seats",
                "plan": plan.code,
                "limit": plan.max_seats,
                "used": usage["seats"],
                "message": "Has alcanzado el límite de usuarios de tu plan.",
            },
        )
