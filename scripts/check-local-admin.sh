#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker info --format '{{.ServerVersion}}' >/dev/null
run_dir=$(mktemp -d)
suffix=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')
export PUCON_TEST_API_DB_USER=pucon_public
export PUCON_TEST_API_DB_PASSWORD=public-database-fixture-only
compose=(docker compose --env-file scripts/fixtures.env -p "pucon-admin-check-$suffix" -f compose.yaml -f compose.test.yaml)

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

"${compose[@]}" up -d --wait --wait-timeout 120 db
"${compose[@]}" build api
"${compose[@]}" run --rm --no-deps -e PGUSER=pucon -e PGPASSWORD=local-pucon-only api python -m migrate
"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U pucon -d pucon_cards_test <<'SQL'
ALTER ROLE pucon_public LOGIN PASSWORD 'public-database-fixture-only';
ALTER ROLE pucon_admin LOGIN PASSWORD 'admin-database-fixture-only';

SET ROLE pucon_public;
DO $$
BEGIN
    IF current_user <> 'pucon_public' THEN RAISE EXCEPTION 'Wrong role'; END IF;
    IF has_table_privilege(current_user, 'participant_cards', 'SELECT,UPDATE,DELETE,INSERT')
        OR has_table_privilege(current_user, 'registrations', 'SELECT,UPDATE,DELETE,INSERT')
        OR has_table_privilege(current_user, 'registration_members', 'SELECT,UPDATE,DELETE,INSERT')
        OR has_table_privilege(current_user, 'registration_payments', 'SELECT,UPDATE,DELETE,INSERT')
        OR has_table_privilege(current_user, 'module_settings', 'SELECT,UPDATE,DELETE,INSERT')
        OR has_table_privilege(current_user, 'discount_codes', 'SELECT,UPDATE,DELETE,INSERT')
        OR has_table_privilege(current_user, 'admin_audit', 'SELECT,UPDATE,DELETE,INSERT')
        OR has_schema_privilege(current_user, 'pucon_api', 'CREATE')
        OR has_function_privilege(current_user, 'pucon_api.record_admin_session()', 'EXECUTE')
        OR has_function_privilege(current_user, 'pucon_api.create_discount_code(text,text,integer)', 'EXECUTE')
        OR has_function_privilege(current_user, 'pucon_api.disable_discount_code(text)', 'EXECUTE')
        OR has_function_privilege(current_user, 'pucon_api.update_module_settings(text,boolean,integer,integer,integer,integer,timestamptz,integer,integer,text,integer,boolean,boolean)', 'EXECUTE')
    THEN RAISE EXCEPTION 'Public role has admin privileges';
    END IF;

    -- Test a real denied operation, not only catalog privileges.
    BEGIN
        UPDATE module_settings SET fee_paisa = 1 WHERE slug = 'quiz-competition';
        RAISE EXCEPTION 'Public role changed a fee';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;
END
$$;
RESET ROLE;
SQL
"${compose[@]}" exec -T -e PGPASSWORD=admin-database-fixture-only db psql -v ON_ERROR_STOP=1 \
    -h 127.0.0.1 -U pucon_admin -d pucon_cards_test <<'SQL'
SELECT pucon_api.record_admin_session();
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM admin_audit WHERE actor = 'pucon_admin' AND action = 'session_opened')
        OR has_table_privilege(current_user, 'admin_audit', 'INSERT,UPDATE,DELETE')
        OR has_table_privilege(current_user, 'module_settings', 'UPDATE')
    THEN RAISE EXCEPTION 'Incorrect admin audit privileges';
    END IF;
END
$$;
SQL
"${compose[@]}" up -d --wait --wait-timeout 120 api
"${compose[@]}" exec -T -e PGUSER=pucon -e PGPASSWORD=local-pucon-only api python - < scripts/seed-participant-cards.py
"${compose[@]}" exec -T -e PGUSER=pucon -e PGPASSWORD=local-pucon-only api python - < scripts/test-registration-submission.py
"${compose[@]}" exec -T -e PGPASSWORD=admin-database-fixture-only db psql -v ON_ERROR_STOP=1 \
    -h 127.0.0.1 -U pucon_admin -d pucon_cards_test <<'SQL'
DO $$
BEGIN
    BEGIN
        PERFORM pucon_api.update_module_settings('web-hackathon', true, 1, 3, NULL, NULL, NULL, NULL, NULL, NULL, NULL, true);
        RAISE EXCEPTION 'Opened a module without a fee';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
END
$$;
SELECT pucon_api.update_module_settings('web-hackathon', true, 1, 3, NULL, NULL, NULL, NULL, 100000, NULL, NULL, true);
SELECT pucon_api.create_discount_code('ADMINTEST', 'fixed', 20000);
DO $$
BEGIN
    BEGIN
        PERFORM pucon_api.update_module_settings('quiz-competition', true, 2, 3, NULL, NULL, NULL, 2, 110000, 'percentage', 1000, true);
        RAISE EXCEPTION 'Changed team size with active entries';
    EXCEPTION WHEN SQLSTATE 'PZ002' THEN NULL;
    END;
    BEGIN
        PERFORM pucon_api.update_module_settings('quiz-competition', true, 1, 3, 1, 8, NULL, 2, 110000, 'percentage', 1000, true);
        RAISE EXCEPTION 'Changed roster constraints with active entries';
    EXCEPTION WHEN SQLSTATE 'PZ002' THEN NULL;
    END;
    BEGIN
        PERFORM pucon_api.update_module_settings('quiz-competition', true, 1, 3, NULL, NULL, NULL, 2, 110000, 'percentage', 1000, false);
        RAISE EXCEPTION 'Changed non-student eligibility with active entries';
    EXCEPTION WHEN SQLSTATE 'PZ002' THEN NULL;
    END;
END
$$;
SELECT pucon_api.update_module_settings('quiz-competition', true, 1, 3, NULL, NULL, NULL, 2, 110000, 'percentage', 1000, true);
SQL
"${compose[@]}" exec -T api python - <<'PYTHON'
import json
from urllib.request import Request, urlopen

with urlopen("http://127.0.0.1:8000/api/modules", timeout=5) as response:
    modules = {row["slug"]: row["availability"] for row in json.load(response)}
assert modules["web-hackathon"] == "open"
assert modules["quiz-competition"] == "full"

payload = json.dumps(dict(module_slug="web-hackathon", id_number="0000000000001",
                          discount_code="ADMINTEST")).encode()
request = Request("http://127.0.0.1:8000/api/registration/quote", data=payload,
                  headers={"Content-Type": "application/json"})
with urlopen(request, timeout=5) as response:
    assert json.load(response)["payable_paisa"] == 80000
PYTHON
"${compose[@]}" exec -T -e PGPASSWORD=admin-database-fixture-only db psql -v ON_ERROR_STOP=1 \
    -h 127.0.0.1 -U pucon_admin -d pucon_cards_test <<'SQL'
SELECT pucon_api.disable_discount_code('ADMINTEST');
SELECT pucon_api.disable_discount_code('ADMINTEST');
DO $$
BEGIN
    IF (SELECT count(*) FROM admin_audit WHERE actor = 'pucon_admin'
        AND action = 'discount_code_disabled' AND resource_key = 'ADMINTEST'
        AND (before_settings->>'enabled')::boolean AND NOT (after_settings->>'enabled')::boolean) <> 1
        OR NOT EXISTS (SELECT FROM admin_audit WHERE actor = 'pucon_admin'
            AND action = 'module_settings_updated' AND resource_key = 'quiz-competition'
            AND (after_settings->>'allow_non_students')::boolean AND (after_settings->>'fee_paisa')::int = 110000)
    THEN RAISE EXCEPTION 'Missing or duplicate settings audit event';
    END IF;
END
$$;
SQL
"${compose[@]}" exec -T api python - <<'PYTHON'
import json
from urllib.request import Request, urlopen
payload = json.dumps(dict(module_slug="web-hackathon", id_number="0000000000001",
                          discount_code="ADMINTEST")).encode()
request = Request("http://127.0.0.1:8000/api/registration/quote", data=payload,
                  headers={"Content-Type": "application/json"})
with urlopen(request, timeout=5) as response:
    quote = json.load(response)
assert quote["payable_paisa"] == 100000 and quote["code_status"] == "unavailable"
PYTHON
"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U pucon -d pucon_cards_test <<'SQL'
DO $$
BEGIN
    IF (SELECT count(*) FROM registrations) <> 3
        OR EXISTS (SELECT FROM registrations WHERE fee_paisa <> 100000)
    THEN RAISE EXCEPTION 'A settings update changed a previously submitted bill';
    END IF;
END
$$;
SQL
echo "Restricted API registration, admin settings and audit checks passed."
