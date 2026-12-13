"""Read-only registration quotes using the module fee and captain's email."""

import logging
import os
import re
from datetime import UTC, datetime
from typing import Annotated

import asyncpg
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import Field

from module_rules import availability
from participant_cards import CardLookup, NO_STORE, keyed_digest, normalize_email, take_lookup_slot
from pricing import Discount, Quote, calculate_quote

router = APIRouter()
logger = logging.getLogger(__name__)
CODE_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,31}", re.ASCII)
FCIT_DOMAINS = frozenset(
    domain.strip().lower()
    for domain in os.getenv("PUCON_FCIT_EMAIL_DOMAINS", "").split(",")
    if domain.strip()
)


class QuoteRequest(CardLookup):
    email: Annotated[str, Field(max_length=254)] | None = None
    discount_code: Annotated[str, Field(max_length=64)] | None = None


@router.post("/api/registration/quote")
async def registration_quote(payload: QuoteRequest, request: Request, response: Response) -> Quote:
    response.headers.update(NO_STORE)
    entered_code = (payload.discount_code or "").strip()
    code = entered_code.upper() if CODE_PATTERN.fullmatch(entered_code) else None
    try:
        client = request.client.host if request.client else "unknown"
        async with request.app.state.database.acquire(timeout=5) as connection:
            if not await take_lookup_slot(connection, f"quote:{client}"):
                raise HTTPException(429, "Too many quotes. Try again in a minute.",
                                    headers={**NO_STORE, "Retry-After": "60"})
            row = await connection.fetchrow("""
                SELECT module.is_open, module.min_team_size, module.max_team_size,
                       module.deadline_at, module.entry_cap, module.fee_paisa,
                       module.fcit_discount_kind, module.fcit_discount_value,
                       card.email AS saved_email, promo.kind AS code_kind, promo.value AS code_value
                FROM module_settings AS module
                LEFT JOIN participant_cards AS card ON card.id_digest = $2
                LEFT JOIN discount_codes AS promo ON promo.code = $3 AND promo.enabled
                WHERE module.slug = $1
            """, payload.module_slug, keyed_digest("participant", payload.id_number), code)
    except (OSError, TimeoutError, ValueError, asyncpg.PostgresError) as exc:
        logger.warning("Registration quote unavailable: %s", type(exc).__name__)
        raise HTTPException(503, "Pricing unavailable.", headers=NO_STORE) from exc

    if row is None or availability(
        is_open=row["is_open"], min_team_size=row["min_team_size"], max_team_size=row["max_team_size"],
        deadline_at=row["deadline_at"], entry_cap=row["entry_cap"],
        active_entries=0, now=datetime.now(UTC),  # V2-F supplies counts at submission.
    ) != "open":
        raise HTTPException(409, "Registration is closed for this module.", headers=NO_STORE)
    if row["fee_paisa"] is None:
        raise HTTPException(409, "Pricing is not set for this module.", headers=NO_STORE)

    try:
        email = normalize_email(row["saved_email"] or payload.email or "")
    except ValueError:
        raise HTTPException(422, "Enter a valid captain email address.", headers=NO_STORE) from None

    fcit = None
    if email.rsplit("@", 1)[1] in FCIT_DOMAINS and row["fcit_discount_kind"] is not None:
        fcit = Discount(row["fcit_discount_kind"], row["fcit_discount_value"])
    discount = Discount(row["code_kind"], row["code_value"]) if row["code_kind"] is not None else None
    return calculate_quote(row["fee_paisa"], fcit=fcit, code=discount, code_entered=bool(entered_code))
