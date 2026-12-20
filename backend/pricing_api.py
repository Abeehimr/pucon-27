"""Read-only registration quotes using the module fee and captain's email."""

import logging
import os
import re
from datetime import UTC, datetime
from typing import Annotated

import asyncpg
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import AfterValidator, Field

from module_rules import availability
from participant_cards import CardLookup, NO_STORE, keyed_digest, normalize_email, normalize_id, take_lookup_slot
from pricing import Discount, Quote, calculate_quote

router = APIRouter()
logger = logging.getLogger(__name__)
CODE_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,31}", re.ASCII)
FCIT_DOMAINS = frozenset(
    domain.strip().lower()
    for domain in os.getenv("PUCON_FCIT_EMAIL_DOMAINS", "").split(",")
    if domain.strip()
)


ENTRY_CONFLICTS = {
    "PJ006": "A participant already has an active entry in this module.",
    "PJ010": "These participants already have an entry with this name. Choose a different team name.",
}


class QuoteRequest(CardLookup):
    team_name: Annotated[str, Field(max_length=120)] | None = None
    participant_ids: Annotated[list[Annotated[str, Field(max_length=32), AfterValidator(normalize_id)]], Field(max_length=100)] = []
    email: Annotated[str, Field(max_length=254)] | None = None
    discount_code: Annotated[str, Field(max_length=64)] | None = None


def normalized_code(entered: str) -> str | None:
    return entered.upper() if CODE_PATTERN.fullmatch(entered) else None


def price_for(fee_paisa: int, email: str, fcit_kind, fcit_value, promo, code_entered: bool) -> Quote:
    fcit = None
    if email.rsplit("@", 1)[1].lower() in FCIT_DOMAINS and fcit_kind is not None:
        fcit = Discount(fcit_kind, fcit_value)
    code = Discount(promo["kind"], promo["value"]) if promo is not None else None
    return calculate_quote(fee_paisa, fcit=fcit, code=code, code_entered=code_entered)


@router.post("/api/registration/quote")
async def registration_quote(payload: QuoteRequest, request: Request, response: Response) -> Quote:
    response.headers.update(NO_STORE)
    entered_code = (payload.discount_code or "").strip()
    code = normalized_code(entered_code)
    try:
        client = request.client.host if request.client else "unknown"
        async with request.app.state.database.acquire(timeout=5) as connection:
            if not await take_lookup_slot(connection, f"quote:{client}"):
                raise HTTPException(429, "Too many quotes. Try again in a minute.",
                                    headers={**NO_STORE, "Retry-After": "60"})
            row = await connection.fetchrow("""
                SELECT module.is_open, module.min_team_size, module.max_team_size, module.active_entries,
                       module.deadline_at, module.entry_cap, module.fee_paisa,
                       module.fcit_discount_kind, module.fcit_discount_value,
                       card.email AS saved_email, promo.kind AS code_kind, promo.value AS code_value
                FROM registration_modules AS module
                LEFT JOIN LATERAL pucon_api.find_card($2) AS card ON true
                LEFT JOIN LATERAL pucon_api.find_discount($3) AS promo ON true
                WHERE module.slug = $1
            """, payload.module_slug, keyed_digest("participant", payload.id_number), code)
            if payload.participant_ids or payload.team_name:
                await connection.execute("SELECT pucon_api.check_entry_quote($1, $2, $3)", payload.module_slug,
                                         payload.team_name, [keyed_digest("participant", n) for n in payload.participant_ids])
    except (OSError, TimeoutError, ValueError, asyncpg.PostgresError) as exc:
        conflict = ENTRY_CONFLICTS.get(getattr(exc, "sqlstate", None))
        if conflict:
            raise HTTPException(409, conflict, headers=NO_STORE) from None
        logger.warning("Registration quote unavailable: %s", type(exc).__name__)
        raise HTTPException(503, "Pricing unavailable.", headers=NO_STORE) from exc

    if row is None or availability(
        is_open=row["is_open"], min_team_size=row["min_team_size"], max_team_size=row["max_team_size"],
        deadline_at=row["deadline_at"], entry_cap=row["entry_cap"],
        active_entries=row["active_entries"], now=datetime.now(UTC),
    ) != "open":
        raise HTTPException(409, "Registration is closed for this module.", headers=NO_STORE)
    if row["fee_paisa"] is None:
        raise HTTPException(409, "Pricing is not set for this module.", headers=NO_STORE)

    try:
        email = normalize_email(row["saved_email"] or payload.email or "")
    except ValueError:
        raise HTTPException(422, "Enter a valid captain email address.", headers=NO_STORE) from None

    promo = {"kind": row["code_kind"], "value": row["code_value"]} if row["code_kind"] is not None else None
    return price_for(row["fee_paisa"], email, row["fcit_discount_kind"], row["fcit_discount_value"],
                     promo, bool(entered_code))
