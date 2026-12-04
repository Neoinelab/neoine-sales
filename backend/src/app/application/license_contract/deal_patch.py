from dataclasses import replace
from typing import TYPE_CHECKING

from app.application.deal.history_writer import record_deal_diff
from app.application.deal.sync_change import load_catalog
from app.application.deal.validation import vendor_choice

if TYPE_CHECKING:
    from datetime import datetime

    from app.application.license_contract.inputs import ContractDealPatch
    from app.application.ports.unit_of_work import UnitOfWork
    from app.domain.deal.entities import Deal
    from app.domain.user.value_objects import UserId


async def apply_deal_patch(
    uow: UnitOfWork, deal: Deal, patch: ContractDealPatch, *, actor_id: UserId, now: datetime
) -> None:
    current = deal.details
    vendor_id = current.vendor_id
    if patch.vendor_id is not None:
        vendor_id = await vendor_choice(uow, patch.vendor_id, check=True)
    product = current.product if patch.product is None else patch.product
    details = replace(current, vendor_id=vendor_id, product=product)
    if details == current:
        return
    before = deal.snapshot()
    deal.revise(details=details, sync=deal.sync, customer_id=deal.customer_id, bant=deal.bant)
    await record_deal_diff(
        uow, deal, before, actor_id=actor_id, now=now, catalog=await load_catalog(uow)
    )
