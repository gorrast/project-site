"""Replays the 2023 World Cup, as ESPN served it, through the sync."""

import copy
import json
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from scripts.tips.seed import seed
from scripts.tips.sync_results import due_matches, espn_day, find_match, match_patch, parse_event, top_scorer_goals
from scripts.tips.sync_results import run as run_sync
from tests.tips.harness import TipsTestCase
from tests.tips.test_seed import TEST2023

EVENTS = json.loads((Path(__file__).parent / "fixtures" / "espn_wwc2023.json").read_text())
BY_NAME = {e["name"]: e for day in EVENTS.values() for e in day}
UTC = timezone.utc


def run(db, now, fetch, lines=None):
    lines = [] if lines is None else lines
    run_sync(db, now, fetch, lines.append)
    return lines


class ParseTest(unittest.TestCase):
    def test_days_are_us_eastern(self):
        self.assertEqual(espn_day("2023-08-06T02:00:00+00:00"), "20230805")
        self.assertEqual(espn_day("2023-08-20T10:00:00+00:00"), "20230820")
        for day, events in EVENTS.items():
            for e in events:
                self.assertEqual(espn_day(e["date"].replace("Z", "+00:00")), day)

    def test_known_matches(self):
        shootout = parse_event(BY_NAME["United States at Sweden"])
        self.assertEqual((shootout["score"], shootout["pens"], shootout["late_decided"]),
                         ({"home": 0, "away": 0}, {"home": 5, "away": 4}, True))
        for name, late in (
            ("Netherlands at Spain", False),     # ESP 81', NED 90+1', ESP 111': same winner as at 85:00
            ("Sweden at Spain", False),          # ESP 81', SWE 88', ESP 89'
            ("South Africa at Sweden", True),    # level until 90'
            ("Argentina at Italy", True),        # 0-0 until 87'
            ("Colombia at Germany", False),      # COL 52', GER 89', COL 90+7'
            ("England at Spain", False),
        ):
            self.assertEqual(parse_event(BY_NAME[name])["late_decided"], late, name)

    def test_every_goal_list_adds_up_including_own_goals(self):
        self.assertEqual([n for n, e in BY_NAME.items() if parse_event(e)["late_decided"] is None], [])

    def test_unreliable_goal_lists_leave_the_flag_to_the_admin(self):
        event = copy.deepcopy(BY_NAME["Argentina at Italy"])
        event["competitions"][0]["details"] = []
        self.assertIsNone(parse_event(event)["late_decided"])
        event = copy.deepcopy(BY_NAME["Argentina at Italy"])
        event["competitions"][0]["details"][0]["clock"]["displayValue"] = ""
        self.assertIsNone(parse_event(event)["late_decided"])
        self.assertEqual(parse_event(event)["score"], {"home": 1, "away": 0})

    def test_scorers(self):
        # Every goal is either a named scorer's or an own goal, and own goals count for nobody.
        for name, e in BY_NAME.items():
            event = parse_event(e)
            own = sum(1 for d in e["competitions"][0].get("details", []) if d.get("scoringPlay") and d.get("ownGoal") and not d.get("shootout"))
            self.assertEqual(sum(x["goals"] for x in event["scorers"].values()) + own, sum(event["score"].values()), name)
        mixed = parse_event(BY_NAME["Morocco at Germany"])  # 6-0 with two own goals
        self.assertEqual(sum(x["goals"] for x in mixed["scorers"].values()), 4)
        shootout = parse_event(BY_NAME["United States at Sweden"])  # 0-0, then penalties
        self.assertEqual(shootout["scorers"], {})
        unnamed = copy.deepcopy(BY_NAME["Argentina at Italy"])
        del unnamed["competitions"][0]["details"][0]["athletesInvolved"]
        self.assertIsNone(parse_event(unnamed)["scorers"])

    def test_top_scorer_adds_up_across_matches(self):
        m = lambda *scorers: {"external_refs": {"scorers": [{"id": i, "goals": g} for i, g in scorers]}}
        self.assertEqual(top_scorer_goals([m(("a", 2), ("b", 1)), m(("b", 2)), {"external_refs": {}}]), 3)
        self.assertEqual(top_scorer_goals([]), 0)

    def test_unfinished_matches_have_no_result(self):
        for name, completed in (("STATUS_SECOND_HALF", False), ("STATUS_POSTPONED", True), ("STATUS_ABANDONED", True)):
            event = copy.deepcopy(BY_NAME["Argentina at Italy"])
            event["competitions"][0]["status"]["type"] = {"name": name, "completed": completed}
            self.assertFalse(parse_event(event)["done"])


def row(no, stage, home=None, away=None, kickoff="2023-08-05T05:00:00+00:00", **more):
    return {"id": no, "match_no": no, "stage": stage, "group_letter": None, "kickoff": kickoff, "home_team_id": home, "away_team_id": away,
            "home_source": None, "away_source": None, "home_score": None, "away_score": None, "home_pens": None, "away_pens": None,
            "late_decided": None, "result_locked": False, "external_refs": {}, **more}


class MatchingTest(unittest.TestCase):
    EVENT = parse_event(BY_NAME["Spain at Switzerland"])  # 1-5, r16, 2023-08-05 05:00
    TEAMS = {"home": 1, "away": 2}

    def find(self, *rows, event=None, teams=None):
        m = find_match(event or self.EVENT, list(rows), teams or self.TEAMS)
        return m and m["match_no"]

    def test_by_id_then_teams_then_kickoff(self):
        self.assertEqual(self.find(row(1, "r16", 1, 2), row(2, "r16", external_refs={"espn": "622601"})), 2)
        self.assertEqual(self.find(row(1, "r16"), row(2, "r16", 2, 1, "2023-09-01T00:00:00+00:00")), 2)
        self.assertEqual(self.find(row(1, "r16", kickoff="2023-08-05T08:00:00+00:00"), row(2, "r16", kickoff="2023-08-05T05:30:00+00:00")), 2)

    def test_never_guesses(self):
        self.assertIsNone(self.find(row(1, "r16"), row(2, "r16")))                                             # same kickoff
        self.assertIsNone(self.find(row(1, "r16", kickoff="2023-08-06T05:00:00+00:00"), row(2, "r16", 8, 9)))  # a day off
        self.assertIsNone(self.find(row(1, "r16", 1, 7), row(2, "r16", 8, 9)))                                 # other opponent
        self.assertIsNone(self.find(row(1, "qf", 1, 2)))
        group = {**self.EVENT, "stage": "group"}
        self.assertIsNone(self.find(row(1, "group", 1, 3), event=group))

    def test_one_known_team_is_enough_when_it_fits(self):
        self.assertEqual(self.find(row(1, "r16", 1), row(2, "r16", 8)), 1)

    def test_scores_follow_our_home_and_away(self):
        patch = match_patch(self.EVENT, row(1, "r16", 2, 1), self.TEAMS)
        self.assertEqual((patch["home_score"], patch["away_score"]), (5, 1))
        patch = match_patch(self.EVENT, row(1, "r16", None, 1), self.TEAMS)
        self.assertEqual((patch["home_team_id"], patch["home_score"], patch["away_score"]), (2, 5, 1))
        self.assertNotIn("away_team_id", patch)

    def test_swapped_shootout(self):
        event = parse_event(BY_NAME["United States at Sweden"])
        patch = match_patch(event, row(1, "r16", 2, 1), self.TEAMS)
        self.assertEqual((patch["home_pens"], patch["away_pens"]), (4, 5))

    def test_level_knockout_without_shootout_is_not_recorded(self):
        event = {**parse_event(BY_NAME["United States at Sweden"]), "pens": None}
        self.assertEqual(match_patch(event, row(1, "r16", 1, 2), self.TEAMS), {})

    def test_unknown_teams_are_not_recorded(self):
        self.assertEqual(match_patch(self.EVENT, row(1, "r16"), {"home": None, "away": None}), {})

    def test_due(self):
        now = datetime(2023, 8, 5, 7, tzinfo=UTC)
        due = lambda *rows: [m["match_no"] for m in due_matches(list(rows), now)]
        self.assertEqual(due(row(1, "r16", 1, 2)), [1])
        self.assertEqual(due(row(1, "r16", 1, 2, "2023-08-05T05:15:00+00:00")), [])
        self.assertEqual(due(row(1, "r16", 1, 2, result_locked=True), row(2, "r16", 1, 2, home_score=0, away_score=1)), [])
        later = row(49, "r16", kickoff="2023-08-07T05:00:00+00:00", home_source="1A", away_source="2B")
        self.assertEqual(due(row(1, "group", 1, 2, "2023-08-06T05:00:00+00:00", group_letter="A"), later), [])
        self.assertEqual(due(row(1, "group", 1, 2, group_letter="A", home_score=0, away_score=0), later), [49])
        self.assertEqual(due(row(57, "qf", kickoff="2023-08-07T05:00:00+00:00", home_source="W49", away_source="W50")), [])


class ReplayTest(TipsTestCase):
    def setUp(self):
        super().setUp()
        self.tid, _ = seed(self.service, TEST2023)
        self.pg.execute("update tips.tournaments set status = 'active'")
        self.calls = []

    def fetch_at(self, now):
        """ESPN as it looked at `now`: later matches are scheduled, and only the next round's teams are known."""

        def fetch(league, day):
            self.assertEqual(league, "fifa.wwc")
            self.calls.append(day)
            events = copy.deepcopy(EVENTS[day])
            for e in events:
                if datetime.fromisoformat(e["date"].replace("Z", "+00:00")) + timedelta(hours=2) > now:
                    c = e["competitions"][0]
                    c["status"]["type"] = {"name": "STATUS_SCHEDULED", "completed": False}
                    c["details"] = []
                    for team in c["competitors"]:
                        team["score"] = "0"
                        team.pop("shootoutScore", None)
                        if e["season"]["slug"] not in ("group-stage", "round-of-16"):
                            team["team"] = {"id": "-1", "abbreviation": "TBD"}
            return {"events": events}

        return fetch

    def replay(self):
        lines, now = [], datetime(2023, 7, 20, 9, tzinfo=UTC)
        while now < datetime(2023, 8, 21, tzinfo=UTC):
            lines += run(self.service, now, self.fetch_at(now))
            now += timedelta(hours=6)
        return lines

    def check_final_state(self, lines):
        self.assertEqual(len(lines), 64)
        one = lambda q: self.pg.execute(q).fetchone()
        self.assertEqual(one("select count(*) from tips.matches where home_score is null or late_decided is null or home_team_id is null"), (0,))
        stage = lambda s: {r[0] for r in self.pg.execute(
            "select t.code from tips.v_team_stage v join tips.teams t on t.id = v.team_id where stage = %s", (s,)).fetchall()}
        self.assertEqual(stage("r16"), {"SUI", "NOR", "AUS", "NGA", "JPN", "ESP", "ENG", "DEN", "NED", "USA", "FRA", "JAM", "SWE", "RSA", "COL", "MAR"})
        self.assertEqual(stage("qf"), {"ESP", "NED", "JPN", "SWE", "AUS", "FRA", "ENG", "COL"})
        self.assertEqual(stage("sf"), {"ESP", "SWE", "AUS", "ENG"})
        self.assertEqual((stage("final"), stage("champion"), stage("bronze")), ({"ESP", "ENG"}, {"ESP"}, {"SWE"}))
        # 164 goals were scored at the 2023 tournament
        self.assertEqual(one("select sum(home_score + away_score) from tips.matches"), (164,))
        self.assertEqual(one("select home_score, away_score, home_pens, away_pens from tips.matches where match_no = 52"), (0, 0, 5, 4))
        # Hinata Miyazawa (Japan) was the 2023 top scorer with 5
        self.assertEqual(one("select correct_number from tips.bonus_questions where question_key = 'top_scorer_goals'"), (5,))
        leader = one("""select s->>'name', sum((s->>'goals')::int) from tips.matches, jsonb_array_elements(external_refs->'scorers') s
                        group by 1 order by 2 desc limit 1""")
        self.assertEqual(leader, ("Hinata Miyazawa", 5))

    def test_full_tournament(self):
        lines = self.replay()
        self.check_final_state(lines)
        self.assertIn("Sweden-United States 0-0 (5-4 pens), late: YES", lines)
        before = len(self.calls)
        self.assertEqual(run(self.service, datetime(2023, 9, 1, tzinfo=UTC), self.fetch_at(datetime(2023, 9, 1, tzinfo=UTC))), [])
        self.assertEqual(len(self.calls), before)  # nothing due, so ESPN is not called

    def test_full_tournament_without_stored_espn_ids(self):
        """How 2027 will run: no event ids, teams known only by FIFA code."""
        self.pg.execute("update tips.matches set external_refs = '{}'")
        self.pg.execute("update tips.tournament_teams set external_refs = '{}'")
        self.check_final_state(self.replay())

    def test_top_scorer_is_kept_up_to_date(self):
        now = datetime(2023, 7, 27, tzinfo=UTC)
        for hours in range(24 * 7, -1, -6):
            at = now - timedelta(hours=hours)
            run(self.service, at, self.fetch_at(at))
        early = self.pg.execute("select correct_number from tips.bonus_questions where question_key = 'top_scorer_goals'").fetchone()[0]
        self.assertTrue(0 < early < 5, early)

    def test_hand_entered_results_have_no_scorers(self):
        self.pg.execute("update tips.matches set home_score = 9, away_score = 8, result_locked = true where match_no = 1")
        now = datetime(2023, 7, 22, tzinfo=UTC)
        run(self.service, now, self.fetch_at(now))
        self.assertEqual(self.pg.execute("select external_refs ? 'scorers' from tips.matches where match_no = 1").fetchone(), (False,))
        self.assertEqual(self.pg.execute("select external_refs ? 'scorers' from tips.matches where match_no = 3").fetchone(), (True,))

    def test_round_of_16_is_filled_in_before_it_starts(self):
        now = datetime(2023, 8, 3, 20, tzinfo=UTC)
        for hours in range(24 * 15, -1, -6):
            at = now - timedelta(hours=hours)
            run(self.service, at, self.fetch_at(at))
        self.assertEqual(self.pg.execute("select count(*) from tips.v_team_stage where stage = 'r16'").fetchone(), (16,))

    def test_hand_entered_results_are_never_touched(self):
        self.pg.execute("update tips.matches set home_score = 9, away_score = 8, result_locked = true where match_no = 1")
        self.pg.execute("update tips.matches set result_locked = true where match_no = 2")
        now = datetime(2023, 7, 22, tzinfo=UTC)
        run(self.service, now, self.fetch_at(now))
        rows = self.pg.execute("select match_no, home_score, away_score from tips.matches where match_no <= 3 order by 1").fetchall()
        self.assertEqual(rows, [(1, 9, 8), (2, None, None), (3, 0, 0)])

    def test_a_result_saved_by_hand_during_the_run_wins(self):
        now = datetime(2023, 7, 20, 9, 30, tzinfo=UTC)
        inner = self.fetch_at(now)

        def fetch(league, day):
            self.pg.execute("update tips.matches set home_score = 9, away_score = 8, result_locked = true where match_no = 1")
            return inner(league, day)

        self.assertEqual(run(self.service, now, fetch), [])
        self.assertEqual(self.pg.execute("select home_score from tips.matches where match_no = 1").fetchone(), (9,))

    def test_nothing_happens_before_the_lock_or_outside_active(self):
        now = datetime(2023, 8, 21, tzinfo=UTC)
        for state in ("status = 'draft'", "status = 'archived'", "status = 'active', prediction_deadline = '2023-08-22T00:00Z'"):
            self.pg.execute(f"update tips.tournaments set {state}")
            self.assertEqual(run(self.service, now, self.fetch_at(now)), [])
        self.assertEqual(self.calls, [])

    def test_a_feed_error_stops_the_run_without_losing_results(self):
        now = datetime(2023, 7, 22, tzinfo=UTC)
        inner = self.fetch_at(now)

        def fetch(league, day):
            if day == "20230721":
                raise RuntimeError("ESPN is down")
            return inner(league, day)

        announced = []
        with self.assertRaises(RuntimeError):
            run(self.service, now, fetch, announced)
        self.assertEqual(len(announced), 3)
        self.assertEqual(self.pg.execute("select count(home_score) from tips.matches").fetchone(), (3,))
        run(self.service, now, inner)
        self.assertEqual(self.pg.execute("select count(home_score) from tips.matches").fetchone(), (5,))
