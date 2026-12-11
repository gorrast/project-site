import unittest

from api.index import current_streak


def rs(*results):
    return [{"result": r} for r in results]


class CurrentStreakTest(unittest.TestCase):
    def test_counts_trailing_run(self):
        self.assertEqual(current_streak(rs("L", "W", "W", "W")), {"result": "W", "length": 3})
        self.assertEqual(current_streak(rs("W", "L", "L")), {"result": "L", "length": 2})

    def test_draw_or_nothing_is_no_streak(self):
        self.assertIsNone(current_streak(rs("W", "W", "D")))
        self.assertIsNone(current_streak([]))


if __name__ == "__main__":
    unittest.main()
