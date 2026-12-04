"""Scoring views against hand-calculated numbers, and RLS as each kind of caller."""

import threading
import uuid

from tests.tips.harness import TipsTestCase


class SchemaTestCase(TipsTestCase):
    def tournament(self, slug="mini", status="active", deadline="1 day", code="hemlig1"):
        """2 groups of 3 teams; one per group reaches the semi-finals stage 'sf' (2 teams), then the final."""
        tid = self.pg.execute(
            """insert into tips.tournaments (slug, name, competition_type, status, prediction_deadline, groups_count, advance_per_group)
               values (%s, %s, 'wwc', %s, now() + %s::interval, 2, 2) returning id""",
            (slug, slug, status, deadline),
        ).fetchone()[0]
        self.pg.execute("insert into tips.tournament_secrets values (%s, %s)", (tid, code))
        for order, (stage, slots, mult) in enumerate(
            [("sf", 4, 1), ("final", 2, 2), ("bronze", 1, 2), ("champion", 1, 2)]
        ):
            self.pg.execute("insert into tips.tournament_stages values (%s, %s, %s, %s, %s)", (tid, stage, order, slots, mult))
        teams = {}
        for code_, group in zip("ABCDEF", "XXXYYY"):
            team = self.pg.execute(
                """insert into tips.teams (code, name) values (%s, %s)
                   on conflict (code) do update set code = excluded.code returning id""",
                (code_, code_),
            ).fetchone()[0]
            self.pg.execute(
                "insert into tips.tournament_teams (tournament_id, team_id, group_letter) values (%s, %s, %s)",
                (tid, team, group),
            )
            teams[code_] = team
        return tid, teams

    def match(self, tid, no, stage, home, away, score=None, pens=None):
        hs, as_ = score or (None, None)
        hp, ap = pens or (None, None)
        return self.pg.execute(
            """insert into tips.matches (tournament_id, match_no, stage, kickoff, home_team_id, away_team_id,
                                         home_score, away_score, home_pens, away_pens)
               values (%s, %s, %s, now(), %s, %s, %s, %s, %s, %s) returning id""",
            (tid, no, stage, home, away, hs, as_, hp, ap),
        ).fetchone()[0]

    def join(self, uid, slug="mini", code="hemlig1"):
        self.as_user(uid).rpc("join_tournament", {"p_slug": slug, "p_code": code}).execute()

    def pick(self, tid, uid, stage, *teams):
        for t in teams:
            self.service.table("predictions_advancement").insert(
                {"tournament_id": tid, "user_id": uid, "stage": stage, "team_id": t}
            ).execute()

    def match_pick(self, tid, uid, match, pick):
        self.service.table("predictions_match").insert(
            {"tournament_id": tid, "user_id": uid, "match_id": match, "pick": pick}
        ).execute()

    def question(self, tid, key, type_, tolerance=None, **answer):
        self.service.table("bonus_questions").insert(
            {"tournament_id": tid, "question_key": key, "answer_type": type_, "tolerance": tolerance, "sort_order": 1, **answer}
        ).execute()

    def bonus(self, tid, uid, key, **answer):
        self.service.table("predictions_bonus").insert({"tournament_id": tid, "user_id": uid, "question_key": key, **answer}).execute()

    def board(self, tid):
        rows = self.as_user(str(uuid.uuid4())).table("leaderboard").select("*").eq("tournament_id", tid).execute().data
        return {r["display_name"].removesuffix(" T"): r for r in rows}


class ScoringTest(SchemaTestCase):
    def test_spreadsheet_table(self):
        """The form's own table: N = 25 players, C of them right, 0.5 x (1 + 2N - C) points each."""
        tid, _ = self.tournament()
        m = self.match(tid, 1, "group", None, None, (2, 0))
        players = [self.user(f"P{i:02}") for i in range(25)]
        for p in players:
            self.join(p)
        self.match_pick(tid, players[0], m, "1")
        self.deadline("mini", "-1 day")
        self.assertEqual(self.board(tid)["P00"]["total"], 25)  # C = 1
        for p in players[1:7]:
            self.match_pick(tid, p, m, "1")
        self.assertEqual(self.board(tid)["P00"]["total"], 22)  # C = 7
        for p in players[7:]:
            self.match_pick(tid, p, m, "1")
        board = self.board(tid)
        self.assertEqual(board["P00"]["total"], 13)  # C = 25
        self.assertEqual({r["rank"] for r in board.values()}, {1})

    def test_hand_calculated_tournament(self):
        """4 players, so N = 4: a lone correct pick is worth 0.5 x (1 + 8 - 1) = 4, a shared pair 3.5, and B = 3."""
        tid, t = self.tournament()
        ann, bob, cid, dan = (self.user(n) for n in ("Ann", "Bob", "Cid", "Dan"))
        for p in (ann, bob, cid, dan):
            self.join(p)

        m1 = self.match(tid, 1, "group", t["A"], t["B"], (1, 0))
        m2 = self.match(tid, 2, "group", t["D"], t["E"], (2, 2))
        self.match(tid, 3, "group", t["A"], t["C"])  # not played
        for p, pick in ((ann, "1"), (bob, "1"), (cid, "X")):
            self.match_pick(tid, p, m1, pick)
        for p, pick in ((ann, "X"), (bob, "2")):
            self.match_pick(tid, p, m2, pick)

        # A, B, D, E reach the semi-finals; A beats E on penalties in the final; D takes bronze.
        self.match(tid, 4, "sf", t["A"], t["D"], (1, 0))
        self.match(tid, 5, "sf", t["E"], t["B"], (3, 1))
        self.match(tid, 6, "bronze", t["D"], t["B"], (2, 1))
        self.match(tid, 7, "final", t["A"], t["E"], (1, 1), (5, 4))
        self.pick(tid, ann, "sf", t["A"], t["B"], t["D"], t["E"])
        self.pick(tid, ann, "final", t["A"], t["E"])
        self.pick(tid, ann, "champion", t["A"])
        self.pick(tid, ann, "bronze", t["D"])
        self.pick(tid, bob, "sf", t["A"], t["C"])
        self.pick(tid, bob, "final", t["E"], t["A"])
        self.pick(tid, bob, "champion", t["E"])
        self.pick(tid, bob, "bronze", t["D"])

        self.question(tid, "goals", "number", 4, correct_number=10)
        self.question(tid, "top_team", "team", correct_teams=[t["A"], t["E"]])
        self.question(tid, "last", "choice", correct_choices=["final"])
        self.question(tid, "unanswered", "number", 4)
        self.question(tid, "dropped", "number", 4, correct_number=1, active=False)
        self.bonus(tid, ann, "goals", answer_number=10)   # exact: 3
        self.bonus(tid, bob, "goals", answer_number=11)   # 0.75 x 3 x (1 - 1/4) = 1.6875
        self.bonus(tid, cid, "goals", answer_number=14)   # error = T: 0
        self.bonus(tid, dan, "goals", answer_number=25)   # beyond T: 0, never negative
        self.bonus(tid, ann, "top_team", answer_team_id=t["E"])   # one of two tied answers: 3
        self.bonus(tid, bob, "top_team", answer_team_id=t["B"])
        self.bonus(tid, cid, "last", answer_choice="final")       # 3
        self.bonus(tid, dan, "last", answer_choice="sf")
        self.bonus(tid, dan, "unanswered", answer_number=1)
        self.bonus(tid, dan, "dropped", answer_number=1)

        self.deadline("mini", "-1 hour")
        board = self.board(tid)
        got = {n: [r[c] for c in ("match_points", "advancement_points", "bonus_points", "medal_points", "total", "rank")] for n, r in board.items()}
        # Advancement (x1 sf, x2 the rest). Ann sf: A shared 3.5, B D E alone 4 each = 15.5; final A and E shared 2 x 7;
        # champion alone 8; bronze shared 7. Bob sf: A 3.5; final 14; bronze 7; champion wrong.
        # Medal bonus (3): Ann has gold, bronze and both finalists.
        self.assertEqual(got, {
            "Ann": [7.5, 44.5, 6, 3, 61, 1],
            "Bob": [3.5, 24.5, 1.6875, 0, 29.6875, 2],
            "Cid": [0, 0, 3, 0, 3, 3],
            "Dan": [0, 0, 0, 0, 0, 4],
        })

    def test_medal_bonus_needs_all_three_places(self):
        tid, t = self.tournament()
        for name, champion, bronze, finalists in (
            ("Right", "A", "D", "AE"), ("No champion", "E", "D", "AE"), ("No bronze", "A", "B", "AE"), ("No second", "A", "D", "AB"),
        ):
            p = self.user(name)
            self.join(p)
            self.pick(tid, p, "champion", t[champion])
            self.pick(tid, p, "bronze", t[bronze])
            self.pick(tid, p, "final", *(t[f] for f in finalists))
        self.match(tid, 6, "bronze", t["D"], t["B"], (0, 0), (4, 3))
        self.deadline("mini", "-1 hour")
        final = self.match(tid, 7, "final", t["A"], t["E"])
        self.assertEqual({r["medal_points"] for r in self.board(tid).values()}, {0})  # final not played yet
        self.pg.execute("update tips.matches set home_score = 2, away_score = 1 where id = %s", (final,))
        self.assertEqual({n: r["medal_points"] for n, r in self.board(tid).items()},
                         {"Right": 3, "No champion": 0, "No bronze": 0, "No second": 0})

    def test_top_scorer_scores_only_after_the_final(self):
        tid, t = self.tournament()
        ann = self.user("Ann")
        self.join(ann)
        self.question(tid, "top_scorer_goals", "number", 3, correct_number=5)
        self.question(tid, "goals", "number", 3, correct_number=5)
        for key in ("top_scorer_goals", "goals"):
            self.bonus(tid, ann, key, answer_number=5)
        final = self.match(tid, 1, "final", t["A"], t["D"])
        self.deadline("mini", "-1 day")
        bonus = lambda: self.board(tid)["Ann"]["bonus_points"]
        self.assertEqual(bonus(), 0.75)  # N = 1: only "goals" counts, the running count does not
        self.pg.execute("update tips.matches set home_score = 1, away_score = 0 where id = %s", (final,))
        self.assertEqual(bonus(), 1.5)

    def test_ties_share_a_rank(self):
        tid, _ = self.tournament()
        m = self.match(tid, 1, "group", None, None, (0, 0))
        for name, pick in (("A1", "X"), ("A2", "X"), ("A3", "1")):
            p = self.user(name)
            self.join(p)
            self.match_pick(tid, p, m, pick)
        self.deadline("mini", "-1 hour")
        self.assertEqual({n: r["rank"] for n, r in self.board(tid).items()}, {"A1": 1, "A2": 1, "A3": 3})

    def test_removing_a_participant_rescales_the_rest(self):
        tid, _ = self.tournament()
        m = self.match(tid, 1, "group", None, None, (1, 0))
        ann, bob = self.user("Ann"), self.user("Bob")
        for p in (ann, bob):
            self.join(p)
            self.match_pick(tid, p, m, "1")
        self.deadline("mini", "-1 hour")
        self.assertEqual(self.board(tid)["Ann"]["total"], 1.5)
        self.service.table("tournament_participants").delete().eq("user_id", bob).execute()
        self.assertEqual({n: r["total"] for n, r in self.board(tid).items()}, {"Ann": 1})

    def test_career(self):
        ann, bob = self.user("Ann"), self.user("Bob")
        for slug, ranks in (("one", (1, 2)), ("two", (1, 1)), ("three", (4, 3))):
            tid, _ = self.tournament(slug, status="archived")
            for p, rank in zip((ann, bob), ranks):
                self.service.table("tournament_history").insert(
                    {"tournament_id": tid, "user_id": p, "final_rank": rank, "final_points": 1}
                ).execute()
        rows = {r["display_name"].removesuffix(" T"): r for r in self.as_user(ann).table("career").select("*").execute().data}
        pick = lambda r: [r[c] for c in ("appearances", "gold", "silver", "bronze", "best_finish")]
        self.assertEqual(pick(rows["Ann"]), [3, 2, 0, 0, 1])
        self.assertEqual(pick(rows["Bob"]), [3, 1, 1, 1, 1])


class AccessTest(SchemaTestCase):
    def setUp(self):
        super().setUp()
        self.tid, self.t = self.tournament()
        self.m = self.match(self.tid, 1, "group", self.t["A"], self.t["B"])
        self.question(self.tid, "goals", "number", 4)
        self.a, self.b = self.user("Ann"), self.user("Bob")
        self.join(self.a)
        self.join(self.b)
        self.ann, self.bob = self.as_user(self.a), self.as_user(self.b)

    def rows(self, kind, uid):
        return {
            "predictions_match": {"match_id": self.m, "pick": "1"},
            "predictions_advancement": {"stage": "sf", "team_id": self.t["A"]},
            "predictions_bonus": {"question_key": "goals", "answer_number": 3},
        }[kind] | {"tournament_id": self.tid, "user_id": uid}

    KINDS = ("predictions_match", "predictions_advancement", "predictions_bonus")

    def test_picks_are_secret_until_the_deadline(self):
        for kind in self.KINDS:
            self.bob.table(kind).insert(self.rows(kind, self.b)).execute()
            for who, seen in ((self.bob, 1), (self.ann, 0), (self.anon, 0)):
                self.assertEqual(len(who.table(kind).select("*").execute().data), seen, (kind, who.role))
        self.deadline("mini", "-1 second")
        for kind in self.KINDS:
            for who in (self.ann, self.anon):
                self.assertEqual(len(who.table(kind).select("*").execute().data), 1, kind)

    def test_picks_stay_secret_when_a_tournament_goes_back_to_draft(self):
        for kind in self.KINDS:
            self.bob.table(kind).insert(self.rows(kind, self.b)).execute()
        self.pg.execute("update tips.tournaments set status = 'draft'")
        for kind in self.KINDS:
            for who in (self.ann, self.anon):
                self.assertEqual(who.table(kind).select("*").execute().data, [], kind)

    def test_no_writes_after_the_deadline_or_archiving(self):
        for close in ("update tips.tournaments set prediction_deadline = now()", "update tips.tournaments set status = 'archived', prediction_deadline = now() + interval '1 day'"):
            for kind in self.KINDS:
                self.pg.execute("update tips.tournaments set status = 'active', prediction_deadline = now() + interval '1 day'")
                self.pg.execute(f"delete from tips.{kind}")
                self.ann.table(kind).insert(self.rows(kind, self.a)).execute()
                self.pg.execute(close)
                self.denied(lambda: self.bob.table(kind).insert(self.rows(kind, self.b)).execute())
                # RLS hides rows from update and delete instead of raising
                field = {"predictions_match": {"pick": "2"}, "predictions_advancement": {"team_id": self.t["B"]}, "predictions_bonus": {"answer_number": 9}}[kind]
                self.assertEqual(self.ann.table(kind).update(field).eq("user_id", self.a).execute().data, [])
                self.assertEqual(self.ann.table(kind).delete().eq("user_id", self.a).execute().data, [])
                self.denied(lambda: self.ann.table("tournament_participants").insert({"tournament_id": self.tid, "user_id": self.a}).execute())
                self.assertEqual(self.ann.table("tournament_participants").delete().eq("user_id", self.a).execute().data, [])

    def test_picks_belong_to_their_owner(self):
        for kind in self.KINDS:
            self.denied(lambda: self.ann.table(kind).insert(self.rows(kind, self.b)).execute())
            self.denied(lambda: self.anon.table(kind).insert(self.rows(kind, self.b)).execute())
            self.bob.table(kind).insert(self.rows(kind, self.b)).execute()
            self.assertEqual(self.ann.table(kind).delete().eq("user_id", self.b).execute().data, [])
            self.denied(lambda: self.bob.table(kind).update({"user_id": self.a}).eq("user_id", self.b).execute())

    def test_an_open_tournament_cannot_be_used_to_write_into_a_locked_one(self):
        other, teams = self.tournament("other")
        locked = self.match(other, 1, "group", teams["A"], teams["B"])
        self.join(self.a, "other")
        self.deadline("other", "-1 hour")
        row = {"user_id": self.a, "match_id": locked, "pick": "1"}
        self.denied(lambda: self.ann.table("predictions_match").insert(row | {"tournament_id": other}).execute())
        self.denied(lambda: self.ann.table("predictions_match").insert(row | {"tournament_id": self.tid}).execute())

    def test_only_participants_predict(self):
        outsider = self.user("Outsider")
        for kind in self.KINDS:
            self.denied(lambda: self.as_user(outsider).table(kind).insert(self.rows(kind, outsider)).execute())

    def test_pick_counts_without_the_picks(self):
        counts = lambda who: {r["user_id"]: r["picks"] for r in who.run("select json_agg(c) from tips.pick_counts(%s) c", (self.tid,))}
        for kind in self.KINDS:
            self.bob.table(kind).insert(self.rows(kind, self.b)).execute()
        self.assertEqual(counts(self.ann), {self.a: 0, self.b: 3})
        self.assertEqual(self.ann.table("predictions_match").select("*").execute().data, [])  # still secret
        self.pg.execute("update tips.bonus_questions set active = false")
        self.assertEqual(counts(self.ann), {self.a: 0, self.b: 2})
        self.denied(lambda: counts(self.anon))

    def test_joining(self):
        new = self.user("New")
        client = self.as_user(new)
        self.denied(lambda: client.table("tournament_participants").insert({"tournament_id": self.tid, "user_id": new}).execute())
        join = lambda who, code, slug="mini": who.rpc("join_tournament", {"p_slug": slug, "p_code": code}).execute()
        self.denied(lambda: join(client, "wrong"))
        self.denied(lambda: join(self.anon, "hemlig1"))
        self.denied(lambda: join(client, "hemlig1", "nope"))
        for state in ("status = 'draft'", "status = 'archived'", "prediction_deadline = now()"):
            self.pg.execute(f"update tips.tournaments set {state}")
            self.denied(lambda: join(client, "hemlig1"))
            self.pg.execute("update tips.tournaments set status = 'active', prediction_deadline = now() + interval '1 day'")
        join(client, "hemlig1")
        join(client, "hemlig1")  # twice is harmless
        self.assertEqual(len(client.table("tournament_participants").select("*").eq("user_id", new).execute().data), 1)
        self.assertEqual(len(client.table("tournament_participants").delete().eq("user_id", self.b).execute().data), 0)
        self.assertEqual(len(client.table("tournament_participants").delete().eq("user_id", new).execute().data), 1)

    def test_join_code_is_unreadable(self):
        for who in (self.anon, self.ann):
            self.denied(lambda: who.table("tournament_secrets").select("*").execute())

    def test_public_reads(self):
        for table in ("matches", "tournament_teams", "teams", "tournament_stages", "bonus_questions"):
            self.anon.table(table).select("*").execute()
        for table in ("leaderboard", "profiles", "career"):  # these carry names
            self.denied(lambda: self.anon.table(table).select("*").execute())
        self.assertEqual(len(self.ann.table("leaderboard").select("*").execute().data), 2)
        self.pg.execute("update tips.tournaments set status = 'draft'")
        self.assertEqual(self.anon.table("tournaments").select("*").execute().data, [])

    def test_everything_else_is_read_only(self):
        for who in (self.ann, self.anon):
            for table, row in (
                ("tournaments", {"status": "archived"}), ("matches", {"home_score": 9, "away_score": 0}),
                ("bonus_questions", {"correct_number": 1}), ("tournament_teams", {"fifa_rank": 1}), ("teams", {"code": "Z"}),
                ("tournament_stages", {"slots": 99}), ("tournament_history", {"final_rank": 1}),
            ):
                self.denied(lambda: who.table(table).update(row).execute())

    def test_every_view_runs_as_its_caller(self):
        views = self.pg.execute(
            "select relname, reloptions from pg_class where relnamespace = 'tips'::regnamespace and relkind = 'v'").fetchall()
        self.assertEqual(len(views), 11)
        self.assertEqual([v for v, options in views if options != ["security_invoker=true"]], [])

    def test_every_table_has_rls(self):
        self.assertEqual(self.pg.execute(
            "select relname from pg_class where relnamespace = 'tips'::regnamespace and relkind = 'r' and not relrowsecurity").fetchall(), [])

    def test_profiles(self):
        self.ann.table("profiles").update({"first_name": "Anna"}).eq("user_id", self.a).execute()
        self.assertEqual(self.ann.table("profiles").select("display_name").eq("user_id", self.a).execute().data, [{"display_name": "Anna T"}])
        self.assertEqual(self.ann.table("profiles").update({"first_name": "Hacked"}).eq("user_id", self.b).execute().data, [])
        for bad in ({"first_name": ""}, {"last_name": " "}, {"first_name": " Ann"}, {"last_name": "x" * 41}):
            self.denied(lambda: self.ann.table("profiles").update(bad).eq("user_id", self.a).execute())
        self.denied(lambda: self.ann.table("profiles").update({"display_name": "Someone Else"}).eq("user_id", self.a).execute())
        self.denied(lambda: self.ann.table("profiles").update({"user_id": self.user("X1")}).eq("user_id", self.a).execute())
        self.ann.table("profiles").update({"first_name": "Bob"}).eq("user_id", self.a).execute()  # names may repeat

    def test_names_are_for_signed_in_users_only(self):
        self.denied(lambda: self.anon.table("profiles").select("*").execute())
        self.assertEqual(len(self.ann.table("profiles").select("*").execute().data), 2)

    def test_sign_up_without_names_creates_no_profile(self):
        self.pg.execute("insert into auth.users default values")
        self.pg.execute("""insert into auth.users (raw_user_meta_data) values ('{"first_name": "Only"}')""")
        self.assertEqual(len(self.ann.table("profiles").select("*").execute().data), 2)

    def test_account_without_a_profile_creates_its_own(self):
        new = str(self.pg.execute("insert into auth.users default values returning id").fetchone()[0])
        other = str(self.pg.execute("insert into auth.users default values returning id").fetchone()[0])
        client = self.as_user(new)
        row = lambda uid, **names: {"user_id": uid, "first_name": "New", "last_name": "Player"} | names
        self.denied(lambda: client.table("profiles").insert(row(other)).execute())
        self.denied(lambda: self.anon.table("profiles").insert(row(other)).execute())
        self.denied(lambda: client.table("profiles").insert(row(new, first_name="")).execute())
        self.denied(lambda: client.table("profiles").insert(row(new) | {"display_name": "Fake Name"}).execute())
        client.table("profiles").insert(row(new, first_name="Ann", last_name="T")).execute()  # same name as Ann is fine
        self.denied(lambda: client.table("profiles").insert(row(new)).execute())
        self.denied(lambda: self.ann.table("profiles").insert(row(self.a)).execute())

    def test_stage_pick_limits(self):
        insert = lambda stage, team: self.ann.table("predictions_advancement").insert(
            {"tournament_id": self.tid, "user_id": self.a, "stage": stage, "team_id": self.t[team]}
        ).execute()
        insert("sf", "A")
        insert("sf", "B")
        self.assertIn("one group", self.denied(lambda: insert("sf", "C")).message)
        insert("sf", "D")
        insert("sf", "E")
        insert("champion", "A")
        self.assertIn("too many picks", self.denied(lambda: insert("champion", "D")).message)
        move = self.ann.table("predictions_advancement").update({"team_id": self.t["D"]}).eq("user_id", self.a).eq("stage", "champion")
        self.assertEqual(len(move.execute().data), 1)  # changing a pick in place is fine
        self.denied(lambda: self.ann.table("predictions_advancement").update({"stage": "champion"}).eq("stage", "sf").eq("team_id", self.t["A"]).execute())

    def test_group_limit_also_holds_in_draft(self):
        self.pg.execute("update tips.tournaments set status = 'draft'")
        rows = [{"tournament_id": self.tid, "user_id": self.a, "stage": "sf", "team_id": self.t[c]} for c in "ABC"]
        self.denied(lambda: self.ann.table("predictions_advancement").insert(rows).execute())

    def test_parallel_inserts_cannot_exceed_the_slots(self):
        errors, gate = [], threading.Barrier(6)

        def champion(team):
            gate.wait()
            try:
                self.ann.table("predictions_advancement").insert(
                    {"tournament_id": self.tid, "user_id": self.a, "stage": "champion", "team_id": team}
                ).execute()
            except Exception as e:
                errors.append(e)

        for _ in range(5):
            errors.clear()
            self.pg.execute("delete from tips.predictions_advancement")
            threads = [threading.Thread(target=champion, args=(team,)) for team in self.t.values()]
            [x.start() for x in threads]
            [x.join() for x in threads]
            self.assertEqual(len(errors), 5)

    def test_bonus_answers_are_bounded(self):
        for bad in ("NaN", "Infinity", -1, 1e9):
            self.denied(lambda: self.ann.table("predictions_bonus").insert(
                {"tournament_id": self.tid, "user_id": self.a, "question_key": "goals", "answer_number": bad}).execute())

    def test_impossible_results_are_rejected(self):
        ko = self.match(self.tid, 2, "final", self.t["A"], self.t["D"])
        for values in ("home_score = 1", "home_score = 1, away_score = 0, home_pens = 4, away_pens = 3",
                       "home_score = 1, away_score = 1, home_pens = 4, away_pens = 4", "home_score = -1, away_score = 0"):
            with self.assertRaises(Exception, msg=values):
                self.pg.execute(f"update tips.matches set {values} where id = %s", (ko,))

    def test_swapping_a_placeholder_keeps_the_picks(self):
        real = self.pg.execute("insert into tips.teams (code, name) values ('SWE', 'Sweden') returning id").fetchone()[0]
        self.bob.table("predictions_advancement").insert(self.rows("predictions_advancement", self.b)).execute()
        self.pg.execute("update tips.tournament_teams set team_id = %s where team_id = %s", (real, self.t["A"]))
        self.assertEqual(self.bob.table("predictions_advancement").select("*").execute().data[0]["team_id"], real)
        self.assertEqual(self.anon.table("matches").select("*").execute().data[0]["home_team_id"], real)

    def test_feed(self):
        post = lambda who, uid, **more: who.table("posts").insert({"tournament_id": self.tid, "user_id": uid, "body": "Hej", **more}).execute().data[0]
        first = post(self.ann, self.a)
        post(self.bob, self.b, parent_id=first["id"])
        self.bob.table("post_likes").insert({"post_id": first["id"], "user_id": self.b}).execute()
        outsider = self.user("Outsider")
        self.denied(lambda: post(self.as_user(outsider), outsider))
        self.denied(lambda: post(self.ann, self.b))
        self.denied(lambda: self.as_user(outsider).table("post_likes").insert({"post_id": first["id"], "user_id": outsider}).execute())
        self.denied(lambda: post(self.ann, self.a, created_at="2030-01-01T00:00:00Z"))
        self.assertEqual(self.anon.table("posts").select("*").execute().data, [])
        self.assertEqual(len(self.as_user(outsider).table("posts").select("*").execute().data), 2)
        self.assertEqual(self.bob.table("posts").delete().eq("id", first["id"]).execute().data, [])
        other, _ = self.tournament("other")
        self.join(self.a, "other")
        self.denied(lambda: self.ann.table("posts").insert(
            {"tournament_id": other, "user_id": self.a, "body": "Hej", "parent_id": first["id"]}).execute())
        self.join(outsider, "other")  # takes part, but in another tournament
        post(self.ann, self.a, tournament_id=other)
        self.denied(lambda: self.as_user(outsider).table("post_likes").insert({"post_id": first["id"], "user_id": outsider}).execute())
        self.pg.execute("update tips.tournaments set status = 'archived'")
        self.denied(lambda: post(self.ann, self.a))
        self.assertEqual(len(self.ann.table("posts").delete().eq("id", first["id"]).execute().data), 1)


class PickStatsTest(SchemaTestCase):
    def setUp(self):
        super().setUp()
        self.tid, self.t = self.tournament()
        self.a, self.b, self.c = self.user("Ann"), self.user("Bob"), self.user("Cid")
        for uid in (self.a, self.b, self.c):
            self.join(uid)

    def at(self, hours, no):
        """A group match kicking off `hours` from now, without a result."""
        return self.pg.execute(
            """insert into tips.matches (tournament_id, match_no, stage, kickoff, home_team_id, away_team_id)
               values (%s, %s, 'group', now() + %s * interval '1 hour', %s, %s) returning id""",
            (self.tid, no, hours, self.t["A"], self.t["B"]),
        ).fetchone()[0]

    def result(self, match, home, away):
        self.pg.execute("update tips.matches set home_score = %s, away_score = %s where id = %s", (home, away, match))

    def test_split_is_secret_until_the_deadline(self):
        m = self.at(48, 1)
        for uid, pick in ((self.a, "1"), (self.b, "1"), (self.c, "X")):
            self.match_pick(self.tid, uid, m, pick)
        self.pick(self.tid, self.b, "sf", self.t["A"])
        split = lambda who: {r["pick"]: r["players"] for r in who.table("match_pick_split").select("*").execute().data}
        self.assertEqual(split(self.as_user(self.a)), {"1": 1})  # only her own pick
        self.assertEqual(split(self.anon), {})
        self.deadline("mini", "-1 second")
        self.assertEqual(split(self.anon), {"1": 2, "X": 1})
        self.assertEqual(self.anon.table("stage_pick_split").select("*").execute().data,
                         [{"tournament_id": self.tid, "stage": "sf", "team_id": self.t["A"], "players": 1}])

    def test_my_progress(self):
        m = self.at(48, 1)
        self.at(49, 2)
        self.question(self.tid, "goals", "number", 4)
        self.match_pick(self.tid, self.a, m, "1")
        self.pick(self.tid, self.a, "champion", self.t["A"])
        self.bonus(self.tid, self.b, "goals", answer_number=3)
        progress = lambda uid: self.as_user(uid).run("select json_agg(p) from tips.my_progress() p")
        # 2 group matches + 4 + 2 + 1 + 1 stage slots + 1 question
        self.assertEqual(progress(self.a), [{"tournament_id": self.tid, "picks": 2, "needed": 11}])
        self.assertEqual(progress(self.b), [{"tournament_id": self.tid, "picks": 1, "needed": 11}])
        self.assertIsNone(progress(self.user("Outsider")))
        self.denied(lambda: self.anon.run("select json_agg(p) from tips.my_progress() p"))

    def test_rank_snapshot_per_matchday(self):
        day1 = [self.at(-50, 1), self.at(-47, 2)]
        day2 = [self.at(-26, 3), self.at(-20, 4)]
        for m in day1 + day2:
            self.match_pick(self.tid, self.a, m, "1")
            self.match_pick(self.tid, self.b, m, "2")
        self.deadline("mini", "-3 days")
        moves = lambda: {r["user_id"]: r["previous_rank"] for r in self.anon.table("rank_moves").select("*").execute().data}
        snapshots = lambda: self.pg.execute("select count(distinct taken_before) from tips.rank_snapshots").fetchone()[0]

        self.result(day1[0], 1, 0)  # Ann leads
        self.result(day1[1], 1, 0)
        self.assertEqual(snapshots(), 1)
        self.assertEqual(moves(), {})  # the first snapshot is everyone at zero

        self.result(day2[0], 0, 1)  # Bob catches up: a new matchday, so a new snapshot first
        self.result(day2[1], 0, 1)  # same matchday, no new snapshot
        self.assertEqual(snapshots(), 2)
        self.assertEqual(moves(), {self.a: 1, self.b: 2, self.c: 2})

        self.result(day2[1], 0, 2)  # a corrected score is not a new result
        self.pg.execute("update tips.matches set home_score = null, away_score = null where id = %s", (day1[0],))
        self.result(day1[0], 1, 0)  # re-entering an older result does not start a matchday either
        self.assertEqual(snapshots(), 2)


class SettingsTest(SchemaTestCase):
    def test_sign_up_switch(self):
        sign_up = lambda **more: self.pg.execute(
            "insert into auth.users (raw_user_meta_data, email_confirmed_at, invited_at) values (%s, %s, %s)",
            ('{"first_name": "New", "last_name": "Player"}', more.get("confirmed"), more.get("invited")),
        )
        anon = self.anon.table("settings")
        self.assertEqual(anon.select("signups_open").execute().data, [{"signups_open": True}])
        sign_up()
        self.denied(lambda: anon.update({"signups_open": False}).execute())
        self.denied(lambda: self.as_user(self.user("Ann")).table("settings").update({"signups_open": False}).execute())
        self.service.table("settings").update({"signups_open": False}).eq("id", True).execute()
        with self.assertRaises(Exception):
            sign_up()
        sign_up(confirmed="2026-12-04T00:00:00Z")  # made in the dashboard
        sign_up(invited="2026-12-04T00:00:00Z")

    def test_payments_are_for_the_admin_only(self):
        tid, _ = self.tournament()
        ann = self.user("Ann")
        self.join(ann)
        self.service.table("payments").insert({"tournament_id": tid, "user_id": ann}).execute()
        for who in (self.anon, self.as_user(ann)):
            self.denied(lambda: who.table("payments").select("*").execute())
            self.denied(lambda: who.table("payments").insert({"tournament_id": tid, "user_id": ann}).execute())
        self.as_user(ann).table("tournament_participants").delete().eq("user_id", ann).execute()
        self.assertEqual(self.service.table("payments").select("*").execute().data, [])  # leaving drops it
