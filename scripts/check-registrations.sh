#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker info --format '{{.ServerVersion}}' >/dev/null
run_dir=$(mktemp -d)
suffix=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')
compose=(docker compose -p "pucon-registration-check-$suffix" -f compose.yaml -f compose.cards-test.yaml -f compose.cards-check.yaml)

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
"${compose[@]}" exec -T api python - < scripts/test-registration-submission.py
