"""Add moderator role to the tenant RBAC enum.

Revision ID: 005_add_moderator_role
Revises: 004_ai_usage_records
"""

from alembic import op


revision = "005_add_moderator_role"
down_revision = "004_ai_usage_records"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'moderator'")


def downgrade() -> None:
    # PostgreSQL enum values cannot be removed safely in-place.
    return
