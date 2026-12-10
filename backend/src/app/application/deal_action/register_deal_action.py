from dataclasses import dataclass
from typing import TYPE_CHECKING

from app.application.deal.history_writer import record_deal_diff, write_history
from app.application.deal.sync_change import load_catalog, to_sync_step
from app.application.deal_action.type_choice import choose_action_type
from app.application.deal_comment.attach import attach_action_comment
from app.application.ids import new_deal_action_id
from app.application.license_contract.won_follow_up import follow_won_change, remove_pending_folders
from app.domain.common.business_date import business_date
from app.domain.common.errors import InvalidStateError
from app.domain.deal.code import DealCode
from app.domain.deal.errors import DealNotFoundError
from app.domain.deal.sync import SyncState, finalize_sequence
from app.domain.deal_action.acted_on import ensure_not_before_basis, resolve_acted_on
from app.domain.deal_action.entities import DealAction
from app.domain.deal_action.errors import (
    PREVIOUS_NEXT_ACTION_CHANGED,
    DealActionNotFoundError,
    DealActionStatusForbiddenError,
)
from app.domain.deal_action.history import action_created_draft, next_action_status_draft
from app.domain.deal_action.next_action_status import NextActionStatus
from app.domain.deal_action.policy import can_edit_action
from app.domain.deal_comment.values import optional_comment

if TYPE_CHECKING:
    from collections.abc import Sequence
    from datetime import date, datetime

    from app.application.deal.inputs import Actor
    from app.application.deal_action.inputs import DealActionInput, StatusChangeInput
    from app.application.ports.clock import Clock
    from app.application.ports.file_storage import FileStorage
    from app.application.ports.unit_of_work import UnitOfWork, UnitOfWorkFactory
    from app.domain.deal.entities import Deal
    from app.domain.deal.history import HistoryDraft
    from app.domain.deal_action.value_objects import DealActionId


@dataclass(frozen=True)
class _CloseRequest:
    """이전 Next Action을 닫는 데 필요한 값 묶음."""

    action_id: DealActionId | None
    actor: Actor
    now: datetime
    acted_on: date


class RegisterDealAction:
    """Deal에 Action을 기록한다. 요청한 수행일과 등록 시점 Status/Forecast를 저장한다.

    status_changes가 있으면 `ApplyDealChange`와 같은 규칙으로 순서대로 먼저 Deal을 바꾼다(같은
    트랜잭션, 모두 판정한 뒤에만 반영하며 하나라도 실패하면 아무것도 저장하지 않는다).
    없는 Deal은 입력 검증보다 먼저 DealNotFoundError다. 여러 단계로 바뀐 Deal은 처음과 끝만 견줘
    Won 진입·이탈에 따른 라이선스 계약 처리를 같은 트랜잭션에서 하고, 삭제한 계약의 첨부 파일은
    커밋 뒤에 지운다.
    """

    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock, storage: FileStorage) -> None:
        self._uow_factory = uow_factory
        self._clock = clock
        self._storage = storage

    async def execute(self, code: str, data: DealActionInput, actor: Actor) -> DealAction:
        deal_code = DealCode.parse_or_none(code)
        if deal_code is None:
            raise DealNotFoundError(code)
        now = self._clock.now()
        async with self._uow_factory() as uow:
            deal = await uow.deals.get(deal_code, for_update=True)
            action_type = await choose_action_type(
                uow, data.content.action_type, actor.user_id, now
            )
            content = data.content.to_content(action_type)
            comment = optional_comment(data.comment)
            acted_on = resolve_acted_on(data.acted_on, now=now, deal_registered_at=deal.created_at)
            close = _CloseRequest(data.close_previous_next_action_id, actor, now, acted_on)
            drafts = await self._close_previous(uow, deal, close)
            before_sync = deal.sync
            if data.status_changes:
                await self._change_deal(uow, deal, data.status_changes, actor, now)
            removal = await follow_won_change(
                uow,
                deal_code,
                before_sync,
                deal.sync,
                delete_contracts=data.delete_license_contracts,
                actor=actor,
                now=now,
            )
            action = DealAction.record(
                deal_code=deal_code,
                content=content,
                snapshot=deal.sync,
                now=now,
                acted_on=acted_on,
                entity_id=await new_deal_action_id(uow.ids),
            )
            await uow.deal_actions.add(action)
            drafts.append(action_created_draft(content))
            drafts += await attach_action_comment(uow, action, comment, actor, now)
            await write_history(uow, deal_code, actor.user_id, drafts, now)
            await uow.commit()
        await remove_pending_folders(self._storage, removal)
        return action

    async def _close_previous(
        self,
        uow: UnitOfWork,
        deal: Deal,
        close: _CloseRequest,
    ) -> list[HistoryDraft]:
        if close.action_id is None:
            return []
        try:
            previous = await uow.deal_actions.get(close.action_id)
        except DealActionNotFoundError:
            raise InvalidStateError(PREVIOUS_NEXT_ACTION_CHANGED) from None
        state = previous.next_action_state
        if previous.deal_code != deal.id or state is None:
            raise InvalidStateError(PREVIOUS_NEXT_ACTION_CHANGED)
        if state.status is not NextActionStatus.OPEN:
            basis = await uow.deal_actions.next_action_basis(
                deal.id, today=business_date(close.now)
            )
            if basis is None or basis.id != previous.id:
                raise InvalidStateError(PREVIOUS_NEXT_ACTION_CHANGED)
        if not can_edit_action(close.actor.user_id, close.actor.role, deal.details.owner_user_id):
            raise DealActionStatusForbiddenError
        ensure_not_before_basis(close.acted_on, previous.acted_on)
        change = previous.close_as_done_for_next_update(close.now)
        if change is None:
            return []
        await uow.deal_actions.update(previous)
        return [next_action_status_draft(previous.content, change)]

    async def _change_deal(
        self,
        uow: UnitOfWork,
        deal: Deal,
        changes: Sequence[StatusChangeInput],
        actor: Actor,
        now: datetime,
    ) -> None:
        catalog = await load_catalog(uow)
        steps = [to_sync_step(c.field, c.value, c.resolution, catalog) for c in changes]
        current = SyncState(deal.sync.status_key, deal.sync.forecast_key)
        for applied in finalize_sequence(current, steps, catalog):
            before = deal.snapshot()
            deal.apply_sync(applied)
            await record_deal_diff(
                uow,
                deal,
                before,
                actor_id=actor.user_id,
                now=now,
                catalog=catalog,
                co_changed=applied.co_changed,
            )
