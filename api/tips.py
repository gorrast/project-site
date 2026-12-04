"""Admin routes for the prediction pool at /tips (docs/tips/TIPS_MASTER_PLAN.md, section 7).

Players read and write straight from the browser to Supabase, so RLS is what protects their picks.
Everything here that uses admin_client() bypasses RLS and needs the tips_admin role (or god). The
export is for the admin, or for a signed-in player acting with their own token so RLS decides.
"""

import io
import os
from datetime import datetime, timezone
from typing import Literal, Optional
from uuid import UUID

import requests
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from postgrest.exceptions import APIError
from pydantic import AwareDatetime, BaseModel, Field

from .admin_auth import access_token, has_access, require_role, signed_in_claims
from .clients import admin_client, anon_client, fetch_all, user_client
from .tips_rules import advancing_teams, winner_side

router = APIRouter(prefix="/api/tips")

require_tips_admin = require_role("tips_admin")
admin_only = [Depends(require_tips_admin)]

RESULT_FIELDS = {"home_score", "away_score", "home_pens", "away_pens", "late_decided"}


class MatchPatch(BaseModel):
    home_score: Optional[int] = Field(None, ge=0, le=99)
    away_score: Optional[int] = Field(None, ge=0, le=99)
    home_pens: Optional[int] = Field(None, ge=0, le=99)
    away_pens: Optional[int] = Field(None, ge=0, le=99)
    late_decided: Optional[bool] = None
    home_team_id: Optional[int] = None
    away_team_id: Optional[int] = None
    result_locked: Optional[bool] = None


class TournamentPatch(BaseModel):
    prediction_deadline: Optional[AwareDatetime] = None
    status: Optional[Literal["draft", "active"]] = None
    join_code: Optional[str] = Field(None, min_length=6, max_length=40, pattern=r"^\S+$")


class TeamPatch(BaseModel):
    code: Optional[str] = Field(None, pattern=r"^[A-Z0-9]{2,4}$")
    name: Optional[str] = Field(None, min_length=1, max_length=60)
    fifa_rank: Optional[int] = Field(None, ge=1, le=300)


class BonusPut(BaseModel):
    active: Optional[bool] = None
    correct_number: Optional[float] = Field(None, ge=0, le=1000)
    correct_teams: Optional[list[int]] = Field(None, min_length=1)
    correct_choices: Optional[list[str]] = Field(None, min_length=1)


def admin_db():
    return admin_client().schema("tips")


def get_tournament(db, slug: str) -> dict:
    rows = db.table("tournaments").select("*").eq("slug", slug).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="No such tournament")
    return rows[0]


def by_tournament(db, table: str, tid: int, *order: str, columns: str = "*") -> list[dict]:
    """`order` must be unique within the tournament, or pages can overlap (see clients.fetch_all)."""

    def query():
        q = db.table(table).select(columns).eq("tournament_id", tid)
        for column in order:
            q = q.order(column)
        return q

    return fetch_all(query)


def is_locked(tournament: dict) -> bool:
    deadline = datetime.fromisoformat(tournament["prediction_deadline"])
    return tournament["status"] == "archived" or datetime.now(timezone.utc) >= deadline


def refuse_archived(tournament: dict) -> None:
    if tournament["status"] == "archived":
        raise HTTPException(status_code=409, detail="The tournament is archived")


def write(query):
    """Runs a write. Constraint violations are the admin's input, not a server fault."""
    try:
        return query.execute().data
    except APIError as e:
        if (e.code or "").startswith("23"):
            raise HTTPException(status_code=400, detail=e.message)
        raise


# ---------------------------------------------------------------------------
# Accounts (declared before /admin/{slug}, so "users" and "tournaments" are not slugs)
# ---------------------------------------------------------------------------

# Accounts live in Supabase Auth, which only the service key can read. Thin wrappers so tests can
# stand in for Auth.
BAN_FOREVER = "876000h"  # about 100 years; Supabase has no permanent ban


def auth_users() -> list:
    users, page = [], 1
    while True:
        batch = admin_client().auth.admin.list_users(page=page, per_page=1000)
        users += batch
        if len(batch) < 1000:
            return users
        page += 1


def auth_user(user_id: str):
    try:
        return admin_client().auth.admin.get_user_by_id(user_id).user
    except Exception:
        return None


def set_banned(user_id: str, banned: bool) -> None:
    admin_client().auth.admin.update_user_by_id(user_id, {"ban_duration": BAN_FOREVER if banned else "none"})


def delete_auth_user(user_id: str) -> None:
    admin_client().auth.admin.delete_user(user_id)


def account_roles(user) -> list[str]:
    return (user.app_metadata or {}).get("roles") or []


def is_banned(user) -> bool:
    until = user.banned_until
    return bool(until) and datetime.fromisoformat(until.replace("Z", "+00:00")) > datetime.now(timezone.utc)


def plain_account(user_id: UUID):
    """The account, if it may be banned or deleted from here: accounts with a role only change with SQL."""
    user = auth_user(str(user_id))
    if user is None:
        raise HTTPException(status_code=404, detail="No such account")
    if account_roles(user):
        raise HTTPException(status_code=409, detail="Accounts with a role are changed with SQL, not here")
    return user


@router.get("/admin/users", dependencies=admin_only)
def list_accounts():
    db = admin_db()
    profiles = {p["user_id"]: p for p in fetch_all(lambda: db.table("profiles").select("user_id, first_name, last_name").order("user_id"))}
    joined: dict[str, int] = {}
    for row in fetch_all(lambda: db.table("tournament_participants").select("user_id, tournament_id").order("user_id").order("tournament_id")):
        joined[row["user_id"]] = joined.get(row["user_id"], 0) + 1
    accounts = [
        {
            "id": u.id,
            "email": u.email,
            "first_name": profiles.get(u.id, {}).get("first_name"),
            "last_name": profiles.get(u.id, {}).get("last_name"),
            "created_at": u.created_at.isoformat(),
            "last_sign_in_at": u.last_sign_in_at.isoformat() if u.last_sign_in_at else None,
            "banned": is_banned(u),
            "roles": account_roles(u),
            "tournaments": joined.get(u.id, 0),
        }
        for u in auth_users()
    ]
    return {"users": sorted(accounts, key=lambda a: a["created_at"], reverse=True)}


class BanBody(BaseModel):
    banned: bool


@router.put("/admin/users/{user_id}/ban", dependencies=admin_only)
def ban_account(user_id: UUID, body: BanBody):
    plain_account(user_id)
    set_banned(str(user_id), body.banned)
    return {"banned": body.banned}


@router.delete("/admin/users/{user_id}", dependencies=admin_only)
def delete_account(user_id: UUID):
    """Removes the account and, through the foreign keys, its profile, picks, posts and history."""
    plain_account(user_id)
    delete_auth_user(str(user_id))
    return {"deleted": True}


class SettingsBody(BaseModel):
    signups_open: bool


@router.get("/admin/settings", dependencies=admin_only)
def get_settings():
    return admin_db().table("settings").select("signups_open").single().execute().data


@router.put("/admin/settings", dependencies=admin_only)
def put_settings(body: SettingsBody):
    """The sign-up switch. tips.handle_new_user enforces it, so it holds outside the sign-in page too."""
    write(admin_db().table("settings").update({"signups_open": body.signups_open}).eq("id", True))
    return {"signups_open": body.signups_open}


@router.get("/admin/tournaments", dependencies=admin_only)
def list_tournaments():
    rows = admin_db().table("tournaments").select("slug, name, status, prediction_deadline").execute().data
    return {"tournaments": sorted(rows, key=lambda t: t["prediction_deadline"], reverse=True)}


# ---------------------------------------------------------------------------
# Admin, per tournament
# ---------------------------------------------------------------------------


@router.get("/admin/{slug}", dependencies=admin_only)
def get_admin_tournament(slug: str):
    db = admin_db()
    tournament = get_tournament(db, slug)
    tid = tournament["id"]
    teams = {t["id"]: t for t in fetch_all(lambda: db.table("teams").select("*").order("id"))}
    entries = by_tournament(db, "tournament_teams", tid, "team_id")
    matches = by_tournament(db, "matches", tid, "match_no")
    stages = by_tournament(db, "tournament_stages", tid, "sort_order")
    questions = by_tournament(db, "bonus_questions", tid, "sort_order")

    active = {q["question_key"] for q in questions if q["active"]}
    picks: dict[str, int] = {}
    for table, order in (
        ("predictions_match", ("user_id", "match_id")),
        ("predictions_advancement", ("user_id", "stage", "team_id")),
        ("predictions_bonus", ("user_id", "question_key")),
    ):
        for row in by_tournament(db, table, tid, *order, columns=", ".join(order)):
            if table != "predictions_bonus" or row["question_key"] in active:
                picks[row["user_id"]] = picks.get(row["user_id"], 0) + 1

    participants = by_tournament(db, "tournament_participants", tid, "user_id")
    paid = {p["user_id"] for p in by_tournament(db, "payments", tid, "user_id", columns="user_id")}
    ids = [p["user_id"] for p in participants]
    names = {p["user_id"]: p["display_name"] for p in db.table("profiles").select("*").in_("user_id", ids).execute().data}
    secret = db.table("tournament_secrets").select("join_code").eq("tournament_id", tid).execute().data
    return {
        "tournament": tournament,
        "locked": is_locked(tournament),
        "joinCode": secret[0]["join_code"] if secret else None,
        "teams": sorted(
            ({**e, **{k: v for k, v in teams[e["team_id"]].items() if k != "id"}} for e in entries),
            key=lambda t: (t["group_letter"], t["fifa_rank"] or 999),
        ),
        "matches": matches,
        "bonus": questions,
        "picksTotal": sum(m["stage"] == "group" for m in matches) + sum(s["slots"] for s in stages) + len(active),
        "participants": sorted(
            ({**p, "display_name": names[p["user_id"]], "picks": picks.get(p["user_id"], 0), "paid": p["user_id"] in paid} for p in participants),
            key=lambda p: p["display_name"].lower(),
        ),
    }


@router.patch("/admin/matches/{match_id}", dependencies=admin_only)
def update_match(match_id: int, body: MatchPatch):
    db = admin_db()
    rows = db.table("matches").select("*").eq("id", match_id).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="No such match")
    patch = body.model_dump(exclude_unset=True)
    if not patch:
        raise HTTPException(status_code=400, detail="Nothing to change")
    match = {**rows[0], **patch}
    tournament = db.table("tournaments").select("*").eq("id", match["tournament_id"]).single().execute().data
    refuse_archived(tournament)

    knockout = match["stage"] != "group"
    if not knockout and patch.keys() & {"home_team_id", "away_team_id"}:
        raise HTTPException(status_code=400, detail="Group match teams come from the seed file")
    if (match["home_score"] is None) != (match["away_score"] is None):
        raise HTTPException(status_code=400, detail="Enter both scores or neither")
    if match["home_score"] is not None:
        # Results before the deadline would be scored while picks are still open.
        if patch.keys() & RESULT_FIELDS and not is_locked(tournament):
            raise HTTPException(status_code=409, detail="Predictions are still open, so there can be no results yet")
        if not (match["home_team_id"] and match["away_team_id"]):
            raise HTTPException(status_code=400, detail="Set both teams before the result")
        if knockout and winner_side(match) is None:
            raise HTTPException(status_code=400, detail="A level knockout match needs the shootout score")
    if match["home_pens"] is not None and (not knockout or match["home_score"] != match["away_score"]):
        raise HTTPException(status_code=400, detail="Only a level knockout match has a shootout")
    if match["home_team_id"] is not None and match["home_team_id"] == match["away_team_id"]:
        raise HTTPException(status_code=400, detail="A team cannot play itself")

    # A hand-entered result wins over the sync. Filling in the teams alone does not stop it.
    if patch.keys() & RESULT_FIELDS and "result_locked" not in patch:
        patch["result_locked"] = True
    updated = write(db.table("matches").update(patch).eq("id", match_id))[0]

    advanced = advancing_teams(by_tournament(db, "matches", match["tournament_id"], "match_no"))
    for target, side, team_id in advanced:
        write(db.table("matches").update({f"{side}_team_id": team_id}).eq("id", target["id"]))
    return {"match": updated, "advanced": len(advanced)}


@router.patch("/admin/{slug}", dependencies=admin_only)
def update_tournament(slug: str, body: TournamentPatch):
    db = admin_db()
    tournament = get_tournament(db, slug)
    refuse_archived(tournament)
    patch = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}

    if "prediction_deadline" in patch:
        if is_locked(tournament):
            raise HTTPException(status_code=409, detail="The deadline has passed and everyone's picks are public")
        first = db.table("matches").select("kickoff").eq("tournament_id", tournament["id"]).order("kickoff").limit(1).execute().data
        if first and patch["prediction_deadline"] > datetime.fromisoformat(first[0]["kickoff"]):
            raise HTTPException(status_code=400, detail="The deadline is later than the first kickoff")
        patch["prediction_deadline"] = patch["prediction_deadline"].isoformat()
    code = patch.pop("join_code", None)
    if code:
        write(db.table("tournament_secrets").upsert({"tournament_id": tournament["id"], "join_code": code}, on_conflict="tournament_id"))
    if patch:
        write(db.table("tournaments").update(patch).eq("id", tournament["id"]))
    return {"success": True}


@router.patch("/admin/{slug}/teams/{team_id}", dependencies=admin_only)
def update_team(slug: str, team_id: int, body: TeamPatch):
    db = admin_db()
    tournament = get_tournament(db, slug)
    entry = db.table("tournament_teams").select("*").eq("tournament_id", tournament["id"]).eq("team_id", team_id).execute().data
    if not entry:
        raise HTTPException(status_code=404, detail="The team is not in this tournament")
    patch = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    rank = patch.pop("fifa_rank", None)
    if rank is not None and rank != entry[0]["fifa_rank"]:
        if is_locked(tournament):
            raise HTTPException(status_code=409, detail="Rankings are fixed once the deadline has passed")
        write(db.table("tournament_teams").update({"fifa_rank": rank}).eq("tournament_id", tournament["id"]).eq("team_id", team_id))
    if patch:
        if "code" in patch:
            taken = db.table("teams").select("id").eq("code", patch["code"]).neq("id", team_id).execute().data
            if taken:
                raise HTTPException(
                    status_code=409,
                    detail=f"{patch['code']} exists from another tournament. Use \"replaces\" in the seed file instead",
                )
        write(db.table("teams").update(patch).eq("id", team_id))
    return {"success": True}


@router.put("/admin/{slug}/bonus/{question_key}", dependencies=admin_only)
def update_bonus(slug: str, question_key: str, body: BonusPut):
    db = admin_db()
    tournament = get_tournament(db, slug)
    refuse_archived(tournament)
    rows = db.table("bonus_questions").select("*").eq("tournament_id", tournament["id"]).eq("question_key", question_key).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="No such question")
    patch = body.model_dump(exclude_unset=True)
    if patch.get("active", True) is None:
        raise HTTPException(status_code=400, detail="active must be true or false")
    answers = patch.keys() - {"active"}
    expected = {"number": "correct_number", "team": "correct_teams", "choice": "correct_choices"}[rows[0]["answer_type"]]
    if answers - {expected}:
        raise HTTPException(status_code=400, detail=f"This question is answered with {expected}")
    if answers and patch[expected] is not None and not is_locked(tournament):
        raise HTTPException(status_code=409, detail="Predictions are still open, so there can be no answer yet")
    if patch.get("correct_teams"):
        known = {t["team_id"] for t in by_tournament(db, "tournament_teams", tournament["id"], "team_id", columns="team_id")}
        if set(patch["correct_teams"]) - known:
            raise HTTPException(status_code=400, detail="The team is not in this tournament")
    if patch:
        write(db.table("bonus_questions").update(patch).eq("tournament_id", tournament["id"]).eq("question_key", question_key))
    return {"success": True}


@router.delete("/admin/{slug}/participants/{user_id}", dependencies=admin_only)
def remove_participant(slug: str, user_id: UUID):
    db = admin_db()
    tournament = get_tournament(db, slug)
    refuse_archived(tournament)
    removed = db.table("tournament_participants").delete().eq("tournament_id", tournament["id"]).eq("user_id", str(user_id)).execute().data
    if not removed:
        raise HTTPException(status_code=404, detail="Not a participant")
    return {"success": True}


class PaidBody(BaseModel):
    paid: bool


@router.put("/admin/{slug}/participants/{user_id}/paid", dependencies=admin_only)
def set_paid(slug: str, user_id: UUID, body: PaidBody):
    """Payment happens outside the site; this only records it. Allowed after archiving too."""
    db = admin_db()
    key = {"tournament_id": get_tournament(db, slug)["id"], "user_id": str(user_id)}
    joined = db.table("tournament_participants").select("user_id").eq("tournament_id", key["tournament_id"]).eq("user_id", key["user_id"]).execute().data
    if not joined:
        raise HTTPException(status_code=404, detail="Not a participant")
    if body.paid:
        db.table("payments").upsert(key, on_conflict="tournament_id,user_id").execute()
    else:
        db.table("payments").delete().eq("tournament_id", key["tournament_id"]).eq("user_id", key["user_id"]).execute()
    return {"paid": body.paid}


@router.post("/admin/{slug}/archive", dependencies=admin_only)
def archive(slug: str):
    db = admin_db()
    tournament = get_tournament(db, slug)
    refuse_archived(tournament)
    tid = tournament["id"]
    matches = by_tournament(db, "matches", tid, "match_no")
    unplayed = [m["match_no"] for m in matches if m["home_score"] is None]
    if not matches or unplayed:
        raise HTTPException(status_code=409, detail=f"Matches without a result: {', '.join(map(str, unplayed)) or 'all'}")
    unanswered = [
        q["question_key"]
        for q in by_tournament(db, "bonus_questions", tid, "sort_order")
        if q["active"] and q["correct_number"] is None and not q["correct_teams"] and not q["correct_choices"]
    ]
    if unanswered:
        raise HTTPException(status_code=409, detail=f"Bonus questions without an answer: {', '.join(unanswered)}")

    standings = by_tournament(db, "leaderboard", tid, "user_id")
    # History first: if the second write fails, archiving again overwrites it with the same rows.
    db.table("tournament_history").upsert(
        [{"tournament_id": tid, "user_id": r["user_id"], "final_rank": r["rank"], "final_points": r["total"]} for r in standings],
        on_conflict="tournament_id,user_id",
    ).execute()
    db.table("tournaments").update({"status": "archived", "archived_at": datetime.now(timezone.utc).isoformat()}).eq("id", tid).execute()
    return {"success": True, "players": len(standings)}


@router.post("/admin/{slug}/simulate", dependencies=admin_only)
def recalculate(slug: str):
    """Starts the Stage 2 simulation on GitHub Actions, reusing the stored odds."""
    get_tournament(admin_db(), slug)
    token = os.environ.get("GITHUB_DISPATCH_TOKEN")
    if not token:
        raise HTTPException(status_code=503, detail="GITHUB_DISPATCH_TOKEN is not set")
    response = requests.post(
        "https://api.github.com/repos/gorrast/project-site/actions/workflows/tips-simulate.yml/dispatches",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
        json={"ref": "main", "inputs": {"mode": "simulate_only", "slug": slug}},
        timeout=10,
    )
    if response.status_code == 401:
        raise HTTPException(status_code=502, detail="GitHub rejected the token. It may have expired")
    if response.status_code >= 300:
        raise HTTPException(status_code=502, detail=f"GitHub answered {response.status_code}")
    return {"success": True}


# ---------------------------------------------------------------------------
# Public
# ---------------------------------------------------------------------------


@router.get("/keepalive")
def keepalive():
    """Called daily by Vercel cron so Supabase does not pause the project."""
    anon_client().schema("tips").table("tournaments").select("id").limit(1).execute()
    return {"ok": True}


@router.get("/{slug}/export.xlsx")
def export(slug: str, request: Request):
    from openpyxl import Workbook  # only this route needs it

    # Names are for signed-in users only, so the anon client would get no standings. The admin sees
    # everything; a player reads as themselves, so RLS decides.
    claims = signed_in_claims(request)
    if claims is None:
        raise HTTPException(401, "Sign in to download")
    db = admin_client().schema("tips") if has_access(claims, "tips_admin") else user_client(access_token(request), "tips")
    tournament = get_tournament(db, slug)
    tid = tournament["id"]
    standings = sorted(by_tournament(db, "leaderboard", tid, "user_id"), key=lambda r: (r["rank"], r["display_name"].lower()))
    entries = by_tournament(db, "tournament_teams", tid, "team_id", columns="team_id")
    ids = [e["team_id"] for e in entries]
    teams = {t["id"]: t["name"] for t in db.table("teams").select("id,name").in_("id", ids).execute().data}
    matches = by_tournament(db, "matches", tid, "match_no")
    stages = by_tournament(db, "tournament_stages", tid, "sort_order")
    questions = by_tournament(db, "bonus_questions", tid, "sort_order")
    match_picks = {(p["user_id"], p["match_id"]): p["pick"] for p in by_tournament(db, "predictions_match", tid, "user_id", "match_id")}
    stage_picks: dict[tuple, list[str]] = {}
    for p in by_tournament(db, "predictions_advancement", tid, "user_id", "stage", "team_id"):
        stage_picks.setdefault((p["user_id"], p["stage"]), []).append(teams[p["team_id"]])
    bonus_picks = {(p["user_id"], p["question_key"]): p for p in by_tournament(db, "predictions_bonus", tid, "user_id", "question_key")}

    def team(match: dict, side: str):
        return teams.get(match[f"{side}_team_id"]) or match[f"{side}_source"]

    def answer(user_id: str, key: str):
        p = bonus_picks.get((user_id, key))
        if not p:
            return None
        return next((v for v in (p["answer_number"], teams.get(p["answer_team_id"]), p["answer_choice"]) if v is not None), None)

    book = Workbook()
    book.remove(book.active)

    def sheet(title: str, rows: list[list]) -> None:
        ws = book.create_sheet(title)
        for r, row in enumerate(rows, 1):
            for c, value in enumerate(row, 1):
                cell = ws.cell(r, c)
                if value is not None:
                    cell.value = value
                # Display names are free text. "=..." must stay text, not become a formula.
                if cell.data_type == "f":
                    cell.data_type = "s"
        ws.freeze_panes = "B2"

    points = ["match_points", "advancement_points", "bonus_points", "medal_points", "total"]
    sheet("Standings", [["Player", "Rank", "Group matches", "Stages", "Bonus", "Medal bonus", "Total"]]
          + [[p["display_name"], p["rank"], *(float(p[k]) for k in points)] for p in standings])
    group = [m for m in matches if m["stage"] == "group"]
    sheet("Match picks", [["Player", *(f"{team(m, 'home')} - {team(m, 'away')}" for m in group)]]
          + [[p["display_name"], *(match_picks.get((p["user_id"], m["id"])) for m in group)] for p in standings])
    sheet("Stage picks", [["Player", *(s["stage"] for s in stages)]]
          + [[p["display_name"], *(", ".join(sorted(stage_picks.get((p["user_id"], s["stage"]), []))) for s in stages)] for p in standings])
    sheet("Bonus answers", [["Player", *(q["question_key"] for q in questions)]]
          + [[p["display_name"], *(answer(p["user_id"], q["question_key"]) for q in questions)] for p in standings])
    sheet("Results", [["Match", "Stage", "Kickoff (UTC)", "Home", "Away", "Home goals", "Away goals", "Home pens", "Away pens", "Late decided"]]
          + [[m["match_no"], m["stage"], m["kickoff"], team(m, "home"), team(m, "away"), m["home_score"], m["away_score"],
              m["home_pens"], m["away_pens"], m["late_decided"]] for m in matches])

    out = io.BytesIO()
    book.save(out)
    return Response(
        out.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{tournament["slug"]}.xlsx"'},
    )
