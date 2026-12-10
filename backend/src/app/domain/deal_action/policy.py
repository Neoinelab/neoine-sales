from typing import TYPE_CHECKING

from app.domain.auth.principal import Role

if TYPE_CHECKING:
    from app.domain.user.value_objects import UserId


def can_edit_action(user_id: UserId, role: Role, deal_owner_id: UserId) -> bool:
    if role is Role.ADMIN:
        return True
    return role is Role.SALES and user_id == deal_owner_id
