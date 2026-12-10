import json
from typing import TYPE_CHECKING

import pytest

from tests.support.raw_sql import run_sql
from tests.support.schema_catalog import when_operator_attempts_downgrade, when_operator_upgrades
from tests.unit.infra.schema.test_deal_comment_read_at_migration import SEED_PARENT

if TYPE_CHECKING:
    from sqlalchemy.engine import URL

pytestmark = pytest.mark.integration
PARENT = "c7e9d3b5a806"


async def test_migration_keeps_actions_and_replaces_report_columns_and_conditions(
    blank_database: URL,
) -> None:
    await when_operator_upgrades(blank_database, target=PARENT)
    for sql in SEED_PARENT:
        await run_sql(blank_database, sql)
    await run_sql(
        blank_database,
        "INSERT INTO users (id, login_id, role, created_at, updated_at)"
        " VALUES (2, 'park', 'sales', now(), now())",
    )
    await run_sql(blank_database, "UPDATE deal_actions SET actor_user_id = 2 WHERE id = 1")
    definition = {
        "columns": [
            {"field": "action.action"},
            {"field": "action.actor", "label": "담당 영업"},
        ],
        "conditions": [{"field": "action.actor", "operator": "in", "value": ["1"]}],
        "combine": "and",
    }
    unchanged = {"columns": [{"field": "deal.owner"}], "conditions": []}
    insert = (
        "INSERT INTO reports (id, name, description, visibility, owner_user_id, "
        "updated_by_user_id, definition, generated_sql, revision, created_at, updated_at) "
        "VALUES (:id, :name, '', 'private', 1, 1, "
        "CAST(:definition AS jsonb), :sql, 4, now(), now())"
    )
    await run_sql(
        blank_database,
        insert,
        {
            "id": 1,
            "name": "이전 수행자 리포트",
            "definition": json.dumps(definition),
            "sql": "SELECT actor_user_id FROM deal_actions",
        },
    )
    await run_sql(
        blank_database,
        insert,
        {"id": 2, "name": "Deal 담당자", "definition": json.dumps(unchanged), "sql": "SELECT 1"},
    )

    await when_operator_upgrades(blank_database)

    columns = await run_sql(
        blank_database,
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'deal_actions'",
    )
    assert ("actor_user_id",) not in columns
    assert await run_sql(blank_database, "SELECT id, action FROM deal_actions") == [(1, "a")]
    definition["columns"][1]["field"] = "deal.owner"
    definition["conditions"][0]["field"] = "deal.owner"
    assert await run_sql(
        blank_database, "SELECT definition, generated_sql, revision FROM reports ORDER BY id"
    ) == [(definition, "", 5), (unchanged, "SELECT 1", 4)]

    outcome = await when_operator_attempts_downgrade(blank_database, target=PARENT)

    assert outcome.error is None
    assert await run_sql(
        blank_database, "SELECT actor_user_id FROM deal_actions WHERE id = 1"
    ) == [(1,)]
