"""Compute a positive entry price using integer paisa."""

from dataclasses import dataclass
from typing import Literal

DiscountSource = Literal["fcit", "code"]
CodeStatus = Literal["not_entered", "unavailable", "applied", "no_extra_saving"]


@dataclass(frozen=True)
class Discount:
    kind: Literal["fixed", "percentage"]
    value: int

    def saving(self, fee_paisa: int) -> int:
        if self.kind == "percentage":
            saving = (fee_paisa * self.value + 5000) // 10000
        else:
            saving = self.value
        return saving if 0 < saving < fee_paisa else 0


@dataclass(frozen=True)
class Quote:
    fee_paisa: int
    saving_paisa: int
    payable_paisa: int
    discount_source: DiscountSource | None
    code_status: CodeStatus


def calculate_quote(
    fee_paisa: int,
    *,
    fcit: Discount | None,
    code: Discount | None,
    code_entered: bool,
) -> Quote:
    if fee_paisa <= 0:
        raise ValueError("Entry fee must be positive")

    fcit_saving = fcit.saving(fee_paisa) if fcit else 0
    code_saving = code.saving(fee_paisa) if code else 0
    if code_saving > fcit_saving:
        return Quote(fee_paisa, code_saving, fee_paisa - code_saving, "code", "applied")

    code_status: CodeStatus = "not_entered"
    if code_entered:
        code_status = "no_extra_saving" if code_saving else "unavailable"
    return Quote(
        fee_paisa, fcit_saving, fee_paisa - fcit_saving,
        "fcit" if fcit_saving else None, code_status,
    )
