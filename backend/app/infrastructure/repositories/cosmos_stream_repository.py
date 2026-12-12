from __future__ import annotations

from typing import Any
from uuid import UUID

from azure.cosmos.exceptions import CosmosResourceNotFoundError

from app.infrastructure.database.cosmos import cosmos_runtime
from app.infrastructure.database.cosmos_documents import cosmos_document


class CosmosStreamRepository:
    async def _container(self):
        return await cosmos_runtime.container("Streams")

    async def get_by_id_for_tenant(
        self,
        stream_id: UUID,
        tenant_id: UUID,
    ) -> dict[str, Any] | None:
        container = await self._container()
        try:
            item = await container.read_item(
                item=str(stream_id),
                partition_key=str(tenant_id),
            )
            return item if item.get("tenantId") == str(tenant_id) else None
        except CosmosResourceNotFoundError:
            return None

    async def get_by_platform_and_external_id(
        self,
        tenant_id: UUID,
        platform: str,
        external_id: str,
    ) -> dict[str, Any] | None:
        container = await self._container()
        query = (
            "SELECT * FROM c WHERE c.docType = 'stream' "
            "AND c.tenantId = @tenantId "
            "AND c.platform = @platform AND c.externalId = @externalId"
        )
        parameters = [
            {"name": "@tenantId", "value": str(tenant_id)},
            {"name": "@platform", "value": str(platform)},
            {"name": "@externalId", "value": external_id},
        ]
        iterator = container.query_items(
            query=query,
            parameters=parameters,
            partition_key=str(tenant_id),
        )
        async for item in iterator:
            return item
        return None

    async def list_for_tenant(self, tenant_id: UUID) -> list[dict[str, Any]]:
        container = await self._container()
        query = "SELECT * FROM c WHERE c.docType = 'stream' AND c.tenantId = @tenantId"
        parameters = [{"name": "@tenantId", "value": str(tenant_id)}]
        iterator = container.query_items(
            query=query,
            parameters=parameters,
            partition_key=str(tenant_id),
        )
        return [item async for item in iterator]

    async def upsert_stream(self, stream_id: UUID, tenant_id: UUID, owner_id: UUID, **fields: Any) -> dict[str, Any]:
        container = await self._container()
        document = cosmos_document(
            "public.streams",
            stream_id,
            tenantId=str(tenant_id),
            ownerId=str(owner_id),
            **fields,
        )
        return await container.upsert_item(document)
