from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from uuid import UUID

from fastapi import HTTPException

from local_admin import AdminSessions, create_app
from registrations import read_receipt
from test_local_admin import FixturePool, ORIGIN, request


class RegistrationPool(FixturePool):
    def __init__(self):
        super().__init__()
        self.writes = []

    async def execute(self, statement, *arguments):
        if not arguments:
            return await super().execute(statement)
        self.writes.append((statement, arguments))


class ReceiptTests(unittest.TestCase):
    def test_receipt_file_cannot_use_traversal_or_symlinks(self):
        with TemporaryDirectory() as temp:
            directory = Path(temp)
            name = "a" * 32 + ".png"
            (directory / name).write_bytes(b"fixture image")
            self.assertEqual(read_receipt(directory, name), (b"fixture image", "image/png"))
            link = "b" * 32 + ".png"
            (directory / link).symlink_to(directory / name)
            for invalid in (link, "../" + name, "unknown.png"):
                with self.subTest(invalid=invalid), self.assertRaises(HTTPException):
                    read_receipt(directory, invalid)

    def test_server_tokens_are_single_use_and_expire(self):
        session = AdminSessions()
        first = session.issue()
        self.assertTrue(session.redeem(first))
        self.assertFalse(session.redeem(first))
        second = session.issue()
        session.launch_until = 0
        self.assertFalse(session.redeem(second))


class RegistrationSessionTests(unittest.IsolatedAsyncioTestCase):
    async def test_payment_route_requires_session_and_exact_origin(self):
        pool = RegistrationPool()
        app = create_app(pool, 41735, "fixture")
        entry = UUID("9b3e6915-fc15-4092-b187-0ce19eb11c07")
        path = f"/api/registrations/{entry}/payment"
        receipt_path = f"/api/registrations/{entry}/receipt"
        details = dict(transfer_reference="REF1", sender_name="Sender", amount_paisa=10000)
        self.assertEqual((await request(app, "GET", receipt_path))[0], 401)
        self.assertEqual((await request(app, "PUT", path, details, origin=ORIGIN))[0], 401)
        _, headers, _ = await request(app, "POST", "/api/session", {"token": "fixture"}, origin=ORIGIN)
        cookie = headers[b"set-cookie"].split(b";", 1)[0]
        self.assertEqual((await request(app, "PUT", path, details, origin="https://foreign.invalid", cookie=cookie))[0], 403)
        self.assertEqual(pool.writes, [])
        self.assertEqual((await request(app, "PUT", path, details, origin=ORIGIN, cookie=cookie))[0], 204)
        self.assertEqual(pool.writes[0][1], (entry, "REF1", "Sender", 10000))
        self.assertIn("pucon_api.correct_payment", pool.writes[0][0])
        status_path = f"/api/registrations/{entry}/status"
        self.assertEqual((await request(app, "POST", status_path, {"operation": "reverse", "reason": "Fixture"},
                                        origin=ORIGIN, cookie=cookie))[0], 204)
        self.assertEqual(pool.writes[1][1], (entry, "reverse", "Fixture"))
        self.assertEqual((await request(app, "GET", receipt_path, cookie=cookie))[0], 404)


if __name__ == "__main__":
    unittest.main()
