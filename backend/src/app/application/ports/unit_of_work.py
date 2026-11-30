from collections.abc import Callable
from typing import TYPE_CHECKING, Protocol, Self

if TYPE_CHECKING:
    from app.application.ports.action_type_repository import ActionTypeRepository
    from app.application.ports.alert_settings_repository import AlertSettingsRepository
    from app.application.ports.attachment_repository import AttachmentRepository
    from app.application.ports.auth_settings_repository import AuthSettingsRepository
    from app.application.ports.bant_label_repository import BantLabelRepository
    from app.application.ports.code_repository import CodeRepository
    from app.application.ports.contact_repository import ContactRepository
    from app.application.ports.dashboard_repository import DashboardTallyRepository
    from app.application.ports.deal_action_repository import DealActionRepository
    from app.application.ports.deal_comment_repository import DealCommentRepository
    from app.application.ports.deal_history_repository import DealHistoryRepository
    from app.application.ports.deal_repository import DealRepository
    from app.application.ports.directory_settings_repository import DirectorySettingsRepository
    from app.application.ports.forecast_repository import (
        ForecastSnapshotRepository,
        ForecastTallyRepository,
    )
    from app.application.ports.id_allocator import IdAllocator
    from app.application.ports.license_contract_attachment_repository import (
        LicenseContractAttachmentRepository,
    )
    from app.application.ports.license_contract_repository import LicenseContractRepository
    from app.application.ports.login_failure_repository import LoginFailureRepository
    from app.application.ports.meeting_comment_repository import MeetingCommentRepository
    from app.application.ports.partner_meeting_repository import PartnerMeetingRepository
    from app.application.ports.report_query_runner import ReportQueryRunner
    from app.application.ports.report_repository import ReportRepository
    from app.application.ports.session_repository import SessionRepository
    from app.application.ports.storage_settings_repository import StorageSettingsRepository
    from app.application.ports.user_password_hash_repository import UserPasswordHashRepository
    from app.application.ports.user_repository import UserRepository
    from app.application.ports.vendor_repository import VendorRepository


class UnitOfWork(Protocol):
    """하나의 트랜잭션 경계. `async with`로 열고, commit한 변경만 남는다.

    - 블록 안에서는 repository를 통해 변경 사항을 볼 수 있다.
    - commit 없이 블록을 벗어나거나 예외가 나면 변경은 폐기된다(commit 이후의 변경도 폐기).
    """

    @property
    def ids(self) -> IdAllocator: ...

    @property
    def contacts(self) -> ContactRepository: ...

    @property
    def deals(self) -> DealRepository: ...

    @property
    def deal_actions(self) -> DealActionRepository: ...

    @property
    def deal_comments(self) -> DealCommentRepository: ...

    @property
    def deal_history(self) -> DealHistoryRepository: ...

    @property
    def attachments(self) -> AttachmentRepository: ...

    @property
    def sessions(self) -> SessionRepository: ...

    @property
    def users(self) -> UserRepository: ...

    @property
    def password_hashes(self) -> UserPasswordHashRepository: ...

    @property
    def auth_settings(self) -> AuthSettingsRepository: ...

    @property
    def login_failures(self) -> LoginFailureRepository: ...

    @property
    def directory_settings(self) -> DirectorySettingsRepository: ...

    @property
    def storage_settings(self) -> StorageSettingsRepository: ...

    @property
    def codes(self) -> CodeRepository: ...

    @property
    def bant_labels(self) -> BantLabelRepository: ...

    @property
    def alert_settings(self) -> AlertSettingsRepository: ...

    @property
    def vendors(self) -> VendorRepository: ...

    @property
    def action_types(self) -> ActionTypeRepository: ...

    @property
    def forecast(self) -> ForecastTallyRepository: ...

    @property
    def dashboard(self) -> DashboardTallyRepository: ...

    @property
    def forecast_snapshots(self) -> ForecastSnapshotRepository: ...

    @property
    def reports(self) -> ReportQueryRunner: ...

    @property
    def saved_reports(self) -> ReportRepository: ...

    @property
    def partner_meetings(self) -> PartnerMeetingRepository: ...

    @property
    def meeting_comments(self) -> MeetingCommentRepository: ...

    @property
    def license_contracts(self) -> LicenseContractRepository: ...

    @property
    def license_contract_attachments(self) -> LicenseContractAttachmentRepository: ...

    async def __aenter__(self) -> Self: ...

    async def __aexit__(self, *exc: object) -> None: ...

    async def commit(self) -> None: ...

    async def rollback(self) -> None: ...


# 유스케이스는 요청마다 새 UoW(새 세션)를 쓰도록 UoW 자체가 아니라 팩토리를 주입받는다.
type UnitOfWorkFactory = Callable[[], UnitOfWork]
