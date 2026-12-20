"""Shared roster and availability rules for competition modules."""


from datetime import datetime
from typing import Literal

Availability = Literal["closed", "expired", "full", "open"]


def roster_is_eligible(
    semesters: list[int | None],
    *,
    min_team_size: int | None,
    max_team_size: int | None,
    min_semester: int | None,
    max_semester: int | None,
    allow_non_students: bool,
) -> bool:
    if min_team_size is None or max_team_size is None:
        return False
    if not min_team_size <= len(semesters) <= max_team_size:
        return False
    if min_semester is None and max_semester is None:
        min_semester, max_semester = 1, 8
    if min_semester is None or max_semester is None or not 1 <= min_semester <= max_semester <= 8:
        return False
    return all(
        allow_non_students if semester is None else min_semester <= semester <= max_semester
        for semester in semesters
    )


def availability(
    *,
    is_open: bool,
    min_team_size: int | None,
    max_team_size: int | None,
    deadline_at: datetime | None,
    entry_cap: int | None,
    active_entries: int,
    now: datetime,
) -> Availability:
    if not is_open or min_team_size is None or max_team_size is None:
        return "closed"
    if deadline_at is not None and now >= deadline_at:
        return "expired"
    if entry_cap is not None and active_entries >= entry_cap:
        return "full"
    return "open"
