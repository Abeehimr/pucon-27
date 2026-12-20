#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker info --format '{{.ServerVersion}}' >/dev/null

run_dir=$(mktemp -d)
suffix=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')
project="pucon-modules-$suffix"
compose=(docker compose --env-file scripts/fixtures.env -p "$project" -f compose.yaml -f compose.test.yaml)

cleanup() {
    local status=$?
    if (( status != 0 )); then
        "${compose[@]}" logs --no-color --tail 80 api db >&2 || true
    fi
    "${compose[@]}" down --volumes || true
    rmdir "$run_dir" || true
    return "$status"
}
trap cleanup EXIT

"${compose[@]}" up --build --wait --wait-timeout 120
"${compose[@]}" exec -T api python -m migrate
"${compose[@]}" exec -T api python -m migrate
"${compose[@]}" exec -T api python - <<'PY'
import asyncio
import json
from datetime import UTC, datetime
from pathlib import Path
from urllib.request import urlopen

import asyncpg


def modules():
    with urlopen("http://127.0.0.1:8000/api/modules", timeout=5) as response:
        rows = json.load(response)
    assert len(rows) == len({row["slug"] for row in rows}) == 19
    return {row["slug"]: row for row in rows}


async def verify():
    seeded = modules()
    assert all(row["availability"] == "closed" for row in seeded.values())
    for slug in ("maze-solver", "innovate-and-pitch"):
        assert not seeded[slug]["allow_non_students"]
        assert seeded[slug]["min_team_size"] is None and seeded[slug]["max_team_size"] is None
    quiz = seeded["quiz-competition"]
    assert (quiz["min_team_size"], quiz["max_team_size"]) == (1, 3)
    junior = seeded["junior-competitive-programming"]
    assert quiz["allow_non_students"] and not junior["allow_non_students"]
    assert (junior["min_semester"], junior["max_semester"]) == (1, 4)
    assert junior["min_team_size"] is None and junior["max_team_size"] is None

    connection = await asyncpg.connect(timeout=5, command_timeout=5)
    try:
        versions = await connection.fetchval("SELECT count(*) FROM schema_migrations WHERE version IN ($1, $2)",
                                             "001_module_settings", "002_seed_module_settings")
        assert versions == 2
        try:
            await connection.execute("UPDATE module_settings SET is_open = true WHERE slug = $1",
                                     "junior-competitive-programming")
        except asyncpg.CheckViolationError:
            pass
        else:
            raise AssertionError("A module without team sizes could open")

        await connection.execute("SET ROLE pucon_admin")
        await connection.execute("""
            SELECT pucon_api.update_module_settings('quiz-competition', true, 2, 4, NULL, NULL,
                                                    NULL, NULL, 100000, NULL, NULL, true)
        """)
        quiz = modules()["quiz-competition"]
        assert quiz["availability"] == "open"
        assert (quiz["min_team_size"], quiz["max_team_size"]) == (2, 4)
        await connection.execute("""
            SELECT pucon_api.update_module_settings('junior-competitive-programming', true, 1, 2, 2, 6,
                                                    NULL, NULL, 100000, NULL, NULL, true)
        """)
        junior = modules()["junior-competitive-programming"]
        assert junior["allow_non_students"]
        assert (junior["min_semester"], junior["max_semester"]) == (2, 6)
        await connection.execute("""
            SELECT pucon_api.update_module_settings('junior-competitive-programming', true, 1, 2, NULL, NULL,
                                                    NULL, NULL, 100000, NULL, NULL, false)
        """)
        junior = modules()["junior-competitive-programming"]
        assert not junior["allow_non_students"]
        assert junior["availability"] == "open"
        assert junior["min_semester"] is None and junior["max_semester"] is None
        await connection.execute("RESET ROLE")
        await connection.execute(Path("migrations/020_quiz_team_size.sql").read_text())
        custom = modules()["quiz-competition"]
        assert (custom["min_team_size"], custom["max_team_size"]) == (2, 4)
        await connection.execute("UPDATE module_settings SET deadline_at = $1 WHERE slug = $2",
                                 datetime(2000, 1, 1, tzinfo=UTC), "quiz-competition")
        assert modules()["quiz-competition"]["availability"] == "expired"
    finally:
        await connection.close()


asyncio.run(verify())
PY
echo "Module settings Docker checks passed"
