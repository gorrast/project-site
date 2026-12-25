"""Pipeline logic that needs no database: rolling form, stale-row deletion, odds masking."""

import sys
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "pipeline"))

import supabase_client  # noqa: E402
from backfill_historical_odds import map_team_name  # noqa: E402
from feature_utils import add_shifted_form_features  # noqa: E402
from train_and_predict import ODDS_COLUMNS, rows_before, with_masked_odds  # noqa: E402


def matches(*rows):
    """(gw, fixture, kickoff day, points) per match for one player."""
    return pd.DataFrame(
        [
            {"player_id": 1, "season": "2026-27", "gw": gw, "fixture": fx, "kickoff_time": f"2026-09-{day:02d}T15:00:00+00:00", "total_points": pts}
            for gw, fx, day, pts in rows
        ]
    ).assign(minutes=90, starts=1, expected_goal_involvements=0.0, goals_scored=0, assists=0,
             clean_sheets=0, bonus=0, defensive_contribution=0, saves=0)


class FormTest(unittest.TestCase):
    def test_double_gameweek_second_match_does_not_see_first(self):
        # GW2 is a double: fixture 30 kicks off before fixture 20.
        df = add_shifted_form_features(matches((1, 10, 1, 4), (2, 30, 8, 10), (2, 20, 9, 2), (3, 40, 15, 6)))
        form = df.set_index("fixture")["form_points_3"]
        self.assertTrue(np.isnan(form[10]))
        self.assertEqual(form[30], 4)
        self.assertEqual(form[20], 4)  # not (4 + 10) / 2
        self.assertEqual(form[40], (4 + 10 + 2) / 3)

    def test_window_follows_kickoff_not_fixture_id(self):
        # GW1 is a double where fixture 11 (1 point) kicks off before fixture 9 (3 points). By kickoff,
        # the last three matches before GW4 score 3, 5 and 7; by fixture id they would be 1, 5 and 7.
        df = add_shifted_form_features(matches((1, 11, 1, 1), (1, 9, 3, 3), (2, 12, 8, 5), (3, 14, 15, 7), (4, 15, 22, 0)))
        self.assertEqual(df.set_index("fixture")["form_points_3"][15], 5)


class FakeTable:
    def __init__(self, client):
        self.client, self.filters = client, {}

    def select(self, *_):
        return self

    def delete(self):
        self.client.deleting = True
        return self

    def eq(self, col, val):
        self.filters[col] = val
        return self

    def in_(self, col, vals):
        self.filters[col] = list(vals)
        return self

    def range(self, start, end):
        self.slice = (start, end + 1)
        return self

    def execute(self):
        if getattr(self.client, "deleting", False):
            self.client.deleted.append(dict(self.filters))
            self.client.deleting = False
            return type("R", (), {"data": []})
        return type("R", (), {"data": self.client.rows[slice(*self.slice)]})


class FakeClient:
    def __init__(self, rows):
        self.rows, self.deleted = rows, []

    def schema(self, _):
        return self

    def table(self, _):
        return FakeTable(self)


class DeleteStaleRowsTest(unittest.TestCase):
    rows = [{"player_id": p, "fixture": f} for p in (1, 2) for f in range(1, 21)]

    def test_deletes_only_in_scope_rows_missing_from_keep(self):
        client = FakeClient(self.rows)
        keep = {(r["player_id"], r["fixture"]) for r in self.rows} - {(1, 5), (2, 6)}
        n = supabase_client.delete_stale_rows(client, "features", "2026-27", keep, in_scope=lambda k: k[0] == 1)
        self.assertEqual(n, 1)
        self.assertEqual(client.deleted, [{"season": "2026-27", "player_id": 1, "fixture": [5]}])

    def test_refuses_when_keep_looks_incomplete(self):
        client = FakeClient(self.rows)
        with self.assertRaises(RuntimeError):
            supabase_client.delete_stale_rows(client, "features", "2026-27", keep=set(), max_share=0.05)
        self.assertEqual(client.deleted, [])


class MiscTest(unittest.TestCase):
    def test_team_names_follow_the_season(self):
        self.assertEqual(map_team_name("Ipswich", {"Ipswich", "Spurs"}), "Ipswich")
        self.assertEqual(map_team_name("Ipswich", {"Ipswich Town", "Spurs"}), "Ipswich Town")
        self.assertEqual(map_team_name("Tottenham", {"Ipswich Town", "Spurs"}), "Spurs")
        self.assertEqual(map_team_name("Man City", {"Man City", "Man Utd"}), "Man City")

    def test_masked_copy_blanks_only_odds(self):
        df = pd.DataFrame({**{c: [0.5] for c in ODDS_COLUMNS}, "form_points_3": [2.0]})
        out = with_masked_odds(df)
        self.assertEqual(len(out), 2)
        self.assertTrue(out.loc[1, ODDS_COLUMNS].isna().all())
        self.assertEqual(out.loc[1, "form_points_3"], 2.0)

    def test_rows_before_excludes_later_seasons(self):
        df = pd.DataFrame({"season": ["2025-26", "2025-26", "2026-27"], "gw": [30, 31, 1]})
        self.assertEqual(rows_before(df, "2025-26", 31).tolist(), [True, False, False])


if __name__ == "__main__":
    unittest.main()
