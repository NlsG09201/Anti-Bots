from unittest.mock import AsyncMock, MagicMock
from uuid import UUID

import pytest
from fastapi import HTTPException

from app.api.v1.viewer_flow import _assert_tenant_stream
from app.infrastructure.database.models import Stream

STREAM_ID = UUID("00000000-0000-0000-0000-000000000001")
TENANT_ID = UUID("00000000-0000-0000-0000-000000000002")


@pytest.mark.asyncio
async def test_viewer_flow_stream_lookup_is_tenant_scoped():
    db = AsyncMock()
    result = MagicMock()
    result.scalar_one_or_none.return_value = None
    db.execute.return_value = result

    with pytest.raises(HTTPException) as exc:
        await _assert_tenant_stream(db, STREAM_ID, TENANT_ID)

    assert exc.value.status_code == 404
    statement = db.execute.await_args.args[0]
    assert len(statement._where_criteria) == 2
    assert "tenant_id" in str(statement).lower()


@pytest.mark.asyncio
async def test_viewer_flow_stream_lookup_returns_owned_stream():
    db = AsyncMock()
    result = MagicMock()
    stream = MagicMock(spec=Stream)
    result.scalar_one_or_none.return_value = stream
    db.execute.return_value = result

    assert await _assert_tenant_stream(db, STREAM_ID, TENANT_ID) is stream
    statement = db.execute.await_args.args[0]
    assert len(statement._where_criteria) == 2
