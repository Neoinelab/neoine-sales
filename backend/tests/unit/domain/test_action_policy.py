"""Action 수정·삭제 권한 규칙: admin은 모두, sales는 담당 Deal의 Action만, user는 불가."""

from typing import TYPE_CHECKING

import pytest

from app.domain.auth.principal import Role
from app.domain.deal_action.policy import can_edit_action
from tests.support.user_ids import uid

if TYPE_CHECKING:
    from app.domain.user.value_objects import UserId

KIM = uid("kim")
PARK = uid("park")


@pytest.mark.parametrize(
    ("role", "user_id", "deal_owner_id", "allowed"),
    [
        pytest.param(Role.ADMIN, uid("boss"), KIM, True, id="admin-other-action"),
        pytest.param(Role.ADMIN, KIM, KIM, True, id="admin-own-action"),
        pytest.param(Role.SALES, KIM, KIM, True, id="sales-own-action"),
        pytest.param(Role.SALES, PARK, KIM, False, id="sales-other-action"),
        pytest.param(Role.USER, KIM, KIM, False, id="user-own-action"),
        pytest.param(Role.USER, PARK, KIM, False, id="user-other-action"),
    ],
)
def test_can_edit_action_allows_owner_sales_and_admin_only(
    role: Role, user_id: UserId, deal_owner_id: UserId, allowed: bool
) -> None:
    """수정·삭제 권한은 admin 전부, sales 담당 Deal의 Action, user 불가다.

    테스트 코드: AC-055, AC-056, AC-058, AC-061, AC-062
    """
    # when·then: 역할·요청자·Deal 담당자 조합마다 허용 여부가 기대와 같다
    assert can_edit_action(user_id, role, deal_owner_id) is allowed
