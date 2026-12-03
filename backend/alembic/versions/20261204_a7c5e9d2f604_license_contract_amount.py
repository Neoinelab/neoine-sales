import sqlalchemy as sa
from alembic import op

revision = "a7c5e9d2f604"
down_revision = "f3b7c2d9a108"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("license_contracts", sa.Column("amount", sa.BigInteger(), nullable=True))
    op.create_check_constraint(
        op.f("ck_license_contracts_amount_range"),
        "license_contracts",
        "amount BETWEEN 1 AND 9007199254740991",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_license_contracts_amount_range"), "license_contracts", type_="check"
    )
    op.drop_column("license_contracts", "amount")
