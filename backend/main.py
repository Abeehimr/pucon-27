import asyncio
import logging
import os
from contextlib import asynccontextmanager, suppress
from datetime import UTC, datetime
from pathlib import Path

import asyncpg
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from module_rules import Availability, availability
from participant_cards import router as participant_router
from pricing_api import router as pricing_router
from receipt_api import router as receipt_router
from registration_api import router as registration_router
from receipts import remove_receipt

logger = logging.getLogger(__name__)


async def clean_deleted_receipts(pool, directory: Path):
    while True:
        try:
            async with pool.acquire() as connection:
                references = await connection.fetch("SELECT pucon_api.pending_receipt_deletions() AS reference")
                for row in references:
                    reference = row["reference"]
                    try:
                        remove_receipt(directory, reference)
                    except (OSError, ValueError):
                        logger.warning("Could not remove a queued receipt")
                        continue
                    await connection.execute("SELECT pucon_api.finish_receipt_deletion($1)", reference)
        except asyncpg.UndefinedFunctionError:
            # The development API can start ahead of its migrations.
            pass
        except (asyncpg.PostgresError, OSError, TimeoutError):
            logger.warning("Queued receipt cleanup could not reach the database")
        await asyncio.sleep(20)


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with asyncpg.create_pool(min_size=0, max_size=5, timeout=5, command_timeout=5) as pool:
        app.state.database = pool
        directory = os.getenv("PUCON_RECEIPT_DIR")
        if not directory:
            yield
            return
        cleanup = asyncio.create_task(clean_deleted_receipts(pool, Path(directory)))
        try:
            yield
        finally:
            cleanup.cancel()
            with suppress(asyncio.CancelledError):
                await cleanup


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
hosts = os.getenv("PUCON_ALLOWED_HOSTS", "localhost,127.0.0.1")
allowed_hosts = [host.strip() for host in hosts.split(",") if host.strip()]
if not allowed_hosts or any("*" in host for host in allowed_hosts):
    raise ValueError("PUCON_ALLOWED_HOSTS must contain explicit hostnames")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)
origins = [origin.strip() for origin in os.getenv("PUCON_FRONTEND_ORIGINS", "").split(",") if origin.strip()]
if "*" in origins:
    raise ValueError("PUCON_FRONTEND_ORIGINS must contain explicit origins")
if origins:
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"],
                       allow_headers=["Content-Type", "Idempotency-Key"])
app.include_router(participant_router)
app.include_router(pricing_router)
app.include_router(receipt_router)
app.include_router(registration_router)


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, _error: RequestValidationError):
    # The default body includes the rejected identifier.
    return JSONResponse({"detail": "Check the submitted fields."}, status_code=422,
                        headers={"Cache-Control": "no-store"})



@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


class ModuleAvailability(BaseModel):
    slug: str
    min_team_size: int | None
    max_team_size: int | None
    min_semester: int | None
    max_semester: int | None
    allow_non_students: bool
    allow_repeat_entries: bool
    deadline_at: datetime | None
    entry_cap: int | None
    availability: Availability


@app.get("/api/modules")
async def list_modules(request: Request) -> list[ModuleAvailability]:
    try:
        async with request.app.state.database.acquire(timeout=5) as connection:
            rows = await connection.fetch("""
                SELECT slug, is_open, min_team_size, max_team_size,
                       min_semester, max_semester, allow_non_students, allow_repeat_entries, deadline_at, entry_cap, active_entries
                FROM registration_modules
                ORDER BY slug
            """)
    except (OSError, TimeoutError, asyncpg.PostgresError) as exc:
        logger.warning("Module settings unavailable: %s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Module settings unavailable") from exc

    now = datetime.now(UTC)
    return [
        ModuleAvailability(
            slug=row["slug"],
            min_team_size=row["min_team_size"],
            max_team_size=row["max_team_size"],
            min_semester=row["min_semester"],
            max_semester=row["max_semester"],
            allow_repeat_entries=row["allow_repeat_entries"],
            allow_non_students=row["allow_non_students"],
            deadline_at=row["deadline_at"],
            entry_cap=row["entry_cap"],
            availability=availability(
                is_open=row["is_open"],
                min_team_size=row["min_team_size"],
                max_team_size=row["max_team_size"],
                deadline_at=row["deadline_at"],
                entry_cap=row["entry_cap"],
                active_entries=row["active_entries"],
                now=now,
            ),
        )
        for row in rows
    ]
