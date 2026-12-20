import unittest
from datetime import UTC, datetime, timedelta

from module_rules import availability, roster_is_eligible


class RosterTests(unittest.TestCase):
    def test_fixed_team_size_requires_the_configured_count(self):
        for count in (2, 3, 4):
            with self.subTest(count=count):
                self.assertEqual(
                    roster_is_eligible(
                        [None] * count, min_team_size=3, max_team_size=3,
                        min_semester=None, max_semester=None, allow_non_students=True,
                    ),
                    count == 3,
                )

    def test_semester_bounds_apply_to_each_participant(self):
        for semesters, eligible in (([1, 4], True), ([1, 5], False), ([4, None], False)):
            with self.subTest(semesters=semesters):
                self.assertEqual(
                    roster_is_eligible(
                        semesters, min_team_size=1, max_team_size=2,
                        min_semester=1, max_semester=4, allow_non_students=False,
                    ),
                    eligible,
                )

    def test_unrestricted_module_accepts_semester_eight_but_rejects_nine(self):
        for semester, eligible in ((1, True), (8, True), (9, False), (None, True)):
            with self.subTest(semester=semester):
                self.assertEqual(
                    roster_is_eligible(
                        [semester], min_team_size=1, max_team_size=1,
                        min_semester=None, max_semester=None, allow_non_students=True,
                    ),
                    eligible,
                )

    def test_non_students_are_independent_of_student_bounds(self):
        rules = dict(min_team_size=1, max_team_size=2, min_semester=2, max_semester=4)
        self.assertTrue(roster_is_eligible([None, 3], **rules, allow_non_students=True))
        self.assertFalse(roster_is_eligible([None, 5], **rules, allow_non_students=True))
        rules.update(min_semester=None, max_semester=None)
        self.assertFalse(roster_is_eligible([None, 3], **rules, allow_non_students=False))
        self.assertTrue(roster_is_eligible([1, 8], **rules, allow_non_students=False))

    def test_unconfigured_team_sizes_are_ineligible(self):
        self.assertFalse(roster_is_eligible(
            [2], min_team_size=None, max_team_size=None, min_semester=None, max_semester=None, allow_non_students=True,
        ))


class AvailabilityTests(unittest.TestCase):
    def test_status_boundaries(self):
        now = datetime(2027, 1, 1, tzinfo=UTC)
        defaults = dict(
            is_open=True, min_team_size=1, max_team_size=2, deadline_at=None,
            entry_cap=None, active_entries=0, now=now,
        )
        cases = (
            ("open", {}),
            ("closed", {"is_open": False}),
            ("closed", {"max_team_size": None}),
            ("open", {"deadline_at": now + timedelta(seconds=1)}),
            ("expired", {"deadline_at": now}),
            ("expired", {"deadline_at": now - timedelta(seconds=1), "entry_cap": 1, "active_entries": 1}),
            ("open", {"entry_cap": 2, "active_entries": 1}),
            ("full", {"entry_cap": 2, "active_entries": 2}),
            ("full", {"entry_cap": 2, "active_entries": 3}),
        )
        for expected, overrides in cases:
            with self.subTest(overrides=overrides):
                self.assertEqual(availability(**(defaults | overrides)), expected)


if __name__ == "__main__":
    unittest.main()
