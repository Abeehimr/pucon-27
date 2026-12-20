#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker info --format '{{.ServerVersion}}' >/dev/null
run_dir=$(mktemp -d)
suffix=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')
export PUCON_API_IMAGE="pucon-registration-check:$suffix"
compose=(docker compose --env-file scripts/fixtures.env -p "pucon-registration-check-$suffix" -f compose.yaml -f compose.test.yaml)

cleanup() {
    local status=$?
    if (( status != 0 )); then
        "${compose[@]}" logs --no-color --tail 80 api db >&2 || true
    fi
    "${compose[@]}" down --volumes || true
    docker image rm "$PUCON_API_IMAGE" >/dev/null 2>&1 || true
    rm -f -- "$run_dir/smtp.pem"
    rmdir "$run_dir" || true
    return "$status"
}
trap cleanup EXIT

"${compose[@]}" up --build --wait --wait-timeout 120
"${compose[@]}" exec -T api python -m migrate
"${compose[@]}" exec -T api python - < scripts/seed-participant-cards.py
"${compose[@]}" exec -T api python - < scripts/test-registration-submission.py
openssl req -x509 -newkey rsa:2048 -noenc -days 1 -subj /CN=localhost \
    -addext 'subjectAltName=DNS:localhost' -keyout "$run_dir/smtp.pem" -out "$run_dir/smtp.pem" 2>/dev/null
chmod 0644 "$run_dir/smtp.pem"
"${compose[@]}" cp "$run_dir/smtp.pem" api:/tmp/pucon-fixture-smtp.pem
"${compose[@]}" exec -T -e SSL_CERT_FILE=/tmp/pucon-fixture-smtp.pem api python - < scripts/test-registration-mail.py
"${compose[@]}" exec -T api python - --quiz-upgrade < scripts/test-registration-submission.py
