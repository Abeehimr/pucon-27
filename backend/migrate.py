"""Apply trusted, versioned SQL files to the configured PostgreSQL database."""

import argparse
import asyncio
from getpass import getpass
import sys
from pathlib import Path

import asyncpg


async def migrate(owner: str | None = None, password: str | None = None) -> None:
    connection = await asyncpg.connect(user=owner, password=password, timeout=5, command_timeout=30)
    try:
        # Keep the lock across per-file transactions so concurrent runners cannot race.
        await connection.execute("SELECT pg_advisory_lock(20742027)")
        await connection.execute("""
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version text PRIMARY KEY,
                applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        applied = {row["version"] for row in await connection.fetch("SELECT version FROM schema_migrations")}
        directory = Path(__file__).with_name("migrations")
        for path in sorted(directory.glob("*.sql")):
            if path.stem in applied:
                continue
            async with connection.transaction():
                await connection.execute(path.read_text(encoding="utf-8"))
                await connection.execute("INSERT INTO schema_migrations (version) VALUES ($1)", path.stem)
            print(f"Applied {path.stem}")
    finally:
        await connection.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--owner", help="Prompt for the migration owner's database password")
    arguments = parser.parse_args()
    if arguments.owner is not None and not sys.stdin.isatty():
        parser.error("--owner needs an interactive terminal")
    password = getpass("Migration database password: ") if arguments.owner is not None else None
    asyncio.run(migrate(arguments.owner, password))
