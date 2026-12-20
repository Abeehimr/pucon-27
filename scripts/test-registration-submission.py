"""Exercise registrations against a disposable registration Compose stack."""

import asyncio
from io import BytesIO
import json
import os
from pathlib import Path
import ssl
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

import asyncpg
from PIL import Image

from participant_cards import keyed_digest

assert os.environ.get("PGDATABASE") == "pucon_cards_test"
directory = Path(os.environ["PUCON_RECEIPT_DIR"])
base_url = os.getenv("PUCON_FIXTURE_API_ORIGIN", "http://127.0.0.1:8000")
ca_file = os.getenv("PUCON_FIXTURE_TLS_CA")
tls_context = ssl.create_default_context(cafile=ca_file) if ca_file else None
output = BytesIO()
Image.new("RGB", (80, 50), "white").save(output, "PNG")
receipt = output.getvalue()


def participant(number):
    return {
        "id_number": f"{number:013}",
        "details": None if number == 1 else {
            "full_name": f"Fixture Participant {number}",
            "email": f"person{number}@other.invalid",
            "phone": "03000000000",
            "semester": None,
        },
    }


def entry(roster, reference, paid=100000, total=100000):
    return {
        "module_slug": "quiz-competition",
        "team_name": "Fixture team",
        "members": [participant(number) for number in roster],
        "quoted_bill": {"fee_paisa": 100000, "saving_paisa": 100000 - total, "payable_paisa": total},
        "transfer_reference": reference,
        "sender_name": "Fixture Sender",
        "amount_paisa": paid,
    }


def post(payload, key=None, image=receipt):
    boundary = uuid4().hex
    body = b"".join((
        f'--{boundary}\r\nContent-Disposition: form-data; name="entry"\r\n\r\n'.encode(),
        json.dumps(payload).encode(),
        f'\r\n--{boundary}\r\nContent-Disposition: form-data; name="receipt"; filename="fixture.png"\r\n'
        'Content-Type: image/png\r\n\r\n'.encode(), image,
        f'\r\n--{boundary}--\r\n'.encode(),
    ))
    request = Request(base_url + "/api/registrations", data=body, headers={
        "Content-Type": f"multipart/form-data; boundary={boundary}",
        "Idempotency-Key": str(key or uuid4()),
    })
    try:
        response = urlopen(request, timeout=15, context=tls_context)
    except HTTPError as error:
        response = error
    with response:
        return response.status, json.load(response)


def quote_status(roster, name):
    ids = [f"{number:013}" for number in roster]
    check = Request(base_url + "/api/registration/quote", data=json.dumps({
        "module_slug": "quiz-competition", "id_number": ids[0], "email": "test@example.org",
        "participant_ids": ids, "team_name": name,
    }).encode(), headers={"Content-Type": "application/json"})
    try:
        with urlopen(check, timeout=5, context=tls_context) as response:
            return response.status
    except HTTPError as exc:
        return exc.code


async def verify():
    connection = await asyncpg.connect(timeout=5)
    assert await connection.fetchval("SELECT current_database()") == "pucon_cards_test"
    try:
        before = set(directory.iterdir())
        await connection.execute("""
            UPDATE module_settings SET is_open = true, fee_paisa = 100000,
                min_team_size = 1, max_team_size = 2, allow_non_students = false WHERE slug = 'web-hackathon'
        """)
        try:
            code, missing = await asyncio.to_thread(post, entry([2], "NO-TEAM") | {
                "module_slug": "web-hackathon", "team_name": None,
            })
            assert code == 422 and missing["code"] == "team_name", (code, missing)
            code, denied = await asyncio.to_thread(post, entry([2], "STUDENTS-ONLY") | {
                "module_slug": "web-hackathon",
            })
            assert code == 422 and denied["code"] == "roster_ineligible", (code, denied)
        finally:
            await connection.execute("""
                UPDATE module_settings SET is_open = false, fee_paisa = NULL, allow_non_students = true,
                    min_team_size = NULL, max_team_size = NULL WHERE slug = 'web-hackathon'
            """)
        code, changed = await asyncio.to_thread(post, entry([1, 2, 3], "TRANS-1"))
        assert code == 409 and changed["quote"]["payable_paisa"] == 90000, (code, changed)
        assert set(directory.iterdir()) == before

        first = entry([1, 2, 3], "TRANS-1", paid=90000, total=90000)
        key = uuid4()
        code, result = await asyncio.to_thread(post, first, key)
        assert code == 201 and result["status"] == "pending" and not result["amount_mismatch"], (code, result)
        assert result["participant_count"] == 3 and len(set(directory.iterdir()) - before) == 1
        assert await asyncio.to_thread(post, first, key) == (200, result)
        assert (await asyncio.to_thread(post, first | {"sender_name": "Different sender"}, key))[1]["code"] == "retry_conflict"

        for roster in ([2, 1, 3], [4, 2, 6]):
            status, blocked = await asyncio.to_thread(post, entry(roster, "OTHER"))
            assert status == 409 and "participant" in blocked["detail"], (status, blocked)
        assert await asyncio.to_thread(quote_status, [4, 2, 6], "Fixture team") == 409
        status, overlap = await asyncio.to_thread(post, entry([4, 5, 6], "trans- 1", paid=80000))
        assert status == 201 and overlap["amount_mismatch"] and overlap["duplicate_reference"], (status, overlap)
        assert await connection.fetchval("SELECT count(*) FROM registration_payment_review WHERE reference_reused") == 2

        files = set(directory.iterdir())
        await connection.execute("""
            CREATE FUNCTION reject_fixture_payment() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                IF NEW.transfer_reference = 'FAIL-STORE' THEN RAISE EXCEPTION 'fixture rollback'; END IF;
                RETURN NEW;
            END $$;
            CREATE TRIGGER reject_fixture BEFORE INSERT ON registration_payments
            FOR EACH ROW EXECUTE FUNCTION reject_fixture_payment();
        """)
        assert (await asyncio.to_thread(post, entry([7, 8, 9], "FAIL-STORE")))[0] == 503
        assert set(directory.iterdir()) == files
        for number in (7, 8, 9):
            assert not await connection.fetchval("SELECT EXISTS (SELECT 1 FROM participant_cards WHERE id_digest=$1)",
                                                 keyed_digest("participant", f"{number:013}"))
        assert (await asyncio.to_thread(post, entry([7, 8, 9], "TRANS-4"), None, b"not a PNG"))[0] == 422

        await connection.execute("UPDATE module_settings SET entry_cap=3 WHERE slug='quiz-competition'")
        left, right = await asyncio.gather(
            asyncio.to_thread(post, entry([10, 11, 12], "TRANS-5")),
            asyncio.to_thread(post, entry([13, 14, 15], "TRANS-6")),
        )
        assert sorted([left[0], right[0]]) == [201, 409], (left, right)
        assert (left if left[0] == 409 else right)[1]["code"] == "full"
        assert await connection.fetchval("SELECT count(*) FROM registrations") == 3
        assert len(set(directory.iterdir()) - before) == 3
        with urlopen(base_url + "/api/modules", timeout=5, context=tls_context) as response:
            quiz = next(row for row in json.load(response) if row["slug"] == "quiz-competition")
        assert quiz["availability"] == "full"
    finally:
        await connection.close()


async def verify_quiz_upgrade():
    # The mail fixture leaves three-person Quiz entries, including a confirmed team.
    connection = await asyncpg.connect(timeout=5)
    try:
        assert await connection.fetchval("SELECT current_database()") == "pucon_cards_test"
        # The preceding submission suite used this fixture client's entire minute of requests.
        await connection.execute("DELETE FROM participant_lookup_limits WHERE client_digest = $1",
                                 keyed_digest("lookup-client", "registration:127.0.0.1"))
        await connection.execute("""
            UPDATE module_settings SET min_team_size = 3, entry_cap = NULL
            WHERE slug = 'quiz-competition'
        """)
        snapshot = """
            SELECT r.id, r.status, m.position, m.participant_id, p.receipt_reference
            FROM registrations r JOIN registration_members m ON m.registration_id = r.id
            JOIN registration_payments p ON p.registration_id = r.id
            WHERE r.module_slug = 'quiz-competition' ORDER BY r.id, m.position
        """
        before = await connection.fetch(snapshot)
        assert any(row["status"] == "confirmed" for row in before)
        await connection.execute(Path("migrations/020_quiz_team_size.sql").read_text())
        assert await connection.fetch(snapshot) == before
        with urlopen(base_url + "/api/modules", timeout=5) as response:
            quiz = next(row for row in json.load(response) if row["slug"] == "quiz-competition")
        assert not quiz["allow_repeat_entries"]
        assert (quiz["min_team_size"], quiz["max_team_size"]) == (1, 3)
        for roster, error in (([21], "team_name"), ([21, 22, 23, 24], "roster_ineligible")):
            payload = entry(roster, "INVALID")
            if error == "team_name":
                payload["team_name"] = None
            status, result = await asyncio.to_thread(post, payload)
            assert status == 422 and result["code"] == error, (status, result)
        for roster in ([21], [22, 23], [24, 25, 26]):
            status, result = await asyncio.to_thread(post, entry(roster, f"QUIZ-{len(roster)}"))
            assert status == 201 and result["participant_count"] == len(roster), (status, result)

        await connection.execute("DELETE FROM participant_lookup_limits")
        async def submit(roster, name, slug="quiz-competition"):
            payload = entry(roster, str(uuid4())) | {"module_slug": slug, "team_name": name}
            return await asyncio.to_thread(post, payload)

        # Shared member with different captains. Only one concurrent write can win.
        race = await asyncio.gather(submit([30, 31], "Alpha"), submit([32, 31], "Beta"))
        assert sorted(status for status, _ in race) == [201, 409], race
        assert (await submit([34], "Fixture team"))[0] == 201
        assert (await submit([22, 33], "Gamma"))[0] == 409
        await connection.execute("""
            SELECT pucon_api.update_module_settings('quiz-competition', true, 1, 3, NULL, NULL,
                NULL, NULL, 100000, 'percentage', 1000, true, true)
        """)
        assert await asyncio.to_thread(quote_status, [23, 22], "FIXTURE   TEAM") == 409
        assert await asyncio.to_thread(quote_status, [23, 22, 41], "Fixture team") == 200
        assert (await submit([23, 22], "FIXTURE   TEAM"))[0] == 409
        assert (await submit([22, 23], "Gamma"))[0] == 201
        assert (await submit([23, 22], "gamma"))[0] == 409
        assert (await submit([22, 34], "Gamma"))[0] == 201
        assert (await submit([22, 22], "Twice"))[0] == 422

        await connection.execute("""
            SELECT pucon_api.update_module_settings('web-hackathon', true, 1, 1, NULL, NULL,
                NULL, NULL, 100000, NULL, NULL, true, true)
        """)
        assert (await submit([22], None, "web-hackathon"))[0] == 201
        assert (await submit([22], None, "web-hackathon"))[0] == 201
        print("Default overlap protection, concurrent teams, normalized names and repeat solo/team entries passed.")
    finally:
        await connection.close()


if sys.argv[1:] == ["--quiz-upgrade"]:
    asyncio.run(verify_quiz_upgrade())
    print("Quiz upgrade, existing rosters, team names and one-to-three participant checks passed.")
else:
    asyncio.run(verify())
    print("Registration, replay, payment review, rollback and concurrent capacity checks passed.")
