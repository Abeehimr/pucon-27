import unittest
from datetime import UTC, datetime

from pydantic import ValidationError

from local_admin import create_app
from settings import ModuleSettings, NewDiscount
from test_local_admin import FixturePool, ORIGIN, request


SETTINGS = {
    "is_open": True, "allow_repeat_entries": False, "allow_non_students": False, "min_team_size": 1, "max_team_size": 4,
    "min_semester": None, "max_semester": None,
    "deadline_pkt": "2027-01-02T16:30", "entry_cap": None,
    "fee_paisa": 100000, "fcit_discount_kind": "percentage", "fcit_discount_value": 1000,
}


class SettingsValidationTests(unittest.TestCase):
    def test_opening_and_bounds_validation(self):
        for overrides in (
            {"fee_paisa": None}, {"min_team_size": None}, {"min_team_size": 5},
            {"allow_repeat_entries": "false"}, {"allow_non_students": "false"}, {"max_semester": 9}, {"fcit_discount_kind": "fixed", "fcit_discount_value": 100000},
            {"deadline_pkt": "2027-01-02T16:30Z"},
        ):
            with self.subTest(overrides=overrides), self.assertRaises(ValidationError):
                ModuleSettings(**(SETTINGS | overrides))

    def test_deadline_has_pakistan_timezone_and_code_is_canonical(self):
        deadline = ModuleSettings(**SETTINGS).deadline()
        self.assertEqual(deadline.astimezone(UTC), datetime(2027, 1, 2, 11, 30, tzinfo=UTC))
        self.assertEqual(NewDiscount(code=" invite-10 ", kind="percentage", value=1000).code, "INVITE-10")

    def test_discounts_reject_negative_or_full_percentage(self):
        for value in (0, -1, 10000):
            with self.assertRaises(ValidationError):
                NewDiscount(code="INVITE10", kind="percentage", value=value)


class SettingsPool(FixturePool):
    def __init__(self):
        super().__init__()
        self.writes = []

    async def execute(self, statement, *args):
        if not args:
            return await super().execute(statement)
        self.writes.append((statement.strip(), args))

    async def fetch(self, statement):
        if "registration_modules" in statement:
            return [{"slug": "quiz-competition", "deadline_at": datetime(2027, 1, 2, 11, 30, tzinfo=UTC)}]
        return []


class SettingsSessionTests(unittest.IsolatedAsyncioTestCase):
    async def test_local_session_and_origin_required(self):
        pool = SettingsPool()
        app = create_app(pool, 41735, "fixture-launch-token")
        route = "/api/settings/modules/quiz-competition"
        self.assertEqual((await request(app, "GET", "/api/settings/modules"))[0], 401)
        self.assertEqual((await request(app, "PUT", route, SETTINGS, origin=ORIGIN))[0], 401)
        _, headers, _ = await request(app, "POST", "/api/session", {"token": "fixture-launch-token"},
                                     origin=ORIGIN)
        cookie = headers[b"set-cookie"].split(b";", 1)[0]
        self.assertEqual((await request(app, "PUT", route, SETTINGS, origin="https://foreign.invalid", cookie=cookie))[0], 403)
        self.assertEqual((await request(app, "PUT", route, SETTINGS | {"fee_paisa": None},
                                        origin=ORIGIN, cookie=cookie))[0], 422)
        self.assertEqual(pool.writes, [])
        status, _, modules = await request(app, "GET", "/api/settings/modules", cookie=cookie)
        self.assertEqual(status, 200)
        self.assertEqual(modules[0]["deadline_pkt"], "2027-01-02T16:30:00")
        self.assertEqual((await request(app, "PUT", route, SETTINGS, origin=ORIGIN, cookie=cookie))[0], 204)
        self.assertIs(pool.writes[0][1][-1], False)
        self.assertIn("pucon_api.update_module_settings", pool.writes[0][0])
        self.assertEqual(pool.writes[0][1][0], "quiz-competition")
        self.assertEqual((await request(app, "POST", "/api/settings/discounts", {"code": "sample-10",
            "kind": "percentage", "value": 1000}, origin=ORIGIN, cookie=cookie))[0], 201)
        self.assertEqual(pool.writes[1][1], ("SAMPLE-10", "percentage", 1000))
        self.assertEqual((await request(app, "POST", "/api/settings/discounts/SAMPLE-10/disable",
                                        origin=ORIGIN, cookie=cookie))[0], 204)
        self.assertEqual(pool.writes[2][1], ("SAMPLE-10",))


if __name__ == "__main__":
    unittest.main()
