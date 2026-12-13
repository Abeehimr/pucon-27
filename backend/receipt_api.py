"""Preflight a receipt image without storing it before submission."""

from asyncio import Semaphore

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from participant_cards import NO_STORE
from receipts import FORMATS, MAX_RECEIPT_BYTES, ReceiptError, validate_receipt

router = APIRouter()
decode_slots = Semaphore(2)


class ReceiptValidation(BaseModel):
    content_type: str
    width: int
    height: int
    size_bytes: int


@router.post("/api/receipts/validate")
async def validate_receipt_upload(request: Request, response: Response) -> ReceiptValidation:
    content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if content_type not in FORMATS:
        raise HTTPException(415, "Use a JPG, PNG, or WebP image.", headers=NO_STORE)

    content_length = request.headers.get("content-length")
    if content_length is not None:
        if not content_length.isascii() or not content_length.isdecimal() or len(content_length) > 20:
            raise HTTPException(400, "Invalid receipt size.", headers=NO_STORE)
        if int(content_length) >= MAX_RECEIPT_BYTES:
            raise HTTPException(413, "The receipt must be under 1 MB.", headers=NO_STORE)

    data = bytearray()
    try:
        async for chunk in request.stream():
            if len(data) + len(chunk) >= MAX_RECEIPT_BYTES:
                raise HTTPException(413, "The receipt must be under 1 MB.", headers=NO_STORE)
            data.extend(chunk)
    except ClientDisconnect:
        raise HTTPException(400, "Receipt upload was interrupted.", headers=NO_STORE) from None

    try:
        async with decode_slots:
            receipt = await run_in_threadpool(validate_receipt, bytes(data), content_type)
    except ReceiptError as exc:
        raise HTTPException(exc.status_code, str(exc), headers=NO_STORE) from None
    response.headers.update(NO_STORE)
    return ReceiptValidation(content_type=receipt.content_type, width=receipt.width,
                             height=receipt.height, size_bytes=len(receipt.data))
