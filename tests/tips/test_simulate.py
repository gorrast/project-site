import copy
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, patch

import numpy as np

from scripts.tips import simulate as sim
from scripts.tips.model import Model
from scripts.tips.scoring import Scorer, ranks
from scripts.tips.seed import seed
from scripts.tips.sync_results import run as run_sync
from tests.tips.harness import ROOT, TipsTestCase
from tests.tips.test_seed import TEST2023
from tests.tips.test_sync import EVENTS

UTC = timezone.utc
NOW = datetime(2023, 8, 25, tzinfo=UTC)


def data_2023() -> dict:
    """The seed file in the shape simulate.load returns, with team ids 1.. in file order."""
    ids = {t["code"]: i + 1 for i, t in enumerate(TEST2023["teams"])}
    blank = dict.fromkeys(("home_score", "away_score", "home_pens", "away_pens", "late_decided", "home_source", "away_source", "group_letter"))
    return {
        "tournament": TEST2023["tournament"],
        "teams": [{**t, "team_id": ids[t["code"]]} for t in TEST2023["teams"]],
        "matches": [{**blank, **m, "id": m["match_no"], "home_team_id": ids.get(m.get("home")), "away_team_id": ids.get(m.get("away"))}
                    for m in TEST2023["matches"]],
        "stages": TEST2023["stages"],
        "bonus": [{**q, "active": True, "correct_number": None, "correct_teams": None, "correct_choices": None} for q in TEST2023["bonus_questions"]],
    }


class ModelTest(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(1)
        self.data = data_2023()
        self.id = {t["code"]: t["team_id"] for t in self.data["teams"]}

    def index(self, model, code):
        return model.team_index[self.id[code]]

    def test_probabilities(self):
        model = Model(self.data)
        gaps = np.linspace(-1500, 1500, 61)
        p = model.probabilities(gaps)
        np.testing.assert_allclose(p.sum(axis=1), 1)
        self.assertTrue((p > 0).all())
        np.testing.assert_allclose(p, p[::-1, ::-1])  # symmetric
        np.testing.assert_allclose(p[:, 0] + p[:, 1] / 2, model.expectancy(gaps))
        self.assertTrue((np.diff(p[:, 0]) > 0).all())

    def test_structure_of_every_simulated_tournament(self):
        s = Model(self.data).simulate(self.rng, 3000)
        sizes = {"r16": 16, "qf": 8, "sf": 4, "final": 2, "champion": 1, "bronze": 1}
        for stage, n in sizes.items():
            self.assertEqual(set(s["reached"][stage].sum(axis=1)), {n}, stage)
        for inner, outer in (("qf", "r16"), ("sf", "qf"), ("final", "sf"), ("champion", "final"), ("bronze", "sf")):
            self.assertFalse((s["reached"][inner] & ~s["reached"][outer]).any(), inner)
        self.assertFalse((s["reached"]["bronze"] & s["reached"]["final"]).any())
        letters = np.array([t["group_letter"] for t in self.data["teams"]])
        for letter in "ABCDEFGH":
            self.assertEqual(set(s["reached"]["r16"][:, letters == letter].sum(axis=1)), {2})

    def test_group_winners_have_the_most_points(self):
        s = Model(self.data).simulate(self.rng, 2000)
        points = np.zeros((2000, 32))
        for i, m in enumerate([m for m in self.data["matches"] if m["stage"] == "group"]):
            points[:, m["home_team_id"] - 1] += np.choose(s["outcomes"][:, i], [3, 1, 0])
            points[:, m["away_team_id"] - 1] += np.choose(s["outcomes"][:, i], [0, 1, 3])
        letters = np.array([t["group_letter"] for t in self.data["teams"]])
        for letter in "ABCDEFGH":
            g = points[:, letters == letter]
            through = s["reached"]["r16"][:, letters == letter]
            worst_in = np.where(through, g, 99).min(axis=1)
            best_out = np.where(through, -1, g).max(axis=1)
            self.assertTrue((worst_in >= best_out).all(), letter)

    def test_better_teams_win_more(self):
        model = Model(self.data)
        champion = model.simulate(self.rng, 8000)["reached"]["champion"].mean(axis=0)
        self.assertGreater(champion[self.index(model, "USA")], champion[self.index(model, "ZAM")] * 3)

    def test_played_matches_are_fixed(self):
        for m in self.data["matches"][:6]:
            m["home_score"], m["away_score"] = 0, 7
        s = Model(self.data).simulate(self.rng, 500)
        self.assertTrue((s["outcomes"][:, :6] == 2).all())

    def played_final(self, hs, as_, hp=None, ap=None):
        m = self.data["matches"][63]
        m.update(home_team_id=self.id["ENG"], away_team_id=self.id["ZAM"], home_score=hs, away_score=as_, home_pens=hp, away_pens=ap)
        model = Model(self.data)
        champion = model.simulate(self.rng, 50)["reached"]["champion"]
        return {t["code"] for t in self.data["teams"] if champion[:, model.team_index[t["team_id"]]].all()}

    def test_a_played_final_decides_the_champion(self):
        self.assertEqual(self.played_final(2, 1), {"ENG"})
        self.assertEqual(self.played_final(1, 2), {"ZAM"})
        self.assertEqual(self.played_final(1, 1, 5, 4), {"ENG"})
        self.assertEqual(self.played_final(1, 1, 3, 4), {"ZAM"})

    def test_real_fixtures_beat_the_modelled_standings(self):
        """FIFA's deeper tie-breaks are not modelled, so a pairing that is set wins over the group table."""
        for m in self.data["matches"]:
            if m["group_letter"] == "A":
                m["home_score"], m["away_score"] = 0, 0  # everyone level
        self.data["matches"][48]["home_team_id"] = self.id["PHI"]
        model = Model(self.data)
        r16 = model.simulate(self.rng, 50)["reached"]["r16"]
        self.assertTrue(r16[:, self.index(model, "PHI")].all())

    def test_match_odds_are_used_as_they_are(self):
        m = self.data["matches"][0]
        s = Model(self.data, {m["id"]: (0.1, 0.2, 0.7)}).simulate(self.rng, 40000)
        share = [(s["outcomes"][:, 0] == k).mean() for k in range(3)]
        np.testing.assert_allclose(share, (0.1, 0.2, 0.7), atol=0.01)

    def test_odds_shift_the_ratings(self):
        m = self.data["matches"][0]  # NZL-NOR
        before, after = Model(self.data), Model(self.data, {m["id"]: (0.6, 0.25, 0.15)})
        gap = lambda model: model.points[self.index(model, "NZL")] - model.points[self.index(model, "NOR")]  # noqa: E731
        self.assertGreater(gap(after), gap(before))
        target = 800 * np.log10((0.6 + 0.125) / (1 - 0.725))
        self.assertLess(abs(gap(after) - target), abs(gap(before) - target) * 0.15)
        untouched = self.index(after, "SWE")
        self.assertEqual(after.points[untouched], before.points[untouched])

    def test_winner_market(self):
        model = Model(self.data)
        target = {self.id["ZAM"]: 0.30, self.id["ESP"]: 0.25, self.id["USA"]: 0.15, self.id["SWE"]: 0.15, self.id["GER"]: 0.15}
        for code, team in self.id.items():
            target.setdefault(team, 0.0)
        model.fit_to_winner_market(target, self.rng, rounds=40, size=3000)
        champion = model.simulate(self.rng, 8000)["reached"]["champion"].mean(axis=0)
        self.assertGreater(champion[self.index(model, "ZAM")], 0.15)
        self.assertGreater(champion[self.index(model, "ZAM")], champion[self.index(model, "GER")])

    def test_bonus_answers_are_plausible(self):
        s = Model(self.data).simulate(self.rng, 8000)["bonus"]
        self.assertEqual(set(s), {q["question_key"] for q in self.data["bonus"]})
        self.assertTrue(0.5 < s["sweden_goals"].mean() / 8 < 3)
        self.assertTrue((s["top_scoring_team"].sum(axis=1) >= 1).all())
        self.assertAlmostEqual(s["late_decided_matches"].mean(), 7, delta=0.3)
        self.assertAlmostEqual(s["group_matches_5plus_goals"].mean(), 10, delta=0.3)
        self.assertTrue(set(s["top_scorer_goals"]) <= {5, 6, 7, 10})
        self.assertTrue(8 <= s["lowest_rank_in_qf"].mean() <= 60)
        self.assertEqual(set(s["last_match_4plus_goals"]), {"final", "bronze", "sf", "qf", "earlier_or_none"})
        self.assertAlmostEqual((s["last_match_4plus_goals"] == "final").mean(), 0.25, delta=0.02)

    def test_entered_answers_and_unknown_questions(self):
        for q in self.data["bonus"]:
            if q["question_key"] == "sweden_goals":
                q["correct_number"] = 14
            if q["question_key"] == "last_match_4plus_goals":
                q["correct_choices"] = ["sf", "qf"]
        self.data["bonus"].append({"question_key": "new", "answer_type": "number", "tolerance": 1, "active": True,
                                   "correct_number": None, "correct_teams": None, "correct_choices": None})
        with patch("scripts.tips.model.gha") as gha:
            s = Model(self.data).simulate(self.rng, 100)["bonus"]
        self.assertEqual(set(s["sweden_goals"]), {14})
        self.assertEqual(s["last_match_4plus_goals"], ("sf", "qf"))
        self.assertNotIn("new", s)
        self.assertIn("new", gha.call_args.args[1])

    def test_top_scorer_count_is_a_floor_until_the_final(self):
        q = next(q for q in self.data["bonus"] if q["question_key"] == "top_scorer_goals")
        q["correct_number"] = 6
        s = Model(self.data).simulate(self.rng, 4000)["bonus"]["top_scorer_goals"]
        self.assertEqual(s.min(), 6)  # never below the count so far
        self.assertTrue((s > 6).any())  # and still uncertain
        final = next(m for m in self.data["matches"] if m["stage"] == "final")
        final.update(home_team_id=self.id["ESP"], away_team_id=self.id["ENG"], home_score=1, away_score=0)
        self.assertEqual(set(Model(self.data).simulate(self.rng, 100)["bonus"]["top_scorer_goals"]), {6})

    def test_best_third_formats_are_refused(self):
        self.data["tournament"] = {**self.data["tournament"], "best_thirds": 8}
        with self.assertRaises(NotImplementedError):
            Model(self.data)

    def test_ranks(self):
        self.assertEqual(ranks(np.array([[3.0, 5, 3, 1]])).tolist(), [[2, 1, 2, 4]])
        self.assertEqual(ranks(np.array([[0.1 + 0.2, 0.3]])).tolist(), [[1, 1]])


def event(home, away, *prices, start="2023-07-30T00:00:00Z", books=1):
    outcomes = [{"name": n, "price": p} for n, p in zip((home, away, "Draw"), prices)]
    return {"commence_time": start, "home_team": home, "away_team": away,
            "bookmakers": [{"markets": [{"key": "h2h", "outcomes": outcomes}]}] * books}


class OddsTest(unittest.TestCase):
    FETCHED = datetime(2023, 7, 19, tzinfo=UTC)

    def setUp(self):
        self.data = data_2023()

    def odds(self, *events, fetched=FETCHED):
        with patch("scripts.tips.simulate.gha") as self.gha:
            return sim.match_odds(self.data, list(events), fetched)

    def test_devig_and_order(self):
        o = self.odds(event("New Zealand", "Norway", 4.0, 2.0, 4.0))[1]
        np.testing.assert_allclose(o, (0.25, 0.25, 0.5))
        swapped = self.odds(event("Norway", "New Zealand", 2.0, 4.0, 4.0))[1]
        np.testing.assert_allclose(swapped, (0.25, 0.25, 0.5))
        self.gha.assert_not_called()

    def test_median_over_bookmakers(self):
        e = event("New Zealand", "Norway", 4.0, 2.0, 4.0, books=2)
        e["bookmakers"].append({"markets": [{"key": "h2h", "outcomes": [
            {"name": "New Zealand", "price": 1.01}, {"name": "Norway", "price": 50}, {"name": "Draw", "price": 50}]}]})
        np.testing.assert_allclose(self.odds(e)[1], (0.25, 0.25, 0.5))

    def test_live_odds_are_ignored(self):
        self.assertEqual(self.odds(event("New Zealand", "Norway", 4, 2, 4, start="2023-07-19T00:00:00Z")), {})

    def test_played_unknown_and_ambiguous_matches_are_ignored(self):
        self.assertEqual(self.odds(event("Atlantis", "Norway", 4, 2, 4)), {})
        self.assertIn("Atlantis", self.gha.call_args.args[1])
        self.data["matches"][48].update(home_team_id=self.data["matches"][0]["home_team_id"], away_team_id=self.data["matches"][0]["away_team_id"])
        self.assertEqual(self.odds(event("New Zealand", "Norway", 4, 2, 4)), {})
        self.data["matches"][48].update(home_team_id=None, away_team_id=None)
        self.data["matches"][0].update(home_score=1, away_score=0)
        self.assertEqual(self.odds(event("New Zealand", "Norway", 4, 2, 4)), {})

    def test_name_override(self):
        next(t for t in self.data["teams"] if t["code"] == "USA")["external_refs"] = {"odds": "USA"}
        self.assertEqual(len(self.odds(event("USA", "Vietnam", 1.1, 30, 10))), 1)
        self.assertEqual(self.odds(event("United States", "Vietnam", 1.1, 30, 10)), {})

    def test_winner_market(self):
        payload = [{"bookmakers": [{"markets": [{"key": "outrights", "outcomes": [
            {"name": "Spain", "price": 2.0}, {"name": "Sweden", "price": 4.0}, {"name": "Atlantis", "price": 4.0}]}]}]}]
        w = sim.winner_odds(self.data, payload)
        self.assertAlmostEqual(sum(w.values()), 1)
        self.assertAlmostEqual(max(w.values()), 2 / 3)

    def test_errors_never_contain_the_api_key(self):
        with patch.dict("os.environ", {"ODDS_API_KEY": "topsecret"}), patch("scripts.tips.simulate.requests.get", return_value=Mock(status_code=401)):
            with self.assertRaises(RuntimeError) as e:
                sim.fetch_odds("soccer_x", "h2h")
        self.assertNotIn("topsecret", str(e.exception))


class SimulationTest(TipsTestCase):
    PLAYERS = 12

    def setUp(self):
        super().setUp()
        self.rng = np.random.default_rng(7)
        self.tid, _ = seed(self.service, TEST2023)
        self.pg.execute("update tips.tournaments set status = 'active'")
        self.players = [self.user(f"Player {i:02}") for i in range(self.PLAYERS)]
        self.teams = [r[0] for r in self.pg.execute("select team_id from tips.tournament_teams order by group_letter, team_id").fetchall()]
        groups = np.array(self.teams).reshape(8, 4)
        matches = [r[0] for r in self.pg.execute("select id from tips.matches where stage = 'group' order by match_no").fetchall()]
        for n, uid in enumerate(self.players):
            self.service.table("tournament_participants").insert({"tournament_id": self.tid, "user_id": uid}).execute()
            if n == 0:
                continue  # joined but never picked anything
            base = {"tournament_id": self.tid, "user_id": uid}
            self.service.table("predictions_match").insert(
                [{**base, "match_id": m, "pick": str(self.rng.choice(["1", "X", "2"]))} for m in matches if self.rng.random() < 0.95]).execute()
            through = np.concatenate([self.rng.permutation(g)[:2] for g in groups])
            picks = {"r16": through, "qf": self.rng.permutation(through)[:8], "sf": self.rng.permutation(through)[:4],
                     "final": self.rng.permutation(through)[:2], "bronze": through[:1], "champion": through[1:2]}
            if n == 1:  # gold, silver and bronze right: the medal bonus
                picks |= {"final": self.code("ESP", "ENG"), "bronze": self.code("SWE"), "champion": self.code("ESP")}
            if n == 2:  # wrong runner-up: no bonus
                picks |= {"final": self.code("ESP", "USA"), "bronze": self.code("SWE"), "champion": self.code("ESP")}
            self.service.table("predictions_advancement").insert(
                [{**base, "stage": s, "team_id": int(t)} for s, ts in picks.items() for t in ts]).execute()
            answers = [{"question_key": k, "answer_number": int(self.rng.integers(0, top)), "answer_team_id": None, "answer_choice": None} for k, top in
                       (("sweden_goals", 18), ("top_scorer_goals", 9), ("late_decided_matches", 12), ("group_matches_5plus_goals", 14), ("lowest_rank_in_qf", 40))]
            answers.append({"question_key": "top_scoring_team", "answer_number": None, "answer_team_id": int(self.rng.choice(self.teams)), "answer_choice": None})
            answers.append({"question_key": "last_match_4plus_goals", "answer_number": None, "answer_team_id": None,
                            "answer_choice": str(self.rng.choice(["final", "bronze", "sf", "qf", "earlier_or_none"]))})
            self.service.table("predictions_bonus").insert([{**base, **a} for a in answers]).execute()

    def code(self, *codes):
        return [self.pg.execute("select id from tips.teams where code = %s", (c,)).fetchone()[0] for c in codes]

    def play_until(self, now: datetime):
        """A run only looks at the days that are due, so it takes a few to get through the rounds."""
        def fetch(league, day):
            return {"events": [copy.deepcopy(e) for e in EVENTS.get(day, [])
                               if datetime.fromisoformat(e["date"].replace("Z", "+00:00")) + timedelta(hours=2) <= now]}
        for _ in range(8):
            run_sync(self.service, now, fetch, lambda line: None)

    def answer_everything(self):
        self.pg.execute("update tips.bonus_questions set correct_number = case question_key when 'sweden_goals' then 14 when 'top_scorer_goals' then 5 "
                        "when 'late_decided_matches' then 7 when 'group_matches_5plus_goals' then 10 else 25 end where answer_type = 'number'")
        self.pg.execute("update tips.bonus_questions set correct_teams = %s where answer_type = 'team'", (self.code("ESP", "JPN"),))
        self.pg.execute("update tips.bonus_questions set correct_choices = '{sf,qf}' where answer_type = 'choice'")

    def loaded(self):
        tournament = self.service.table("tournaments").select("*").execute().data[0]
        data = sim.load(self.service, tournament)
        return data, Scorer(data)

    def run_simulation(self, mode="simulate_only", slug=None, now=NOW, fetch=None, iterations=2000):
        return sim.run(self.service, mode, slug, now, self.rng, fetch or (lambda *a: self.fail("odds fetched")), iterations)

    def results(self):
        latest = self.pg.execute("select max(id) from tips.simulation_runs").fetchone()[0]
        return {r["user_id"]: r for r in self.service.table("simulation_results").select("*").eq("run_id", latest).execute().data}

    def test_parity_through_the_whole_tournament(self):
        for day in ("2023-07-20", "2023-07-23", "2023-08-01", "2023-08-04", "2023-08-09", "2023-08-13", "2023-08-17", "2023-08-19", "2023-08-21"):
            self.play_until(datetime.fromisoformat(day + "T23:00:00+00:00"))
            data, scorer = self.loaded()
            sim.check_parity(data, scorer)
        self.assertEqual(sum(m["home_score"] is not None for m in data["matches"]), 64)
        self.assertEqual({r["display_name"] for r in data["leaderboard"] if r["medal_points"]}, {"Player 01"})
        self.answer_everything()
        sim.check_parity(*self.loaded())
        self.pg.execute("update tips.bonus_questions set active = false where question_key = 'sweden_goals'")
        sim.check_parity(*self.loaded())

    def test_parity_catches_drift(self):
        self.play_until(NOW)
        self.answer_everything()
        changes = (
            "create or replace view tips.v_n with (security_invoker = true) as select tournament_id, count(*)::numeric + 1 as n from tips.tournament_participants group by 1",
            "update tips.matches set home_score = away_score, away_score = home_score where match_no = 5",
            "update tips.tournament_stages set multiplier = 3 where stage = 'qf'",
        )
        for change in changes:
            data, scorer = self.loaded()
            sim.check_parity(data, scorer)
            self.pg.execute(change)
            fresh, _ = self.loaded()
            with self.assertRaises(sim.ParityError, msg=change):
                sim.check_parity({**data, "leaderboard": fresh["leaderboard"]}, scorer)
            if "v_n" in change:
                self.pg.execute("create or replace view tips.v_n with (security_invoker = true) as select tournament_id, count(*)::numeric as n from tips.tournament_participants group by 1")

    def test_a_parity_failure_publishes_nothing(self):
        self.play_until(NOW)
        with patch("scripts.tips.simulate.ranks", lambda total: np.zeros(total.shape)):
            with self.assertRaises(sim.ParityError):
                self.run_simulation()
        self.assertEqual(self.pg.execute("select count(*) from tips.simulation_runs").fetchone(), (0,))

    def test_a_finished_tournament_has_no_uncertainty(self):
        self.play_until(NOW)
        self.answer_everything()
        self.assertEqual(self.run_simulation(), ["test2023: 12 players"])
        results = self.results()
        for row in self.service.table("leaderboard").select("*").execute().data:
            r = results[row["user_id"]]
            self.assertEqual((r["p_win"], r["p_top3"]), (float(row["rank"] == 1), float(row["rank"] <= 3)))
            self.assertAlmostEqual(r["expected_points"], row["total"], delta=0.001)

    def test_chances_before_the_first_match(self):
        self.run_simulation(now=datetime(2023, 7, 20, 7, tzinfo=UTC))
        results = self.results()
        self.assertEqual(len(results), self.PLAYERS)
        self.assertTrue(0.999 <= sum(r["p_win"] for r in results.values()) <= 1.1)  # ties can share the win
        self.assertTrue(all(r["p_win"] <= r["p_top3"] for r in results.values()))
        self.assertEqual(results[self.players[0]]["p_win"], 0)  # no picks, no chance
        run = self.service.table("simulation_runs").select("*").execute().data[0]
        self.assertEqual((run["mode"], run["iterations"], run["matches_played"], run["odds_fetched_at"]), ("simulate_only", 2000, 0, None))

    def test_midway(self):
        self.play_until(datetime(2023, 8, 9, 23, tzinfo=UTC))
        self.run_simulation()
        results = self.results()
        points = {r["user_id"]: float(r["total"]) for r in self.service.table("leaderboard").select("*").execute().data}
        self.assertTrue(all(results[u]["expected_points"] >= points[u] - 1e-6 for u in self.players))

    def test_only_locked_active_tournaments_are_simulated(self):
        before = datetime(2023, 7, 20, 6, 59, tzinfo=UTC)
        self.assertEqual(self.run_simulation(now=before), [])
        self.assertEqual(self.run_simulation(slug="other"), [])
        for status in ("draft", "archived"):
            self.pg.execute("update tips.tournaments set status = %s", (status,))
            self.assertEqual(self.run_simulation(), [])

    def test_odds_refresh_cache_and_fallback(self):
        calls = []

        def fetch(sport, market):
            calls.append((sport, market))
            return [event("New Zealand", "Norway", 1.05, 30, 15, start="2030-01-01T00:00:00Z")]

        for _ in range(5):
            self.run_simulation("refresh_and_simulate", fetch=fetch, iterations=50)
        self.assertEqual(set(calls), {("soccer_fifa_world_cup_womens", "h2h")})  # no winner market is configured
        self.assertEqual(self.pg.execute("select count(*) from tips.odds_cache").fetchone(), (sim.KEEP_ODDS,))

        def broken(sport, market):
            raise RuntimeError("The odds API answered 500")

        self.run_simulation("refresh_and_simulate", fetch=broken, iterations=50)
        self.run_simulation(iterations=50)
        runs = self.service.table("simulation_runs").select("*").order("id", desc=True).execute().data
        self.assertIsNotNone(runs[0]["odds_fetched_at"])
        self.assertEqual(runs[0]["odds_fetched_at"], runs[1]["odds_fetched_at"])

    def test_winner_market_is_used_when_configured(self):
        self.pg.execute("update tips.tournaments set external_refs = external_refs || '{\"odds_winner\": \"soccer_w\"}'")
        payload = [{"bookmakers": [{"markets": [{"key": "outrights", "outcomes": [{"name": "Spain", "price": 2}, {"name": "Sweden", "price": 2}]}]}]}]
        with patch.object(Model, "fit_to_winner_market") as fit:
            self.run_simulation("refresh_and_simulate", fetch=lambda sport, market: payload if market == "outrights" else [], iterations=50)
            fit.assert_called_once()
            self.play_until(NOW)
            self.pg.execute("update tips.odds_cache set fetched_at = '2023-07-21T00:00Z' where market = 'outrights'")
            self.run_simulation(iterations=50)
            fit.assert_called_once()  # older than the latest result

    def test_who_may_read_what(self):
        self.run_simulation("refresh_and_simulate", fetch=lambda *a: [], iterations=50)
        for client in (self.anon, self.as_user(self.players[0])):
            self.assertEqual(len(client.table("simulation_results").select("*").execute().data), self.PLAYERS)
            self.assertEqual(len(client.table("simulation_runs").select("*").execute().data), 1)
            self.denied(lambda: client.table("odds_cache").select("*").execute())
            self.denied(lambda: client.table("simulation_results").update({"p_win": 1}).execute())
            self.denied(lambda: client.table("simulation_runs").delete().execute())

    def test_the_cleanup_sql_in_the_setup_guide(self):
        """docs/tips/SETUP.md, step 6, on a tournament with everything in it."""
        self.play_until(NOW)
        self.answer_everything()
        self.run_simulation("refresh_and_simulate", fetch=lambda *a: [], iterations=50)
        post = {"tournament_id": self.tid, "user_id": self.players[0], "body": "Hej"}
        first = self.service.table("posts").insert(post).execute().data[0]
        self.service.table("posts").insert({**post, "parent_id": first["id"]}).execute()
        self.service.table("post_likes").insert({"post_id": first["id"], "user_id": self.players[1]}).execute()
        self.service.table("tournament_history").insert(
            {"tournament_id": self.tid, "user_id": self.players[0], "final_rank": 1, "final_points": 1}).execute()
        guide = (ROOT / "docs" / "tips" / "SETUP.md").read_text()
        self.pg.execute(guide.split("stays in the all-time table")[1].split("```sql")[1].split("```")[0])
        tables = [r[0] for r in self.pg.execute("select relname from pg_class where relnamespace = 'tips'::regnamespace and relkind = 'r'").fetchall()]
        left = {t for t in tables if self.pg.execute(f"select count(*) from tips.{t}").fetchone()[0]}
        self.assertEqual(left, {"profiles", "teams", "settings"})  # shared between tournaments
