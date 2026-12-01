import copy
import json
import unittest
from datetime import datetime, timezone

from scripts.tips.common import DATA_DIR
from scripts.tips.seed import SeedError, check, seed
from tests.tips.harness import TipsTestCase

WWC2027 = json.loads((DATA_DIR / "wwc2027.json").read_text())
TEST2023 = json.loads((DATA_DIR / "test2023.json").read_text())


class DataTest(unittest.TestCase):
    def test_shape_of_both_tournaments(self):
        for data in (WWC2027, TEST2023):
            check(data)
            stages = [m["stage"] for m in data["matches"]]
            self.assertEqual({s: stages.count(s) for s in set(stages)},
                             {"group": 48, "r16": 8, "qf": 4, "sf": 2, "bronze": 1, "final": 1})
            self.assertEqual([m["match_no"] for m in data["matches"]], list(range(1, 65)))
            for letter in "ABCDEFGH":
                teams = {t["code"] for t in data["teams"] if t["group_letter"] == letter}
                pairs = {frozenset((m["home"], m["away"])) for m in data["matches"] if m.get("group_letter") == letter}
                self.assertEqual((len(teams), len(pairs)), (4, 6))
                self.assertEqual(set().union(*pairs), teams)

    def test_the_bracket_uses_every_source_once(self):
        for data in (WWC2027, TEST2023):
            sources = [m[s] for m in data["matches"] if m["stage"] != "group" for s in ("home_source", "away_source")]
            groups = [f"{n}{g}" for g in "ABCDEFGH" for n in "12"]
            winners = [f"W{n}" for n in range(49, 63)]
            self.assertEqual(sorted(sources), sorted(groups + winners + ["L61", "L62"]))


class SeedTest(TipsTestCase):
    def counts(self, tid):
        tables = ("tournament_teams", "matches", "tournament_stages", "bonus_questions")
        return [len(self.service.table(t).select("*").eq("tournament_id", tid).execute().data) for t in tables]

    def test_creates_a_draft_with_a_join_code(self):
        tid, code = seed(self.service, WWC2027)
        self.assertEqual(self.counts(tid), [32, 64, 6, 7])
        self.assertEqual(len(code), 8)
        row = self.service.table("tournaments").select("*").execute().data[0]
        self.assertEqual(row["status"], "draft")
        match = self.service.table("matches").select("*").eq("match_no", 49).execute().data[0]
        self.assertEqual((match["home_source"], match["away_source"], match["home_team_id"]), ("1A", "2B", None))

    def test_rerun_keeps_what_the_admin_owns(self):
        tid, _ = seed(self.service, WWC2027)
        self.pg.execute("update tips.tournaments set status = 'active', prediction_deadline = '2027-06-20T10:00Z'")
        self.pg.execute("update tips.tournament_secrets set join_code = 'egenkod'")
        self.pg.execute("update tips.bonus_questions set active = false, correct_number = 3 where question_key = 'sweden_goals'")
        self.pg.execute("update tips.matches set home_score = 1, away_score = 0, result_locked = true where match_no = 1")
        self.pg.execute("update tips.matches set home_team_id = (select min(id) from tips.teams) where match_no = 49")
        again, code = seed(self.service, WWC2027)
        self.assertEqual((again, code), (tid, None))
        self.assertEqual(self.counts(tid), [32, 64, 6, 7])
        one = lambda q: self.pg.execute(q).fetchone()
        self.assertEqual(one("select status, prediction_deadline::date::text from tips.tournaments"), ("active", "2027-06-20"))
        self.assertEqual(one("select join_code from tips.tournament_secrets"), ("egenkod",))
        self.assertEqual(one("select active, correct_number from tips.bonus_questions where question_key = 'sweden_goals'"), (False, 3))
        self.assertEqual(one("select home_score, result_locked from tips.matches where match_no = 1"), (1, True))
        self.assertIsNotNone(one("select home_team_id from tips.matches where match_no = 49")[0])

    def picked_placeholder(self):
        tid, _ = seed(self.service, WWC2027)
        self.pg.execute("update tips.tournaments set status = 'active'")
        ann = self.user("Ann")
        self.service.table("tournament_participants").insert({"tournament_id": tid, "user_id": ann}).execute()
        old = self.pg.execute("select id from tips.teams where code = 'B2'").fetchone()[0]
        self.service.table("predictions_advancement").insert(
            {"tournament_id": tid, "user_id": ann, "stage": "r16", "team_id": old}).execute()
        self.service.table("predictions_bonus").insert(
            {"tournament_id": tid, "user_id": ann, "question_key": "top_scoring_team", "answer_team_id": old}).execute()
        data = copy.deepcopy(WWC2027)
        for team in data["teams"]:
            if team["code"] == "B2":
                team.update(code="SWE", name_sv="Sverige", name_en="Sweden", replaces="B2", fifa_rank=3)
        for match in data["matches"]:
            for side in ("home", "away"):
                if match.get(side) == "B2":
                    match[side] = "SWE"
        return tid, old, data

    def picks(self):
        return self.pg.execute("""select (select t.code from tips.predictions_advancement p join tips.teams t on t.id = p.team_id),
            (select t.code from tips.predictions_bonus p join tips.teams t on t.id = p.answer_team_id)""").fetchone()

    def test_renaming_a_placeholder(self):
        tid, _, data = self.picked_placeholder()
        for _ in range(2):  # the second run is a no-op
            seed(self.service, data)
            self.assertEqual(self.picks(), ("SWE", "SWE"))
            self.assertEqual(self.counts(tid), [32, 64, 6, 7])

    def test_swapping_a_placeholder_for_a_team_from_an_earlier_tournament(self):
        seed(self.service, TEST2023)
        tid, old, data = self.picked_placeholder()
        for _ in range(2):
            seed(self.service, data)
            self.assertEqual(self.picks(), ("SWE", "SWE"))
            self.assertEqual(self.counts(tid), [32, 64, 6, 7])
        self.assertEqual(self.pg.execute("select count(*) from tips.teams where id = %s", (old,)).fetchone(), (0,))

    def test_refuses_locked_tournaments_and_late_deadlines(self):
        seed(self.service, WWC2027)
        with self.assertRaises(SeedError):
            seed(self.service, WWC2027, now=datetime(2027, 6, 24, 16, tzinfo=timezone.utc))
        late = copy.deepcopy(WWC2027)
        late["tournament"]["prediction_deadline"] = "2027-06-24T16:00:01Z"
        with self.assertRaises(SeedError):
            seed(self.service, late)
        self.pg.execute("update tips.tournaments set prediction_deadline = '2027-06-24T16:00:01Z'")
        with self.assertRaises(SeedError):
            seed(self.service, WWC2027)
        self.pg.execute("update tips.tournaments set prediction_deadline = '2027-06-24T16:00:00Z', status = 'archived'")
        with self.assertRaises(SeedError):
            seed(self.service, WWC2027)
