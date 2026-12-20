#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker info --format '{{.ServerVersion}}' >/dev/null
run_dir=$(mktemp -d)
suffix=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')
project="pucon-release-check-$suffix"
export PUCON_PROXY_NETWORK="$project-edge"
export PUCON_API_HOST=pucon.fixture.invalid
export PUCON_API_IMAGE="$project-api:fixture"
export PUCON_FRONTEND_IMAGE="$project-frontend:fixture"
export PUCON_ADMIN_IMAGE="$project-admin:fixture"
export PUCON_DB_PASSWORD=fixture-owner-not-for-production
export PUCON_PUBLIC_DB_PASSWORD=fixture-public-not-for-production
export PUCON_ADMIN_DB_NAME=pucon_cards_test
export PUCON_ADMIN_PORT=8765
export PUCON_ADMIN_DB_PASSWORD_FILE="$run_dir/admin-password"
export PUCON_TRUSTED_PROXY_IP=192.0.2.2
printf '%s\n' fixture-admin-not-for-production > "$PUCON_ADMIN_DB_PASSWORD_FILE"
chmod 0444 "$PUCON_ADMIN_DB_PASSWORD_FILE"
cat > "$run_dir/no-admin-port.yaml" <<'YAML'
services:
  admin:
    ports: !reset []
YAML
# Give the gateway its own Compose project so PUCON teardown cannot manage it.
cat > "$run_dir/gateway.yaml" <<'YAML'
services:
  caddy:
    image: caddy:2-alpine
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./sites-enabled:/etc/caddy/sites-enabled:ro
    networks:
      proxy:
        aliases: ["${PUCON_API_HOST}"]
networks:
  proxy:
    external: true
    name: ${PUCON_PROXY_NETWORK}
YAML
mkdir "$run_dir/sites-enabled"
chmod 0755 "$run_dir/sites-enabled"
cat > "$run_dir/Caddyfile" <<'CADDY'
other.fixture.invalid {
    tls internal
    respond "Gateway fixture"
}
import /etc/caddy/sites-enabled/*.caddy
CADDY
python3 - "$run_dir/sites-enabled/pucon.caddy" "$PUCON_API_HOST" <<'PYTHON'
from pathlib import Path
import re
import sys

site = Path("deploy/pucon.Caddyfile").read_text()
site = site.replace("https://pucon.pucit.edu.pk", sys.argv[2])
site, replaced = re.subn(r"    tls \{.*?\n    \}", "    tls internal", site, count=1, flags=re.S)
assert replaced == 1
Path(sys.argv[1]).write_text(site)
PYTHON
chmod 0444 "$run_dir/Caddyfile" "$run_dir/sites-enabled/pucon.caddy"
compose=(docker compose --env-file scripts/fixtures.env -p "$project" -f compose.yaml -f compose.test.yaml -f compose.prod.yaml -f "$run_dir/no-admin-port.yaml")
gateway=(docker compose -p "$project-gateway" -f "$run_dir/gateway.yaml")

cleanup() {
    local status=$?
    if (( status != 0 )); then
        "${compose[@]}" logs --no-color --tail 80 >&2 || true
        "${gateway[@]}" logs --no-color --tail 80 >&2 || true
    fi
    "${compose[@]}" down --volumes --rmi local || true
    "${gateway[@]}" down --volumes || true
    docker network rm "$PUCON_PROXY_NETWORK" >/dev/null 2>&1 || true
    docker image rm "$PUCON_FRONTEND_IMAGE" "$PUCON_API_IMAGE" "$PUCON_ADMIN_IMAGE" >/dev/null 2>&1 || true
    rm -f -- "$run_dir/admin-password" "$run_dir/no-admin-port.yaml" "$run_dir/gateway.yaml" "$run_dir/Caddyfile" "$run_dir/root.crt"
    rm -f -- "$run_dir/sites-enabled/pucon.caddy"
    rmdir "$run_dir/sites-enabled" "$run_dir" || true
    return "$status"
}
trap cleanup EXIT

docker network create "$PUCON_PROXY_NETWORK" >/dev/null
"${gateway[@]}" up -d
caddy=$("${gateway[@]}" ps -q caddy)
export PUCON_TRUSTED_PROXY_IP=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$PUCON_PROXY_NETWORK\").IPAddress}}" "$caddy")
# Wait for the fixture CA before validation opens the same key files.
docker exec "$caddy" timeout 30 sh -c 'until test -s /data/caddy/pki/authorities/local/intermediate.key; do sleep 1; done'
docker exec "$caddy" caddy validate --config /etc/caddy/Caddyfile
"${gateway[@]}" restart caddy
docker exec "$caddy" caddy adapt --config /etc/caddy/Caddyfile |
    python3 -c 'import json,sys; config=json.load(sys.stdin); assert all(host in json.dumps(config) for host in sys.argv[1:])' other.fixture.invalid "$PUCON_API_HOST"
"${compose[@]}" up -d --wait db
"${compose[@]}" build api frontend admin
"${compose[@]}" run --rm --no-deps -e PGUSER=pucon -e "PGPASSWORD=$PUCON_DB_PASSWORD" api python -m migrate
"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U pucon -d pucon_cards_test <<'SQL'
ALTER ROLE pucon_public LOGIN PASSWORD 'fixture-public-not-for-production';
ALTER ROLE pucon_admin LOGIN PASSWORD 'fixture-admin-not-for-production';
SET ROLE pucon_public;
DO $$
BEGIN
    IF has_table_privilege(current_user, 'public.admin_registration_details', 'SELECT')
        OR has_function_privilege(current_user, 'pucon_api.correct_payment(uuid,text,text,integer)', 'EXECUTE')
        OR has_function_privilege(current_user, 'pucon_api.change_registration_status(uuid,text,text)', 'EXECUTE')
        OR has_function_privilege(current_user, 'pucon_api.apply_registration_status(uuid,text,text)', 'EXECUTE')
        OR has_function_privilege(current_user, 'pucon_api.registrations_for_card(bytea)', 'EXECUTE')
        OR has_function_privilege(current_user, 'pucon_api.participant_uuid_for_digest(bytea)', 'EXECUTE')
        OR has_function_privilege(current_user, 'pucon_api.delete_cancelled_registration(uuid,text)', 'EXECUTE')
    THEN RAISE EXCEPTION 'Public role has registration management access';
    END IF;
END
$$;
SQL
"${compose[@]}" up -d --no-build --wait api frontend admin

api_id=$("${compose[@]}" ps -q api)
client_ip=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$PUCON_PROXY_NETWORK\").IPAddress}}" "$api_id")
# Wait for Caddy to publish the fixture CA. It is copied only into the test client.
for _ in $(seq 1 20); do
    if docker cp "$caddy:/data/caddy/pki/authorities/local/root.crt" "$run_dir/root.crt" 2>/dev/null; then break; fi
    sleep 1
done
chmod 0644 "$run_dir/root.crt"
docker cp "$run_dir/root.crt" "$api_id:/tmp/pucon-fixture-ca.crt"
exec_owner=("${compose[@]}" exec -T -e PGUSER=pucon -e "PGPASSWORD=$PUCON_DB_PASSWORD"
            -e "PUCON_FIXTURE_API_ORIGIN=https://$PUCON_API_HOST"
            -e PUCON_FIXTURE_TLS_CA=/tmp/pucon-fixture-ca.crt -e "PUCON_FIXTURE_CLIENT_IP=$client_ip" api)
"${exec_owner[@]}" python - < scripts/test-production-edge.py

"${exec_owner[@]}" python - < scripts/seed-participant-cards.py
"${exec_owner[@]}" python - < scripts/test-registration-submission.py
"${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U pucon -d pucon_cards_test <<'SQL'
UPDATE registrations r SET created_at = CASE
    WHEN p.transfer_reference = 'TRANS-1' THEN '2027-01-02T18:59:59Z'::timestamptz
    WHEN p.transfer_reference = 'trans- 1' THEN '2027-01-02T19:00:00Z'::timestamptz
    ELSE '2027-01-03T08:00:00Z'::timestamptz END
FROM registration_payments p WHERE p.registration_id = r.id;
SQL
launch_link=$("${compose[@]}" exec -T admin python local_admin.py --launch-link)
[[ "$launch_link" == *'#token='* ]]
"${compose[@]}" exec -T -e "FIXTURE_LAUNCH_TOKEN=${launch_link##*#token=}" admin python - < scripts/test-registration-admin.py
"${exec_owner[@]}" python - <<'PYTHON'
import asyncio
import os
from pathlib import Path

import asyncpg


async def check_deletion():
    connection = await asyncpg.connect(timeout=5)
    try:
        receipt_count = await connection.fetchval("SELECT count(*) FROM registration_payments")
        directory = Path(os.environ["PUCON_RECEIPT_DIR"])
        key = await connection.fetchval("SELECT idempotency_key FROM deleted_registration_retries")
        assert key and await connection.fetchval("SELECT status FROM pucon_api.find_registration($1)", key) == "deleted"
        for _ in range(30):
            if not await connection.fetchval("SELECT EXISTS (SELECT FROM receipt_deletion_queue)"):
                assert len(list(directory.iterdir())) == receipt_count
                return
            await asyncio.sleep(1)
        raise AssertionError("Deleted receipt is still queued")
    finally:
        await connection.close()


asyncio.run(check_deletion())
PYTHON
# Change a closed module through the actual admin role, then read it through Caddy.
"${compose[@]}" exec -T -e PGPASSWORD=fixture-admin-not-for-production db psql -v ON_ERROR_STOP=1 \
    -h 127.0.0.1 -U pucon_admin -d pucon_cards_test -c \
    "SELECT pucon_api.update_module_settings('web-hackathon', false, 2, 4, NULL, NULL, NULL, NULL, 100000, NULL, NULL, true)"
"${exec_owner[@]}" python - <<'PY'
import json
import os
import ssl
from urllib.request import urlopen
context = ssl.create_default_context(cafile=os.environ["PUCON_FIXTURE_TLS_CA"])
with urlopen(os.environ["PUCON_FIXTURE_API_ORIGIN"] + "/api/modules", context=context, timeout=5) as response:
    web = next(row for row in json.load(response) if row["slug"] == "web-hackathon")
assert web["availability"] == "closed" and (web["min_team_size"], web["max_team_size"]) == (2, 4)
print("Production-shaped TLS, registration, admin isolation and shared settings checks passed.")
PY
