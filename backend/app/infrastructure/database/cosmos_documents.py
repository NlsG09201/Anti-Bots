from __future__ import annotations

from typing import Any
from uuid import UUID


DOCUMENT_TYPES = {
    "public.tenants": "tenant",
    "public.users": "user",
    "public.refresh_tokens": "refreshToken",
    "public.token_blacklist": "blacklistedToken",
    "public.streams": "stream",
    "public.stream_events": "streamEvent",
    "public.fingerprints": "fingerprint",
    "public.ip_reputations": "ipReputation",
    "public.attacks": "attack",
    "public.alerts": "alert",
    "public.bans": "ban",
    "public.audit_logs": "auditLog",
    "public.viewer_sessions": "viewerSession",
}


def native_uuid_id(source_id: UUID | str) -> str:
    return str(UUID(str(source_id)))


def cosmos_document(source_table: str, source_id: UUID | str, **fields: Any) -> dict[str, Any]:
    doc_type = DOCUMENT_TYPES[source_table]
    item_id = native_uuid_id(source_id)
    return {
        "id": item_id,
        "docType": doc_type,
        "sourceId": item_id,
        **fields,
    }
