import pytest

from app.infrastructure.database.cosmos import CosmosRuntime


def test_cosmos_runtime_is_disabled_by_default():
    runtime = CosmosRuntime()

    assert runtime.is_enabled() is False


@pytest.mark.asyncio
async def test_cosmos_runtime_requires_endpoint_when_enabled():
    runtime = CosmosRuntime()
    runtime.settings.cosmos_enabled = True
    runtime.settings.cosmos_endpoint = ""

    with pytest.raises(RuntimeError, match="COSMOS_ENDPOINT"):
        await runtime.start()
