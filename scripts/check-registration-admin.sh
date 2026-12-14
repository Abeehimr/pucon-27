#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
docker info --format '{{.ServerVersion}}' >/dev/null

run_dir=$(mktemp -d)
suffix=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')
export PUCON_ADMIN_DB_PASSWORD_FILE="$run_dir/admin-password"
export PUCON_ADMIN_DB_NAME=pucon_cards_test
export PUCON_ADMIN_PORT=8765
printf '%s\n' 'fixture-admin-password-not-for-production' > "$PUCON_ADMIN_DB_PASSWORD_FILE"
chmod 0444 "$PUCON_ADMIN_DB_PASSWORD_FILE"
cat > "$run_dir/no-admin-port.yaml" <<'YAML'
services:
  admin:
    ports: !reset []
YAML
compose=(docker compose -p "pucon-registration-admin-$suffix" -f compose.yaml -f compose.cards-test.yaml
         -f compose.cards-check.yaml -f compose.admin-server.yaml -f "$run_dir/no-admin-port.yaml")
cleanup() {
    local status=$?
    if (( status != 0 )); then
        "${compose[@]}" logs --no-color --tail 80 api admin db >&2 || true
    fi
    "${compose[@]}" down --volumes || true
    rm -f -- "$PUCON_ADMIN_DB_PASSWORD_FILE" "$run_dir/no-admin-port.yaml"
    rmdir "$run_dir" || true
    return "$status"
}
trap cleanup EXIT

"${compose[@]}" up --build -d --wait api
"${compose[@]}" exec -T api python -m migrate
"${compose[@]}" exec -T api python - < scripts/seed-participant-cards.py
"${compose[@]}" exec -T api python - < scripts/test-registration-submission.py
"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U pucon -d pucon_cards_test <<'SQL'
ALTER ROLE pucon_admin LOGIN PASSWORD 'fixture-admin-password-not-for-production';
UPDATE registrations r SET created_at = CASE
    WHEN p.transfer_reference = 'TRANS-1' THEN '2027-01-02T18:59:59Z'::timestamptz
    WHEN p.transfer_reference = 'trans- 1' THEN '2027-01-02T19:00:00Z'::timestamptz
    ELSE '2027-01-03T08:00:00Z'::timestamptz END
FROM registration_payments p WHERE p.registration_id = r.id;
SET ROLE pucon_public;
DO $$
BEGIN
    IF has_table_privilege(current_user, 'public.admin_registration_details', 'SELECT')
        OR has_function_privilege(current_user, 'pucon_api.correct_payment(uuid,text,text,integer)', 'EXECUTE')
        OR has_function_privilege(current_user, 'pucon_api.change_registration_status(uuid,text,text)', 'EXECUTE')
    THEN RAISE EXCEPTION 'Public role has registration management access';
    END IF;
END
$$;
SQL
"${compose[@]}" up --build -d --wait admin
launch_link=
for _ in $(seq 1 40); do
    if launch_link=$("${compose[@]}" exec -T admin python local_admin.py --launch-link); then
        break
    fi
    sleep 1
done
[[ "$launch_link" == *'#token='* ]]
"${compose[@]}" exec -T -e "FIXTURE_LAUNCH_TOKEN=${launch_link##*#token=}" admin python - < scripts/test-registration-admin.py
