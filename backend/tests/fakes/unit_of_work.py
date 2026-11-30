"""InMemory Unit of Work와 고정 시계.

FakeUnitOfWork는 실제 DB 트랜잭션처럼 동작한다: commit한 변경만 남고, commit 없이 블록을 벗어나거나
예외가 나면 블록 안의 변경이 사라진다(commit 이후의 변경도 사라진다).
"""

import copy
from datetime import datetime, timedelta
from typing import Any, Self

from tests.fakes.action_types import FakeActionTypeRepository
from tests.fakes.alert_settings_repository import FakeAlertSettingsRepository
from tests.fakes.attachments import FakeAttachmentRepository
from tests.fakes.auth_settings_repository import FakeAuthSettingsRepository
from tests.fakes.catalog import FakeBantLabelRepository, FakeCodeRepository
from tests.fakes.contacts import FakeContactRepository
from tests.fakes.dashboard import FakeDashboardTallyRepository
from tests.fakes.deal_comments import FakeDealCommentRepository
from tests.fakes.deal_history import FakeDealHistoryRepository
from tests.fakes.directory_settings_repository import FakeDirectorySettingsRepository
from tests.fakes.forecast import FakeForecastTallyRepository
from tests.fakes.forecast_snapshots import FakeForecastSnapshotRepository
from tests.fakes.id_allocator import FakeIdAllocator
from tests.fakes.license_contract_attachments import FakeLicenseContractAttachmentRepository
from tests.fakes.license_contracts import FakeLicenseContractRepository
from tests.fakes.meeting_comments import FakeMeetingCommentRepository
from tests.fakes.partner_meetings import FakePartnerMeetingRepository
from tests.fakes.report_repository import FakeReportRepository
from tests.fakes.report_runner import FakeReportQueryRunner
from tests.fakes.repositories import (
    FakeDealActionRepository,
    FakeDealRepository,
)
from tests.fakes.session_repository import FakeSessionRepository
from tests.fakes.storage_settings_repository import FakeStorageSettingsRepository
from tests.fakes.user_password_hashes import FakeUserPasswordHashRepository
from tests.fakes.user_repository import FakeLoginFailureRepository, FakeUserRepository
from tests.fakes.vendors import FakeVendorRepository


class FakeUnitOfWork:
    def __init__(self) -> None:  # noqa: PLR0915 - 저장소 Fake를 모두 조립한다
        # 시퀀스는 트랜잭션 밖에 있다: 롤백 스냅숏(_repositories)에 넣지 않는다
        self.ids = FakeIdAllocator()
        self.contacts = FakeContactRepository()
        self.deals = FakeDealRepository()
        self.deal_actions = FakeDealActionRepository()
        self.deal_history = FakeDealHistoryRepository()
        self.deal_comments = FakeDealCommentRepository()  # Deal·Action에 연결된 Comment
        self.sessions = FakeSessionRepository()
        self.users = FakeUserRepository()
        self.login_failures = FakeLoginFailureRepository()
        # 대체 로그인용 비밀번호 해시: users FK(없는 사용자는 UserNotFoundError)와
        # CASCADE 삭제를 모사
        self.password_hashes = FakeUserPasswordHashRepository(
            user_exists=lambda user_id: user_id in self.users._items
        )
        self.users.add_cascade(
            lambda user_id: self.password_hashes._items.pop(user_id, None) and None
        )
        self.directory_settings = FakeDirectorySettingsRepository()
        self.auth_settings = FakeAuthSettingsRepository()  # 인증 방식(ad|local) 단일 행
        self.storage_settings = FakeStorageSettingsRepository()
        self.alert_settings = FakeAlertSettingsRepository()
        self.attachments = FakeAttachmentRepository()
        self.codes = FakeCodeRepository()
        self.bant_labels = FakeBantLabelRepository()
        self.action_types = FakeActionTypeRepository()
        self.vendors = FakeVendorRepository()
        self.forecast = FakeForecastTallyRepository(self.deals)  # 읽기 전용 집계(Deal 저장소 위)
        self.forecast_snapshots = FakeForecastSnapshotRepository()  # 월말 스냅숏
        self.dashboard = FakeDashboardTallyRepository(self.deals)  # Dashboard 집계(읽기 전용)
        self.reports = FakeReportQueryRunner()  # Reports 조회(기록·고정 응답만 하는 Fake)
        self.saved_reports = FakeReportRepository()  # 저장 리포트
        self.meeting_comments = FakeMeetingCommentRepository()
        self.partner_meetings = FakePartnerMeetingRepository(self.meeting_comments)
        self.license_contracts = FakeLicenseContractRepository()  # 라이선스 계약(Deal 1:N)
        self.license_contract_attachments = FakeLicenseContractAttachmentRepository()
        self.deals.wire(
            license_contracts=self.license_contracts,
            contacts=self.contacts,
            codes=self.codes,
            labels=self.bant_labels,
            vendors=self.vendors,
            actions=self.deal_actions,
            history=self.deal_history,
            attachments=self.attachments,
            users=self.users,
            comments=self.deal_comments,
        )
        self.deal_comments.wire(deals=self.deals, actions=self.deal_actions, users=self.users)
        self.partner_meetings.wire(users=self.users)
        self.license_contracts.wire(
            deals=self.deals,
            contacts=self.contacts,
            vendors=self.vendors,
            users=self.users,
            attachments=self.license_contract_attachments,
        )
        self.license_contract_attachments.wire(contracts=self.license_contracts, users=self.users)
        self.attachments.wire(deals=self.deals)  # 소속 Deal이 없으면 DealNotFoundError
        # 소속 Deal이 없으면 DealNotFoundError, 스냅숏 코드가 없으면 InvalidReferenceError
        self.deal_actions.wire(
            deals=self.deals,
            codes=self.codes,
            action_types=self.action_types,
            users=self.users,
            comments=self.deal_comments,
        )
        # 쓰는 Action이 있는 유형 삭제는 ActionTypeInUseError, 생성자 행이 없으면 InvalidReference
        self.action_types.wire(actions=self.deal_actions, users=self.users)
        # 사용 중인 코드 삭제는 CodeInUseError (FK RESTRICT): Deal 사용이 먼저, Action 스냅숏이 다음
        self.codes.wire(deals=self.deals, actions=self.deal_actions)
        self.bant_labels.wire(deals=self.deals)  # 사용 중인 Label 삭제는 LabelInUseError
        self.vendors.wire(deals=self.deals)  # 사용 중인 Vendor 삭제는 InUseError
        self.contacts.restrict_delete_by(self.deals)  # FK RESTRICT (고객·파트너 링크 모두)
        self._wire_user_references()
        self.commits = 0
        self.open_units = (
            0  # 지금 열려 있는 `async with` 블록 수(오래 걸리는 계산 중 트랜잭션 확인용)
        )
        self._snapshot: tuple[Any, ...] | None = None

    def _wire_user_references(self) -> None:  # noqa: PLR0915 - 저장소마다 한 줄씩 연결한다
        """users를 FK로 참조하는 저장소를 연결한다(has_links·물리 삭제 RESTRICT)."""
        deals, actions, history = self.deals, self.deal_actions, self.deal_history
        settings = self.directory_settings
        self.users.add_referrer(
            lambda uid: any(d.details.owner_user_id == uid for d in deals._items.values())
        )
        self.users.add_referrer(
            lambda uid: any(a.actor_user_id == uid for a in actions._items.values())
        )
        self.users.add_referrer(
            lambda uid: any(e.changed_by == uid for e in history._items.values())
        )
        self.users.add_referrer(
            lambda uid: any(s.updated_by == uid for s in settings._items.values())
        )
        storage = self.storage_settings
        self.users.add_referrer(  # storage_settings.updated_by_user_id (저장한 admin)
            lambda uid: any(s.updated_by == uid for s in storage._items.values())
        )
        alerts = self.alert_settings
        self.users.add_referrer(  # alert_settings.updated_by_user_id
            lambda uid: any(s.updated_by == uid for s in alerts._items.values())
        )
        attachments = self.attachments
        self.users.add_referrer(  # deal_attachments.uploaded_by_user_id (첨부를 올린 사용자)
            lambda uid: any(a.uploaded_by == uid for a in attachments._items.values())
        )
        labels = self.bant_labels
        self.users.add_referrer(  # bant_labels.created_by_user_id (만든 사람은 연결 있음)
            lambda uid: any(label.created_by_user_id == uid for label in labels._items.values())
        )
        snapshots = self.forecast_snapshots
        self.users.add_referrer(  # forecast_snapshot_cells.owner_user_id
            lambda uid: any(
                cell.owner_id == uid for s in snapshots._items.values() for cell in s.cells
            )
        )
        saved = self.saved_reports
        self.users.add_referrer(  # reports.owner_user_id (만든 사람)
            lambda uid: any(r.owner_user_id == uid for r in saved._items.values())
        )
        self.users.add_referrer(  # reports.updated_by_user_id (최종 수정자도 연결 있음)
            lambda uid: any(r.updated_by_user_id == uid for r in saved._items.values())
        )
        meetings = self.partner_meetings
        self.users.add_referrer(  # partner_meetings.created_by_user_id (파트너 Activity 작성자)
            lambda uid: any(m.author_user_id == uid for m in meetings._items.values())
        )
        contracts = self.license_contracts
        self.users.add_referrer(  # license_contracts.created_by_user_id (계약 등록자)
            lambda uid: any(c.created_by == uid for c in contracts._items.values())
        )
        self.users.add_referrer(  # license_contracts.updated_by_user_id (계약 수정자)
            lambda uid: any(c.updated_by == uid for c in contracts._items.values())
        )
        contract_files = self.license_contract_attachments
        self.users.add_referrer(  # license_contract_attachments.uploaded_by_user_id
            lambda uid: any(a.uploaded_by == uid for a in contract_files._items.values())
        )
        comments = self.deal_comments
        self.users.add_referrer(  # deal_comments.author_user_id (Comment 작성자)
            lambda uid: any(c.author_user_id == uid for c in comments._items.values())
        )
        types = self.action_types
        self.users.add_referrer(  # action_types.created_by_user_id (만든 사람은 연결 있음)
            lambda uid: any(t.created_by_user_id == uid for t in types._items.values())
        )

    def _repositories(self) -> tuple[Any, ...]:
        return (
            self.contacts,
            self.deals,
            self.deal_actions,
            self.deal_history,
            self.deal_comments,
            self.sessions,
            self.users,
            self.login_failures,
            self.password_hashes,
            self.directory_settings,
            self.auth_settings,
            self.storage_settings,
            self.alert_settings,
            self.attachments,
            self.codes,
            self.bant_labels,
            self.action_types,
            self.vendors,
            self.forecast_snapshots,
            self.saved_reports,
            self.partner_meetings,
            self.meeting_comments,
            self.license_contracts,
            self.license_contract_attachments,
        )

    def _take(self) -> tuple[Any, ...]:
        return tuple(copy.deepcopy(repo._items) for repo in self._repositories())

    async def __aenter__(self) -> Self:
        self.open_units += 1
        self._snapshot = self._take()
        return self

    async def __aexit__(self, *exc: object) -> None:
        self.open_units -= 1
        await self.rollback()

    async def commit(self) -> None:
        self.commits += 1
        self._snapshot = self._take()

    async def rollback(self) -> None:
        if self._snapshot is not None:
            for repo, items in zip(
                self._repositories(), copy.deepcopy(self._snapshot), strict=True
            ):
                repo._items = items


class FixedClock:
    """테스트용 시계. 시간이 자동으로 흐르지 않고 advance로만 움직인다."""

    def __init__(self, now: datetime) -> None:
        self._now = now

    def now(self) -> datetime:
        return self._now

    def advance(self, seconds: float = 60) -> None:
        self._now += timedelta(seconds=seconds)


class SteppingClock(FixedClock):
    """now()를 부를 때마다 1초씩 흐르는 시계(생성 순서 정렬 확인용)."""

    def now(self) -> datetime:
        current = self._now
        self._now += timedelta(seconds=1)
        return current
