import unittest

from pricing import Discount, Quote, calculate_quote


class PricingTests(unittest.TestCase):
    def test_fixed_larger_than_percentage(self):
        self.assertEqual(
            calculate_quote(100_000, fcit=Discount("percentage", 1000),
                            code=Discount("fixed", 20_000), code_entered=True),
            Quote(100_000, 20_000, 80_000, "code", "applied"),
        )

    def test_fcit_wins_in_a_tie(self):
        self.assertEqual(
            calculate_quote(100_000, fcit=Discount("percentage", 1000),
                            code=Discount("fixed", 10_000), code_entered=True),
            Quote(100_000, 10_000, 90_000, "fcit", "no_extra_saving"),
        )

    def test_unavailable_code_preserves_the_fcit_discount(self):
        for code in (None, Discount("fixed", 100_000), Discount("fixed", 120_000)):
            with self.subTest(code=code):
                self.assertEqual(
                    calculate_quote(100_000, fcit=Discount("percentage", 1000),
                                    code=code, code_entered=True),
                    Quote(100_000, 10_000, 90_000, "fcit", "unavailable"),
                )

    def test_rounds_half_up_without_rounding_away_the_fee(self):
        self.assertEqual(Discount("percentage", 5000).saving(5), 3)
        self.assertEqual(
            calculate_quote(1, fcit=Discount("percentage", 9999), code=None, code_entered=False),
            Quote(1, 0, 1, None, "not_entered"),
        )

    def test_fee_has_to_be_positive(self):
        with self.assertRaises(ValueError):
            calculate_quote(0, fcit=None, code=None, code_entered=False)


if __name__ == "__main__":
    unittest.main()
