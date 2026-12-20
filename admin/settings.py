"""Session-protected module settings and immutable discount code definitions."""

from datetime import datetime
import re
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Path, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

PKT = ZoneInfo("Asia/Karachi")
TeamSize = Annotated[int, Field(ge=1, le=100)]
Semester = Annotated[int, Field(ge=1, le=8)]
PositiveInt = Annotated[int, Field(ge=1, le=2147483647)]
Slug = Annotated[str, Path(max_length=100, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")]
DiscountKind = Literal["fixed", "percentage"]
CODE_PATTERN = re.compile(r"[A-Z0-9][A-Z0-9_-]{0,31}", re.ASCII | re.IGNORECASE)


class StrictInput(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class ModuleSettings(StrictInput):
    is_open: bool
    allow_non_students: bool
    allow_repeat_entries: bool
    min_team_size: TeamSize | None
    max_team_size: TeamSize | None
    min_semester: Semester | None
    max_semester: Semester | None
    deadline_pkt: Annotated[str, Field(max_length=19)] | None
    entry_cap: PositiveInt | None
    fee_paisa: PositiveInt | None
    fcit_discount_kind: DiscountKind | None
    fcit_discount_value: PositiveInt | None

    @field_validator("deadline_pkt")
    @classmethod
    def valid_deadline(cls, value: str | None) -> str | None:
        if value is not None:
            if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2})?", value):
                raise ValueError("Enter a local date and time in Pakistan time.")
            datetime.fromisoformat(value)
        return value

    @model_validator(mode="after")
    def validate_settings(self):
        for label, minimum, maximum in (
            ("team size", self.min_team_size, self.max_team_size),
            ("semester", self.min_semester, self.max_semester),
        ):
            if minimum is None and maximum is None:
                continue
            if minimum is None or maximum is None or minimum > maximum:
                raise ValueError(f"Enter both {label} bounds in ascending order.")
        if self.is_open and (self.min_team_size is None or self.fee_paisa is None):
            raise ValueError("Set team sizes and a positive fee before opening the module.")
        kind, value = self.fcit_discount_kind, self.fcit_discount_value
        if kind is None and value is None:
            return self
        if kind is None or value is None or self.fee_paisa is None:
            raise ValueError("Set a fee, type and value for the FCIT discount.")
        if kind == "percentage" and value >= 10000:
            raise ValueError("Enter a discount percentage below 100%.")
        saving = value if kind == "fixed" else (self.fee_paisa * value + 5000) // 10000
        if saving >= self.fee_paisa:
            raise ValueError("The fee after FCIT discount must stay positive.")
        return self

    def deadline(self) -> datetime | None:
        return datetime.fromisoformat(self.deadline_pkt).replace(tzinfo=PKT) if self.deadline_pkt else None


class NewDiscount(StrictInput):
    code: Annotated[str, Field(min_length=1, max_length=64)]
    kind: DiscountKind
    value: PositiveInt

    @field_validator("code")
    @classmethod
    def clean_code(cls, value: str) -> str:
        value = value.strip()
        if not CODE_PATTERN.fullmatch(value):
            raise ValueError("Use up to 32 letters, numbers, hyphens or underscores.")
        return value.upper()

    @model_validator(mode="after")
    def check_percentage(self):
        if self.kind == "percentage" and self.value >= 10000:
            raise ValueError("Enter a discount percentage below 100%.")
        return self


ERRORS = {
    "PZ001": (404, "Module not found."),
    "PZ002": (409, "Team size and participant eligibility are locked while active entries exist."),
    "PZ003": (422, "Check the team size and FCIT discount."),
    "PZ004": (409, "That code already exists. Use a different code for a new offer."),
    "PZ006": (409, "Some participants have multiple pending or confirmed entries. Resolve those overlaps before disabling repeat entries."),
    "PZ005": (404, "Discount code not found."),
    "23514": (422, "These settings violate a module or discount rule."),
}


async def database_query(operation, query, *args):
    try:
        return await operation(query, *args)
    except (asyncpg.PostgresError, OSError, TimeoutError) as exc:
        code = getattr(exc, "sqlstate", None)
        status, message = ERRORS.get(code, (503, "Settings database unavailable. Check migrations and permissions."))
        raise HTTPException(status, message) from None


def settings_router(pool, require_session) -> APIRouter:
    router = APIRouter(prefix="/api/settings", dependencies=[Depends(require_session)])

    @router.get("/modules")
    async def list_modules():
        rows = await database_query(pool.fetch, "SELECT * FROM public.registration_modules ORDER BY slug")
        result = []
        for row in rows:
            item = dict(row)
            deadline = item.pop("deadline_at")
            item["deadline_pkt"] = deadline.astimezone(PKT).replace(tzinfo=None).isoformat(timespec="seconds") if deadline else None
            result.append(item)
        return result

    @router.put("/modules/{slug}", status_code=204)
    async def update_module(slug: Slug, payload: ModuleSettings):
        await database_query(pool.execute, """
            SELECT pucon_api.update_module_settings($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        """, slug, payload.is_open, payload.min_team_size, payload.max_team_size,
            payload.min_semester, payload.max_semester, payload.deadline(), payload.entry_cap,
            payload.fee_paisa, payload.fcit_discount_kind, payload.fcit_discount_value, payload.allow_non_students,
            payload.allow_repeat_entries)
        return Response(status_code=204)

    @router.get("/discounts")
    async def list_discounts():
        rows = await database_query(pool.fetch, "SELECT code, kind, value, enabled FROM public.discount_codes ORDER BY code")
        return [dict(row) for row in rows]

    @router.post("/discounts", status_code=201)
    async def create_discount(payload: NewDiscount):
        await database_query(pool.execute, "SELECT pucon_api.create_discount_code($1, $2, $3)",
                             payload.code, payload.kind, payload.value)
        return Response(status_code=201)

    @router.post("/discounts/{code}/disable", status_code=204)
    async def disable_discount(code: Annotated[str, Path(pattern=r"^[A-Z0-9][A-Z0-9_-]{0,31}$")]):
        await database_query(pool.execute, "SELECT pucon_api.disable_discount_code($1)", code)
        return Response(status_code=204)

    return router
