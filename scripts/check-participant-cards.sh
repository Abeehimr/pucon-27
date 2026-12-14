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


def quote(identifier, email=None, code=None, module="quiz-competition"):
    request = Request(
        "http://127.0.0.1:8000/api/registration/quote",
        data=json.dumps(dict(module_slug=module, id_number=identifier, email=email, discount_code=code)).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        response = urlopen(request, timeout=5)
    except HTTPError as error:
        response = error
    with response:
        assert response.headers["Cache-Control"] == "no-store"
        return response.status, json.load(response)


saved = "00000-0000000-1"
new = "00000-0000000-2"
for identifier, email, code, total, source, code_status in (
    (saved, "ignore@other.invalid", None, 90000, "fcit", "not_entered"),
    (new, "captain@other.invalid", None, 100000, None, "not_entered"),
    (new, "captain@x.example.invalid", None, 100000, None, "not_entered"),
    (new, "captain@EXAMPLE.INVALID", None, 90000, "fcit", "not_entered"),
    (saved, None, " save200 ", 80000, "code", "applied"),
    (saved, None, "MATCH10", 90000, "fcit", "no_extra_saving"),
    (saved, None, "OFF150", 90000, "fcit", "unavailable"),
    (saved, None, "DOES-NOT-EXIST", 90000, "fcit", "unavailable"),
    (saved, None, "TOOMUCH", 90000, "fcit", "unavailable"),
):
    status, result = quote(identifier, email, code)
    assert status == 200, (status, result)
    assert result == dict(fee_paisa=100000, saving_paisa=100000 - total, payable_paisa=total,
                          discount_source=source, code_status=code_status), result

assert quote(saved, module="competitive-programming")[0] == 409
assert quote(new, email="invalid")[0] == 422

import asyncio
import asyncpg


async def clear_fee():
    connection = await asyncpg.connect(timeout=5)
    try:
        await connection.execute("UPDATE module_settings SET fee_paisa = NULL, is_open = false WHERE slug = $1",
                                 "quiz-competition")
    finally:
        await connection.close()


asyncio.run(clear_fee())
assert quote(saved) == (409, {"detail": "Registration is closed for this module."})
print("Pricing totals, discount precedence, code validation and availability passed.")
PY
