#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker info --format '{{.ServerVersion}}' >/dev/null

# Unique throwaway projects keep the smoke test away from user volumes and ports.
run_dir=$(mktemp -d)
suffix=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')
development="pucon-smoke-dev-$suffix"
testing="pucon-smoke-test-$suffix"

compose_for() {
    local project=$1
    shift
    docker compose --env-file scripts/fixtures.env -p "$project" -f compose.yaml -f compose.test.yaml "$@"
}

cleanup() {
    local status=$?
    local project database
    if (( status != 0 )); then
        for project in "$development" "$testing"; do
            database=$(compose_for "$project" ps --all --quiet db) || continue
            [[ -n "$database" ]] || continue
            printf '\nPostgreSQL diagnostics for %s\n' "$project" >&2
            compose_for "$project" logs --no-color --tail 80 db >&2 || true
            docker inspect --format '{{json .State.Health}}' "$database" >&2 || true
        done
    fi
    compose_for "$testing" down --volumes || true
    compose_for "$development" down --volumes || true
    rmdir "$run_dir" || true
    return "$status"
}
trap cleanup EXIT

check_state() {
    compose_for "$1" exec -T api python - "$2" <<'PY'
import asyncio
import json
import os
import stat
import sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import asyncpg

mode = sys.argv[1]
with urlopen("http://127.0.0.1:8000/health", timeout=5) as response:
    assert json.load(response) == {"status": "ok"}
try:
    request = Request("http://127.0.0.1:8000/health", headers={"Host": "invalid.example"})
    urlopen(request, timeout=5).close()
except HTTPError as exc:
    assert exc.code == 400, exc.code
else:
    raise AssertionError("Unrecognized Host header was accepted")

receipt_dir = Path(os.environ["PUCON_RECEIPT_DIR"])
assert os.getuid() != 0
assert stat.S_IMODE(receipt_dir.stat().st_mode) == 0o700
receipt = receipt_dir / "synthetic-smoke-receipt"
payload = b"PUCON synthetic receipt fixture\n"


async def check_database():
    connection = await asyncpg.connect(timeout=5, command_timeout=5)
    try:
        assert await connection.fetchval("SELECT current_database()") == "pucon_cards_test"
        exists = await connection.fetchval("SELECT to_regclass('public.pucon_smoke')")
        if mode == "write":
            assert exists is None and not receipt.exists()
            await connection.execute("CREATE TABLE pucon_smoke (marker integer NOT NULL)")
            await connection.execute("INSERT INTO pucon_smoke VALUES (1)")
            receipt.write_bytes(payload)
        elif mode == "empty":
            assert exists is None and not receipt.exists()
        else:
            assert exists is not None
            assert await connection.fetchval("SELECT marker FROM pucon_smoke") == 1
            assert receipt.read_bytes() == payload
            if mode == "cleanup":
                await connection.execute("DROP TABLE pucon_smoke")
                receipt.unlink()
                assert not receipt.exists()
    finally:
        await connection.close()


asyncio.run(check_database())
PY
}

compose_for "$development" up --build --wait --wait-timeout 120
check_state "$development" write
compose_for "$development" down
compose_for "$development" up --wait --wait-timeout 120
check_state "$development" read

compose_for "$testing" up --wait --wait-timeout 120
check_state "$testing" write
compose_for "$testing" down --volumes
compose_for "$testing" up --wait --wait-timeout 120
check_state "$testing" empty
check_state "$development" cleanup

echo "Docker smoke checks passed"
