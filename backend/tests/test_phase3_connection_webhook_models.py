"""Schema contract tests for Phase 3 connection lifecycle and webhook receipts."""

from app.infrastructure.database.models import (
    ConnectionStatus,
    PlatformConnection,
    WebhookDelivery,
    WebhookDeliveryStatus,
)


def _unique_column_sets(table):
    return {
        frozenset(constraint.columns.keys())
        for constraint in table.constraints
        if constraint.__class__.__name__ == "UniqueConstraint"
    }


def test_platform_connection_exposes_exactly_seven_lifecycle_states():
    assert {status.value for status in ConnectionStatus} == {
        "not_configured",
        "pending_authorization",
        "connected",
        "degraded",
        "reauthorization_required",
        "disconnected",
        "error",
    }


def test_platform_connection_is_tenant_scoped_and_unique_per_provider_account():
    table = PlatformConnection.__table__
    assert {"tenant_id", "platform", "external_account_id", "status"} <= set(table.columns.keys())
    assert frozenset({"tenant_id", "platform", "external_account_id"}) in _unique_column_sets(table)
    assert table.c.tenant_id.nullable is False
    # OAuth access/refresh tokens must remain in the existing encrypted token store.
    assert "access_token" not in table.columns
    assert "refresh_token" not in table.columns


def test_webhook_delivery_has_durable_provider_scoped_idempotency():
    table = WebhookDelivery.__table__
    assert {"platform", "delivery_id", "idempotency_key", "payload_sha256", "status", "attempts"} <= set(table.columns.keys())
    unique_sets = _unique_column_sets(table)
    assert frozenset({"platform", "idempotency_key"}) in unique_sets
    assert frozenset({"platform", "delivery_id"}) in unique_sets
    assert table.c.idempotency_key.nullable is False
    assert table.c.payload_sha256.type.length == 64
    # Keep raw webhook bodies out of the durable receipt ledger.
    assert "raw_payload" not in table.columns


def test_webhook_delivery_lifecycle_states_are_explicit():
    assert {status.value for status in WebhookDeliveryStatus} == {
        "received",
        "processing",
        "processed",
        "retrying",
        "failed",
        "ignored",
        "dead_letter",
    }
