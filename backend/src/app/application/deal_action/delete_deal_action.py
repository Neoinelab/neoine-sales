from typing import TYPE_CHECKING

from app.application.deal.history_writer import write_history
from app.domain.deal_action.errors import DealActionDeleteForbiddenError
from app.domain.deal_action.history import action_deleted_draft
from app.domain.deal_action.policy import can_edit_action

if TYPE_CHECKING:
    from app.application.deal.inputs import Actor
    from app.application.ports.clock import Clock
    from app.application.ports.unit_of_work import UnitOfWorkFactory
    from app.domain.deal_action.value_objects import DealActionId


class DeleteDealAction:
    """Action을 물리 삭제하고 이력을 남긴다. 없으면 404, Deal 관리 권한이 없으면 403."""

    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock) -> None:
        self._uow_factory = uow_factory
        self._clock = clock

    async def execute(self, action_id: DealActionId, actor: Actor) -> None:
        now = self._clock.now()
        async with self._uow_factory() as uow:
            action = await uow.deal_actions.get(action_id)
            deal = await uow.deals.get(action.deal_code, for_update=True)
            if not can_edit_action(actor.user_id, actor.role, deal.details.owner_user_id):
                raise DealActionDeleteForbiddenError
            action = await uow.deal_actions.get(action_id)
            comment_count = await uow.deal_comments.count_for_action(action_id)
            await uow.deal_actions.delete(action_id)  # 그 Action의 Comment는 DB가 함께 지운다
            draft = action_deleted_draft(action.content, comment_count=comment_count)
            await write_history(uow, action.deal_code, actor.user_id, [draft], now)
            await uow.commit()
