"""Deal Action 검색의 정렬. 모든 정렬은 단일 쿼리이며 동률 규칙은 방향에 따라 뒤집히지 않는다."""

from typing import TYPE_CHECKING

from sqlalchemy import ColumnElement, case, collate, func

from app.application.ports.deal_action_repository import DealActionSort
from app.domain.deal_action.next_action_status import NextActionStatus
from app.infra.db.models import DealActionRow
from app.infra.db.models_catalog import ActionTypeRow

if TYPE_CHECKING:
    from sqlalchemy import Select


def _status_rank() -> ColumnElement[int]:
    return case(
        {status.value: status.sort_rank for status in NextActionStatus},
        value=DealActionRow.next_action_status,
    )


def _type_key() -> ColumnElement[str]:
    return collate(func.lower(ActionTypeRow.name), "C")


def apply_order(
    statement: Select[DealActionRow, str, str], sort: DealActionSort
) -> Select[DealActionRow, str, str]:
    acted_desc = DealActionRow.acted_on.desc()
    tie = (DealActionRow.acted_on.desc(), DealActionRow.id.desc())
    if sort is DealActionSort.ACTED_AT_ASC:
        return statement.order_by(DealActionRow.acted_on.asc(), DealActionRow.id.asc())
    if sort in (DealActionSort.DUE_DATE_ASC, DealActionSort.DUE_DATE_DESC):
        due = DealActionRow.due_date
        due_key = due.asc() if sort is DealActionSort.DUE_DATE_ASC else due.desc()
        return statement.order_by(due_key.nulls_last(), *tie)
    if sort in (DealActionSort.ACTION_TYPE_ASC, DealActionSort.ACTION_TYPE_DESC):
        kind = _type_key()
        type_key = kind.asc() if sort is DealActionSort.ACTION_TYPE_ASC else kind.desc()
        return statement.order_by(type_key, *tie)
    if sort in (DealActionSort.NEXT_ACTION_STATUS_ASC, DealActionSort.NEXT_ACTION_STATUS_DESC):
        rank = _status_rank()
        asc = sort is DealActionSort.NEXT_ACTION_STATUS_ASC
        return statement.order_by((rank.asc() if asc else rank.desc()).nulls_last(), *tie)
    return statement.order_by(acted_desc, DealActionRow.id.desc())
