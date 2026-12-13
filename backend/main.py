import logging
import os
from contextlib import asynccontextmanager
from datetime import UTC, datetime

import asyncpg
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel
from starlette.middleware.trustedhost import TrustedHostMiddleware

from module_rules import Availability, availability

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with asyncpg.create_pool(min_size=0, max_size=5, timeout=5, command_timeout=5) as pool:
        app.state.database = pool
        yield


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
hosts = os.getenv("PUCON_ALLOWED_HOSTS", "localhost,127.0.0.1")
allowed_hosts = [host.strip() for host in hosts.split(",") if host.strip()]
if not allowed_hosts or any("*" in host for host in allowed_hosts):
    raise ValueError("PUCON_ALLOWED_HOSTS must contain explicit hostnames")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


class ModuleAvailability(BaseModel):
    slug: str
    min_team_size: int | None
    max_team_size: int | None
    min_semester: int | None
    max_semester: int | None
    deadline_at: datetime | None
    entry_cap: int | None
    availability: Availability


@app.get("/api/modules")
async def list_modules(request: Request) -> list[ModuleAvailability]:
    try:
        async with request.app.state.database.acquire(timeout=5) as connection:
            rows = await connection.fetch("""
                SELECT slug, is_open, min_team_size, max_team_size,
                       min_semester, max_semester, deadline_at, entry_cap
                FROM module_settings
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
            deadline_at=row["deadline_at"],
            entry_cap=row["entry_cap"],
            availability=availability(
                is_open=row["is_open"],
                min_team_size=row["min_team_size"],
                max_team_size=row["max_team_size"],
                deadline_at=row["deadline_at"],
                entry_cap=row["entry_cap"],
                active_entries=0,  # V2-F supplies pending and confirmed entries.
                now=now,
            ),
        )
        for row in rows
    ]
