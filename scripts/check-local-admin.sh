#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker info --format '{{.ServerVersion}}' >/dev/null
run_dir=$(mktemp -d)
suffix=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')
compose=(docker compose -p "pucon-admin-check-$suffix" -f compose.yaml -f compose.cards-test.yaml
         -f compose.cards-check.yaml -f compose.restricted-test.yaml)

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
echo "Restricted API registration and admin audit checks passed."
