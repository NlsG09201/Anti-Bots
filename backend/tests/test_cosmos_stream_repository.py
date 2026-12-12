from unittest.mock import AsyncMock, MagicMock
from uuid import UUID

import pytest

from app.infrastructure.repositories.cosmos_stream_repository import CosmosStreamRepository


class AsyncItems:
    def __init__(self, items):
        self.items = items

    def __aiter__(self):
        async def iterate():
            for item in self.items:
                yield item

        return iterate()


@pytest.mark.asyncio
async def test_get_stream_uses_point_read_with_tenant_partition(monkeypatch):
    tenant_id = UUID("00000000-0000-0000-0000-000000000001")
    stream_id = UUID("00000000-0000-0000-0000-000000000011")
    container = MagicMock()
    container.read_item = AsyncMock()
    container.read_item.return_value = {
        "id": str(stream_id),
        "docType": "stream",
        "tenantId": str(tenant_id),
    }

    async def get_container(name):
        assert name == "Streams"
        return container

    monkeypatch.setattr(
        "app.infrastructure.repositories.cosmos_stream_repository.cosmos_runtime.container",
        get_container,
    )

    result = await CosmosStreamRepository().get_by_id_for_tenant(stream_id, tenant_id)

    assert result["docType"] == "stream"
    container.read_item.assert_awaited_once_with(
        item=str(stream_id),
        partition_key=str(tenant_id),
    )


@pytest.mark.asyncio
async def test_list_streams_uses_parameterized_tenant_query(monkeypatch):
    tenant_id = UUID("00000000-0000-0000-0000-000000000001")
    container = MagicMock()
    container.query_items.return_value = AsyncItems([
        {"id": "00000000-0000-0000-0000-000000000011", "tenantId": str(tenant_id)}
    ])

    async def get_container(name):
        assert name == "Streams"
        return container

    monkeypatch.setattr(
        "app.infrastructure.repositories.cosmos_stream_repository.cosmos_runtime.container",
        get_container,
    )

    result = await CosmosStreamRepository().list_for_tenant(tenant_id)

    assert len(result) == 1
    call = container.query_items.call_args
    assert "@tenantId" in call.kwargs["query"]
    assert call.kwargs["parameters"] == [{"name": "@tenantId", "value": str(tenant_id)}]
    assert call.kwargs["partition_key"] == str(tenant_id)
