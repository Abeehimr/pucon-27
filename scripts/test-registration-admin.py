"""Exercise the isolated admin service against disposable registration fixtures."""
import http.cookiejar
import json
import os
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
token = os.environ["FIXTURE_LAUNCH_TOKEN"]
expect(403, "/api/session", "POST", {"token": token}, "https://foreign.invalid")
expect(204, "/api/session", "POST", {"token": token})
expect(401, "/api/session", "POST", {"token": token})
recent = expect(200, "/api/registrations")
entries = [expect(200, f"/api/registrations/{row['id']}") for row in recent]
original = next(row for row in entries if row["transfer_reference"] == "TRANS-1")
entry = next(row for row in entries if row["amount_mismatch"])
path = f"/api/registrations/{entry['id']}"
assert expect(200, path + "/receipt").startswith(b"\x89PNG")
expect(409, path + "/status", "POST", {"operation": "confirm"})
payment = dict(transfer_reference="CORRECTED1", sender_name="Corrected sender", amount_paisa=entry["payable_paisa"])
expect(204, path + "/payment", "PUT", payment)
expect(204, path + "/status", "POST", {"operation": "confirm"})
expect(204, path + "/status", "POST", {"operation": "confirm"})
expect(409, path + "/payment", "PUT", payment | {"amount_paisa": 1})
expect(204, path + "/payment", "PUT", payment | {"sender_name": "Valid confirmed correction"})
assert expect(200, path)["status"] == "confirmed"
expect(422, path + "/status", "POST", {"operation": "reverse"})
expect(204, path + "/status", "POST", {"operation": "reverse", "reason": "Fixture reversal"})
assert expect(200, path)["status"] == "pending"
expect(204, path + "/status", "POST", {"operation": "cancel", "reason": "Fixture cancellation"})
assert expect(200, path)["status"] == "cancelled"

first = f"/api/registrations/{original['id']}"
members = original["members"]
reordered = [members[1]["id"], members[0]["id"], members[2]["id"]]
expect(204, first + "/roster", "PUT", {"team_name": "Reordered fixture", "members": reordered})
changed = expect(200, first)
assert changed["captain_id"] == reordered[0] and changed["review_bill"]
assert changed["payable_paisa"] == original["payable_paisa"] and not changed["reference_reused"]
card = members[1]
expect(204, f"/api/registrations/cards/{card['id']}", "PUT", {
    "full_name": "Corrected participant", "email": card["email"], "phone": card["phone"],
    "semester": card["semester"], "institution": card["institution"], "degree": card["degree"],
})
assert expect(200, first)["members"][0]["full_name"] == "Corrected participant"
events = [row["action"] for row in expect(200, "/api/dashboard")["events"]]
assert events.count("payment_confirmed") == 1
assert {"participant_corrected", "roster_corrected", "payment_reversed", "registration_cancelled"} <= set(events)
expect(204, "/api/logout", "POST")
expect(401, first + "/receipt")
print("Private admin login, receipts, payment review, roster, corrections and audit checks passed.")
