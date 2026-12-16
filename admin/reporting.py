"""Private reports and registration CSV built from the same filter."""

import csv
import hmac
import os
import re
from datetime import date, datetime, time, timedelta
from io import StringIO
from typing import Annotated, Literal

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from settings import PKT

FILTERED = """
WITH filtered AS (
    SELECT r.id, r.module_slug, r.team_name, r.status, r.created_at, r.fee_paisa,
           r.saving_paisa, r.payable_paisa, r.amount_paisa, r.discount_source,
           r.amount_mismatch, r.reference_reused,
           captain.full_name AS captain_name, captain.email AS captain_email
    FROM public.admin_registration_details r
    JOIN public.admin_cards captain ON captain.id = r.captain_id
    WHERE ($1::text IS NULL OR strpos(r.id::text, lower($1)) > 0
        OR strpos(lower(coalesce(r.team_name, '')), lower($1)) > 0
        OR strpos(replace(r.module_slug, '-', ' '), lower($1)) > 0
        OR strpos(r.module_slug, lower($1)) > 0
        OR strpos(lower(r.transfer_reference), lower($1)) > 0
        OR EXISTS (
            SELECT FROM public.admin_registration_members m
            WHERE m.registration_id = r.id AND (
                strpos(lower(m.full_name), lower($1)) > 0
                OR strpos(lower(m.email), lower($1)) > 0
                OR strpos(m.participant_uuid::text, lower($1)) > 0
                OR strpos(m.phone, CASE WHEN $1 LIKE '03%' THEN '+92' || substr($1, 2) ELSE $1 END) > 0
            )
        )
        OR ($9::bytea IS NOT NULL AND r.id IN (SELECT pucon_api.registrations_for_card($9))))
      AND ($2::text IS NULL OR r.module_slug = $2)
      AND ($3::text IS NULL OR r.status = $3)
      AND ($4::timestamptz IS NULL OR r.created_at >= $4)
      AND ($5::timestamptz IS NULL OR r.created_at < $5)
      AND ($6::text IS NULL OR coalesce(r.discount_source, 'none') = $6)
      AND (($7::text IS NULL AND $8::integer IS NULL) OR EXISTS (
          SELECT FROM public.admin_registration_members m
          WHERE m.registration_id = r.id
            AND ($7 IS NULL OR lower(btrim(m.institution)) = lower($7))
            AND ($8 IS NULL OR m.semester = $8)
      ))
)
"""
ROW_ORDER = "SELECT * FROM filtered ORDER BY created_at DESC, id DESC"
SUMMARY = """
SELECT count(*) AS entries,
       count(*) FILTER (WHERE status = 'pending') AS pending,
       count(*) FILTER (WHERE status = 'confirmed') AS confirmed,
       count(*) FILTER (WHERE status = 'cancelled') AS cancelled,
       coalesce(sum(payable_paisa) FILTER (WHERE status <> 'cancelled'), 0) AS billed_paisa,
       coalesce(sum(amount_paisa) FILTER (WHERE status = 'confirmed'), 0) AS confirmed_paid_paisa,
       coalesce(sum(saving_paisa) FILTER (WHERE status <> 'cancelled'), 0) AS discount_paisa,
       (SELECT count(DISTINCT m.id) FROM filtered f
           JOIN public.admin_registration_members m ON m.registration_id = f.id) AS participants
FROM filtered
"""
MODULES = """
SELECT m.slug, m.entry_cap, m.active_entries,
       coalesce(matches.entries, 0) AS entries
FROM public.registration_modules m
LEFT JOIN (SELECT module_slug, count(*) AS entries FROM filtered GROUP BY module_slug) matches
    ON matches.module_slug = m.slug
ORDER BY m.slug
"""
INSTITUTIONS = """
SELECT coalesce(min(nullif(btrim(m.institution), '')), 'Unspecified') AS institution,
       count(DISTINCT m.id) AS participants
FROM filtered f JOIN public.admin_registration_members m ON m.registration_id = f.id
GROUP BY lower(nullif(btrim(m.institution), '')) ORDER BY participants DESC, institution
"""
DAYS = """
SELECT (created_at AT TIME ZONE 'Asia/Karachi')::date AS day, count(*) AS entries
FROM filtered GROUP BY day ORDER BY day
"""
DISCOUNTS = """
SELECT coalesce(discount_source, 'none') AS source, count(*) AS entries, sum(saving_paisa) AS saving_paisa
FROM filtered WHERE status <> 'cancelled' GROUP BY 1 ORDER BY source
"""

CSV_FIELDS = (
    "registration_id", "module", "team_name", "captain_name", "captain_email",
    "status", "registered_at_pkt", "fee_pkr", "discount_pkr", "billed_pkr", "paid_pkr", "discount_source",
)


async def filters(
    q: Annotated[str | None, Query(max_length=120)] = None,
    module: Annotated[str | None, Query(max_length=100)] = None,
    status: Literal["pending", "confirmed", "cancelled"] | None = None,
    since: date | None = None,
    until: date | None = None,
    discount: Literal["none", "fcit", "code"] | None = None,
    institution: Annotated[str | None, Query(max_length=160)] = None,
    semester: Annotated[int | None, Query(ge=1, le=8)] = None,
) -> tuple:
    if (since and until and since > until) or until == date.max:
        raise HTTPException(422, "Enter a valid date range.")
    return (
        (q or "").strip() or None, module, status,
        datetime.combine(since, time.min, PKT) if since else None,
        datetime.combine(until + timedelta(days=1), time.min, PKT) if until else None,
        discount, (institution or "").strip() or None, semester,
    )


PageSize = Literal[10, 25, 50, 100]


class ReportSearch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    q: Annotated[str | None, Field(max_length=120)] = None
    module: Annotated[str | None, Field(max_length=100)] = None
    status: Literal["pending", "confirmed", "cancelled"] | None = None
    since: date | None = None
    until: date | None = None
    discount: Literal["none", "fcit", "code"] | None = None
    institution: Annotated[str | None, Field(max_length=160)] = None
    semester: Annotated[int | None, Field(ge=1, le=8)] = None


class ReportPage(ReportSearch):
    page: Annotated[int, Field(ge=1, le=1_000_000)] = 1
    page_size: PageSize = 25


async def private_filters(search: ReportSearch) -> tuple:
    arguments = await filters(**search.model_dump(include=set(ReportSearch.model_fields)))
    query = arguments[0]
    digest = None
    if query and re.fullmatch(r"(?:[0-9]{13}|[0-9]{5}-[0-9]{7}-[0-9])", query):
        key = os.getenv("PUCON_CARD_DIGEST_KEY", "")
        if len(key) < 32:
            raise HTTPException(503, "CNIC search requires the configured participant lookup key.")
        digest = hmac.digest(key.encode(), ("participant:" + query.replace("-", "")).encode(), "sha256")
    return (*arguments, digest)


def csv_text(value: str | None) -> str:
    if not value:
        return ""
    if value.startswith(("\t", "\r", "\n")) or value.lstrip().startswith(tuple("=+-@＝＋－＠")):
        return "'" + value
    return value


def pkr(paisa: int) -> str:
    return f"{paisa // 100}.{paisa % 100:02d}"


def csv_record(registration):
    return (
        str(registration["id"]), registration["module_slug"], csv_text(registration["team_name"]),
        csv_text(registration["captain_name"]), csv_text(registration["captain_email"]),
        registration["status"], registration["created_at"].astimezone(PKT).isoformat(timespec="seconds"),
        pkr(registration["fee_paisa"]), pkr(registration["saving_paisa"]),
        pkr(registration["payable_paisa"]), pkr(registration["amount_paisa"]),
        registration["discount_source"] or "",
    )


def reporting_router(pool, require_session) -> APIRouter:
    router = APIRouter(prefix="/api/reporting", dependencies=[Depends(require_session)])

    async def report(arguments, page, size):
        try:
            async with pool.acquire(timeout=5) as connection:
                async with connection.transaction(isolation="repeatable_read", readonly=True):
                    summary = dict(await connection.fetchrow(FILTERED + SUMMARY, *arguments))
                    rows = await connection.fetch(FILTERED + ROW_ORDER + " LIMIT $10 OFFSET $11",
                                                  *arguments, size, (page - 1) * size)
                    grouped = {}
                    for name, query in (("modules", MODULES), ("institutions", INSTITUTIONS),
                                        ("days", DAYS), ("discounts", DISCOUNTS)):
                        grouped[name] = [dict(row) for row in await connection.fetch(FILTERED + query, *arguments)]
        except (asyncpg.PostgresError, OSError, TimeoutError):
            raise HTTPException(503, "Reporting database unavailable.") from None
        return {
            "summary": summary, "rows": [dict(row) for row in rows], "page": page, "page_size": size, **grouped,
        }

    @router.get("")
    async def read_report(arguments: Annotated[tuple, Depends(filters)],
                          page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
                          page_size: int = 25):
        if page_size not in (10, 25, 50, 100):
            raise HTTPException(422, "Choose 10, 25, 50 or 100 entries per page.")
        return await report((*arguments, None), page, page_size)

    @router.post("/search")
    async def search_report(search: ReportPage):
        return await report(await private_filters(search), search.page, search.page_size)

    @router.post("/registration-ids")
    async def matching_ids(search: ReportSearch):
        arguments = await private_filters(search)
        try:
            records = await pool.fetch(FILTERED + "SELECT id FROM filtered", *arguments)
        except (asyncpg.PostgresError, OSError, TimeoutError):
            raise HTTPException(503, "Could not retrieve matching registrations.") from None
        return {"ids": [row["id"] for row in records]}

    def export(arguments):
        async def rows():
            output = StringIO()
            writer = csv.writer(output, quoting=csv.QUOTE_ALL)

            def line(fields):
                output.seek(0)
                output.truncate()
                writer.writerow(fields)
                return output.getvalue()

            async with pool.acquire(timeout=5) as connection:
                async with connection.transaction(readonly=True):
                    yield line(CSV_FIELDS)
                    async for registration in connection.cursor(FILTERED + ROW_ORDER, *arguments):
                        yield line(csv_record(registration))

        return StreamingResponse(rows(), media_type="text/csv", headers={
            "Content-Disposition": 'attachment; filename="pucon-registrations.csv"',
            "Cache-Control": "no-store",
        })

    @router.get("/registrations.csv")
    async def get_export(arguments: Annotated[tuple, Depends(filters)]):
        return export((*arguments, None))

    @router.post("/registrations.csv")
    async def post_export(search: ReportSearch):
        return export(await private_filters(search))

    return router
