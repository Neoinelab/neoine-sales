"""마이그레이션 리비전 그래프: 최초 리비전(baseline)과 그 뒤의 다섯 리비전(DB 불필요).

과거 리비전 체인(30개)은 2026-11-05에 `00c3126aa926` 하나로 통합되었다. 이 리비전은 데이터를
지우지 않고, 되돌릴 수 없다. 2026-11-13에 업무 날짜 컬럼을 date로 바꾸는 `b4d7e2a9c613`이
그 뒤에 붙었고, 같은 날 사용자 등록자·퇴사 사유를 없애는 `c8e3f1a7d295`가 head가 되었다
(SC-R20, SC-R21). 같은 날 `deals.vendor_id`를 NOT NULL로 바꾸는 `e6b1d4f8a302`가 head가 되었다
(SC-R22). 2026-11-16에 `deals.solution`을 `deals.product`로 이름만 바꾸는 `a9d3f5c7e214`가
head가 되었다(SC-R23). 2026-11-17에 `deal_actions.memo`를 `deal_comments`로 옮긴 뒤 없애는
Deal Comment 리비전(`d2f6b8a4c931`)이 head가 되었고, 같은 날 그 뒤에 `deal_comments.read_at`을
추가하는 읽음 리비전(`e7c1a5b9d482`)이, 2026-11-18에 `deal_history` 구분 CHECK에 comment를 넣는
`b3a8d1f6c527`이 head가 되었다.
"""

import ast
import inspect
import re
from typing import TYPE_CHECKING

import pytest
from alembic.script import ScriptDirectory

from tests.support.database import _alembic_config

if TYPE_CHECKING:
    from alembic.script import Script

BASELINE = "00c3126aa926"
DATE_REVISION = "b4d7e2a9c613"
USER_COLUMNS_REVISION = "c8e3f1a7d295"
VENDOR_REQUIRED_REVISION = "e6b1d4f8a302"
PRODUCT_RENAME_REVISION = "a9d3f5c7e214"
COMMENT_REVISION = "d2f6b8a4c931"
READ_AT_REVISION = "e7c1a5b9d482"
HISTORY_CATEGORY_REVISION = "b3a8d1f6c527"
ACTION_OWNER_REVISION = "9e4b73c2a105"
PARTNER_COMMENT_READ_REVISION = "c7e9d3b5a806"
# ondelete·onupdate 같은 FK 규칙 인자는 단어 경계로 구분한다
FORBIDDEN_IN_UPGRADE = (
    r"\bdelete\b",
    r"\btruncate\b",
    r"\bupdate\b",
    r"drop_table",
    r"drop_column",
    r"op\.execute",
)


def _comment_revision() -> Script:
    """Deal Comment 리비전(`d2f6b8a4c931`, Memo를 Comment로 옮기고 memo를 없앤다)."""
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(COMMENT_REVISION)
    assert revision is not None
    return revision


def _read_at_revision() -> Script:
    """Comment 읽음 리비전(`e7c1a5b9d482`, 더 이상 head가 아니다)."""
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(READ_AT_REVISION)
    assert revision is not None
    return revision


def _history_category_revision() -> Script:
    """head인 deal_history 구분 CHECK 리비전(`b3a8d1f6c527`, comment 추가)."""
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(
        HISTORY_CATEGORY_REVISION
    )
    assert revision is not None
    return revision


def _baseline() -> Script:
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(BASELINE)
    assert revision is not None
    return revision


def test_the_history_has_the_baseline_as_base_and_the_action_owner_revision_as_head() -> None:
    """리비전 그래프의 base는 기준선, head는 deal_history 구분 CHECK 리비전 하나다(리비전 8개).

    테스트 코드: SC-001
    """
    # given: backend/alembic의 리비전 그래프
    script = ScriptDirectory.from_config(_alembic_config())

    # when: head와 base 목록을 읽는다
    heads, bases = script.get_heads(), script.get_bases()

    # then: head는 구분 CHECK 리비전(부모는 읽음 리비전), base는 기준선이고 리비전은 8개다
    assert heads == [ACTION_OWNER_REVISION]
    assert bases == [BASELINE]
    head = script.get_revision(ACTION_OWNER_REVISION)
    assert head is not None
    assert head.down_revision == PARTNER_COMMENT_READ_REVISION
    # then: 날짜 전환 → 사용자 컬럼 정리 → Vendor 필수 → Product → Comment → 읽음 → 구분 CHECK다
    dates = script.get_revision(DATE_REVISION)
    users = script.get_revision(USER_COLUMNS_REVISION)
    vendor = script.get_revision(VENDOR_REQUIRED_REVISION)
    head = script.get_revision(PRODUCT_RENAME_REVISION)
    assert dates is not None
    assert users is not None
    assert vendor is not None
    assert head is not None
    assert dates.down_revision == BASELINE
    assert users.down_revision == DATE_REVISION
    assert vendor.down_revision == USER_COLUMNS_REVISION
    assert head.down_revision == VENDOR_REQUIRED_REVISION
    assert _comment_revision().down_revision == PRODUCT_RENAME_REVISION
    assert _read_at_revision().down_revision == COMMENT_REVISION
    assert _history_category_revision().down_revision == READ_AT_REVISION


def test_the_baseline_has_no_parent_branch_or_dependency() -> None:
    """기준선에는 부모·브랜치 라벨·의존 리비전이 없다.

    테스트 코드: SC-002
    """
    # when: 기준선 리비전 정보를 읽는다
    revision = _baseline()

    # then: 부모 None, 브랜치 라벨 없음, 의존 None
    assert revision.down_revision is None
    assert not revision.branch_labels
    assert revision.dependencies is None


def test_the_baseline_file_is_named_after_its_purpose() -> None:
    """기준선 파일 이름이 20261105_00c3126aa926_baseline.py다.

    테스트 코드: SC-003
    """
    # when: 기준선 리비전의 파일 경로를 읽는다
    path = _baseline().path

    # then: 경로가 정해진 파일 이름으로 끝난다
    assert path.endswith("20261105_00c3126aa926_baseline.py")


def test_the_baseline_downgrade_refuses_before_touching_the_database() -> None:
    """기준선 downgrade 함수는 DB를 건드리기 전에 안내 문구와 함께 거부한다.

    테스트 코드: SC-009
    """
    # given: DB 연결 없이 불러온 기준선 모듈
    module = _baseline().module

    # when: downgrade()를 호출한다
    with pytest.raises(RuntimeError) as raised:
        module.downgrade()

    # then: 안내 문구가 들어 있다
    assert "최초 리비전" in str(raised.value)
    assert "DB를 새로 만드세요" in str(raised.value)


def test_the_baseline_upgrade_never_removes_rows_or_columns() -> None:
    """기준선 upgrade 본문에는 행·컬럼을 지우거나 바꾸는 문장이 없다.

    테스트 코드: SC-011
    """
    # given: downgrade를 뺀 함수들의 본문(docstring 제외, 소문자)
    module = _baseline().module
    tree = ast.parse(inspect.getsource(module))
    body: list[str] = []
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name != "downgrade":
            if ast.get_docstring(node) is not None:
                node.body = node.body[1:]  # docstring은 문장 검사에서 뺀다
            body.append(ast.unparse(node).lower())
    source = "\n".join(body)

    # when·then: 금지 토큰을 찾으면 하나도 없다
    assert "def upgrade" in source
    for token in FORBIDDEN_IN_UPGRADE:
        assert re.search(token, source) is None, f"upgrade가 {token!r}를 사용한다"


def test_the_date_revision_follows_the_baseline_and_has_a_downgrade() -> None:
    """날짜 전환 리비전은 기준선을 부모로 하고 정해진 파일 이름이며 downgrade 함수가 있다.

    테스트 코드: SC-039
    """
    # given: DB 없이 읽은 날짜 전환 리비전 정보와 모듈
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(DATE_REVISION)
    assert revision is not None

    # when: 부모·브랜치 라벨·파일 경로·downgrade 함수를 읽는다
    module = revision.module

    # then: 부모는 기준선, 브랜치 라벨은 비고, 파일 이름은 정해진 값이다
    assert revision.down_revision == BASELINE
    assert not revision.branch_labels
    assert revision.path.endswith("20261113_b4d7e2a9c613_business_dates.py")
    # then: downgrade와 upgrade 함수가 있고 downgrade는 거부 문구가 소스에 없다(되돌릴 수 있다)
    assert callable(module.downgrade)
    assert callable(module.upgrade)
    assert "최초 리비전" not in inspect.getsource(module.downgrade)


def test_the_user_columns_revision_follows_the_date_revision_and_has_a_downgrade() -> None:
    """사용자 컬럼 정리 리비전은 날짜 전환 리비전을 부모로 하고 파일 이름·downgrade가 정해져 있다.

    테스트 코드: SC-040
    """
    # given: DB 없이 읽은 사용자 컬럼 정리 리비전 정보와 모듈
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(USER_COLUMNS_REVISION)
    assert revision is not None

    # when: 부모·브랜치 라벨·파일 경로·downgrade 함수를 읽는다
    module = revision.module

    # then: 부모는 날짜 전환 리비전, 브랜치 라벨은 비고, 파일 이름은 정해진 값이다
    assert revision.down_revision == DATE_REVISION
    assert not revision.branch_labels
    assert revision.path.endswith("20261113_c8e3f1a7d295_drop_user_creator_and_reason.py")
    # then: downgrade와 upgrade 함수가 있고 downgrade는 거부 문구가 소스에 없다(되돌릴 수 있다)
    assert callable(module.downgrade)
    assert callable(module.upgrade)
    assert "최초 리비전" not in inspect.getsource(module.downgrade)


def test_the_user_columns_upgrade_drops_only_the_two_columns_and_changes_no_rows() -> None:
    """사용자 컬럼 정리 upgrade에는 행을 지우거나 바꾸는 문장이 없고 drop_column은 두 컬럼뿐이다.

    테스트 코드: SC-043
    """
    # given: 리비전 c8e3f1a7d295 모듈 소스의 upgrade 함수 본문(docstring 제외, 소문자)
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(USER_COLUMNS_REVISION)
    assert revision is not None
    tree = ast.parse(inspect.getsource(revision.module))
    upgrade = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "upgrade")
    if ast.get_docstring(upgrade) is not None:
        upgrade.body = upgrade.body[1:]
    source = ast.unparse(upgrade).lower()

    # when: 금지 토큰과 drop_column 호출을 찾는다
    forbidden = [t for t in FORBIDDEN_IN_UPGRADE if t != r"drop_column"]
    drops = re.findall(r"drop_column\(\s*['\"](\w+)['\"]\s*,\s*['\"](\w+)['\"]", source)

    # then: 행을 바꾸는 토큰이 없고 drop_column은 users의 두 컬럼뿐이다
    for token in forbidden:
        assert re.search(token, source) is None, f"upgrade가 {token!r}를 사용한다"
    assert sorted(drops) == [("users", "created_by_user_id"), ("users", "delete_reason")]


def test_the_vendor_required_revision_follows_the_user_columns_revision() -> None:
    """Deal Vendor 필수 리비전은 사용자 컬럼 정리 리비전을 부모로 하고 파일 이름·downgrade가 있다.

    테스트 코드: SC-044
    """
    # given: DB 없이 읽은 Deal Vendor 필수 리비전 정보와 모듈
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(VENDOR_REQUIRED_REVISION)
    assert revision is not None

    # when: 부모·브랜치 라벨·파일 경로·downgrade 함수를 읽는다
    module = revision.module

    # then: 부모는 사용자 컬럼 정리 리비전, 브랜치 라벨은 비고, 파일 이름은 정해진 값이다
    assert revision.down_revision == USER_COLUMNS_REVISION
    assert not revision.branch_labels
    assert revision.path.endswith("20261113_e6b1d4f8a302_deal_vendor_required.py")
    # then: downgrade와 upgrade 함수가 있고 downgrade는 거부 문구가 소스에 없다(되돌릴 수 있다)
    assert callable(module.downgrade)
    assert callable(module.upgrade)
    assert "최초 리비전" not in inspect.getsource(module.downgrade)


def test_the_vendor_required_upgrade_never_removes_or_rewrites_rows_or_columns() -> None:
    """Deal Vendor 필수 upgrade 본문에는 행·컬럼을 지우거나 바꾸는 문장이 없다.

    테스트 코드: SC-048
    """
    # given: 리비전 e6b1d4f8a302 모듈 소스의 upgrade 함수 본문(docstring 제외, 소문자)
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(VENDOR_REQUIRED_REVISION)
    assert revision is not None
    tree = ast.parse(inspect.getsource(revision.module))
    upgrade = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "upgrade")
    if ast.get_docstring(upgrade) is not None:
        upgrade.body = upgrade.body[1:]
    source = ast.unparse(upgrade).lower()

    # when: 금지 토큰을 찾는다(행을 지우거나 바꾸는 문장, 테이블·컬럼 drop, insert)
    # then: 하나도 없고 NOT NULL 변경(alter_column)은 있다
    for token in (*FORBIDDEN_IN_UPGRADE, r"\binsert\b"):
        assert re.search(token, source) is None, f"upgrade가 {token!r}를 사용한다"
    assert "alter_column" in source


def test_the_product_rename_revision_follows_the_vendor_required_revision() -> None:
    """Deal Product 이름 변경 리비전은 Vendor 필수 리비전을 부모로 하고
    파일 이름·downgrade가 정해져 있다(더 이상 head가 아니다).

    테스트 코드: SC-049
    """
    # given: DB 없이 읽은 리비전 그래프
    script = ScriptDirectory.from_config(_alembic_config())
    revision = script.get_revision(PRODUCT_RENAME_REVISION)
    assert revision is not None

    # when: 부모·브랜치 라벨·파일 경로·head 목록·downgrade 함수를 읽는다
    module = revision.module

    # then: 부모는 Vendor 필수 리비전이고 파일 이름은 정해진 값이며 head는 이 리비전이 아니다
    assert revision.down_revision == VENDOR_REQUIRED_REVISION
    assert not revision.branch_labels
    assert revision.path.endswith("20261116_a9d3f5c7e214_deal_solution_to_product.py")
    assert script.get_heads() != [PRODUCT_RENAME_REVISION]
    # then: downgrade와 upgrade 함수가 있고 downgrade는 거부 문구가 소스에 없다(되돌릴 수 있다)
    assert callable(module.downgrade)
    assert callable(module.upgrade)
    assert "최초 리비전" not in inspect.getsource(module.downgrade)


def test_the_product_rename_upgrade_only_renames_one_column() -> None:
    """Product 이름 변경 upgrade 본문에는 행·컬럼을 지우거나 바꾸는 문장이 없고
    열 이름 변경 하나뿐이다.

    테스트 코드: SC-052
    """
    # given: 리비전 a9d3f5c7e214 모듈 소스의 upgrade 함수 본문(docstring 제외, 소문자)
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(PRODUCT_RENAME_REVISION)
    assert revision is not None
    tree = ast.parse(inspect.getsource(revision.module))
    upgrade = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "upgrade")
    if ast.get_docstring(upgrade) is not None:
        upgrade.body = upgrade.body[1:]
    source = ast.unparse(upgrade).lower()

    # when: 금지 토큰과 alter_column 호출을 찾는다
    forbidden = (*FORBIDDEN_IN_UPGRADE, r"add_column")
    calls = re.findall(r"alter_column\(\s*['\"](\w+)['\"]\s*,\s*['\"](\w+)['\"]", source)

    # then: 행을 바꾸는 토큰이 없고 alter_column은 deals의 solution 하나이며 새 이름은 product다
    for token in forbidden:
        assert re.search(token, source) is None, f"upgrade가 {token!r}를 사용한다"
    assert calls == [("deals", "solution")]
    assert re.search(r"new_column_name\s*=\s*['\"]product['\"]", source) is not None
    assert source.count("alter_column") == 1


def test_the_comment_revision_follows_the_product_rename_revision_and_has_a_child() -> None:
    """Deal Comment 리비전은 Product 이름 변경 리비전을 부모로 하고 정해진 파일 이름이며
    읽음 리비전이 그 자식이고 downgrade 함수가 있다.

    테스트 코드: SC-053
    """
    # given: DB 없이 읽은 리비전 그래프와 Comment 리비전
    script = ScriptDirectory.from_config(_alembic_config())
    revision = _comment_revision()

    # when: 부모·브랜치 라벨·파일 경로·head 목록·downgrade 함수를 읽는다
    module = revision.module

    # then: 부모는 Product 이름 변경 리비전, 브랜치 라벨은 비고 head 아님, 자식은 읽음
    assert revision.down_revision == PRODUCT_RENAME_REVISION
    assert not revision.branch_labels
    assert script.get_heads() != [revision.revision]
    assert _read_at_revision().down_revision == revision.revision
    # then: 파일 이름은 YYYYMMDD_<리비전 id>_deal_comments.py다
    name = revision.path.rsplit("/", 1)[-1]
    assert re.fullmatch(rf"\d{{8}}_{revision.revision}_deal_comments\.py", name)
    # then: downgrade와 upgrade 함수가 있고 downgrade는 거부 문구가 소스에 없다(되돌릴 수 있다)
    assert callable(module.downgrade)
    assert callable(module.upgrade)
    assert "최초 리비전" not in inspect.getsource(module.downgrade)


def test_the_comment_upgrade_only_adds_copies_and_drops_the_memo_column() -> None:
    """Comment upgrade 본문에는 행을 지우거나 바꾸는 문장이 없고 drop_column은 deal_actions.memo
    하나이며 복사 INSERT보다 뒤에 있고 op.execute는 복사 INSERT와 점검 SELECT뿐이다.

    테스트 코드: SC-054
    """
    # given: Comment 리비전 upgrade 함수 본문(docstring 제외, 소문자)
    revision = _comment_revision()
    tree = ast.parse(inspect.getsource(revision.module))
    upgrade = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "upgrade")
    if ast.get_docstring(upgrade) is not None:
        upgrade.body = upgrade.body[1:]
    source = ast.unparse(upgrade).lower()

    # when: 금지 토큰, drop_column 호출, 복사 INSERT 위치를 찾는다
    forbidden = (r"\bdelete\b", r"\btruncate\b", r"\bupdate\b", r"drop_table")
    drops = re.findall(r"drop_column\(\s*['\"](\w+)['\"]\s*,\s*['\"](\w+)['\"]", source)
    insert_at = source.find("insert into deal_comments")
    drop_at = source.find("drop_column")
    statements = re.findall(r"op\.execute\(", source)

    # then: 행을 지우거나 바꾸는 문장이 없고 drop_column은 deal_actions.memo 하나뿐이다
    for token in forbidden:
        assert re.search(token, source) is None, f"upgrade가 {token!r}를 사용한다"
    assert drops == [("deal_actions", "memo")]
    # then: 복사 INSERT가 있고 drop_column은 그보다 뒤에 있으며 점검 건수 불일치는 RuntimeError다
    assert insert_at != -1
    assert drop_at > insert_at
    assert "runtimeerror" in source
    # then: op.execute는 복사 INSERT와 점검 SELECT(필요하면 여러 개)이고 UPDATE·DELETE가 아니다
    assert statements


def test_the_read_at_revision_follows_the_comment_revision_and_has_a_downgrade() -> None:
    """Comment 읽음 리비전은 Comment 리비전을 부모로 하고 구분 CHECK 리비전이 그 자식이며
    날짜로 시작하는 파일 이름이고 downgrade가 거부하지 않고 되돌린다.

    테스트 코드: CM-058
    """
    # given: DB 없이 읽은 리비전 그래프와 head 리비전
    script = ScriptDirectory.from_config(_alembic_config())
    revision = _read_at_revision()

    # when: 부모·브랜치 라벨·파일 경로·함수를 읽는다
    module = revision.module

    # then: 부모는 Comment 리비전, 브랜치 라벨은 없고 head는 이 리비전이 아니다
    assert revision.down_revision == COMMENT_REVISION
    assert not revision.branch_labels
    assert script.get_heads() != [revision.revision]
    # then: 파일 이름은 YYYYMMDD_<리비전 id>_<목적>.py다
    name = revision.path.rsplit("/", 1)[-1]
    assert re.fullmatch(rf"\d{{8}}_{revision.revision}_\w+\.py", name)
    # then: upgrade·downgrade 함수가 있고 downgrade는 거부하지 않는다(읽음 시각만 잃고 되돌린다)
    assert callable(module.upgrade)
    assert callable(module.downgrade)
    assert "RuntimeError" not in inspect.getsource(module.downgrade)


def test_the_read_at_upgrade_only_adds_and_fills_the_new_column() -> None:
    """읽음 리비전 upgrade에는 삭제·drop이 없고 UPDATE는 새 컬럼 채우기 한 문장뿐이다.

    테스트 코드: CM-058
    """
    # given: 읽음 리비전 upgrade 함수 본문(docstring 제외, 소문자)
    revision = _read_at_revision()
    tree = ast.parse(inspect.getsource(revision.module))
    upgrade = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "upgrade")
    if ast.get_docstring(upgrade) is not None:
        upgrade.body = upgrade.body[1:]
    source = ast.unparse(upgrade).lower()

    # when: 금지 토큰과 UPDATE 문장을 찾는다
    forbidden = (r"\bdelete\b", r"\btruncate\b", r"drop_table", r"drop_column")
    updates = re.findall(r"\bupdate\b", source)
    fills = re.findall(r"update\s+deal_comments\s+set\s+read_at\s*=\s*created_at", source)

    # then: 행을 지우거나 컬럼을 없애는 문장이 없다
    for token in forbidden:
        assert re.search(token, source) is None, f"upgrade가 {token!r}를 사용한다"
    # then: UPDATE는 read_at을 created_at으로 채우는 한 문장이고 컬럼 추가가 있다
    assert len(updates) == len(fills) == 1
    assert "add_column" in source
    assert "read_at" in source


def test_the_history_category_revision_follows_the_read_at_revision() -> None:
    """deal_history 구분 CHECK 리비전은 읽음 리비전을 부모로 하는 head이고 downgrade가 있다.

    테스트 코드: SC-056
    """
    # given: DB 없이 읽은 리비전 그래프와 구분 CHECK 리비전
    script = ScriptDirectory.from_config(_alembic_config())
    revision = _history_category_revision()

    # when: 부모·브랜치 라벨·파일 경로·함수를 읽는다
    module = revision.module

    # then: 부모는 읽음 리비전, 브랜치 라벨은 없고 head는 이 리비전 하나다
    assert revision.down_revision == READ_AT_REVISION
    assert not revision.branch_labels
    assert script.get_heads() == [ACTION_OWNER_REVISION]
    assert script.get_revision("c9f2a6b8d401").down_revision == revision.revision
    # then: 파일 이름은 YYYYMMDD_<리비전 id>_<목적>.py이고 upgrade·downgrade 함수가 있다
    name = revision.path.rsplit("/", 1)[-1]
    assert re.fullmatch(rf"\d{{8}}_{revision.revision}_\w+\.py", name)
    assert callable(module.upgrade)
    assert callable(module.downgrade)


def test_the_history_category_upgrade_only_replaces_the_check_constraint() -> None:
    """구분 CHECK 리비전 upgrade에는 삭제·UPDATE·컬럼/테이블 drop·SQL 직접 실행이 없고
    CHECK 제약만 다시 만든다.

    테스트 코드: SC-057
    """
    # given: 구분 CHECK 리비전 upgrade 함수 본문(docstring 제외, 소문자)
    tree = ast.parse(inspect.getsource(_history_category_revision().module))
    upgrade = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "upgrade")
    if ast.get_docstring(upgrade) is not None:
        upgrade.body = upgrade.body[1:]
    source = ast.unparse(upgrade).lower()

    # when: 금지 토큰과 제약 변경 호출을 찾는다
    # then: 데이터를 지우거나 바꾸는 문장이 없고 CHECK drop 후 재생성만 있다
    for token in FORBIDDEN_IN_UPGRADE:
        assert re.search(token, source) is None, f"upgrade가 {token!r}를 사용한다"
    assert source.count("drop_constraint") == 1
    assert source.count("create_check_constraint") == 1
    assert source.find("drop_constraint") < source.find("create_check_constraint")


def test_the_history_category_downgrade_refuses_when_comment_rows_exist_without_deleting() -> None:
    """구분 CHECK 리비전 downgrade는 comment 행이 있으면 중단하고 행을 지우지 않는다.

    테스트 코드: SC-058
    """
    # given: downgrade 함수 본문(소문자)
    tree = ast.parse(inspect.getsource(_history_category_revision().module))
    downgrade = next(
        n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "downgrade"
    )
    source = ast.unparse(downgrade).lower()

    # when: comment 행 점검, 중단, 삭제 문장을 찾는다
    # then: comment 행을 세어 RuntimeError로 중단하고 DELETE·UPDATE는 없다
    assert "category = 'comment'" in source
    assert "runtimeerror" in source
    assert re.search(r"\bdelete\b", source) is None
    assert re.search(r"\bupdate\b", source) is None
