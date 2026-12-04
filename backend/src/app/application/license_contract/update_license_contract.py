from typing import TYPE_CHECKING

from app.application.license_contract.deal_patch import apply_deal_patch
from app.domain.license_contract.values import ContractStatus

if TYPE_CHECKING:
    from app.application.deal.inputs import Actor
    from app.application.license_contract.inputs import ContractDealPatch, ContractStatusChange
    from app.application.ports.clock import Clock
    from app.application.ports.license_contract_repository import LicenseContractRow
    from app.application.ports.unit_of_work import UnitOfWorkFactory
    from app.domain.license_contract.values import ContractFields, LicenseContractId


class UpdateLicenseContract:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock) -> None:
        self._uow_factory = uow_factory
        self._clock = clock

    async def execute(
        self,
        contract_id: LicenseContractId,
        fields: ContractFields,
        actor: Actor,
        *,
        deal_patch: ContractDealPatch | None = None,
        status: ContractStatusChange | None = None,
    ) -> LicenseContractRow:
        now = self._clock.now()
        async with self._uow_factory() as uow:
            deal = None
            if deal_patch is not None:
                found = await uow.license_contracts.get(contract_id)
                deal = await uow.deals.get(found.deal_code, for_update=True)
            contract = await uow.license_contracts.get(contract_id, for_update=True)
            if status is ContractStatus.RENEWAL_NEGOTIATING:
                contract.start_renewal_negotiation(by=actor.user_id, now=now)
            elif status is ContractStatus.ENDED:
                contract.end(by=actor.user_id, now=now)
            if deal is not None and deal_patch is not None:
                await apply_deal_patch(uow, deal, deal_patch, actor_id=actor.user_id, now=now)
            contract.revise(fields=fields, by=actor.user_id, now=now)
            await uow.license_contracts.update(contract)
            row = await uow.license_contracts.get_row(contract_id)
            await uow.commit()
        return row
