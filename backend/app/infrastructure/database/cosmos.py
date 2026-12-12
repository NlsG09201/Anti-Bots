from __future__ import annotations

from azure.cosmos.aio import CosmosClient
from azure.identity.aio import DefaultAzureCredential

from app.core.config import get_settings


class CosmosRuntime:
    def __init__(self) -> None:
        self.settings = get_settings()
        self._credential: DefaultAzureCredential | None = None
        self._client: CosmosClient | None = None

    def is_enabled(self) -> bool:
        return self.settings.cosmos_enabled

    async def start(self) -> CosmosClient:
        if not self.settings.cosmos_enabled:
            raise RuntimeError("Cosmos DB integration is disabled")
        if not self.settings.cosmos_endpoint:
            raise RuntimeError("COSMOS_ENDPOINT is required when Cosmos DB is enabled")
        if self._client is not None:
            return self._client

        self._credential = DefaultAzureCredential()
        preferred_regions = [
            region.strip()
            for region in self.settings.cosmos_preferred_regions.split(",")
            if region.strip()
        ]
        self._client = CosmosClient(
            url=self.settings.cosmos_endpoint,
            credential=self._credential,
            preferred_regions=preferred_regions or None,
        )
        return self._client

    async def database(self):
        client = await self.start()
        return client.get_database_client(self.settings.cosmos_database)

    async def container(self, name: str):
        database = await self.database()
        return database.get_container_client(name)

    async def close(self) -> None:
        client = self._client
        credential = self._credential
        self._client = None
        self._credential = None
        if client is not None:
            await client.close()
        if credential is not None:
            await credential.close()


cosmos_runtime = CosmosRuntime()
