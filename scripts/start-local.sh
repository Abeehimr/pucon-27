#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

admin_args=()
case "${1:-}" in
    --replace-password) admin_args+=(--replace-password) ;;
    -h|--help)
        printf 'Usage: %s [--replace-password]\n' "$0"
        printf 'Run the public preview and private admin until Ctrl+C. Run again to restart.\n'
        exit 0 ;;
    '') ;;
    *) printf 'Unknown option: %s\n' "$1" >&2; exit 2 ;;
esac

for dependency in docker npm python3 uv; do
    command -v "$dependency" >/dev/null || { printf 'Required command missing: %s\n' "$dependency" >&2; exit 1; }
done

export PUCON_DB_NAME=pucon_cards_test PUCON_DB_TUNNEL_PORT=55432 PUCON_API_PORT=8000
compose=(docker compose --env-file scripts/fixtures.env -p pucon-cards-test
         -f compose.yaml -f compose.admin-tunnel.yaml)
database=("${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U pucon -d "$PUCON_DB_NAME")

"${compose[@]}" up -d --build --wait
"${compose[@]}" exec -T api python -m migrate

if [[ $("${database[@]}" -Atc 'SELECT EXISTS (SELECT FROM participant_cards)') == f ]]; then
    "${compose[@]}" exec -T api python - < scripts/seed-participant-cards.py
fi
if [[ $("${database[@]}" -Atc "SELECT rolcanlogin FROM pg_roles WHERE rolname = 'pucon_admin'") != t || ${#admin_args[@]} -gt 0 ]]; then
    printf 'Set a PostgreSQL password for the local admin role.\n'
    "${compose[@]}" exec db psql -v ON_ERROR_STOP=1 -U pucon -d "$PUCON_DB_NAME" \
        -c '\password pucon_admin' -c 'ALTER ROLE pucon_admin LOGIN'
fi

PUCON_API_ORIGIN=http://127.0.0.1:8000 npm run build:local
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist-local &
preview=$!
trap 'kill "$preview" 2>/dev/null || true; wait "$preview" 2>/dev/null || true' EXIT
sleep 0.3
if ! kill -0 "$preview" 2>/dev/null; then
    printf 'Public preview failed to start. Check whether port 4173 is already in use.\n' >&2
    exit 1
fi

printf 'Public registration: http://127.0.0.1:4173/registration/\n'
uv run --no-project --with-requirements admin/requirements.txt python admin/local_admin.py \
    --db-port "$PUCON_DB_TUNNEL_PORT" --database "$PUCON_DB_NAME" "${admin_args[@]}"
