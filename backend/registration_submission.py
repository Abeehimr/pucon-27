"""Validate and save a registration in a single database transaction."""

import hashlib
import hmac
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from module_rules import availability, roster_is_eligible
from participant_cards import CardFields, insert_card, keyed_digest, normalize_id
from pricing import Quote
from pricing_api import normalized_code, price_for
from receipts import ValidatedReceipt, remove_receipt, store_receipt

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Paisa = Annotated[int, Field(gt=0, le=2147483647)]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class MemberInput(StrictModel):
    id_number: Annotated[str, Field(max_length=32)]
    details: CardFields | None = None
    _normalize_id = field_validator("id_number")(normalize_id)


class BillInput(StrictModel):
    fee_paisa: Paisa
    saving_paisa: Annotated[int, Field(ge=0, le=2147483647)]
    payable_paisa: Paisa


class RegistrationInput(StrictModel):
    module_slug: Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")]
    team_name: Text | None = None
    members: Annotated[list[MemberInput], Field(min_length=1, max_length=100)]
    discount_code: Annotated[str, StringConstraints(strip_whitespace=True, max_length=64)] | None = None
    quoted_bill: BillInput
    transfer_reference: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]
    sender_name: Text
    amount_paisa: Paisa


class RegistrationResult(StrictModel):
    registration_id: UUID
    module_slug: str
    team_name: str | None
    participant_count: int
    status: str
    payable_paisa: int
    amount_paid_paisa: int
    amount_mismatch: bool
    duplicate_reference: bool
    support_contact: str


class RegistrationError(Exception):
    def __init__(self, code: str, message: str, status: int = 409, quote: Quote | None = None):
        super().__init__(message)
        self.code = code
        self.status = status
        self.quote = quote


async def get_result(connection, key: UUID, digest: bytes, support: str) -> RegistrationResult | None:
    row = await connection.fetchrow("""
        SELECT r.id AS registration_id, r.module_slug, r.team_name, r.status,
               r.request_digest, r.payable_paisa, p.amount_paisa AS amount_paid_paisa,
               p.amount_mismatch, p.duplicate_reference,
               (SELECT count(*) FROM registration_members m WHERE m.registration_id = r.id)
                   AS participant_count
        FROM registrations r JOIN registration_payments p ON p.registration_id = r.id
        WHERE r.idempotency_key = $1
    """, key)
    if row is None:
        return None
    fields = dict(row)
    fields["registration_id"] = UUID(str(fields["registration_id"]))
    if not hmac.compare_digest(fields.pop("request_digest"), digest):
        raise RegistrationError("retry_conflict", "This submission key was already used for a different entry.")
    return RegistrationResult(**fields, support_contact=support)


async def resolve_members(connection, members: list[MemberInput]) -> list:
    cards = {}
    # Use consistent insert order across modules for concurrently created cards.
    for member in sorted(members, key=lambda person: person.id_number):
        digest = keyed_digest("participant", member.id_number)
        fields = await connection.fetchrow(
            "SELECT id, email, semester FROM participant_cards WHERE id_digest = $1", digest,
        )
        if fields is None:
            if member.details is None:
                raise RegistrationError("member_details", "Enter details for each new participant.", 422)
            await insert_card(connection, member.id_number, member.details)
            fields = await connection.fetchrow(
                "SELECT id, email, semester FROM participant_cards WHERE id_digest = $1", digest,
            )
        cards[member.id_number] = fields
    return [cards[member.id_number] for member in members]


async def submit_registration(connection, payload: RegistrationInput, receipt: ValidatedReceipt,
                              key: UUID, directory: Path, instructions: str, support: str) -> tuple[RegistrationResult, bool]:
    identifiers = [member.id_number for member in payload.members]
    digest = keyed_digest("registration-request", payload.model_dump_json() + ":" + hashlib.sha256(receipt.data).hexdigest())
    transaction = connection.transaction()
    await transaction.start()
    reference = None
    try:
        await connection.execute("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", f"registration:{key}")
        previous = await get_result(connection, key, digest, support)
        if previous is not None:
            await transaction.rollback()
            return previous, True
        if not instructions or not support:
            raise RegistrationError("payment_unconfigured", "Payment instructions are unavailable. Try again later.", 503)
        if len(set(identifiers)) != len(identifiers):
            raise RegistrationError("duplicate_member", "Each participant can appear only once in a roster.", 422)
        if len(identifiers) > 1 and not payload.team_name:
            raise RegistrationError("team_name", "Enter a team name for a group entry.", 422)

        await connection.fetchval("SELECT slug FROM module_settings WHERE slug = $1 FOR UPDATE", payload.module_slug)
        module = await connection.fetchrow("SELECT * FROM registration_modules WHERE slug = $1", payload.module_slug)
        state = "closed" if module is None else availability(
            is_open=module["is_open"], min_team_size=module["min_team_size"], max_team_size=module["max_team_size"],
            deadline_at=module["deadline_at"], entry_cap=module["entry_cap"],
            active_entries=module["active_entries"], now=datetime.now(UTC),
        )
        if state != "open":
            raise RegistrationError(state, "Registration is unavailable for this module. Contact organizers if you have paid.")
        if module["fee_paisa"] is None:
            raise RegistrationError("pricing_unavailable", "Pricing is not set for this module.")

        cards = await resolve_members(connection, payload.members)
        if not roster_is_eligible(
            [card["semester"] for card in cards],
            min_team_size=module["min_team_size"], max_team_size=module["max_team_size"],
            min_semester=module["min_semester"], max_semester=module["max_semester"],
        ):
            raise RegistrationError("roster_ineligible", "Check this module’s team size and semester rules.", 422)
        roster_key = keyed_digest("registration-roster", ",".join(sorted(identifiers)))
        duplicates = await connection.fetch("""
            SELECT captain_id, roster_key FROM registrations
            WHERE module_slug = $1 AND status IN ('pending', 'confirmed')
                AND (captain_id = $2 OR roster_key = $3)
        """, payload.module_slug, cards[0]["id"], roster_key)
        if any(row["roster_key"] == roster_key for row in duplicates):
            raise RegistrationError("duplicate_roster", "This roster is already registered for the module.")
        if duplicates:
            raise RegistrationError("captain_registered", "This captain already has an active entry for the module.")

        code = normalized_code(payload.discount_code or "")
        promo = await connection.fetchrow("SELECT kind, value FROM discount_codes WHERE code = $1 AND enabled", code)
        quote = price_for(module["fee_paisa"], cards[0]["email"], module["fcit_discount_kind"],
                          module["fcit_discount_value"], promo, bool(payload.discount_code))
        quoted = payload.quoted_bill
        if (quoted.fee_paisa, quoted.saving_paisa, quoted.payable_paisa) != (
            quote.fee_paisa, quote.saving_paisa, quote.payable_paisa,
        ):
            raise RegistrationError("quote_changed", "The price changed. Review the updated bill and submit again.", quote=quote)

        transfer_key = "".join(payload.transfer_reference.split()).casefold()
        await connection.execute("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", f"transfer:{transfer_key}")
        duplicate_reference = await connection.fetchval("""
            WITH flagged AS (
                UPDATE registration_payments SET duplicate_reference = true
                WHERE transfer_key = $1 RETURNING 1
            ) SELECT EXISTS (SELECT 1 FROM flagged)
        """, transfer_key)
        # Acquiring roster and transfer locks can take time. Recheck the deadline before saving.
        if module["deadline_at"] is not None and datetime.now(UTC) >= module["deadline_at"]:
            raise RegistrationError("expired", "The deadline has passed. Contact organizers if you have paid.")
        registration_id = uuid4()
        await connection.execute("""
            INSERT INTO registrations (id, module_slug, captain_id, team_name, roster_key,
                idempotency_key, request_digest, fee_paisa, saving_paisa, payable_paisa, discount_source, applied_code)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        """, registration_id, payload.module_slug, cards[0]["id"], payload.team_name, roster_key,
            key, digest, quote.fee_paisa, quote.saving_paisa, quote.payable_paisa,
            quote.discount_source, code if quote.discount_source == "code" else None)
        await connection.executemany("""
            INSERT INTO registration_members (registration_id, participant_id, position) VALUES ($1, $2, $3)
        """, [(registration_id, card["id"], index) for index, card in enumerate(cards)])
        reference = store_receipt(directory, receipt)
        await connection.execute("""
            INSERT INTO registration_payments (registration_id, transfer_reference, transfer_key, sender_name,
                amount_paisa, amount_mismatch, duplicate_reference, receipt_reference)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        """, registration_id, payload.transfer_reference, transfer_key, payload.sender_name,
            payload.amount_paisa, payload.amount_paisa != quote.payable_paisa, duplicate_reference, reference)
        result = RegistrationResult(
            registration_id=registration_id, module_slug=payload.module_slug, team_name=payload.team_name,
            participant_count=len(cards), status="pending", payable_paisa=quote.payable_paisa,
            amount_paid_paisa=payload.amount_paisa, amount_mismatch=payload.amount_paisa != quote.payable_paisa,
            duplicate_reference=duplicate_reference, support_contact=support,
        )
    except BaseException:
        try:
            await transaction.rollback()
        finally:
            if reference is not None:
                remove_receipt(directory, reference)
        raise

    # Once commit starts, a connection failure can leave the outcome unknown.
    # Keep the file and let a replay resolve whether the database committed.
    await transaction.commit()
    return result, False
