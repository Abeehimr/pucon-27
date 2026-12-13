import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image

from receipts import (
    FORMATS, MAX_RECEIPT_BYTES, ReceiptError, ReceiptSizeError, ReceiptTypeError,
    remove_receipt, store_receipt, validate_receipt,
)


def sample_image(image_format="PNG"):
    output = io.BytesIO()
    Image.new("RGB", (40, 30), "white").save(output, format=image_format)
    return output.getvalue()


class ReceiptValidationTests(unittest.TestCase):
    def test_supported_formats(self):
        for content_type, (fmt, _) in FORMATS.items():
            with self.subTest(content_type=content_type):
                receipt = validate_receipt(sample_image(fmt), content_type)
                self.assertEqual((receipt.content_type, receipt.width, receipt.height),
                                 (content_type, 40, 30))

    def test_format_mismatch_and_unsupported_type(self):
        with self.assertRaises(ReceiptTypeError):
            validate_receipt(sample_image(), "image/jpeg")
        with self.assertRaises(ReceiptTypeError):
            validate_receipt(b"%PDF-1.7", "application/pdf")

    def test_reject_empty_invalid_and_truncated_image(self):
        for data in (b"", b"not an image", sample_image()[:-16]):
            with self.subTest(data_size=len(data)), self.assertRaises(ReceiptError):
                validate_receipt(data, "image/png")

    def test_byte_limit_and_decoded_pixel_limit(self):
        with self.assertRaises(ReceiptSizeError):
            validate_receipt(b"0" * MAX_RECEIPT_BYTES, "image/png")
        with patch("receipts.MAX_RECEIPT_PIXELS", 1199), self.assertRaises(ReceiptSizeError):
            validate_receipt(sample_image(), "image/png")

    def test_animated_image_is_rejected(self):
        output = io.BytesIO()
        Image.new("RGB", (10, 10), "white").save(
            output, format="WEBP", save_all=True, append_images=[Image.new("RGB", (10, 10), "black")],
            duration=100, loop=0,
        )
        with self.assertRaisesRegex(ReceiptError, "still image"):
            validate_receipt(output.getvalue(), "image/webp")


class ReceiptStorageTests(unittest.TestCase):
    def test_preflight_never_stores_and_cleanup_is_idempotent(self):
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            data = sample_image()
            receipt = validate_receipt(data, "image/png")
            self.assertEqual(list(directory.iterdir()), [])
            reference = store_receipt(directory, receipt)
            self.assertRegex(reference, r"^[a-f0-9]{32}\.png$")
            self.assertEqual((directory / reference).read_bytes(), data)
            self.assertEqual((directory / reference).stat().st_mode & 0o777, 0o600)
            with self.assertRaises(ValueError):
                remove_receipt(directory, "../not-a-receipt.png")
            remove_receipt(directory, reference)
            remove_receipt(directory, reference)
            self.assertEqual(list(directory.iterdir()), [])

    def test_failed_store_removes_temporary_file(self):
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            receipt = validate_receipt(sample_image(), "image/png")
            with patch.object(Path, "replace", side_effect=OSError), self.assertRaises(OSError):
                store_receipt(directory, receipt)
            self.assertEqual(list(directory.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
