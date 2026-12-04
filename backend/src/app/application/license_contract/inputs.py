from dataclasses import dataclass
from typing import TYPE_CHECKING, Literal

from app.domain.license_contract.values import ContractStatus, resolve_license_end

if TYPE_CHECKING:
    from datetime import date

    from app.domain.license_contract.values import ContractFields, LicenseTerm
    from app.domain.vendor.values import VendorId


type ContractStatusChange = Literal[ContractStatus.RENEWAL_NEGOTIATING, ContractStatus.ENDED]


@dataclass(frozen=True, slots=True)
class ContractDealPatch:
    vendor_id: VendorId | None = None
    product: str | None = None


@dataclass(frozen=True, slots=True)
class LicenseIssueInput:
    fields: ContractFields
    start: date
    end: date | None = None
    term: LicenseTerm | None = None
    deal_patch: ContractDealPatch | None = None

    def __post_init__(self) -> None:
        resolve_license_end(self.start, self.end, self.term)
