import sqlalchemy as sa
from alembic import op

revision = "b6d8f2c4a705"
down_revision = "a7c5e9d2f604"
branch_labels = None
depends_on = None

_TABLE = "license_contracts"
_INDEX = "uq_license_contracts_deal_id_issued"
_ISSUED = ("issued_new", "issued_renewal")
_NEGOTIATING = ("issued_new", "renewal_negotiating", "issued_renewal")


def _replace_status_rules(issued: tuple[str, ...]) -> None:
    issued_filter = f"status in ({', '.join(repr(value) for value in issued)})"
    statuses = ("not_issued", *issued, "ended")
    status_filter = f"status in ({', '.join(repr(value) for value in statuses)})"
    op.drop_constraint(op.f("ck_license_contracts_status"), _TABLE, type_="check")
    op.drop_constraint(op.f("ck_license_contracts_issued_has_term"), _TABLE, type_="check")
    op.drop_index(_INDEX, table_name=_TABLE)
    op.create_check_constraint(op.f("ck_license_contracts_status"), _TABLE, status_filter)
    op.create_check_constraint(
        op.f("ck_license_contracts_issued_has_term"),
        _TABLE,
        f"not ({issued_filter}) or license_start is not null",
    )
    op.create_index(
        _INDEX, _TABLE, ["deal_id"], unique=True, postgresql_where=sa.text(issued_filter)
    )


def upgrade() -> None:
    _replace_status_rules(_NEGOTIATING)


def downgrade() -> None:
    count = (
        op.get_bind()
        .execute(
            sa.text("select count(*) from license_contracts where status = 'renewal_negotiating'")
        )
        .scalar_one()
    )
    if count:
        raise RuntimeError("갱신협의중 계약이 있어 이전 계약 상태로 되돌릴 수 없습니다.")
    _replace_status_rules(_ISSUED)
