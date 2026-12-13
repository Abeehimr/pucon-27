"""Shared roster and availability rules for competition modules."""


def roster_is_eligible(
    semesters: list[int | None],
    *,
    min_team_size: int | None,
    max_team_size: int | None,
    min_semester: int | None,
    max_semester: int | None,
) -> bool:
    if min_team_size is None or max_team_size is None:
        return False
    if not min_team_size <= len(semesters) <= max_team_size:
        return False
    if min_semester is None and max_semester is None:
        return all(semester is None or 1 <= semester <= 12 for semester in semesters)
    if min_semester is None or max_semester is None:
        return False
    return all(
        semester is not None and min_semester <= semester <= max_semester
        for semester in semesters
    )
