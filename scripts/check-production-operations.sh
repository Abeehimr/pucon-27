#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
docker info --format '{{.ServerVersion}}' >/dev/null

source_tree=$PWD
root=$(mktemp -d)
export PUCON_PRODUCTION_ROOT="$root"
export PUCON_PRODUCTION_PROJECT="pucon-production-test-$(python3 -c 'import secrets; print(secrets.token_hex(4))')"
project=$PUCON_PRODUCTION_PROJECT
cleanup() {
    docker ps -aq --filter "label=com.docker.compose.project=$project" | xargs -r docker rm -f >/dev/null 2>&1 || true
    docker network ls --format '{{.Name}}' | awk -v prefix="$project" 'index($0,prefix "_")==1' |
        xargs -r docker network rm >/dev/null 2>&1 || true
    docker volume ls --format '{{.Name}}' | awk -v prefix="$project" 'index($0,prefix "_")==1 || index($0,prefix "-")==1' |
        xargs -r docker volume rm >/dev/null 2>&1 || true
    docker image ls --format '{{.Repository}}:{{.Tag}}' | awk -F: -v tag="$project" 'index($2,tag "-")==1' |
        xargs -r docker image rm >/dev/null 2>&1 || true
    rm -rf -- "$root"
}
trap cleanup EXIT

mkdir -p "$root/shared" "$root/releases"
port=$(python3 - <<'PYTHON'
import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])
PYTHON
)
admin_port=$(python3 - <<'PYTHON'
import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])
PYTHON
)
cat > "$root/shared/.env.production" <<ENV
PUCON_API_HOST=
PUCON_PREVIEW_PORT=$port
PUCON_ADMIN_PORT=$admin_port
PUCON_DB_PASSWORD=fixture-owner-not-for-production
PUCON_PUBLIC_DB_PASSWORD=fixture-api-not-for-production
PUCON_ADMIN_DB_PASSWORD=fixture-admin-not-for-production
PUCON_CARD_DIGEST_KEY=fixture-digest-not-for-production
PUCON_CARD_ENCRYPTION_KEY=fixture-cipher-not-for-production
ENV
chmod 600 "$root/shared/.env.production"

prepare() {
    local id=$1 release="$root/releases/$1"
    mkdir "$release"
    cp -a compose.yaml compose.prod.yaml Dockerfile.frontend Dockerfile.frontend.dockerignore package.json \
        admin backend brand deploy scripts src "$release/"
    printf 'PUCON_API_IMAGE=pucon-api:%s-%s\nPUCON_FRONTEND_IMAGE=pucon-web:%s-%s\nPUCON_ADMIN_IMAGE=pucon-admin:%s-%s\n' \
        "$project" "$id" "$project" "$id" "$project" "$id" > "$release/runtime.env"
}
ops="$source_tree/scripts/production-db.sh"
first=aaaabbbbcccc-20270101T000000Z-aabbccdd
second=aaaabbbbcccc-20270101T000000Z-eeff0011
prepare "$first"
"$ops" apply-release "$first" --initialize
preview_page=$(curl --fail --silent --show-error "http://127.0.0.1:$port/registration/")
[[ $preview_page == *'Registration is not open yet.'* && $preview_page != *'__REGISTRATION_API__'* ]]
active() {
    local database receipts directory
    read -r database receipts < "$root/shared/active-volumes"
    directory=$(readlink -f "$root/current")
    PUCON_ADMIN_DB_PASSWORD_FILE="$root/shared/admin-db-password" \
    PUCON_POSTGRES_VOLUME="$database" PUCON_RECEIPTS_VOLUME="$receipts" \
        docker compose -p "$project" --env-file "$root/shared/.env.production" --env-file "$directory/runtime.env" \
        -f "$directory/compose.yaml" -f "$directory/compose.prod.yaml" -f "$directory/deploy/compose.preview.yaml" "$@"
}
psql_fixture() { active exec -T db psql -U pucon -d pucon -v ON_ERROR_STOP=1 "$@"; }
receipt=11111111111111111111111111111111.png
psql_fixture <<'SQL'
INSERT INTO participant_cards (id_digest, encrypted_id, full_name, email, phone)
VALUES (decode(repeat('01', 32), 'hex'), decode('01', 'hex'), 'Fixture Captain', 'fixture@example.invalid', '+923000000000');
INSERT INTO registrations (id,module_slug,captain_id,roster_key,idempotency_key,request_digest,fee_paisa,saving_paisa,payable_paisa)
SELECT '00000000-0000-4000-8000-000000000001','quiz-competition',id,decode(repeat('02',32),'hex'),
       '00000000-0000-4000-8000-000000000002',decode(repeat('03',32),'hex'),100,0,100 FROM participant_cards;
INSERT INTO registration_members (registration_id, participant_id, position)
SELECT '00000000-0000-4000-8000-000000000001',id,0 FROM participant_cards;
INSERT INTO registration_payments (registration_id, transfer_reference, transfer_key, sender_name, amount_paisa, amount_mismatch, receipt_reference)
VALUES ('00000000-0000-4000-8000-000000000001','FIXTURE','FIXTURE','Fixture Sender',100,false,'11111111111111111111111111111111.png');
SQL
active exec -T api python - "$receipt" <<'PYTHON'
import os
from pathlib import Path
import sys
from PIL import Image

Image.new("RGB", (32, 32)).save(Path(os.environ["PUCON_RECEIPT_DIR"]) / sys.argv[1])
PYTHON

volumes=$(cat "$root/shared/active-volumes")
prepare "$second"
"$ops" apply-release "$second"
[[ $(cat "$root/shared/active-volumes") == "$volumes" ]]
[[ $(psql_fixture -Atc 'SELECT count(*) FROM registrations') == 1 ]]
[[ $(psql_fixture -Atc 'SELECT state FROM registration_mail') == queued ]]
grep -Fq "$second" <(readlink "$root/current")
count_before=$("$ops" list | wc -l)
mkdir "$root/docker-fault"
export PUCON_FIXTURE_DOCKER=$(command -v docker)
cat > "$root/docker-fault/docker" <<'DOCKER'
#!/usr/bin/env bash
if [[ $* == *'pg_dump -h'* ]]; then exit 41; fi
exec "$PUCON_FIXTURE_DOCKER" "$@"
DOCKER
chmod +x "$root/docker-fault/docker"
if PATH="$root/docker-fault:$PATH" "$ops" backup; then
    printf 'Injected backup failure unexpectedly succeeded.\n' >&2
    exit 1
fi
[[ $("$ops" list | wc -l) == "$count_before" ]]
active exec -T api python -c 'from urllib.request import urlopen; urlopen("http://127.0.0.1:8000/health", timeout=5).close()'
backup=$("$ops" list | sort | tail -n 1)
[[ -n $backup ]]
"$ops" restore "$backup" > "$root/stage-log"
staged=$(sed -n 's/^Staged restore: //p' "$root/stage-log")
[[ -n $staged ]]
psql_fixture -c "UPDATE participant_cards SET full_name = 'Changed after backup'"
printf 'PROMOTE\n' | "$ops" promote "$staged"
[[ $(cat "$root/shared/active-volumes") != "$volumes" ]]
[[ $(psql_fixture -Atc 'SELECT full_name FROM participant_cards') == 'Fixture Captain' ]]
[[ -f $root/shared/mail-paused ]]
[[ $(psql_fixture -Atc "SELECT state FROM registration_mail WHERE last_error = 'RestoreReview'") == failed ]]
active exec -T api sh -ec 'test -s "$PUCON_RECEIPT_DIR/$1"' sh "$receipt"

cat >> "$root/shared/.env.production" <<'ENV'
PUCON_MAIL_ENABLED=true
PUCON_MAIL_DB_PASSWORD=fixture-mail-db-not-for-production
PUCON_SMTP_FROM_EMAIL=sender@example.invalid
PUCON_SMTP_FROM_NAME='PUCON Fixture'
PUCON_SMTP_HOST=127.0.0.1
PUCON_SMTP_PASSWORD=local-test-only
PUCON_SUPPORT_CONTACT=support@example.invalid
ENV
"$ops" resume-mail
[[ ! -e $root/shared/mail-paused ]]
[[ $(active --profile mail ps --status running --services mail) == mail ]]
[[ $(psql_fixture -Atc 'SELECT state FROM registration_mail') == failed ]]

old=20000101T000000Z-aabbccdd
mkdir "$root/backups/$old"
cp "$root/backups/$backup/SHA256SUMS" "$root/backups/$old/"
touch -d '8 days ago' "$root/backups/$old"
"$ops" backup >/dev/null
[[ ! -e $root/backups/$old ]]
[[ $(active --profile mail ps --status running --services mail) == mail ]]
"$ops" status

mkdir "$root/bin"
cat > "$root/bin/crontab" <<'CRON'
#!/usr/bin/env bash
if [[ $1 == -l ]]; then cat "$PUCON_FIXTURE_CRON"; else cat > "$PUCON_FIXTURE_CRON"; fi
CRON
chmod +x "$root/bin/crontab"
export PUCON_FIXTURE_CRON="$root/crontab"
printf '30 4 * * * /path/to/other-job\n' > "$PUCON_FIXTURE_CRON"
PATH="$root/bin:$PATH" "$ops" install-cron
PATH="$root/bin:$PATH" "$ops" install-cron
[[ $(grep -c '^# BEGIN PUCON BACKUP$' "$PUCON_FIXTURE_CRON") == 1 ]]
grep -Fq '/path/to/other-job' "$PUCON_FIXTURE_CRON"
grep -Fq '/scripts/production-db.sh scheduled' "$PUCON_FIXTURE_CRON"
printf '%s\n' 'Production preview, repeat deploy, paired restore, retention and cron checks passed.'
