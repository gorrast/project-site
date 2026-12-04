"""The admin API against the real schema. Only the Supabase client is swapped out."""

import base64
import io
import json
import os
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from openpyxl import load_workbook

os.environ.setdefault("NEXT_PUBLIC_SUPABASE_URL", "https://abcdef.supabase.co")

from api.index import app  # noqa: E402
from api.tips import router  # noqa: E402
from scripts.tips.seed import seed  # noqa: E402
from tests.tips.harness import Client, TipsTestCase  # noqa: E402
from tests.tips.test_seed import TEST2023  # noqa: E402

A = "/api/tips/admin"


def token(*roles, aal="aal1", sub="00000000-0000-0000-0000-0000000000aa", **extra):
    return json.dumps({"sub": sub, "email": "admin@example.com", "aal": aal, "app_metadata": {"roles": list(roles)}, **extra})


def fake_claims(token):
    if token == "forged":
        raise ValueError("bad signature")
    return json.loads(token) if token.startswith("{") else {"sub": token, "aal": "aal1", "app_metadata": {}}


class ApiTestCase(TipsTestCase):
    def setUp(self):
        super().setUp()
        for target, role in (("api.tips.admin_client", "service_role"),
                             ("api.tips.anon_client", "anon")):
            p = patch(target, lambda role=role: Client(self.uri, role))
            p.start()
            self.addCleanup(p.stop)
        # In these tests a token is its claims as JSON, or a bare user id; "forged" never verifies.
        p = patch("api.tips.user_client", lambda token, schema: Client(self.uri, "authenticated", fake_claims(token)["sub"]).schema(schema))
        p.start()
        self.addCleanup(p.stop)
        p = patch("api.admin_auth.verify_claims", fake_claims)
        p.start()
        self.addCleanup(p.stop)
        self.http = TestClient(app, base_url="https://testserver", raise_server_exceptions=False)
        self.tid, self.code = seed(self.service, TEST2023)
        self.pg.execute("update tips.tournaments set status = 'active'")

    def login(self, *roles, aal="aal2"):
        """Every request from now on carries a session with these roles (god by default)."""
        self.http.headers["Authorization"] = "Bearer " + token(*(roles or ("god",)), aal=aal)

    def match(self, no):
        return self.service.table("matches").select("*").eq("match_no", no).execute().data[0]

    def patch_match(self, no, **body):
        return self.http.patch(f"{A}/matches/{self.match(no)['id']}", json=body)

    def team(self, code):
        return self.pg.execute("select id from tips.teams where code = %s", (code,)).fetchone()[0]

    def player(self, name):
        uid = self.user(name)
        self.service.table("tournament_participants").insert({"tournament_id": self.tid, "user_id": uid}).execute()
        return uid

    def ok(self, response):
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def refused(self, response, status):
        self.assertEqual(response.status_code, status, response.text)
        return response.json().get("error")


class AuthTest(ApiTestCase):
    def routes(self):
        routes = [(m, r.path) for r in router.routes if r.path.startswith(A) for m in r.methods]
        self.assertGreater(len(routes), 7)
        ids = dict(slug="test2023", match_id=1, team_id=1, question_key="x", user_id="00000000-0000-0000-0000-000000000000")
        return [(m, p.format(**ids)) for m, p in routes]

    def test_every_admin_route_needs_tips_admin_or_god_with_two_steps(self):
        cases = {
            None: 401,
            "forged": 401,
            token(): 403,
            token("kivra_admin"): 403,
            token("god", aal="aal1"): 403,  # god only with a two-step login
            token(user_metadata={"roles": ["tips_admin"]}): 403,  # users can edit user_metadata
        }
        for auth, status in cases.items():
            headers = {"Authorization": f"Bearer {auth}"} if auth else {}
            for method, url in self.routes():
                self.refused(self.http.request(method, url, json={}, headers=headers), status)

    def test_tips_admin_and_god_get_in(self):
        for auth in (token("tips_admin"), token("god", aal="aal2"), token("tips_admin", "kivra_admin")):
            self.ok(self.http.get(f"{A}/test2023", headers={"Authorization": f"Bearer {auth}"}))
        self.refused(self.http.get(f"{A}/test2023", headers={"Authorization": f"Bearer {token('god', 'tips_admin', aal='aal1')}"}), 403)

    def test_session_cookie_from_the_browser_client(self):
        value = "base64-" + base64.urlsafe_b64encode(json.dumps({"access_token": token("tips_admin")}).encode()).decode().rstrip("=")
        self.http.cookies.set("sb-abcdef-auth-token", value)
        self.ok(self.http.get(f"{A}/test2023"))
        self.http.cookies.clear()
        self.http.cookies.set("sb-abcdef-auth-token.0", value[:20])
        self.http.cookies.set("sb-abcdef-auth-token.1", value[20:])
        self.ok(self.http.get(f"{A}/test2023"))
        self.http.cookies.clear()
        self.http.cookies.set("sb-abcdef-auth-token", "base64-garbage")
        self.refused(self.http.get(f"{A}/test2023"), 401)

    def test_other_areas_have_their_own_roles(self):
        for target in ("api.index.admin_client", "api.ica_tracking.admin_client"):
            p = patch(target, lambda: Client(self.uri, "service_role"))
            p.start()
            self.addCleanup(p.stop)
        for url, own in (("/api/bluebaycup/admin/players", None), ("/api/ica-tracking/months", "kivra_admin")):
            self.refused(self.http.get(url), 401)
            self.refused(self.http.get(url, headers={"Authorization": f"Bearer {token('tips_admin')}"}), 403)
            if own:
                response = self.http.get(url, headers={"Authorization": f"Bearer {token(own)}"})
                self.assertNotIn(response.status_code, (401, 403), url)
            response = self.http.get(url, headers={"Authorization": f"Bearer {token('god', aal='aal2')}"})
            self.assertNotIn(response.status_code, (401, 403), url)


class ResultsTest(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.login()

    def test_group_result(self):
        self.ok(self.patch_match(1, home_score=1, away_score=0, late_decided=True))
        m = self.match(1)
        self.assertEqual((m["home_score"], m["away_score"], m["late_decided"], m["result_locked"]), (1, 0, True, True))

    def test_a_result_can_be_cleared_and_handed_back_to_the_sync(self):
        self.ok(self.patch_match(1, home_score=1, away_score=0))
        self.ok(self.patch_match(1, home_score=None, away_score=None, late_decided=None, result_locked=False))
        m = self.match(1)
        self.assertEqual((m["home_score"], m["result_locked"]), (None, False))

    def test_invalid_results(self):
        for body in ({"home_score": 1}, {"home_score": 1, "away_score": 1, "home_pens": 4, "away_pens": 3},
                     {"home_team_id": self.team("SWE")}, {}):
            self.refused(self.patch_match(1, **body), 400)
        self.refused(self.patch_match(1, home_score=-1, away_score=0), 422)
        self.refused(self.http.patch(f"{A}/matches/999999", json={"home_score": 1, "away_score": 1}), 404)
        self.refused(self.patch_match(49, home_score=1, away_score=0), 400)  # teams not set
        sui, esp = self.team("SUI"), self.team("ESP")
        self.refused(self.patch_match(49, home_team_id=sui, away_team_id=sui), 400)
        self.refused(self.patch_match(49, home_team_id=10**6), 400)
        self.ok(self.patch_match(49, home_team_id=sui, away_team_id=esp))
        self.refused(self.patch_match(49, home_score=1, away_score=1), 400)  # no shootout
        self.refused(self.patch_match(49, home_score=2, away_score=1, home_pens=1, away_pens=0), 400)
        self.refused(self.patch_match(49, home_score=1, away_score=1, home_pens=3, away_pens=3), 400)
        self.ok(self.patch_match(49, home_score=1, away_score=1, home_pens=3, away_pens=4))

    def test_setting_only_the_teams_leaves_the_result_to_the_sync(self):
        self.ok(self.patch_match(49, home_team_id=self.team("SUI"), away_team_id=self.team("ESP")))
        self.assertFalse(self.match(49)["result_locked"])

    def test_winners_advance_and_corrections_follow(self):
        self.ok(self.patch_match(61, home_team_id=self.team("ESP"), away_team_id=self.team("SWE")))
        self.assertEqual(self.ok(self.patch_match(61, home_score=2, away_score=1))["advanced"], 2)
        self.assertEqual((self.match(64)["home_team_id"], self.match(63)["home_team_id"]), (self.team("ESP"), self.team("SWE")))
        self.ok(self.patch_match(61, home_score=2, away_score=3))
        self.assertEqual((self.match(64)["home_team_id"], self.match(63)["home_team_id"]), (self.team("SWE"), self.team("ESP")))

    def test_no_results_while_predictions_are_open(self):
        self.deadline("test2023", "1 hour")
        self.refused(self.patch_match(1, home_score=1, away_score=0), 409)


class TournamentTest(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.login()

    def url(self, rest=""):
        return f"{A}/test2023{rest}"

    def test_overview_counts_picks_but_never_shows_them(self):
        ann = self.player("Ann")
        self.player("bob")
        for no in (1, 2):
            self.service.table("predictions_match").insert({"tournament_id": self.tid, "user_id": ann, "match_id": self.match(no)["id"], "pick": "1"}).execute()
        self.service.table("predictions_advancement").insert({"tournament_id": self.tid, "user_id": ann, "stage": "r16", "team_id": self.team("SWE")}).execute()
        for key in ("sweden_goals", "top_scorer_goals"):
            self.service.table("predictions_bonus").insert({"tournament_id": self.tid, "user_id": ann, "question_key": key, "answer_number": 7}).execute()
        self.ok(self.http.put(self.url("/bonus/sweden_goals"), json={"active": False}))
        data = self.ok(self.http.get(self.url()))
        self.assertEqual([(p["display_name"], p["picks"]) for p in data["participants"]], [("Ann T", 4), ("bob T", 0)])
        self.assertEqual(data["picksTotal"], 48 + 32 + 6)
        self.assertEqual((data["joinCode"], data["locked"], len(data["teams"]), len(data["matches"])), (self.code, True, 32, 64))
        self.assertEqual(data["teams"][0]["name"], "Norway")
        self.assertNotIn("id", data["teams"][0])
        self.assertNotIn("pick", {k for p in data["participants"] for k in p})

    def test_counts_survive_the_1000_row_page(self):
        for i in range(25):
            uid = self.player(f"P{i:02}")
            self.pg.execute("""insert into tips.predictions_match (tournament_id, user_id, match_id, pick)
                               select tournament_id, %s, id, '1' from tips.matches where stage = 'group'""", (uid,))
        data = self.ok(self.http.get(self.url()))
        self.assertEqual({p["picks"] for p in data["participants"]}, {48})

    def test_unknown_tournament(self):
        self.refused(self.http.get(f"{A}/nope"), 404)

    def test_settings(self):
        self.deadline("test2023", "-400 days")
        self.refused(self.http.patch(self.url(), json={"prediction_deadline": "2023-07-20T06:00:00Z"}), 409)  # already passed
        self.pg.execute("update tips.matches set kickoff = kickoff + interval '20 years'")
        self.deadline("test2023", "1 day")
        self.ok(self.http.patch(self.url(), json={"prediction_deadline": "2043-07-20T07:00:00Z", "join_code": "nykod1"}))
        self.refused(self.http.patch(self.url(), json={"prediction_deadline": "2043-07-20T07:00:01Z"}), 400)
        self.refused(self.http.patch(self.url(), json={"prediction_deadline": "2043-07-20T07:00:00"}), 422)  # no time zone
        self.assertEqual(self.ok(self.http.get(self.url()))["joinCode"], "nykod1")
        for bad in ({"join_code": "kort"}, {"join_code": "med blanksteg"}, {"status": "archived"}):
            self.refused(self.http.patch(self.url(), json=bad), 422)
        self.ok(self.http.patch(self.url(), json={"status": "draft"}))

    def test_teams(self):
        swe = self.team("SWE")
        self.refused(self.http.patch(self.url(f"/teams/{swe}"), json={"fifa_rank": 1}), 409)
        self.ok(self.http.patch(self.url(f"/teams/{swe}"), json={"fifa_rank": 3, "name": "Sweden!"}))  # rank unchanged
        self.refused(self.http.patch(self.url(f"/teams/{swe}"), json={"code": "NOR"}), 409)
        self.refused(self.http.patch(self.url("/teams/99999"), json={"code": "XX"}), 404)
        self.deadline("test2023", "1 hour")
        self.ok(self.http.patch(self.url(f"/teams/{swe}"), json={"fifa_rank": 1, "code": "SVE"}))
        self.assertEqual(self.team("SVE"), swe)

    def test_bonus_answers(self):
        put = lambda key, **body: self.http.put(self.url(f"/bonus/{key}"), json=body)
        self.ok(put("sweden_goals", correct_number=12))
        self.ok(put("top_scoring_team", correct_teams=[self.team("JPN"), self.team("ESP")]))
        self.ok(put("last_match_4plus_goals", correct_choices=["r16"]))
        self.ok(put("sweden_goals", correct_number=None))
        self.refused(put("sweden_goals", correct_teams=[1]), 400)
        self.refused(put("top_scoring_team", correct_teams=[10**6]), 400)
        self.refused(put("top_scoring_team", correct_teams=[]), 422)
        self.refused(put("sweden_goals", active=None), 400)
        self.refused(put("nope", active=True), 404)
        self.deadline("test2023", "1 hour")
        self.refused(put("sweden_goals", correct_number=12), 409)
        self.ok(put("sweden_goals", active=False))

    def test_removing_a_participant(self):
        ann = self.player("Ann")
        self.ok(self.http.delete(self.url(f"/participants/{ann}")))
        self.refused(self.http.delete(self.url(f"/participants/{ann}")), 404)
        self.refused(self.http.delete(self.url("/participants/not-a-uuid")), 422)

    def test_paid(self):
        ann, bob = self.player("Ann"), self.player("Bob")
        paid = lambda: {p["display_name"]: p["paid"] for p in self.ok(self.http.get(self.url()))["participants"]}
        self.assertEqual(paid(), {"Ann T": False, "Bob T": False})
        self.ok(self.http.put(self.url(f"/participants/{ann}/paid"), json={"paid": True}))
        self.ok(self.http.put(self.url(f"/participants/{ann}/paid"), json={"paid": True}))  # twice is harmless
        self.assertEqual(paid(), {"Ann T": True, "Bob T": False})
        self.ok(self.http.put(self.url(f"/participants/{ann}/paid"), json={"paid": False}))
        self.assertEqual(paid(), {"Ann T": False, "Bob T": False})
        self.refused(self.http.put(self.url(f"/participants/{self.user('Outsider')}/paid"), json={"paid": True}), 404)
        self.refused(self.http.put(self.url(f"/participants/{bob}/paid"), json={}), 422)

    def test_sign_up_switch(self):
        self.assertEqual(self.ok(self.http.get(f"{A}/settings")), {"signups_open": True})
        self.ok(self.http.put(f"{A}/settings", json={"signups_open": False}))
        self.assertEqual(self.ok(self.http.get(f"{A}/settings")), {"signups_open": False})
        self.assertEqual(self.anon.table("settings").select("signups_open").execute().data, [{"signups_open": False}])
        self.refused(self.http.put(f"{A}/settings", json={"signups_open": "maybe"}), 422)

    def finish(self):
        self.pg.execute("update tips.matches set home_score = 1, away_score = 0 where stage = 'group'")
        for no in range(49, 65):
            self.pg.execute("""update tips.matches set home_team_id = (select min(id) from tips.teams),
                               away_team_id = (select max(id) from tips.teams), home_score = 1, away_score = 0 where match_no = %s""", (no,))

    def test_archive(self):
        ann, bob = self.player("Ann"), self.player("Bob")
        self.service.table("predictions_match").insert({"tournament_id": self.tid, "user_id": ann, "match_id": self.match(1)["id"], "pick": "1"}).execute()
        self.assertIn("without a result", self.refused(self.http.post(self.url("/archive")), 409))
        self.finish()
        self.assertIn("sweden_goals", self.refused(self.http.post(self.url("/archive")), 409))
        self.pg.execute("update tips.bonus_questions set correct_number = 0 where answer_type = 'number'")
        self.pg.execute("update tips.bonus_questions set correct_choices = '{sf}' where answer_type = 'choice'")
        self.assertIn("top_scoring_team", self.refused(self.http.post(self.url("/archive")), 409))
        self.ok(self.http.put(self.url("/bonus/top_scoring_team"), json={"active": False}))
        self.assertEqual(self.ok(self.http.post(self.url("/archive")))["players"], 2)
        history = {r["user_id"]: r["final_rank"] for r in self.anon.table("tournament_history").select("*").execute().data}
        self.assertEqual(history, {ann: 1, bob: 2})
        self.assertEqual(self.anon.table("tournaments").select("status").execute().data, [{"status": "archived"}])
        for response in (self.http.post(self.url("/archive")), self.http.patch(self.url(), json={"status": "active"}),
                         self.patch_match(1, home_score=2, away_score=0), self.http.delete(self.url(f"/participants/{ann}")),
                         self.http.put(self.url("/bonus/sweden_goals"), json={"active": True})):
            self.refused(response, 409)

    def test_simulate_dispatch(self):
        with patch.dict(os.environ, {"GITHUB_DISPATCH_TOKEN": ""}):
            self.refused(self.http.post(self.url("/simulate")), 503)
        for status, expected in ((204, 200), (401, 502), (500, 502)):
            with patch.dict(os.environ, {"GITHUB_DISPATCH_TOKEN": "t"}), patch("api.tips.requests.post", return_value=Mock(status_code=status)) as post:
                self.assertEqual(self.http.post(self.url("/simulate")).status_code, expected)
                self.assertEqual(post.call_args.kwargs["json"]["inputs"], {"mode": "simulate_only", "slug": "test2023"})


class AccountsTest(ApiTestCase):
    """Supabase Auth is stood in for by `self.accounts`; the database side is real."""

    def setUp(self):
        super().setUp()
        self.accounts = {}
        fakes = {
            "auth_users": lambda: list(self.accounts.values()),
            "auth_user": lambda uid: self.accounts.get(uid),
            "set_banned": lambda uid, banned: setattr(self.accounts[uid], "banned_until", "2126-01-01T00:00:00Z" if banned else None),
            "delete_auth_user": self.delete,
        }
        for name, fake in fakes.items():
            p = patch(f"api.tips.{name}", fake)
            p.start()
            self.addCleanup(p.stop)
        self.login("tips_admin")

    def account(self, name, *roles):
        uid = self.player(name) if name else str(self.pg.execute("insert into auth.users default values returning id").fetchone()[0])
        self.accounts[uid] = SimpleNamespace(
            id=uid, email=f"{(name or 'x').split()[0].lower()}@example.com", app_metadata={"roles": list(roles)},
            created_at=datetime(2026, 12, len(self.accounts) + 1, tzinfo=timezone.utc), last_sign_in_at=None, banned_until=None,
        )
        return uid

    def delete(self, uid):
        self.pg.execute("delete from auth.users where id = %s", (uid,))
        del self.accounts[uid]

    def test_list(self):
        ann, _, boss = self.account("Ann"), self.account(None), self.account("Boss", "god")
        users = self.ok(self.http.get(f"{A}/users"))["users"]
        self.assertEqual([u["id"] for u in users][0], boss)  # newest first
        row = next(u for u in users if u["id"] == ann)
        self.assertEqual((row["first_name"], row["last_name"], row["email"], row["tournaments"], row["banned"]), ("Ann", "T", "ann@example.com", 1, False))
        self.assertEqual(next(u for u in users if u["first_name"] is None)["tournaments"], 0)  # no profile yet

    def test_ban_and_unban(self):
        ann = self.account("Ann")
        self.ok(self.http.put(f"{A}/users/{ann}/ban", json={"banned": True}))
        self.assertTrue(next(u for u in self.ok(self.http.get(f"{A}/users"))["users"] if u["id"] == ann)["banned"])
        self.ok(self.http.put(f"{A}/users/{ann}/ban", json={"banned": False}))
        self.assertFalse(next(u for u in self.ok(self.http.get(f"{A}/users"))["users"] if u["id"] == ann)["banned"])

    def test_delete_removes_everything_the_account_had(self):
        ann = self.account("Ann")
        self.service.table("predictions_match").insert({"tournament_id": self.tid, "user_id": ann, "match_id": self.match(1)["id"], "pick": "1"}).execute()
        self.ok(self.http.delete(f"{A}/users/{ann}"))
        for table in ("profiles", "tournament_participants", "predictions_match"):
            self.assertEqual(self.pg.execute(f"select count(*) from tips.{table} where user_id = %s", (ann,)).fetchone()[0], 0, table)

    def test_accounts_with_a_role_are_off_limits(self):
        for role in ("god", "tips_admin", "kivra_admin"):
            uid = self.account(f"R {role}", role)
            self.refused(self.http.put(f"{A}/users/{uid}/ban", json={"banned": True}), 409)
            self.refused(self.http.delete(f"{A}/users/{uid}"), 409)
        self.refused(self.http.delete(f"{A}/users/00000000-0000-0000-0000-000000000000"), 404)
        self.refused(self.http.delete(f"{A}/users/not-a-uuid"), 422)

    def test_tournaments_include_drafts(self):
        self.pg.execute("update tips.tournaments set status = 'draft'")
        self.assertEqual([t["slug"] for t in self.ok(self.http.get(f"{A}/tournaments"))["tournaments"]], ["test2023"])


class PublicTest(ApiTestCase):
    def sheets(self):
        viewer = self.user("Viewer")
        response = self.http.get("/api/tips/test2023/export.xlsx", headers={"Authorization": f"Bearer {viewer}"})
        self.assertEqual(response.status_code, 200)
        return load_workbook(io.BytesIO(response.content))

    def test_keepalive(self):
        self.ok(self.http.get("/api/tips/keepalive"))

    def test_export(self):
        ann = self.player('=HYPERLINK("https://example.com")')
        self.service.table("predictions_match").insert({"tournament_id": self.tid, "user_id": ann, "match_id": self.match(1)["id"], "pick": "2"}).execute()
        self.service.table("predictions_advancement").insert([
            {"tournament_id": self.tid, "user_id": ann, "stage": "final", "team_id": self.team(c)} for c in ("SWE", "ESP")]).execute()
        self.service.table("predictions_bonus").insert([
            {"tournament_id": self.tid, "user_id": ann, "question_key": "sweden_goals", "answer_number": 0}]).execute()
        self.service.table("predictions_bonus").insert([
            {"tournament_id": self.tid, "user_id": ann, "question_key": "top_scoring_team", "answer_team_id": self.team("JPN")}]).execute()
        book = self.sheets()
        self.assertEqual(book.sheetnames, ["Standings", "Match picks", "Stage picks", "Bonus answers", "Results"])
        name = book["Standings"]["A2"]
        self.assertEqual((name.data_type, name.value), ("s", '=HYPERLINK("https://example.com") T'))
        rows = {ws.title: list(ws.values) for ws in book}
        self.assertEqual(rows["Match picks"][0][1], "New Zealand - Norway")
        self.assertEqual(rows["Match picks"][1][1], "2")
        stage = dict(zip(rows["Stage picks"][0], rows["Stage picks"][1]))
        self.assertEqual(stage["final"], "Spain, Sweden")
        bonus = dict(zip(rows["Bonus answers"][0], rows["Bonus answers"][1]))
        self.assertEqual((bonus["sweden_goals"], bonus["top_scoring_team"], bonus["top_scorer_goals"]), (0, "Japan", None))
        self.assertEqual((len(rows["Results"]), rows["Results"][49][3]), (65, "1A"))

    def test_export_before_the_deadline_contains_no_picks(self):
        ann = self.player("Ann")
        self.service.table("predictions_match").insert({"tournament_id": self.tid, "user_id": ann, "match_id": self.match(1)["id"], "pick": "2"}).execute()
        self.deadline("test2023", "1 hour")
        picks = list(self.sheets()["Match picks"].values)[1]
        self.assertEqual(set(picks), {"Ann T", None})

    def test_export_needs_a_signed_in_player_or_the_admin(self):
        self.player("Ann")
        self.refused(self.http.get("/api/tips/test2023/export.xlsx"), 401)
        self.login()
        names = [r[0] for r in list(load_workbook(io.BytesIO(self.ok_bytes("/api/tips/test2023/export.xlsx")))["Standings"].values)[1:]]
        self.assertEqual(names, ["Ann T"])

    def ok_bytes(self, url):
        response = self.http.get(url)
        self.assertEqual(response.status_code, 200, response.text)
        return response.content

    def test_export_of_drafts_and_unknown_tournaments(self):
        auth = {"Authorization": f"Bearer {self.user('Viewer')}"}
        self.refused(self.http.get("/api/tips/nope/export.xlsx", headers=auth), 404)
        self.pg.execute("update tips.tournaments set status = 'draft'")
        self.refused(self.http.get("/api/tips/test2023/export.xlsx", headers=auth), 404)
