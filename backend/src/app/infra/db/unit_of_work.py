"""UnitOfWork Port의 SQLAlchemy 구현. 블록을 열 때마다 새 세션(트랜잭션)을 만든다."""

from typing import TYPE_CHECKING, Self

from app.infra.db.action_type_repository import SqlActionTypeRepository
from app.infra.db.alert_settings_repository import SqlAlertSettingsRepository
from app.infra.db.attachment_repository import SqlAttachmentRepository
from app.infra.db.auth_settings_repository import SqlAuthSettingsRepository
from app.infra.db.bant_label_repository import SqlBantLabelRepository
from app.infra.db.code_repository import SqlCodeRepository
from app.infra.db.contact_repository import SqlContactRepository
from app.infra.db.dashboard_tally import SqlDashboardTallyRepository
from app.infra.db.deal_action_repository import SqlDealActionRepository
from app.infra.db.deal_comment_repository import SqlDealCommentRepository
from app.infra.db.deal_history_repository import SqlDealHistoryRepository
from app.infra.db.deal_repository import SqlDealRepository
from app.infra.db.directory_settings_repository import SqlDirectorySettingsRepository
from app.infra.db.forecast_repository import (
    SqlForecastSnapshotRepository,
    SqlForecastTallyRepository,
)
from app.infra.db.id_allocator import SqlIdAllocator
from app.infra.db.license_contract_attachment_repository import (
    SqlLicenseContractAttachmentRepository,
)
from app.infra.db.license_contract_repository import SqlLicenseContractRepository
from app.infra.db.login_failure_repository import SqlLoginFailureRepository
from app.infra.db.meeting_comment_repository import SqlMeetingCommentRepository
from app.infra.db.partner_meeting_repository import SqlPartnerMeetingRepository
from app.infra.db.report_repository import SqlReportRepository
from app.infra.db.report_runner import SqlReportQueryRunner
from app.infra.db.session_repository import SqlSessionRepository
from app.infra.db.storage_settings_repository import SqlStorageSettingsRepository
from app.infra.db.user_password_hash_repository import SqlUserPasswordHashRepository
from app.infra.db.user_repository import SqlUserRepository
from app.infra.db.vendor_repository import SqlVendorRepository

if TYPE_CHECKING:
    from collections.abc import Callable

    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


class SqlUnitOfWork:
    contacts: SqlContactRepository
    deals: SqlDealRepository
    deal_actions: SqlDealActionRepository
    deal_comments: SqlDealCommentRepository
    deal_history: SqlDealHistoryRepository
    sessions: SqlSessionRepository
    users: SqlUserRepository
    login_failures: SqlLoginFailureRepository
    password_hashes: SqlUserPasswordHashRepository
    directory_settings: SqlDirectorySettingsRepository
    auth_settings: SqlAuthSettingsRepository
    storage_settings: SqlStorageSettingsRepository
    codes: SqlCodeRepository
    bant_labels: SqlBantLabelRepository
    attachments: SqlAttachmentRepository
    alert_settings: SqlAlertSettingsRepository
    vendors: SqlVendorRepository
    action_types: SqlActionTypeRepository
    forecast: SqlForecastTallyRepository
    forecast_snapshots: SqlForecastSnapshotRepository
    dashboard: SqlDashboardTallyRepository
    reports: SqlReportQueryRunner
    saved_reports: SqlReportRepository
    partner_meetings: SqlPartnerMeetingRepository
    meeting_comments: SqlMeetingCommentRepository
    license_contracts: SqlLicenseContractRepository
    license_contract_attachments: SqlLicenseContractAttachmentRepository
    ids: SqlIdAllocator

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def __aenter__(self) -> Self:
        self._session = self._session_factory()
        self.contacts = SqlContactRepository(self._session)
        self.deals = SqlDealRepository(self._session)
        self.deal_actions = SqlDealActionRepository(self._session)
        self.deal_comments = SqlDealCommentRepository(self._session)
        self.deal_history = SqlDealHistoryRepository(self._session)
        self.sessions = SqlSessionRepository(self._session)
        self.users = SqlUserRepository(self._session)
        self.login_failures = SqlLoginFailureRepository(self._session)
        self.password_hashes = SqlUserPasswordHashRepository(self._session)
        self.directory_settings = SqlDirectorySettingsRepository(self._session)
        self.auth_settings = SqlAuthSettingsRepository(self._session)
        self.storage_settings = SqlStorageSettingsRepository(self._session)
        self.codes = SqlCodeRepository(self._session)
        self.bant_labels = SqlBantLabelRepository(self._session)
        self.attachments = SqlAttachmentRepository(self._session)
        self.alert_settings = SqlAlertSettingsRepository(self._session)
        self.vendors = SqlVendorRepository(self._session)
        self.action_types = SqlActionTypeRepository(self._session)
        self.forecast = SqlForecastTallyRepository(self._session)
        self.forecast_snapshots = SqlForecastSnapshotRepository(self._session)
        self.dashboard = SqlDashboardTallyRepository(self._session)
        self.reports = SqlReportQueryRunner(self._session)
        self.saved_reports = SqlReportRepository(self._session)
        self.partner_meetings = SqlPartnerMeetingRepository(self._session)
        self.meeting_comments = SqlMeetingCommentRepository(self._session)
        self.license_contracts = SqlLicenseContractRepository(self._session)
        self.license_contract_attachments = SqlLicenseContractAttachmentRepository(self._session)
        self.ids = SqlIdAllocator(self._session)
        return self

    async def __aexit__(self, *exc: object) -> None:
        try:
            await self._session.rollback()  # commit하지 않은 변경은 버린다(commit 뒤에는 변경 없음)
        finally:
            await self._session.close()

    async def commit(self) -> None:
        await self._session.commit()

    async def rollback(self) -> None:
        await self._session.rollback()


def sql_unit_of_work_factory(
    session_factory: async_sessionmaker[AsyncSession],
) -> Callable[[], SqlUnitOfWork]:
    """호출할 때마다 새 UoW를 만드는 팩토리. UoW는 세션을 들고 있어 요청 간에 공유하지 않는다."""
    return lambda: SqlUnitOfWork(session_factory)
