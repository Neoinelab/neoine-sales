import sqlalchemy as sa
from alembic import op

revision = "9e4b73c2a105"
down_revision = "c7e9d3b5a806"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE reports
        SET definition = (
                SELECT jsonb_object_agg(
                    key,
                    CASE WHEN key IN ('columns', 'conditions')
                              AND jsonb_typeof(value) = 'array'
                         THEN COALESCE((
                             SELECT jsonb_agg(
                                 CASE WHEN entry->>'field' = 'action.actor'
                                      THEN entry || jsonb_build_object('field', 'deal.owner')
                                      ELSE entry
                                 END ORDER BY position
                             )
                             FROM jsonb_array_elements(value)
                                  WITH ORDINALITY AS entries(entry, position)
                         ), '[]'::jsonb)
                         ELSE value
                    END
                )
                FROM jsonb_each(definition)
            ),
            generated_sql = '',
            revision = revision + 1
        WHERE definition @> '{"columns":[{"field":"action.actor"}]}'::jsonb
           OR definition @> '{"conditions":[{"field":"action.actor"}]}'::jsonb
        """
    )
    op.drop_index("ix_deal_actions_actor_user_id", table_name="deal_actions")
    op.drop_constraint("fk_deal_actions_actor_user_id_users", "deal_actions", type_="foreignkey")
    op.drop_column("deal_actions", "actor_user_id")


def downgrade() -> None:
    op.add_column("deal_actions", sa.Column("actor_user_id", sa.BigInteger(), nullable=True))
    op.execute("""
        UPDATE deal_actions
        SET actor_user_id = deals.owner_user_id
        FROM deals
        WHERE deal_actions.deal_id = deals.id
    """)
    op.alter_column("deal_actions", "actor_user_id", nullable=False)
    op.create_foreign_key(
        "fk_deal_actions_actor_user_id_users",
        "deal_actions",
        "users",
        ["actor_user_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index("ix_deal_actions_actor_user_id", "deal_actions", ["actor_user_id"])
