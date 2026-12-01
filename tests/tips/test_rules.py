import unittest

from api.tips_rules import advancing_teams, late_decided, winner_side


def match(no, stage, home, away, score=None, pens=(None, None), sources=(None, None)):
    hs, as_ = score or (None, None)
    return {"match_no": no, "stage": stage, "home_team_id": home, "away_team_id": away, "home_score": hs, "away_score": as_,
            "home_pens": pens[0], "away_pens": pens[1], "home_source": sources[0], "away_source": sources[1]}


class LateDecidedTest(unittest.TestCase):
    def test_spreadsheet_example_penalties(self):
        """Iran lead the final 1-0 after 85 minutes, USA equalise, Iran win on penalties: not a late decision."""
        self.assertFalse(late_decided([("home", 20), ("away", 88)], pens=(4, 2)))

    def test_spreadsheet_example_comeback(self):
        """Curacao lead 4-0 after 85, Portugal equalise by 90, Curacao win 5-4 in the 92nd: not a late decision."""
        goals = [("home", m) for m in (10, 20, 30, 40)] + [("away", m) for m in (86, 87, 88, 89)] + [("home", 90)]
        self.assertFalse(late_decided(goals))

    def test_changed_outcomes_count(self):
        self.assertTrue(late_decided([("home", 86)]))
        self.assertTrue(late_decided([("home", 20), ("away", 90)]))
        self.assertTrue(late_decided([("home", 20), ("away", 88)], pens=(2, 4)))
        self.assertTrue(late_decided([], pens=(5, 4)))
        self.assertTrue(late_decided([("home", 111)]))

    def test_unchanged_outcomes_do_not(self):
        self.assertFalse(late_decided([]))
        self.assertFalse(late_decided([("home", 85)]))
        self.assertFalse(late_decided([("home", 10), ("home", 89)]))


class AdvancingTeamsTest(unittest.TestCase):
    def test_winner_side(self):
        self.assertEqual(winner_side(match(1, "r16", 1, 2, (2, 1))), "home")
        self.assertEqual(winner_side(match(1, "r16", 1, 2, (1, 1), (3, 4))), "away")
        self.assertIsNone(winner_side(match(1, "r16", 1, 2, (1, 1))))
        self.assertIsNone(winner_side(match(1, "r16", 1, 2)))

    def test_winners_and_losers_move_on(self):
        ms = [match(61, "sf", 1, 2, (2, 1)), match(62, "sf", 3, 4, (0, 0), (3, 4)),
              match(63, "bronze", None, None, sources=("L61", "L62")), match(64, "final", None, None, sources=("W61", "W62"))]
        self.assertEqual([(m["match_no"], side, team) for m, side, team in advancing_teams(ms)],
                         [(63, "home", 2), (63, "away", 3), (64, "home", 1), (64, "away", 4)])

    def test_nothing_to_do(self):
        done = match(64, "final", 1, None, sources=("W61", "W62"))
        self.assertEqual(advancing_teams([match(61, "sf", 1, 2, (2, 1)), match(62, "sf", 3, 4), done]), [])
        played = match(64, "final", 9, 8, (1, 0), sources=("W61", "W62"))
        self.assertEqual(advancing_teams([match(61, "sf", 1, 2, (2, 1)), played]), [])
        self.assertEqual(advancing_teams([match(1, "group", 1, 2, (2, 1)), match(49, "r16", None, None, sources=("W1", "1A"))]), [])

    def test_a_corrected_result_replaces_the_team(self):
        ms = [match(61, "sf", 1, 2, (1, 2)), match(64, "final", 1, None, sources=("W61", "W62"))]
        self.assertEqual([(side, team) for _, side, team in advancing_teams(ms)], [("home", 2)])
