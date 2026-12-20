"""Exercise the isolated admin service against disposable registration fixtures."""
import csv
import http.cookiejar
import json
import os
from uuid import UUID
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener

base = "http://127.0.0.1:8765"
client = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))


def call(path, method="GET", payload=None, origin=base):
    data = None if payload is None else json.dumps(payload).encode()
    headers = {"Origin": origin}
    if data is not None:
        headers["Content-Type"] = "application/json"
    try:
        response = client.open(Request(base + path, method=method, data=data, headers=headers), timeout=10)
    except HTTPError as error:
        response = error
    with response:
        body = response.read()
        if response.headers.get_content_type() == "application/json" and body:
            body = json.loads(body)
        return response.status, body


def expect(code, *args):
    status, body = call(*args)
    assert status == code, (status, body)
    return body


expect(401, "/api/registrations")
expect(401, "/api/reporting")
expect(401, "/api/participants")
expect(401, "/api/participants/search", "POST", {"q": "00000-0000000-1"})
expect(401, "/api/reporting/search", "POST", {"q": "00000-0000000-1"})
expect(401, "/api/reporting/registrations.csv")
token = os.environ["FIXTURE_LAUNCH_TOKEN"]
expect(403, "/api/session", "POST", {"token": token}, "https://foreign.invalid")
expect(204, "/api/session", "POST", {"token": token})
expect(401, "/api/session", "POST", {"token": token})
recent = expect(200, "/api/registrations")
entries = [expect(200, f"/api/registrations/{row['id']}") for row in recent]
original = next(row for row in entries if row["transfer_reference"] == "TRANS-1")
entry = next(row for row in entries if row["amount_mismatch"])
path = f"/api/registrations/{entry['id']}"
assert [job["kind"] for job in entry["mail"]] == ["submitted"]
expect(204, path + "/mail/rejection", "POST")
expect(204, path + "/mail/rejection", "POST")
rejected = expect(200, path)
assert rejected["status"] == "pending"
rejection_job, = (job for job in rejected["mail"] if job["kind"] == "rejected")
expect(409, path + f"/mail/{rejection_job['id']}/retry", "POST")
assert expect(200, path + "/receipt").startswith(b"\x89PNG")
expect(409, path + "/status", "POST", {"operation": "confirm"})
payment = dict(transfer_reference="CORRECTED1", sender_name="Corrected sender", amount_paisa=entry["payable_paisa"])
expect(204, path + "/payment", "PUT", payment)
expect(204, path + "/status", "POST", {"operation": "confirm"})
expect(204, path + "/status", "POST", {"operation": "confirm"})
expect(409, path + "/payment", "PUT", payment | {"amount_paisa": 1})
expect(204, path + "/payment", "PUT", payment | {"sender_name": "Valid confirmed correction"})
assert expect(200, path)["status"] == "confirmed"
expect(409, path + "/mail/rejection", "POST")
confirmed_mail = expect(200, path)["mail"]
assert [job["kind"] for job in confirmed_mail].count("confirmed") == 1
assert next(job for job in confirmed_mail if job["kind"] == "rejected")["state"] == "superseded"
expect(422, path + "/status", "POST", {"operation": "reverse"})
expect(204, path + "/status", "POST", {"operation": "reverse", "reason": "Fixture reversal"})
assert expect(200, path)["status"] == "pending"
expect(204, path + "/status", "POST", {"operation": "cancel", "reason": "Fixture cancellation"})
assert expect(200, path)["status"] == "cancelled"
assert [job["kind"] for job in expect(200, path)["mail"]].count("rejected") == 1

first = f"/api/registrations/{original['id']}"
members = original["members"]
assert all(str(UUID(member["id"])) == member["id"] for member in members)
assert original["captain_id"] == members[0]["id"]
expect(422, first + "/roster", "PUT", {"team_name": "Fixture", "members": [1, 2, 3]})
reordered = [members[1]["id"], members[0]["id"], members[2]["id"]]
expect(204, first + "/roster", "PUT", {"team_name": "=2+2", "members": reordered})
changed = expect(200, first)
assert changed["captain_id"] == reordered[0] and changed["review_bill"]
assert changed["payable_paisa"] == original["payable_paisa"] and not changed["reference_reused"]
card = members[1]
cards = expect(200, f"/api/registrations/cards?q={card['id']}")
assert [result["id"] for result in cards] == [card["id"]]
expect(204, f"/api/registrations/cards/{card['id']}", "PUT", {
    "full_name": "Corrected participant", "email": card["email"], "phone": card["phone"],
    "semester": card["semester"], "institution": card["institution"], "degree": card["degree"],
})
assert expect(200, first)["members"][0]["full_name"] == "Corrected participant"
audit = expect(200, "/api/dashboard")["events"]
assert next(row for row in audit if row["action"] == "participant_corrected")["resource_key"] == card["id"]
events = [row["action"] for row in audit]
assert events.count("payment_confirmed") == 1
assert {"participant_corrected", "roster_corrected", "payment_reversed", "registration_cancelled"} <= set(events)
full_report = expect(200, "/api/reporting")
assert full_report["summary"] == dict(entries=3, participants=9, pending=2, confirmed=0, cancelled=1,
                                      billed_paisa=190000, confirmed_paid_paisa=0, discount_paisa=10000)
settings = {row["slug"]: row for row in expect(200, "/api/settings/modules")}
analytics = {row["slug"]: row for row in full_report["modules"]}
for slug in ("maze-solver", "innovate-and-pitch"):
    module = settings[slug]
    assert not module["is_open"] and not module["allow_non_students"]
    assert module["fee_paisa"] is module["min_team_size"] is module["max_team_size"] is None
    assert analytics[slug]["active_entries"] == analytics[slug]["entries"] == 0
quiz = next(row for row in full_report["modules"] if row["slug"] == "quiz-competition")
assert (quiz["entries"], quiz["active_entries"], quiz["entry_cap"]) == (3, 2, 3)
assert full_report["days"] == [{"day": "2027-01-02", "entries": 1}, {"day": "2027-01-03", "entries": 2}]
query = "?since=2027-01-02&until=2027-01-02&semester=3&institution=Fixture%20College"
filtered = expect(200, "/api/reporting" + query)
assert filtered["summary"]["entries"] == 1 and filtered["summary"]["participants"] == 3
assert filtered["rows"][0]["id"] == original["id"]
cancelled = expect(200, "/api/reporting?status=cancelled")["summary"]
assert cancelled["billed_paisa"] == 0 and cancelled["cancelled"] == 1
records = list(csv.DictReader(expect(200, "/api/reporting/registrations.csv" + query).decode().splitlines()))
assert len(records) == 1 and records[0]["registration_id"] == original["id"]
assert records[0]["team_name"] == "'=2+2" and records[0]["billed_pkr"] == "900.00"
assert not {"id_number", "encrypted_id", "receipt_reference"}.intersection(records[0])
print("Filtered dashboard and CSV agree on Pakistan-time boundaries, counts and CSV field exclusions.")
# Both the table and Select all matching use the same private POST search.
by_cnic = {"q": "00000-0000000-1", "module": "quiz-competition"}
report = expect(200, "/api/reporting/search", "POST", by_cnic | {"page_size": 10})
assert report["page_size"] == 10
assert [row["id"] for row in report["rows"]] == [original["id"]]
assert expect(200, "/api/reporting/registration-ids", "POST", by_cnic)["ids"] == [original["id"]]
assert b"00000-0000000-1" not in expect(200, "/api/reporting/registrations.csv", "POST", by_cnic)
card_detail = expect(200, f"/api/participants/{card['id']}")
assert card_detail["card"]["full_name"] == "Corrected participant"
assert original["id"] in {row["id"] for row in card_detail["registrations"]}

captain = original["members"][0]
for query in ("00000-0000000-1", "0000000000001", captain["email"]):
    cards = expect(200, "/api/participants/search", "POST", {"q": query})["rows"]
    assert [row["id"] for row in cards] == [captain["id"]]
    assert "id_digest" not in cards[0] and "encrypted_id" not in cards[0]
name_results = expect(200, "/api/participants/search", "POST", {"q": captain["full_name"]})
assert captain["id"] in {row["id"] for row in name_results["rows"]}
assert expect(200, "/api/participants/search", "POST", {"q": "99999-9999999-9"})["total"] == 0

# A blocked item does not roll back an eligible payment in the same batch.
bulk = {"operation": "confirm", "ids": [original["id"], entry["id"]]}
results = expect(200, "/api/registrations/bulk-status", "POST", bulk)["results"]
assert [row["updated"] for row in results] == [True, False]
assert [job["kind"] for job in expect(200, first)["mail"]].count("confirmed") == 1
assert results[1]["reason"]
assert not expect(200, "/api/registrations/bulk-status", "POST", bulk)["results"][0]["updated"]
deletion = {"confirmation": "DELETE", "reason": "Fixture fake payment"}
expect(409, first + "/delete", "POST", deletion)
expect(422, path + "/delete", "POST", deletion | {"confirmation": "delete"})
expect(204, path + "/delete", "POST", deletion)
expect(404, path)
expect(404, path + "/receipt")
assert expect(200, f"/api/participants/{card['id']}")["card"]["id"] == card["id"]
assert any(row["action"] == "registration_deleted" and row["resource_key"] == entry["id"]
           for row in expect(200, "/api/dashboard")["events"])
# Change the policy while entries exist and exercise the same rule on corrections.
route = "/api/settings/modules/quiz-competition"
policy = {k: v for k, v in settings["quiz-competition"].items() if k not in ("slug", "active_entries")}
assert policy["allow_repeat_entries"] is False
other = next(row for row in entries if row["id"] not in (entry["id"], original["id"]))
edit = f"/api/registrations/{other['id']}/roster"
repeat = {"team_name": "Another team", "members": reordered}
expect(409, edit, "PUT", repeat)
expect(204, route, "PUT", policy | {"allow_repeat_entries": True})
expect(409, edit, "PUT", repeat | {"team_name": "=2+2"})
expect(204, edit, "PUT", repeat)
expect(409, route, "PUT", policy)
expect(204, f"/api/registrations/{other['id']}/status", "POST", {"operation": "cancel", "reason": "Repeat test"})
expect(204, route, "PUT", policy)
expect(204, "/api/logout", "POST")
expect(401, first + "/receipt")
print("Private admin login, receipts, payment review, roster, corrections and audit checks passed.")
