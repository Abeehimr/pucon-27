"""Read and manage registrations from the authenticated admin app."""

import hmac
import os
from pathlib import Path
import re
import stat
from typing import Annotated, Literal
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import Field, StringConstraints, field_validator, model_validator

from settings import PositiveInt, StrictInput

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
CardId = Annotated[UUID, Field(strict=False)]
ReceiptName = re.compile(r"[a-f0-9]{32}[.](jpg|png|webp)")
ReceiptTypes = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}
ReceiptLimit = 1_000_000


class PaymentCorrection(StrictInput):
    transfer_reference: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]
    sender_name: Text
    amount_paisa: PositiveInt


class RosterCorrection(StrictInput):
    team_name: Text | None = None
    members: Annotated[list[CardId], Field(min_length=1, max_length=100)]

    @model_validator(mode="after")
    def check_roster(self):
        if len(set(self.members)) != len(self.members):
            raise ValueError("Enter each participant once.")
        if len(self.members) > 1 and self.team_name is None:
            raise ValueError("Enter the team name.")
        return self


class CardCorrection(StrictInput):
    full_name: Text
    email: Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)]
    phone: Annotated[str, StringConstraints(strip_whitespace=True, max_length=13)]
    semester: Annotated[int, Field(ge=1, le=8)] | None
    institution: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)] | None
    degree: Text | None

    @field_validator("email")
    @classmethod
    def check_email(cls, value):
        if not re.fullmatch(r"[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+", value):
            raise ValueError("Enter an email address.")
        local, domain = value.rsplit("@", 1)
        return f"{local}@{domain.lower()}"

    @field_validator("phone")
    @classmethod
    def check_phone(cls, value):
        if not re.fullmatch(r"(?:03|\+923)[0-9]{9}", value):
            raise ValueError("Enter a Pakistani mobile number.")
        return "+92" + value[1:] if value.startswith("03") else value

    @model_validator(mode="after")
    def require_academic_details(self):
        if self.semester is not None and (self.institution is None or self.degree is None):
            raise ValueError("Students need an institution and degree.")
        return self


class StatusChange(StrictInput):
    operation: Literal["confirm", "reverse", "cancel"]
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)] | None = None


class BulkStatus(StrictInput):
    operation: Literal["confirm", "cancel"]
    ids: Annotated[list[CardId], Field(min_length=1, max_length=100)]
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)] | None = None

    @model_validator(mode="after")
    def require_reason(self):
        if self.operation == "cancel" and not self.reason:
            raise ValueError("Enter a reason for cancellation.")
        return self


class ParticipantSearch(StrictInput):
    q: Annotated[str, Field(max_length=120)] = ""
    page: Annotated[int, Field(ge=1, le=1_000_000)] = 1


class PermanentDeletion(StrictInput):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    confirmation: Literal["DELETE"]


ERRORS = {
    "PJ001": (404, "Registration not found."),
    "PJ002": (409, "This action is unavailable for the current status."),
    "PJ003": (409, "Correct the amount or reused transfer reference before confirming or editing this confirmed payment."),
    "PJ004": (422, "Enter a reason for reversal or cancellation."),
    "PJ005": (422, "The roster does not meet the module’s team size or participant eligibility rules."),
    "PJ006": (409, "A participant already has an active entry in this module."),
    "PJ007": (404, "Participant card not found."),
    "PJ009": (409, "Cancel the registration before permanently deleting it."),
    "PJ008": (422, "Enter a team name for this module."),
    "PJ010": (409, "This roster already uses that team name in this module."),
    "23505": (409, "This change conflicts with an existing record."),
    "23514": (422, "Check the registration, participant or payment fields."),
}


def participant_digest(query: str | None) -> bytes | None:
    if not query or not re.fullmatch(r"(?:[0-9]{13}|[0-9]{5}-[0-9]{7}-[0-9])", query):
        return None
    key = os.getenv("PUCON_CARD_DIGEST_KEY", "")
    if len(key) < 32:
        raise HTTPException(503, "CNIC search requires the configured participant lookup key.")
    return hmac.digest(key.encode(), ("participant:" + query.replace("-", "")).encode(), "sha256")


async def database_call(query, sql, *args):
    try:
        return await query(sql, *args)
    except (asyncpg.PostgresError, OSError, TimeoutError) as exc:
        status, message = ERRORS.get(getattr(exc, "sqlstate", None), (503, "Registration database unavailable."))
        raise HTTPException(status, message) from None


def read_receipt(directory: Path, name: str) -> tuple[bytes, str]:
    if not ReceiptName.fullmatch(name):
        raise HTTPException(404, "Receipt unavailable.")
    try:
        fd = os.open(directory / name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as file:
            if not stat.S_ISREG(os.fstat(file.fileno()).st_mode):
                raise HTTPException(404, "Receipt unavailable.")
            data = file.read(ReceiptLimit)
    except OSError:
        raise HTTPException(404, "Receipt unavailable.") from None
    if not data or len(data) >= ReceiptLimit:
        raise HTTPException(404, "Receipt unavailable.")
    return data, ReceiptTypes[name.rsplit(".", 1)[1]]


def registrations_router(pool, require_session, receipt_directory: Path | None) -> APIRouter:
    router = APIRouter(prefix="/api/registrations", dependencies=[Depends(require_session)])

    @router.get("")
    async def recent():
        rows = await database_call(pool.fetch, """
            SELECT id, module_slug, team_name, status, created_at
            FROM public.admin_registration_details ORDER BY created_at DESC, id LIMIT 30
        """)
        return [dict(row) for row in rows]

    @router.get("/cards")
    async def search_cards(q: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]):
        rows = await database_call(pool.fetch, """
            SELECT participant_uuid AS id, full_name, email, semester FROM public.admin_cards
            WHERE strpos(lower(full_name), lower($1)) > 0 OR strpos(lower(email), lower($1)) > 0
                OR participant_uuid::text = lower($1)
            ORDER BY full_name, id LIMIT 20
        """, q)
        return [dict(row) for row in rows]

    @router.put("/cards/{card_id}", status_code=204)
    async def edit_card(card_id: UUID, entry: CardCorrection):
        rows = await database_call(pool.fetch, """
            SELECT pucon_api.correct_participant(id,$2,$3,$4,$5,$6,$7)
            FROM public.admin_cards WHERE participant_uuid = $1
        """, card_id, entry.full_name, entry.email, entry.phone, entry.semester, entry.institution, entry.degree)
        if not rows:
            raise HTTPException(404, "Participant card not found.")
        return Response(status_code=204)

    @router.post("/bulk-status")
    async def apply_bulk(change: BulkStatus):
        results = []
        for entry_id in dict.fromkeys(change.ids):
            try:
                updated = await database_call(pool.fetchval, """
                    SELECT pucon_api.apply_registration_status($1, $2, $3)
                """, entry_id, change.operation, change.reason)
                reason = None if updated else ("Payment already confirmed." if change.operation == "confirm"
                                               else "Registration already cancelled.")
            except HTTPException as exc:
                updated = False
                reason = exc.detail
            results.append({"id": entry_id, "updated": updated, "reason": reason})
        return {"results": results}

    @router.post("/{entry_id}/delete", status_code=204)
    async def delete(entry_id: UUID, deletion: PermanentDeletion):
        await database_call(pool.execute, "SELECT pucon_api.delete_cancelled_registration($1, $2)",
                            entry_id, deletion.reason)
        return Response(status_code=204)

    @router.get("/{entry_id}")
    async def detail(entry_id: UUID):
        row = await database_call(pool.fetchrow, "SELECT * FROM public.admin_registration_details WHERE id = $1", entry_id)
        if row is None:
            raise HTTPException(404, "Registration not found.")
        data = dict(row)
        data.pop("receipt_reference")
        data["members"] = [dict(member) for member in await database_call(pool.fetch, """
            SELECT participant_uuid AS id, position, full_name, email, phone, semester, institution, degree
            FROM public.admin_registration_members WHERE registration_id = $1 ORDER BY position
        """, entry_id)]
        data["captain_id"] = next((member["id"] for member in data["members"] if member["position"] == 0), None)
        data["mail"] = [dict(job) for job in await database_call(pool.fetch, """
            SELECT id, kind, state, attempts, created_at, accepted_at, review_after_restore
            FROM public.admin_registration_mail WHERE registration_id = $1
            ORDER BY created_at, id
        """, entry_id)]
        return data

    @router.post("/{entry_id}/mail/rejection", status_code=204)
    async def queue_rejection(entry_id: UUID):
        await database_call(pool.fetchval, "SELECT pucon_api.queue_payment_rejection($1)", entry_id)
        return Response(status_code=204)

    @router.post("/{entry_id}/mail/{mail_id}/retry", status_code=204)
    async def retry_mail(entry_id: UUID, mail_id: UUID):
        retried = await database_call(pool.fetchval, "SELECT pucon_api.retry_registration_mail($1,$2)", entry_id, mail_id)
        if not retried:
            raise HTTPException(409, "Only failed emails for this registration can be retried.")
        return Response(status_code=204)

    @router.get("/{entry_id}/receipt")
    async def receipt(entry_id: UUID):
        if receipt_directory is None:
            raise HTTPException(404, "Receipt volume unavailable in this launch mode.")
        name = await database_call(pool.fetchval, """
            SELECT receipt_reference FROM public.admin_registration_details WHERE id = $1
        """, entry_id)
        if name is None:
            raise HTTPException(404, "Receipt unavailable.")
        data, content_type = read_receipt(receipt_directory, name)
        return Response(data, media_type=content_type)

    @router.put("/{entry_id}/payment", status_code=204)
    async def edit_payment(entry_id: UUID, payment: PaymentCorrection):
        await database_call(pool.execute, "SELECT pucon_api.correct_payment($1,$2,$3,$4)", entry_id,
                            payment.transfer_reference, payment.sender_name, payment.amount_paisa)
        return Response(status_code=204)

    @router.put("/{entry_id}/roster", status_code=204)
    async def edit_roster(entry_id: UUID, roster: RosterCorrection):
        await database_call(pool.execute, """
            SELECT pucon_api.correct_roster($1, $2, ARRAY(
                SELECT c.id
                FROM unnest($3::uuid[]) WITH ORDINALITY AS member(uuid, position)
                LEFT JOIN public.admin_cards c ON c.participant_uuid = member.uuid
                ORDER BY member.position
            ))
        """, entry_id, roster.team_name, roster.members)
        return Response(status_code=204)

    @router.post("/{entry_id}/status", status_code=204)
    async def change_status(entry_id: UUID, change: StatusChange):
        await database_call(pool.execute, "SELECT pucon_api.change_registration_status($1,$2,$3)",
                            entry_id, change.operation, change.reason)
        return Response(status_code=204)

    return router


def participants_router(pool, require_session) -> APIRouter:
    router = APIRouter(prefix="/api/participants", dependencies=[Depends(require_session)])

    async def list_cards(query: str, page: int, digest: bytes | None):
        size = 25
        arguments = (query.lower(), digest)
        match = """
            WHERE ($2::bytea IS NULL AND (
                $1 = '' OR strpos(lower(c.full_name), $1) > 0 OR strpos(lower(c.email), $1) > 0
                OR strpos(c.phone, $1) > 0 OR strpos(c.participant_uuid::text, $1) > 0
            )) OR c.participant_uuid = pucon_api.participant_uuid_for_digest($2)
        """
        total = await database_call(pool.fetchval, "SELECT count(*) FROM public.admin_cards c " + match, *arguments)
        rows = await database_call(pool.fetch, """
            SELECT p.*, (SELECT count(*) FROM public.admin_registration_members m
                         WHERE m.id = p.internal_id) AS registration_count
            FROM (
                SELECT c.id AS internal_id, c.participant_uuid AS id, c.full_name, c.email, c.phone, c.semester
                FROM public.admin_cards c """ + match + """
                ORDER BY c.full_name, c.participant_uuid LIMIT $3 OFFSET $4
            ) p ORDER BY p.full_name, p.id
        """, *arguments, size, (page - 1) * size)
        return {"rows": [{key: value for key, value in row.items() if key != "internal_id"} for row in rows],
                "total": total, "page": page, "page_size": size}

    @router.get("")
    async def read_cards(q: Annotated[str, Query(max_length=120)] = "",
                         page: Annotated[int, Query(ge=1, le=1_000_000)] = 1):
        return await list_cards(q.strip(), page, None)

    @router.post("/search")
    async def search_participants(search: ParticipantSearch):
        query = search.q.strip()
        digest = participant_digest(query)
        return await list_cards("" if digest else query, search.page, digest)

    @router.get("/{card_id}")
    async def card_detail(card_id: UUID):
        card = await database_call(pool.fetchrow, """
            SELECT participant_uuid AS id, full_name, email, phone, semester, institution, degree
            FROM public.admin_cards WHERE participant_uuid = $1
        """, card_id)
        if not card:
            raise HTTPException(404, "Participant card not found.")
        entries = await database_call(pool.fetch, """
            SELECT r.id, r.module_slug, r.team_name, r.status, r.created_at, m.position
            FROM public.admin_registration_members m
            JOIN public.admin_registration_details r ON r.id = m.registration_id
            WHERE m.participant_uuid = $1 ORDER BY r.created_at DESC, r.id
        """, card_id)
        return {"card": dict(card), "registrations": [dict(row) for row in entries]}

    return router
