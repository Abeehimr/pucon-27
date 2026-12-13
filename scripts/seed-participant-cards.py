"""Seed only the disposable Compose participant-card test database."""

import asyncio
import os

import asyncpg

from participant_cards import CardFields, insert_card, keyed_digest

TEST_ID = "0000000000001"


async def seed():
    if os.getenv("PGDATABASE") != "pucon_cards_test":
        raise SystemExit("Refusing to seed outside pucon_cards_test.")
    connection = await asyncpg.connect(timeout=5, command_timeout=5)
    try:
        if await connection.fetchval("SELECT current_database()") != "pucon_cards_test":
            raise SystemExit("Refusing to seed outside pucon_cards_test.")
        async with connection.transaction():
            await connection.execute("""
                UPDATE module_settings
                SET is_open = true, deadline_at = NULL, entry_cap = NULL,
                    fee_paisa = 100000, fcit_discount_kind = 'percentage', fcit_discount_value = 1000
                WHERE slug = 'quiz-competition'
            """)
            await connection.execute("""
                INSERT INTO discount_codes (code, kind, value, enabled) VALUES
                    ('SAVE200', 'fixed', 20000, true),
                    ('MATCH10', 'percentage', 1000, true),
                    ('OFF150', 'fixed', 15000, false),
                    ('TOOMUCH', 'fixed', 120000, true)
                ON CONFLICT (code) DO UPDATE SET
                    kind = EXCLUDED.kind, value = EXCLUDED.value, enabled = EXCLUDED.enabled
            """)
            exists = await connection.fetchval(
                "SELECT id FROM participant_cards WHERE id_digest = $1",
                keyed_digest("participant", TEST_ID),
            )
            if exists is None:
                await insert_card(connection, TEST_ID, CardFields(
                    full_name="Sample Participant",
                    email="participant@example.invalid",
                    phone="03000000000",
                    semester=3,
                    institution="Fixture College",
                    degree="Computing",
                ))
            await connection.execute("DELETE FROM participant_lookup_limits")
    finally:
        await connection.close()
    print("Quiz Competition opened with one synthetic participant card and example prices.")


asyncio.run(seed())
