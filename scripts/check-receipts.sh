#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker info --format '{{.ServerVersion}}' >/dev/null
run_dir=$(mktemp -d)
suffix=$(basename "$run_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]')
compose=(docker compose -p "pucon-receipts-check-$suffix" -f compose.yaml -f compose.cards-test.yaml -f compose.cards-check.yaml)

cleanup() {
    local status=$?
    if (( status != 0 )); then
        "${compose[@]}" logs --no-color --tail 80 api >&2 || true
    fi
    "${compose[@]}" down --volumes || true
    rmdir "$run_dir" || true
    return "$status"
}
trap cleanup EXIT

"${compose[@]}" up --build --wait --wait-timeout 120
"${compose[@]}" exec -T api python - <<'PY'
import io
import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from PIL import Image

from receipts import MAX_RECEIPT_BYTES, remove_receipt, store_receipt, validate_receipt

directory = Path(os.environ["PUCON_RECEIPT_DIR"])
before = set(directory.iterdir())
output = io.BytesIO()
Image.new("RGB", (100, 60), "white").save(output, format="PNG")
payload = output.getvalue()


def request(path, data=None, content_type=None):
    headers = {"Content-Type": content_type} if content_type else {}
    try:
        response = urlopen(Request("http://127.0.0.1:8000" + path, data=data, headers=headers), timeout=5)
    except HTTPError as error:
        response = error
    with response:
        return response.status, response.headers, json.load(response)


status, headers, result = request("/api/receipts/validate", payload, "image/png")
assert status == 200 and headers["Cache-Control"] == "no-store"
assert result == dict(content_type="image/png", width=100, height=60, size_bytes=len(payload))
assert request("/api/receipts/validate", payload, "image/jpeg")[0] == 415
assert request("/api/receipts/validate", b"not an image", "image/png")[0] == 422
assert request("/api/receipts/validate", bytes(MAX_RECEIPT_BYTES), "image/png")[0] == 413
assert set(directory.iterdir()) == before

reference = store_receipt(directory, validate_receipt(payload, "image/png"))
try:
    assert (directory / reference).read_bytes() == payload
    assert request("/receipts/" + reference)[0] == 404
finally:
    remove_receipt(directory, reference)
assert set(directory.iterdir()) == before
print("Receipt API validation, private volume and cleanup checks passed.")
PY
