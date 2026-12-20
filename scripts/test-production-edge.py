"""Check public responses, size limits and proxy identity in the disposable TLS stack."""

import asyncio
import json
import os
import ssl
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import asyncpg

from participant_cards import keyed_digest

origin = os.environ["PUCON_FIXTURE_API_ORIGIN"]
context = ssl.create_default_context(cafile=os.environ["PUCON_FIXTURE_TLS_CA"])


def fetch(path, body=None, headers=None):
    request = Request(origin + path, data=body, headers=headers or {})
    try:
        response = urlopen(request, context=context, timeout=8)
    except HTTPError as error:
        response = error
    with response:
        return response.status, response.headers, response.read()


status, headers, homepage = fetch("/")
assert status == 200 and b"PUCON" in homepage
assert "connect-src 'self'" in headers["Content-Security-Policy"]
assert headers["X-Content-Type-Options"] == "nosniff"
code, _, registration = fetch("/registration/")
assert code == 200 and f'data-registration-api="{origin}"'.encode() in registration
for path in ("/modules/quiz-competition/", "/modules/maze-solver/", "/modules/innovate-and-pitch/", "/highlights/", "/timeline/"):
    assert fetch(path)[0] == 200, path
for path in ("/never-a-page/", "/_headers", "/admin/", "/api/dashboard"):
    assert fetch(path)[0] == 404, path
assert b"Page not found" in fetch("/never-a-page/")[2]

status, _, response = fetch("/api/modules")
modules = json.loads(response)
assert status == 200 and len(modules) == 17 and all(row["availability"] == "closed" for row in modules)
# Wait for the edge's response before transmitting a body it can reject from the headers.
for path, size, content_type in (
    ("/api/receipts/validate", 1_000_001, "image/png"),
    ("/api/registrations", 1_250_001, "multipart/form-data"),
):
    assert fetch(path, b"", {
        "Content-Type": content_type, "Content-Length": str(size), "Expect": "100-continue",
    })[0] == 413, path

spoofed_ip = "192.0.2.23"
lookup = json.dumps(dict(module_slug="quiz-competition", id_number="0000000000001")).encode()
assert fetch("/api/participants/lookup", lookup, {
    "Content-Type": "application/json", "X-Forwarded-For": spoofed_ip,
})[0] == 409


async def verify_proxy():
    connection = await asyncpg.connect(timeout=5)
    try:
        assert set(await connection.fetchval("SELECT array_agg(client_digest) FROM participant_lookup_limits")) == {
            keyed_digest("lookup-client", os.environ["PUCON_FIXTURE_CLIENT_IP"]),
        }
    finally:
        await connection.close()


asyncio.run(verify_proxy())
print("Public HTTPS routes, 404, upload limits and trusted client address passed.")
