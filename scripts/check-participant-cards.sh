#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker info --format '{{.ServerVersion}}' >/dev/null
run_dir=$(mktemp -d)
suffix=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')
compose=(docker compose -p "pucon-cards-check-$suffix" -f compose.yaml -f compose.cards-test.yaml -f compose.cards-check.yaml)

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
"${compose[@]}" exec -T api python - < scripts/seed-participant-cards.py
"${compose[@]}" exec -T api python - <<'PY'
import json
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def lookup(identifier, module="quiz-competition"):
    request = Request(
        "http://127.0.0.1:8000/api/participants/lookup",
        data=json.dumps({"id_number": identifier, "module_slug": module}).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        response = urlopen(request, timeout=5)
    except HTTPError as error:
        response = error
    with response:
        assert response.headers["Cache-Control"] == "no-store"
        return response.status, json.load(response)


expected = dict(
    full_name="Sample Participant", email="participant@example.invalid",
    phone="+923000000000", semester=3, institution="Fixture College", degree="Computing",
)
assert lookup("00000-0000000-1") == (200, {"card": expected})
assert lookup("0000000000002") == (200, {"card": None})
assert lookup("0000000000001", "competitive-programming")[0] == 409
invalid_status, invalid_body = lookup("not-an-id")
assert invalid_status == 422 and "not-an-id" not in json.dumps(invalid_body)
for _ in range(9):
    assert lookup("0000000000002")[0] == 200
assert lookup("0000000000002")[0] == 429
print("Participant lookup, closed gate, validation and rate limiting passed.")
PY
