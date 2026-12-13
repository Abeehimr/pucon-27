"""Participant card validation, storage and open-registration lookup."""

import hmac
import logging
import os
import re
from datetime import UTC, datetime
from typing import Annotated

import asyncpg
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from module_rules import availability

router = APIRouter()
logger = logging.getLogger(__name__)
NO_STORE = {"Cache-Control": "no-store"}
ID_FORMAT = re.compile(r"(?:[0-9]{13}|[0-9]{5}-[0-9]{7}-[0-9])")
PHONE_FORMAT = re.compile(r"(?:03|\+923)[0-9]{9}")
EMAIL_FORMAT = re.compile(r"[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+")


def normalize_id(value: str) -> str:
    value = value.strip()
    if not ID_FORMAT.fullmatch(value):
        raise ValueError("Enter 13 digits or use the standard CNIC format")
    return value.replace("-", "")


def normalize_email(value: str) -> str:
    value = value.strip()
    if not EMAIL_FORMAT.fullmatch(value):
        raise ValueError("Enter an email address")
    local, domain = value.rsplit("@", 1)
    return f"{local}@{domain.lower()}"


def secret(name: str) -> str:
    value = os.getenv(name, "")
    if len(value) < 32:
        raise ValueError(f"{name} must be configured with at least 32 characters")
    return value


def keyed_digest(purpose: str, value: str) -> bytes:
    key = secret("PUCON_CARD_DIGEST_KEY").encode()
    return hmac.digest(key, f"{purpose}:{value}".encode(), "sha256")


class CardFields(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    full_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    email: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=254)]
    phone: Annotated[str, StringConstraints(strip_whitespace=True, min_length=11, max_length=13)]
    semester: Annotated[int, Field(ge=1, le=8)] | None
    institution: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)] | None = None
    degree: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)] | None = None

    _normalize_email = field_validator("email")(normalize_email)

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        if not PHONE_FORMAT.fullmatch(value):
            raise ValueError("Enter a Pakistani mobile number")
        return "+92" + value[1:] if value.startswith("03") else value

    @model_validator(mode="after")
    def require_student_fields(self):
        if self.semester is not None and (self.institution is None or self.degree is None):
            raise ValueError("Students need an institution and degree")
        return self


class CardLookup(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    module_slug: Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")]
    id_number: Annotated[str, Field(max_length=32)]

    _normalize_id = field_validator("id_number")(normalize_id)


class LookupResult(BaseModel):
    card: CardFields | None


async def insert_card(connection: asyncpg.Connection, identifier: str, card: CardFields) -> int | None:
    """Insert within the caller's transaction, e.g. a successful registration."""
    identifier = normalize_id(identifier)
    return await connection.fetchval("""
        INSERT INTO participant_cards (
            id_digest, encrypted_id, full_name, email, phone, semester, institution, degree
        )
        VALUES ($1, pgp_sym_encrypt($2::text, $3::text, 'cipher-algo=aes256'),
                $4, $5, $6, $7, $8, $9)
        ON CONFLICT (id_digest) DO NOTHING
        RETURNING id
    """, keyed_digest("participant", identifier), identifier, secret("PUCON_CARD_ENCRYPTION_KEY"),
        card.full_name, card.email, card.phone, card.semester, card.institution, card.degree)


async def take_lookup_slot(connection: asyncpg.Connection, client: str) -> bool:
    await connection.execute("DELETE FROM participant_lookup_limits WHERE expires_at <= CURRENT_TIMESTAMP")
    result = await connection.fetchval("""
        INSERT INTO participant_lookup_limits AS bucket (client_digest, attempts, expires_at)
        VALUES ($1, 1, CURRENT_TIMESTAMP + INTERVAL '60 seconds')
        ON CONFLICT (client_digest) DO UPDATE
        SET attempts = bucket.attempts + 1
        WHERE bucket.attempts < 12
        RETURNING attempts
    """, keyed_digest("lookup-client", client))
    return result is not None


@router.post("/api/participants/lookup")
async def lookup_card(payload: CardLookup, request: Request, response: Response) -> LookupResult:
    response.headers.update(NO_STORE)
    try:
        client = request.client.host if request.client else "unknown"
        async with request.app.state.database.acquire(timeout=5) as connection:
            if not await take_lookup_slot(connection, client):
                raise HTTPException(429, "Too many lookups. Try again in a minute.",
                                    headers={**NO_STORE, "Retry-After": "60"})
            module = await connection.fetchrow("""
                SELECT is_open, min_team_size, max_team_size, deadline_at, entry_cap, active_entries
                FROM registration_modules WHERE slug = $1
            """, payload.module_slug)
            if module is None or availability(**dict(module), now=datetime.now(UTC)) != "open":
                raise HTTPException(409, "Registration is closed for this module.", headers=NO_STORE)
            row = await connection.fetchrow("""
                SELECT full_name, email, phone, semester, institution, degree
                FROM participant_cards WHERE id_digest = $1
            """, keyed_digest("participant", payload.id_number))
    except (OSError, TimeoutError, ValueError, asyncpg.PostgresError) as exc:
        logger.warning("Participant card lookup unavailable: %s", type(exc).__name__)
        raise HTTPException(503, "Participant lookup unavailable.", headers=NO_STORE) from exc
    return LookupResult(card=CardFields(**dict(row)) if row else None)
