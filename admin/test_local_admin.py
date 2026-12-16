"""Exercise the local admin HTTP boundaries with a fake database pool."""

import asyncio
from datetime import UTC, datetime
import json
import unittest

from local_admin import connection_hint, create_app
from asyncpg import InvalidAuthorizationSpecificationError, InvalidPasswordError

ORIGIN = "http://127.0.0.1:41735"
HOST = b"127.0.0.1:41735"


class FixturePool:
    def __init__(self):
        self.events = []

    async def execute(self, statement):
        if statement != "SELECT pucon_api.record_admin_session()":
            raise AssertionError("unexpected database command")
        self.events.append({"actor": "pucon_admin", "action": "session_opened", "occurred_at": datetime.now(UTC)})

    async def fetchrow(self, _statement):
        return {"actor": "pucon_admin", "database": "pucon-test"}

    async def fetch(self, _statement):
        return self.events


async def request(app, method, path, payload=None, *, origin=None, host=HOST, cookie=None):
    headers = [(b"host", host)]
    if origin:
        headers.append((b"origin", origin.encode()))
    if cookie:
        headers.append((b"cookie", cookie))
    if payload is not None:
        headers.append((b"content-type", b"application/json"))
    body = json.dumps(payload).encode() if payload is not None else b""
    route, _, query = path.partition("?")
    messages = []
    delivered = False

    async def send(message):
        messages.append(message)

    async def receive():
        nonlocal delivered
        if delivered:
            await asyncio.Event().wait()
        delivered = True
        return {"type": "http.request", "body": body, "more_body": False}

    await app({
        "type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"},
        "http_version": "1.1", "method": method, "scheme": "http", "path": route,
        "query_string": query.encode(), "root_path": "", "headers": headers,
        "client": ("127.0.0.1", 1), "server": ("127.0.0.1", 41735),
    }, receive, send)
    result = b"".join(message.get("body", b"") for message in messages)
    reply_headers = dict(messages[0]["headers"])
    if result and reply_headers.get(b"content-type", b"").startswith(b"application/json"):
        return messages[0]["status"], reply_headers, json.loads(result)
    return messages[0]["status"], reply_headers, result or None


class ConnectionHintTests(unittest.TestCase):
    def test_role_login_error_is_distinct_from_a_password_error(self):
        error = InvalidAuthorizationSpecificationError('role "pucon_admin" is not permitted to log in')
        self.assertIn("ALTER ROLE pucon_admin LOGIN", connection_hint(error))
        self.assertIn("--replace-password", connection_hint(InvalidPasswordError("password rejected")))

    def test_hba_error_does_not_echo_the_server_message(self):
        error = InvalidAuthorizationSpecificationError("no pg_hba.conf entry for fixture host")
        hint = connection_hint(error)
        self.assertIn("connection rule", hint)
        self.assertNotIn("fixture host", hint)


class AdminSessionTests(unittest.IsolatedAsyncioTestCase):
    async def test_page_urls_keep_private_api_separate(self):
        app = create_app(FixturePool(), 41735)
        for path in ("/", "/registrations", "/registrations/00000000-0000-0000-0000-000000000001",
                     "/participants", "/participants/00000000-0000-0000-0000-000000000001",
                     "/modules", "/discounts", "/audit"):
            with self.subTest(path=path):
                code, headers, html = await request(app, "GET", path)
                self.assertEqual(code, 200)
                self.assertEqual(headers[b"cache-control"], b"no-store")
                self.assertIn(b'id="dashboard" hidden', html)
        self.assertEqual((await request(app, "GET", "/registrations/not-a-uuid"))[0], 404)
        self.assertEqual((await request(app, "GET", "/api/reporting"))[0], 401)
        self.assertEqual((await request(app, "GET", "/api/participants"))[0], 401)

    async def test_private_session_lifecycle(self):
        pool = FixturePool()
        app = create_app(pool, 41735, "fixture-launch-token")
        self.assertEqual((await request(app, "GET", "/api/dashboard"))[0], 401)
        self.assertEqual((await request(app, "GET", "/", host=b"foreign.invalid"))[0], 400)
        self.assertEqual((await request(app, "POST", "/api/session", {"token": "fixture-launch-token"},
                                        origin="https://foreign.invalid"))[0], 403)
        self.assertEqual(pool.events, [])

        self.assertEqual((await request(app, "POST", "/api/session", {"token": "wrong"},
                                        origin=ORIGIN))[0], 401)
        code, headers, _ = await request(app, "POST", "/api/session", {"token": "fixture-launch-token"},
                                         origin=ORIGIN)
        self.assertEqual(code, 204)
        self.assertIn(b"HttpOnly", headers[b"set-cookie"])
        self.assertIn(b"SameSite=strict", headers[b"set-cookie"])
        self.assertEqual(headers[b"cache-control"], b"no-store")
        cookie = headers[b"set-cookie"].split(b";", 1)[0]
        self.assertEqual((await request(app, "POST", "/api/session", {"token": "fixture-launch-token"},
                                        origin=ORIGIN))[0], 401)

        code, _, data = await request(app, "GET", "/api/dashboard", cookie=cookie)
        self.assertEqual(code, 200)
        self.assertEqual([event["action"] for event in data["events"]], ["session_opened"])
        self.assertEqual((await request(app, "POST", "/api/logout", origin="https://foreign.invalid",
                                        cookie=cookie))[0], 403)
        self.assertEqual((await request(app, "POST", "/api/logout", origin=ORIGIN, cookie=cookie))[0], 204)
        self.assertEqual((await request(app, "GET", "/api/dashboard", cookie=cookie))[0], 401)


if __name__ == "__main__":
    unittest.main()
