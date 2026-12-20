"""Payment settings and bounded multipart submission for registrations."""

import logging
import os
from pathlib import Path
from uuid import UUID
from dataclasses import asdict

import asyncpg
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from python_multipart.exceptions import MultipartParseError
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser
from starlette.requests import ClientDisconnect

from participant_cards import NO_STORE, take_lookup_slot
from receipts import MAX_RECEIPT_BYTES, ReceiptError, validate_receipt
from registration_submission import RegistrationError, RegistrationInput, RegistrationResult, submit_registration

router = APIRouter()
logger = logging.getLogger(__name__)
MAX_REQUEST_BYTES = 1_250_000
MAX_DETAILS_BYTES = 128_000


def payment_settings() -> tuple[str, str]:
    return os.getenv("PUCON_PAYMENT_INSTRUCTIONS", "").strip(), os.getenv("PUCON_SUPPORT_CONTACT", "").strip()


@router.get("/api/registration/payment-settings")
async def show_payment_settings(response: Response) -> dict[str, str | bool]:
    response.headers.update(NO_STORE)
    instructions, support = payment_settings()
    return {"configured": bool(instructions and support), "instructions": instructions, "support_contact": support}


async def read_submission(request: Request):
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "multipart/form-data":
        raise HTTPException(415, "Send the entry and receipt as multipart form data.", headers=NO_STORE)
    body = bytearray()
    try:
        async for chunk in request.stream():
            if len(body) + len(chunk) > MAX_REQUEST_BYTES:
                raise HTTPException(413, "Registration upload is too large.", headers=NO_STORE)
            body.extend(chunk)
    except ClientDisconnect:
        raise HTTPException(400, "Registration upload was interrupted.", headers=NO_STORE) from None

    async def bounded_body():
        yield bytes(body)
        yield b""

    # The complete body is bounded before multipart parsing. Reject extra parts.
    parser = MultiPartParser(request.headers, bounded_body(), max_files=1, max_fields=1,
                             max_part_size=MAX_DETAILS_BYTES)
    try:
        form = await parser.parse()
        try:
            details = form.get("entry")
            upload = form.get("receipt")
            if not isinstance(details, str) or not isinstance(upload, UploadFile):
                raise HTTPException(422, "Include registration details and one receipt.", headers=NO_STORE)
            payload = RegistrationInput.model_validate_json(details)
            data = await upload.read(MAX_RECEIPT_BYTES)
            receipt = await run_in_threadpool(validate_receipt, data, upload.content_type or "")
        finally:
            await form.close()
    except (MultiPartException, MultipartParseError):
        raise HTTPException(400, "Invalid registration upload.", headers=NO_STORE) from None
    except ValidationError:
        raise HTTPException(422, "Check the participant and payment details.", headers=NO_STORE) from None
    except ReceiptError as exc:
        raise HTTPException(exc.status_code, str(exc), headers=NO_STORE) from None
    return payload, receipt


@router.post("/api/registrations", status_code=201, response_model=RegistrationResult)
async def register(request: Request, response: Response):
    try:
        key = UUID(request.headers.get("idempotency-key", ""))
        if key.version != 4:
            raise ValueError
    except ValueError:
        raise HTTPException(400, "Provide a valid registration submission key.", headers=NO_STORE) from None

    payload, receipt = await read_submission(request)
    instructions, support = payment_settings()
    try:
        async with request.app.state.database.acquire(timeout=5) as connection:
            client = request.client.host if request.client else "unknown"
            if not await take_lookup_slot(connection, f"registration:{client}"):
                raise HTTPException(429, "Too many submissions. Try again in a minute.",
                                    headers={**NO_STORE, "Retry-After": "60"})
            result, replay = await submit_registration(
                connection, payload, receipt, key,
                Path(os.getenv("PUCON_RECEIPT_DIR", "/var/lib/pucon/receipts")),
                instructions, support,
            )
    except RegistrationError as exc:
        body = {"code": exc.code, "detail": str(exc)}
        if exc.quote is not None:
            body["quote"] = asdict(exc.quote)
        return JSONResponse(body, status_code=exc.status, headers=NO_STORE)
    except (OSError, TimeoutError, asyncpg.PostgresError, ValueError) as exc:
        state = getattr(exc, "sqlstate", None)
        if state == "PJ006":
            raise HTTPException(409, "A participant already has an active entry in this module.", headers=NO_STORE) from None
        if state == "PJ010":
            raise HTTPException(409, "This team name is taken in this module. Choose a different name.", headers=NO_STORE) from None
        logger.warning("Registration submission unavailable: %s", type(exc).__name__)
        raise HTTPException(503, "Could not confirm the submission. Retry with the same details.", headers=NO_STORE) from exc

    response.headers.update(NO_STORE)
    if replay:
        response.status_code = 200
    return result
