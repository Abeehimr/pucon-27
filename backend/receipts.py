"""Validate and privately store receipt images for registration submission."""

from dataclasses import dataclass, field
from io import BytesIO
from pathlib import Path
import re
import tempfile
from uuid import uuid4

from PIL import Image

MAX_RECEIPT_BYTES = 1_000_000  # Exclusive limit.
MAX_RECEIPT_PIXELS = 20_000_000
FORMATS = {
    "image/jpeg": ("JPEG", "jpg"),
    "image/png": ("PNG", "png"),
    "image/webp": ("WEBP", "webp"),
}
REFERENCE = re.compile(r"[a-f0-9]{32}\.(?:jpg|png|webp)")


class ReceiptError(ValueError):
    status_code = 422


class ReceiptTypeError(ReceiptError):
    status_code = 415


class ReceiptSizeError(ReceiptError):
    status_code = 413


@dataclass(frozen=True)
class ValidatedReceipt:
    content_type: str
    width: int
    height: int
    data: bytes = field(repr=False)


def validate_receipt(data: bytes, content_type: str) -> ValidatedReceipt:
    if content_type not in FORMATS:
        raise ReceiptTypeError("Use a JPG, PNG, or WebP image.")
    if not data:
        raise ReceiptError("The receipt image is empty.")
    if len(data) >= MAX_RECEIPT_BYTES:
        raise ReceiptSizeError("The receipt must be under 1 MB.")

    expected_format, _ = FORMATS[content_type]
    try:
        with Image.open(BytesIO(data), formats=tuple(fmt for fmt, _ in FORMATS.values())) as image:
            if image.format != expected_format:
                raise ReceiptTypeError("The file format does not match the selected image type.")
            width, height = image.size
            if width * height > MAX_RECEIPT_PIXELS:
                raise ReceiptSizeError("The receipt has too many pixels. Use a smaller image.")
            if getattr(image, "n_frames", 1) != 1:
                raise ReceiptError("Use a still image for the receipt.")
            image.verify()
        # verify() alone does not decode the full image for every format.
        with Image.open(BytesIO(data), formats=(expected_format,)) as image:
            image.load()
    except (OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ReceiptError("The receipt image could not be read.") from exc
    return ValidatedReceipt(content_type, width, height, data)


def store_receipt(directory: Path, receipt: ValidatedReceipt) -> str:
    """Store a validated receipt. The caller owns cleanup if submission rolls back."""
    _, extension = FORMATS[receipt.content_type]
    reference = f"{uuid4().hex}.{extension}"
    with tempfile.NamedTemporaryFile(dir=directory, prefix=".receipt-", delete=False) as staged:
        staged_path = Path(staged.name)
        try:
            staged.write(receipt.data)
            staged.close()
            staged_path.replace(directory / reference)
        finally:
            staged_path.unlink(missing_ok=True)
    return reference


def remove_receipt(directory: Path, reference: str) -> None:
    if not REFERENCE.fullmatch(reference):
        raise ValueError("Invalid receipt reference")
    (directory / reference).unlink(missing_ok=True)
