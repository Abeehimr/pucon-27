import asyncio
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime
from io import StringIO
import csv
import unittest

from fastapi import HTTPException

from local_admin import create_app
from reporting import CSV_FIELDS, csv_record, csv_text, filters
from test_local_admin import FixturePool, ORIGIN, request


class ReportingFiltersTests(unittest.TestCase):
    def test_pakistan_date_filter_includes_the_entire_last_day(self):
        args = asyncio.run(filters(q=" Team ", since=date(2027, 1, 2), until=date(2027, 1, 2),
                                   institution=" College ", semester=3))
        self.assertEqual(args[0], "Team")
        self.assertEqual(args[3].astimezone(UTC), datetime(2027, 1, 1, 19, tzinfo=UTC))
        self.assertEqual(args[4].astimezone(UTC), datetime(2027, 1, 2, 19, tzinfo=UTC))
        self.assertEqual(args[6:], ("College", 3))
        with self.assertRaises(HTTPException):
            asyncio.run(filters(since=date(2027, 1, 3), until=date(2027, 1, 2)))

    def test_csv_text_and_fields(self):
        for value in ("=2+2", " +2", "@action", "\tcode", "\nvalue", "＝text"):
            self.assertEqual(csv_text(value), "'" + value)
        result = StringIO()
        writer = csv.writer(result, quoting=csv.QUOTE_ALL)
        writer.writerow(CSV_FIELDS)
        writer.writerow(csv_record(dict(
            id="fixture", module_slug="quiz-competition", team_name='=1, "two"',
            captain_name="A Captain", captain_email="a@example.invalid", status="pending",
            created_at=datetime(2027, 1, 1, 19, tzinfo=UTC), fee_paisa=100000,
            saving_paisa=1234, payable_paisa=98766, amount_paisa=98766, discount_source="code",
        )))
        row = next(csv.DictReader(StringIO(result.getvalue())))
        self.assertEqual(row["team_name"], "'=1, \"two\"")
        self.assertEqual(row["billed_pkr"], "987.66")
        self.assertEqual(row["registered_at_pkt"], "2027-01-02T00:00:00+05:00")
        self.assertFalse({"id_number", "receipt_reference"}.intersection(row))


class ReportingPool(FixturePool):
    def __init__(self):
        super().__init__()
        self.row = dict(id="fixture", module_slug="quiz-competition", team_name="Example team",
                        captain_name="A Captain", captain_email="a@example.invalid", status="pending",
                        created_at=datetime(2027, 1, 1, 19, tzinfo=UTC), fee_paisa=100000,
                        saving_paisa=0, payable_paisa=100000, amount_paisa=100000, discount_source=None)
        self.list_parameters = None
        self.export_parameters = None

    @asynccontextmanager
    async def acquire(self, timeout):
        yield self

    @asynccontextmanager
    async def transaction(self, **_kwargs):
        yield

    async def fetchrow(self, query, *args):
        self.summary_parameters = args
        return {"entries": 26}

    async def fetch(self, query, *args):
        if "LIMIT $10 OFFSET $11" in query:
            self.list_parameters = args
            return [self.row]
        return []

    async def cursor(self, query, *args):
        self.export_parameters = args
        yield self.row


class ReportingSessionTests(unittest.IsolatedAsyncioTestCase):
    async def test_private_report_and_csv_share_filter_parameters(self):
        pool = ReportingPool()
        app = create_app(pool, 41735, "reporting-fixture")
        self.assertEqual((await request(app, "GET", "/api/reporting"))[0], 401)
        self.assertEqual((await request(app, "GET", "/api/reporting/registrations.csv"))[0], 401)
        _, headers, _ = await request(app, "POST", "/api/session", {"token": "reporting-fixture"}, origin=ORIGIN)
        cookie = headers[b"set-cookie"].split(b";", 1)[0]
        query = "?module=quiz-competition&status=pending&since=2027-01-02"
        status, _, report = await request(app, "GET", "/api/reporting" + query + "&page=2", cookie=cookie)
        self.assertEqual(status, 200)
        self.assertEqual(report["page"], 2)
        self.assertEqual(pool.list_parameters[-2:], (25, 25))
        status, headers, data = await request(app, "GET", "/api/reporting/registrations.csv" + query, cookie=cookie)
        self.assertEqual(status, 200)
        self.assertEqual(headers[b"cache-control"], b"no-store")
        self.assertEqual(pool.summary_parameters, pool.export_parameters)
        self.assertEqual(pool.list_parameters[:-2], pool.export_parameters)
        self.assertIn(b'"Example team"', data)


if __name__ == "__main__":
    unittest.main()
