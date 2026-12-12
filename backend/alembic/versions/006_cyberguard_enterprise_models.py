"""Add CyberGuard enterprise assets, identity risk and forensic case tables.

Revision ID: 006_cyberguard_enterprise
Revises: 005_add_moderator_role
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql


revision = "006_cyberguard_enterprise"
down_revision = "005_add_moderator_role"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    json_type = postgresql.JSONB(astext_type=sa.Text()) if bind.dialect.name == "postgresql" else sa.JSON()

    op.create_table(
        "security_assets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("asset_type", sa.String(50), nullable=False),
        sa.Column("identifier", sa.String(255), nullable=False),
        sa.Column("owner", sa.String(255)),
        sa.Column("criticality", sa.String(20), nullable=False, server_default="medium"),
        sa.Column("risk_score", sa.Float(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(20), nullable=False, server_default="unknown"),
        sa.Column("metadata", json_type, nullable=False, server_default=sa.text("'{}'")),
        sa.Column("last_observed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
    )
    op.create_index("ix_security_assets_tenant_type", "security_assets", ["tenant_id", "asset_type"])
    op.create_index("ix_security_assets_tenant_risk", "security_assets", ["tenant_id", "risk_score"])

    op.create_table(
        "identity_risk_profiles",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("external_identity", sa.String(255), nullable=False),
        sa.Column("display_name", sa.String(255)),
        sa.Column("risk_score", sa.Float(), nullable=False, server_default="0"),
        sa.Column("risk_factors", json_type, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("investigation_status", sa.String(30), nullable=False, server_default="open"),
        sa.Column("last_seen_at", sa.DateTime(timezone=True)),
        sa.Column("metadata", json_type, nullable=False, server_default=sa.text("'{}'")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
    )
    op.create_index("ix_identity_risk_tenant_identity", "identity_risk_profiles", ["tenant_id", "external_identity"])
    op.create_index("ix_identity_risk_tenant_score", "identity_risk_profiles", ["tenant_id", "risk_score"])

    op.create_table(
        "forensic_cases",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text()),
        sa.Column("status", sa.String(30), nullable=False, server_default="open"),
        sa.Column("severity", sa.String(20), nullable=False, server_default="medium"),
        sa.Column("conclusions", sa.Text()),
        sa.Column("recommendations", sa.Text()),
        sa.Column("metadata", json_type, nullable=False, server_default=sa.text("'{}'")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
    )
    op.create_index("ix_forensic_cases_tenant_status", "forensic_cases", ["tenant_id", "status"])
    op.create_index("ix_forensic_cases_tenant_created", "forensic_cases", ["tenant_id", "created_at"])

    op.create_table(
        "forensic_evidence",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("case_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("forensic_cases.id"), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("source", sa.String(255), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("collected_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("collected_by", sa.String(255), nullable=False),
        sa.Column("chain_of_custody", json_type, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("metadata", json_type, nullable=False, server_default=sa.text("'{}'")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
    )
    op.create_index("ix_forensic_evidence_case", "forensic_evidence", ["case_id"])
    op.create_index("ix_forensic_evidence_hash", "forensic_evidence", ["sha256"])

    op.create_table(
        "investigation_actions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("case_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("forensic_cases.id"), nullable=False),
        sa.Column("action_type", sa.String(50), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("performed_by", sa.String(255), nullable=False),
        sa.Column("evidence", json_type, nullable=False, server_default=sa.text("'{}'")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
    )
    op.create_index("ix_investigation_actions_tenant_case", "investigation_actions", ["tenant_id", "case_id"])


def downgrade() -> None:
    op.drop_table("investigation_actions")
    op.drop_table("forensic_evidence")
    op.drop_table("forensic_cases")
    op.drop_table("identity_risk_profiles")
    op.drop_table("security_assets")
