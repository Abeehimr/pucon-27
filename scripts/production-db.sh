#!/usr/bin/env bash
set -Eeuo pipefail
shopt -s inherit_errexit
umask 077

root="${PUCON_PRODUCTION_ROOT:-$HOME/Documents/pucon-27}"
shared="$root/shared"
backups="$root/backups"
stages="$root/restores"
log="$root/logs/maintenance.log"
project="${PUCON_PRODUCTION_PROJECT:-pucon-production}"
env_file="$shared/.env.production"

fail() { printf '%s\n' "$*" >&2; exit 1; }
usage() {
    printf '%s\n' 'Usage: production-db.sh backup|list|logs|status|restore BACKUP|promote RESTORE|install-cron|admin-link|test-mail EMAIL|resume-mail'
}
[[ $project == pucon-production || $project =~ ^pucon-production-test-[a-f0-9]{8}$ ]] || fail 'Invalid production project.'
valid_id() { [[ $1 =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}$ ]]; }
valid_release() { [[ $1 =~ ^[a-f0-9]{12}-[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}$ ]]; }
new_id() { printf '%s-%s\n' "$(date -u +%Y%m%dT%H%M%SZ)" "$(python3 -c 'import secrets; print(secrets.token_hex(4))')"; }
note() { printf '%s %s\n' "$(date -Is)" "$*" >> "$log"; }
list_backups() {
    local item
    for item in "$backups"/*; do
        [[ -d $item && ! -L $item && -f $item/SHA256SUMS ]] && valid_id "${item##*/}" &&
            printf '%s\n' "${item##*/}"
    done
    return 0
}

action="${1:-}"
case "$action" in
    -h|--help|'') usage; exit 0 ;;
    list) list_backups; exit 0 ;;
    logs) [[ -f $log ]] || fail 'No maintenance log yet.'; tail -n 100 "$log"; exit 0 ;;
    status)
        printf 'Production release: %s\n' "$(readlink "$root/current" 2>/dev/null || printf 'not yet deployed')"
        printf 'Latest successful backup: %s\n' "$(list_backups | sort | tail -n 1)"
        printf 'Maintenance log: %s\n' "$log"
        if [[ -f $shared/mail-paused ]]; then printf 'Mail delivery is paused after a restore operation.\n'; fi
        if [[ -f $log ]]; then tail -n 3 "$log"; fi
        exit 0 ;;
    scheduled)
        [[ $(TZ=Asia/Karachi date +%H) == 03 ]] || exit 0 ;;
    backup|restore|promote|install-cron|apply-release|admin-link|test-mail|resume-mail) ;;
    *) usage >&2; exit 2 ;;
esac

install -d -m 700 "$shared" "$backups" "$stages" "$root/logs"
exec 9>"$shared/maintenance.lock"
if ! flock -n 9; then
    [[ $action != scheduled ]] || exit 0
    fail 'Another PUCON maintenance operation is running.'
fi
trap 'result=$?; if (( result )); then note "$action failed with status $result"; fi' EXIT

if [[ $action == install-cron ]]; then
    [[ -x $root/current/scripts/production-db.sh ]] || fail 'Deploy a release before installing cron.'
    [[ $root =~ ^/[a-zA-Z0-9._/-]+$ ]] || fail 'Use an absolute deployment path without spaces for cron.'
    existing=$(LC_ALL=C crontab -l 2>&1) || {
        [[ $existing == *'no crontab'* ]] || fail 'Could not read the existing crontab.'
        existing=''
    }
    {
        printf '%s\n' "$existing" | sed '/^# BEGIN PUCON BACKUP$/,/^# END PUCON BACKUP$/d'
        printf '# BEGIN PUCON BACKUP\n*/5 * * * * PUCON_PRODUCTION_ROOT=%s %s/current/scripts/production-db.sh scheduled >> %s/logs/maintenance.log 2>&1\n# END PUCON BACKUP\n' "$root" "$root" "$root"
    } | crontab -
    note 'Installed daily 03:00 Pakistan time backup'
    exit 0
fi

[[ -f $env_file && ! -L $env_file ]] || fail "Create $env_file from deploy/production.env.example."
[[ $(stat -c %a "$env_file") == 600 || $(stat -c %a "$env_file") == 400 ]] ||
    fail 'Set .env.production permissions to 600.'
export PUCON_ADMIN_DB_PASSWORD_FILE="$shared/admin-db-password"
export PUCON_MAIL_DB_PASSWORD_FILE="$shared/mail-db-password"
export PUCON_SMTP_PASSWORD_FILE="$shared/smtp-password"
export COMPOSE_PROJECT_NAME="$project"
release=''
preview=false
compose_base() {
    docker compose -p "$project" --profile mail --env-file "$env_file" --env-file "$release/runtime.env" \
        -f "$release/compose.yaml" -f "$release/compose.prod.yaml" "$@"
}
compose() {
    if [[ $preview == true ]]; then compose_base -f "$release/deploy/compose.preview.yaml" "$@"
    else compose_base "$@"; fi
}
config_environment() {
    compose_base config --environment | python3 -c '
import sys
key = sys.argv[1] + "="
print(next((line.rstrip("\n")[len(key):] for line in sys.stdin if line.startswith(key)), ""))' "$1"
}
select_release() {
    release=$1
    [[ -f $release/runtime.env ]] || fail 'The release configuration is missing.'
    site_host=$(config_environment PUCON_API_HOST)
    if [[ -z $site_host ]]; then preview=true
    elif [[ $site_host == pucon.pucit.edu.pk ]]; then preview=false
    else fail 'Set an empty hostname for preview or pucon.pucit.edu.pk for HTTPS.'; fi
}
freeze_routing() {
    local port network proxy_ip
    port=$(config_environment PUCON_PREVIEW_PORT)
    network=$(config_environment PUCON_PROXY_NETWORK)
    proxy_ip=$(config_environment PUCON_TRUSTED_PROXY_IP)
    [[ ${port:-18080} =~ ^[0-9]{1,5}$ && ${network:-pucon-proxy} =~ ^[a-zA-Z0-9_.-]+$ &&
       $proxy_ip =~ ^[0-9a-fA-F.:]*$ ]] || fail 'Invalid preview port, proxy network or Caddy address.'
    port=${port:-18080}
    (( 10#$port >= 1024 && 10#$port <= 65535 )) || fail 'Choose a preview port between 1024 and 65535.'
    printf 'PUCON_API_HOST=%s\nPUCON_PREVIEW_PORT=%s\nPUCON_PROXY_NETWORK=%s\nPUCON_TRUSTED_PROXY_IP=%s\n' \
        "$site_host" "$port" "${network:-pucon-proxy}" "$proxy_ip" >> "$release/runtime.env"
}
load_volumes() {
    local state=$1
    read -r PUCON_POSTGRES_VOLUME PUCON_RECEIPTS_VOLUME < "$state"
    [[ $PUCON_POSTGRES_VOLUME =~ ^$project[-_][a-zA-Z0-9_-]+$ &&
       $PUCON_RECEIPTS_VOLUME =~ ^$project[-_][a-zA-Z0-9_-]+$ &&
       $PUCON_POSTGRES_VOLUME != "$PUCON_RECEIPTS_VOLUME" ]] || fail 'Invalid PUCON volume state.'
    export PUCON_POSTGRES_VOLUME PUCON_RECEIPTS_VOLUME
    docker volume inspect "$PUCON_POSTGRES_VOLUME" "$PUCON_RECEIPTS_VOLUME" >/dev/null || fail 'An active PUCON volume is missing.'
}
current_release() {
    [[ -L $root/current ]] || fail 'No verified production release is installed.'
    local target
    target=$(readlink -f "$root/current")
    [[ $target == "$root/releases/"* ]] && valid_release "${target##*/}" || fail 'Invalid current release.'
    select_release "$target"
    load_volumes "$shared/active-volumes"
}
credentials() {
    db_password=$(config_environment PUCON_DB_PASSWORD)
    public_password=$(config_environment PUCON_PUBLIC_DB_PASSWORD)
    admin_password=$(config_environment PUCON_ADMIN_DB_PASSWORD)
    [[ ${#db_password} -ge 16 && ${#public_password} -ge 16 && ${#admin_password} -ge 16 ]] ||
        fail 'Set distinct database passwords of at least 16 characters.'
    [[ $db_password != "$public_password" && $db_password != "$admin_password" && $public_password != "$admin_password" ]] ||
        fail 'Use different owner, API, and admin database passwords.'
    local card_digest card_encryption db_name admin_db
    card_digest=$(config_environment PUCON_CARD_DIGEST_KEY)
    card_encryption=$(config_environment PUCON_CARD_ENCRYPTION_KEY)
    [[ ${#card_digest} -ge 32 && ${#card_encryption} -ge 32 ]] || fail 'Set both card keys to at least 32 characters.'
    db_name=$(config_environment PUCON_DB_NAME)
    admin_db=$(config_environment PUCON_ADMIN_DB_NAME)
    [[ ${db_name:-pucon} == pucon && ${admin_db:-pucon} == pucon ]] || fail 'The production database name is pucon.'
}
write_secret() {
    local temporary
    temporary=$(mktemp "$shared/.password-XXXXXXXX")
    printf '%s\n' "$2" > "$temporary"
    chmod 0444 "$temporary"
    mv -f "$temporary" "$1"
}
psql_db() {
    compose exec -T -e PUCON_MAIL_DB_PASSWORD db sh -ec 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 "$@"' sh "$@"
}
provision_roles() {
    # PostgreSQL quotes passwords before evaluating the role DDL.
    PUCON_PUBLIC_DB_PASSWORD="$public_password" PUCON_ADMIN_DB_PASSWORD="$admin_password" "$@" <<'SQL'
\getenv api_password PUCON_PUBLIC_DB_PASSWORD
\getenv admin_password PUCON_ADMIN_DB_PASSWORD
SELECT format('CREATE ROLE %I NOLOGIN', role_name)
FROM (VALUES ('pucon_public'), ('pucon_admin'), ('pucon_mail')) AS roles(role_name)
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) \gexec
SELECT format('ALTER ROLE pucon_public LOGIN PASSWORD %L', :'api_password') \gexec
SELECT format('ALTER ROLE pucon_admin LOGIN PASSWORD %L', :'admin_password') \gexec
SQL
}
provision_production_roles() {
    compose exec -T -e PUCON_PUBLIC_DB_PASSWORD -e PUCON_ADMIN_DB_PASSWORD db sh -ec \
        'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'
}
run_migrations() {
    PGPASSWORD="$db_password" compose run -T --rm --no-deps -e PGUSER=pucon -e PGPASSWORD api python -m migrate
}

mail_enabled() {
    local enabled
    enabled=$(config_environment PUCON_MAIL_ENABLED)
    [[ $enabled == true ]]
}

mail_secrets() {
    local mail_db_password=$1 smtp_password
    smtp_password=$(config_environment PUCON_SMTP_PASSWORD)
    [[ ${#mail_db_password} -ge 16 &&
       $mail_db_password != "$db_password" && $mail_db_password != "$public_password" &&
       $mail_db_password != "$admin_password" && -n $smtp_password && $mail_db_password != "$smtp_password" ]] ||
        fail 'Set a distinct mail database password and an SMTP app password in .env.production.'
    write_secret "$PUCON_MAIL_DB_PASSWORD_FILE" "$mail_db_password"
    write_secret "$PUCON_SMTP_PASSWORD_FILE" "$smtp_password"
}

start_mail() {
    local mail_db_password
    mail_db_password=$(config_environment PUCON_MAIL_DB_PASSWORD)
    mail_secrets "$mail_db_password"
    PUCON_MAIL_DB_PASSWORD="$mail_db_password" psql_db <<'SQL'
\getenv mail_password PUCON_MAIL_DB_PASSWORD
SELECT format('ALTER ROLE pucon_mail LOGIN PASSWORD %L', :'mail_password') \gexec
SQL
    compose run -T --rm --no-deps mail python -m mail_worker --check
    compose up -d --no-deps --no-build --wait --force-recreate mail
}

backup_id=''
paused=()
resume_writers() {
    if (( ${#paused[@]} )); then compose up -d --no-deps --no-build --wait "${paused[@]}" >&2; fi
}
validate_receipts() {
    python3 - "$1" <<'PY'
import re
import sys
import tarfile

with tarfile.open(sys.argv[1], "r:gz") as archive:
    names = set()
    for entry in archive:
        if entry.name == "." and entry.isdir():
            continue
        name = entry.name.removeprefix("./")
        if not entry.isfile() or name in names or not re.fullmatch(r"[a-f0-9]{32}\.(?:jpg|png|webp)", name):
            raise SystemExit("Unexpected object in receipt archive.")
        names.add(name)
    for name in sorted(names):
        print(name)
PY
}
check_receipt_references() {
    local available=$1
    shift
    "$@" -Atc 'SELECT receipt_reference FROM registration_payments' | LC_ALL=C sort -u |
        LC_ALL=C comm -23 - "$available" | python3 -c 'import sys; sys.exit("Backup is missing a registered receipt.") if sys.stdin.readline() else None'
}
prune_backups() {
    local backup
    while IFS= read -r -d '' backup; do
        valid_id "${backup##*/}" && [[ -f $backup/SHA256SUMS ]] || continue
        rm -rf -- "$backup"
    done < <(find "$backups" -mindepth 1 -maxdepth 1 -type d -mmin +10079 -print0)
}
take_backup() (
    local keep_paused=${1:-false} id temporary completed=false running
    id=$(new_id)
    temporary=$(mktemp -d "$backups/.incomplete-$id-XXXXXXXX")
    trap '
        result=$?
        rm -rf -- "$temporary"
        if [[ $completed != true || $keep_paused != true ]]; then resume_writers || result=1; fi
        exit "$result"
    ' EXIT
    # Read the mounted pair before dumping so an interrupted promotion cannot mix volumes.
    local database api
    database=$(compose ps -q db)
    api=$(compose ps -a -q api)
    [[ -n $database && -n $api ]] || fail 'The active database or API container is missing.'
    [[ $(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' "$database") == "$PUCON_POSTGRES_VOLUME" &&
       $(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/pucon/receipts"}}{{.Name}}{{end}}{{end}}' "$api") == "$PUCON_RECEIPTS_VOLUME" ]] ||
        fail 'The mounted volumes differ from the active state. Reconcile the interrupted operation first.'
    running=$(compose ps --status running --services)
    local service
    while IFS= read -r service; do
        if [[ $service == api || $service == admin || $service == mail ]]; then paused+=("$service"); fi
    done <<< "$running"
    if (( ${#paused[@]} )); then compose stop "${paused[@]}" >&2; fi
    compose exec -T db sh -ec 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump -h 127.0.0.1 -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$temporary/database.dump"
    compose exec -T db pg_restore --list < "$temporary/database.dump" > /dev/null
    docker run --rm --network none --user 10001:10001 \
        --mount "type=volume,source=$PUCON_RECEIPTS_VOLUME,target=/receipts,readonly" \
        postgres:17 tar -C /receipts --exclude='./.receipt-*' -czf - . > "$temporary/receipts.tar.gz"
    validate_receipts "$temporary/receipts.tar.gz" > "$temporary/receipt-index"
    check_receipt_references "$temporary/receipt-index" psql_db
    rm -- "$temporary/receipt-index"
    psql_db -Atc 'SELECT version FROM schema_migrations ORDER BY version' > "$temporary/migrations"
    printf '%s\n' "${release##*/}" > "$temporary/release"
    (cd "$temporary" && sha256sum database.dump receipts.tar.gz migrations release > SHA256SUMS)
    mv -T "$temporary" "$backups/$id"
    completed=true
    note "Backup completed $id"
    prune_backups
    printf '%s\n' "$id"
)

readiness() {
    if [[ $preview == true ]]; then
        local port
        port=$(config_environment PUCON_PREVIEW_PORT)
        curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:${port:-18080}/" >/dev/null || return
        compose exec -T api python -c 'import json; from urllib.request import urlopen; assert json.load(urlopen("http://127.0.0.1:8000/api/modules", timeout=8))'
    else
        curl --fail --silent --show-error --max-time 10 "https://$site_host/" >/dev/null || return
        curl --fail --silent --show-error --max-time 10 "https://$site_host/api/modules" |
            python3 -c 'import json,sys; assert json.load(sys.stdin)'
    fi
}

apply_release() {
    local id=$1 mode=${2:-} target="$root/releases/$1"
    local original='' current_backup=''
    valid_release "$id" || fail 'Invalid release identifier.'
    if [[ $mode == --initialize ]]; then
        [[ ! -e $root/current && ! -e $shared/active-volumes ]] || fail 'Production already exists.'
        [[ $preview == true ]] || fail 'Initialize the IP preview first.'
        local port
        port=$(config_environment PUCON_PREVIEW_PORT)
        if [[ ! -f $shared/initializing ]]; then
            python3 - "${port:-18080}" <<'PYTHON'
import socket
import sys

with socket.socket() as check:
    try:
        check.bind(("0.0.0.0", int(sys.argv[1])))
    except (OSError, OverflowError, ValueError):
        raise SystemExit("Choose an available PUCON preview port.") from None
PYTHON
        fi
        export PUCON_POSTGRES_VOLUME="${project}_postgres" PUCON_RECEIPTS_VOLUME="${project}_receipts"
        if [[ ! -f $shared/initializing ]]; then
            for volume in "$PUCON_POSTGRES_VOLUME" "$PUCON_RECEIPTS_VOLUME"; do
                if docker volume inspect "$volume" >/dev/null 2>&1; then fail "Existing volume $volume. Initialization stopped."; fi
            done
            touch "$shared/initializing"
        fi
    else
        original=$release
    fi
    select_release "$target"
    freeze_routing
    credentials
    if [[ $preview == false ]]; then
        local proxy_ip network caddy_id actual_ip
        proxy_ip=$(config_environment PUCON_TRUSTED_PROXY_IP)
        network=$(config_environment PUCON_PROXY_NETWORK)
        network=${network:-pucon-proxy}
        [[ -n $proxy_ip ]] || fail "Set PUCON_TRUSTED_PROXY_IP to the address of server-gateway/caddy on $network."
        caddy_id=$(docker ps -q --filter label=com.docker.compose.project=server-gateway --filter label=com.docker.compose.service=caddy) ||
            fail 'Could not find running containers for server-gateway/caddy.'
        [[ -n $caddy_id ]] || fail 'No running server-gateway/caddy container found.'
        [[ $caddy_id =~ ^[0-9a-f]+$ ]] || fail 'Expected exactly one running server-gateway/caddy container.'
        actual_ip=$(docker inspect --format "{{with index .NetworkSettings.Networks \"$network\"}}{{.IPAddress}}{{end}}" "$caddy_id") ||
            fail 'Could not inspect the running server-gateway/caddy container.'
        [[ -n $actual_ip ]] || fail "server-gateway/caddy has no IP address on $network. Check its network attachment."
        [[ $actual_ip == "$proxy_ip" ]] ||
            fail "server-gateway/caddy is at $actual_ip on $network, which does not match PUCON_TRUSTED_PROXY_IP."
    fi
    compose config --quiet
    compose build frontend api admin
    if [[ $mode == --initialize ]]; then
        write_secret "$PUCON_ADMIN_DB_PASSWORD_FILE" "$admin_password"
        compose up -d --wait db
        run_migrations
        provision_roles provision_production_roles
    else
        select_release "$original"
        current_backup=$(take_backup true)
        printf 'Pre-deploy backup: %s\n' "$current_backup"
        select_release "$target"
        write_secret "$PUCON_ADMIN_DB_PASSWORD_FILE" "$admin_password"
        run_migrations
    fi
    if ! compose up -d --no-deps --no-build --wait frontend api admin || ! readiness; then
        compose stop api admin >&2 || true
        fail "Release checks failed. Pre-deploy backup: ${current_backup:-first install}."
    fi
    printf '%s %s\n' "$PUCON_POSTGRES_VOLUME" "$PUCON_RECEIPTS_VOLUME" > "$shared/.active-volumes-new"
    mv -f "$shared/.active-volumes-new" "$shared/active-volumes"
    ln -s "$target" "$root/.current-$id"
    mv -Tf "$root/.current-$id" "$root/current"
    rm -f "$shared/initializing"
    note "Verified and activated $id"
    printf 'Active release: %s\n' "$id"
    if [[ ! -f $shared/mail-paused ]] && mail_enabled; then start_mail; fi
}

stage_psql() {
    docker exec -i -e PUCON_PUBLIC_DB_PASSWORD -e PUCON_ADMIN_DB_PASSWORD "$restore_container" \
        sh -ec 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -h 127.0.0.1 -U pucon -d pucon -v ON_ERROR_STOP=1 "$@"' sh "$@"
}
restore_backup() (
    local id=$1 backup="$backups/$1" restore_id database_volume receipt_volume temporary complete=false
    valid_id "$id" && [[ -d $backup && ! -L $backup ]] || fail 'Choose a verified backup ID from list.'
    (cd "$backup" && sha256sum --strict --check SHA256SUMS)
    restore_id=$(new_id)
    database_volume="$project-restore-$restore_id-db"
    receipt_volume="$project-restore-$restore_id-receipts"
    restore_container="$project-restore-$restore_id"
    temporary=$(mktemp -d "$stages/.pending-XXXXXXXX")
    trap '
        result=$?
        docker rm -f "$restore_container" >/dev/null 2>&1 || true
        if [[ $complete != true ]]; then docker volume rm "$database_volume" "$receipt_volume" >/dev/null 2>&1 || true; fi
        rm -rf -- "$temporary"
        exit "$result"
    ' EXIT
    validate_receipts "$backup/receipts.tar.gz" > "$temporary/receipt-index"
    local migration
    while IFS= read -r migration; do
        [[ $migration =~ ^[0-9]{3}_[a-z0-9_]+$ && -f $release/backend/migrations/$migration.sql ]] ||
            fail 'The backup contains a migration unknown to the active release.'
    done < "$backup/migrations"
    docker volume create --label "com.docker.compose.project=$project" --label com.docker.compose.volume=postgres "$database_volume" > /dev/null
    docker volume create --label "com.docker.compose.project=$project" --label com.docker.compose.volume=receipts "$receipt_volume" > /dev/null
    POSTGRES_PASSWORD="$db_password" docker run -d --name "$restore_container" --network none \
        -e POSTGRES_PASSWORD -e POSTGRES_USER=pucon -e POSTGRES_DB=pucon \
        --mount "type=volume,source=$database_volume,target=/var/lib/postgresql/data" postgres:17 >/dev/null
    local count
    for ((count=0; count<60; count++)); do
        if stage_psql -Atc 'SELECT 1' >/dev/null 2>&1; then break; fi
        sleep 1
    done
    [[ $count -lt 60 ]] || fail 'Restore database did not become ready.'
    provision_roles stage_psql
    docker exec -i "$restore_container" sh -ec 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_restore --single-transaction --exit-on-error -h 127.0.0.1 -U pucon -d pucon' < "$backup/database.dump"
    docker run --rm -i --network none --mount "type=volume,source=$receipt_volume,target=/receipts" postgres:17 \
        sh -ec 'tar --numeric-owner --same-owner --same-permissions -xzf - -C /receipts; chown 10001:10001 /receipts; chmod 0700 /receipts' < "$backup/receipts.tar.gz"
    check_receipt_references "$temporary/receipt-index" stage_psql
    stage_psql -Atc 'SELECT version FROM schema_migrations ORDER BY version' | diff - "$backup/migrations"
    printf '%s %s\n' "$database_volume" "$receipt_volume" > "$temporary/volumes"
    printf '%s\n' "$id" > "$temporary/backup"
    rm -- "$temporary/receipt-index"
    docker rm -f "$restore_container" >/dev/null
    mv -T "$temporary" "$stages/$restore_id"
    complete=true
    note "Verified separate restore $restore_id"
    printf 'Staged restore: %s\n' "$restore_id"
)

promote_restore() {
    local id=$1 staged="$stages/$1" rescue old_state="$shared/active-volumes"
    valid_id "$id" && [[ -d $staged && ! -L $staged ]] || fail 'Invalid staged restore ID.'
    [[ ! -f $staged/promoted ]] || fail 'That restore was already promoted.'
    printf 'Type PROMOTE to switch production to %s: ' "$id"
    local answer
    read -r answer
    [[ $answer == PROMOTE ]] || fail 'Promotion cancelled.'
    (load_volumes "$staged/volumes")
    rescue=$(take_backup true)
    printf 'Pre-promotion backup: %s\n' "$rescue"
    touch "$shared/mail-paused"
    cp "$old_state" "$staged/previous-volumes"
    compose stop frontend api admin db
    local ok=false
    if (
        load_volumes "$staged/volumes" &&
        compose up -d --wait db &&
        run_migrations &&
        psql_db -c "UPDATE public.registration_mail SET state = 'failed', last_error = 'RestoreReview' WHERE state IN ('queued', 'sending')" &&
        compose up -d --no-deps --no-build --wait frontend api admin &&
        readiness
    ); then
        cp "$staged/volumes" "$shared/.active-volumes-new"
        mv -f "$shared/.active-volumes-new" "$old_state"
        touch "$staged/promoted"
        note "Promoted restore $id"
        ok=true
    fi
    if [[ $ok == false ]]; then
        load_volumes "$old_state"
        compose stop frontend api admin db || true
        compose up -d --wait db
        compose up -d --no-deps --no-build --wait frontend api admin
        fail 'Restore did not pass health checks. Previous volumes are active.'
    fi
}

if [[ $action == apply-release ]]; then
    [[ $# -ge 2 && $# -le 3 ]] || fail 'Specify a release and optional --initialize.'
    if [[ ${3:-} == --initialize ]]; then
        valid_release "$2" || fail 'Invalid release identifier.'
        select_release "$root/releases/$2"
    elif [[ -z ${3:-} ]]; then current_release
    else fail 'Unknown release option.'; fi
    apply_release "$2" "${3:-}"
    exit 0
fi
current_release
case "$action" in
    backup) take_backup ;;
    admin-link) compose exec -T admin python local_admin.py --launch-link ;;
    test-mail)
        [[ $# -eq 2 ]] || { usage >&2; exit 2; }
        credentials
        mail_db_password=$(config_environment PUCON_MAIL_DB_PASSWORD)
        mail_secrets "$mail_db_password"
        compose run -T --rm --no-deps mail python -m mail_worker --test "$2"
        ;;
    resume-mail)
        mail_enabled || fail 'Set PUCON_MAIL_ENABLED=true in .env.production.'
        credentials
        start_mail
        rm -f -- "$shared/mail-paused"
        note 'Mail delivery resumed'
        ;;
    scheduled)
        day=$(TZ=Asia/Karachi date +%F)
        if [[ ! -f $shared/latest-cron-day ]] || [[ $(cat "$shared/latest-cron-day") != "$day" ]]; then
            take_backup
            printf '%s\n' "$day" > "$shared/latest-cron-day"
        fi ;;
    restore|promote)
        [[ $# -eq 2 ]] || { usage >&2; exit 2; }
        credentials
        if [[ $action == restore ]]; then restore_backup "$2"; else promote_restore "$2"; fi ;;
esac
