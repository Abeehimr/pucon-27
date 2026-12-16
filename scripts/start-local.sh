#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

compose=(docker compose --env-file scripts/fixtures.env -p pucon-cards-test -f compose.yaml --profile local-admin)
case "${1:-}" in
    --admin-link)
        exec "${compose[@]}" exec -T admin python local_admin.py --launch-link ;;
    -h|--help)
        printf 'Usage: %s [--admin-link]\nWithout options, start both apps until Ctrl+C. Use --admin-link for a fresh link while they are running.\n' "$0"
        exit 0 ;;
    ''|--replace-password) ;;
    *) printf 'Unknown option: %s\n' "$1" >&2; exit 2 ;;
esac

for dependency in docker npm python3; do
    command -v "$dependency" >/dev/null || { printf 'Required command missing: %s\n' "$dependency" >&2; exit 1; }
done
docker info --format '{{.ServerVersion}}' >/dev/null

export PUCON_DB_NAME=pucon_cards_test PUCON_ADMIN_DB_NAME=pucon_cards_test PUCON_API_PORT=8000
secret_dir=$(mktemp -d)
export PUCON_ADMIN_DB_PASSWORD_FILE="$secret_dir/admin-password"
admin_password=$(python3 -c 'import secrets; print(secrets.token_hex(24))')
printf '%s\n' "$admin_password" > "$PUCON_ADMIN_DB_PASSWORD_FILE"
chmod 0444 "$PUCON_ADMIN_DB_PASSWORD_FILE"

cleanup() {
    "${compose[@]}" stop admin >/dev/null 2>&1 || true
    rm -f -- "$PUCON_ADMIN_DB_PASSWORD_FILE"
    rmdir -- "$secret_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

"${compose[@]}" up -d --build --wait db api
"${compose[@]}" exec -T api python -m migrate
database=("${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U pucon -d "$PUCON_DB_NAME")
if [[ $("${database[@]}" -Atc 'SELECT EXISTS (SELECT FROM participant_cards)') == f ]]; then
    "${compose[@]}" exec -T api python - < scripts/seed-participant-cards.py
fi
# The random fixture password is hexadecimal and goes through stdin.
printf "ALTER ROLE pucon_admin LOGIN PASSWORD '%s';\n" "$admin_password" | "${database[@]}"
unset admin_password
"${compose[@]}" up -d --build --wait --no-deps --force-recreate admin

PUCON_API_ORIGIN=http://127.0.0.1:8000 npm run build:local
printf 'Public registration: http://127.0.0.1:4173/registration/\nPrivate admin link: '
"${compose[@]}" exec -T admin python local_admin.py --launch-link
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist-local
