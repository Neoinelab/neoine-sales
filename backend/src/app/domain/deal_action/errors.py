from app.domain.auth.errors import AccessDeniedError
from app.domain.common.errors import NotFoundError


class DealActionNotFoundError(NotFoundError):
    def __init__(self, action_id: object) -> None:
        super().__init__("Action", action_id, message="Action을 찾을 수 없습니다.")


class DealActionEditForbiddenError(AccessDeniedError):
    def __init__(self) -> None:
        super().__init__("Deal 담당자 또는 admin만 Action을 수정할 수 있습니다.")


class DealActionDeleteForbiddenError(AccessDeniedError):
    def __init__(self) -> None:
        super().__init__("Deal 담당자 또는 admin만 Action을 삭제할 수 있습니다.")


class DealActionStatusForbiddenError(AccessDeniedError):
    def __init__(self) -> None:
        super().__init__("Deal 담당자 또는 admin만 Next Action 상태를 바꿀 수 있습니다.")


PREVIOUS_NEXT_ACTION_CHANGED = "이전 Next Action이 바뀌었습니다. 창을 닫고 다시 열어 주세요."
