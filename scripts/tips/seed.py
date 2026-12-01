"""Creates or updates a tournament from scripts/tips/data/<slug>.json.

    uv run scripts/tips/seed.py wwc2027

Safe to re-run. It never touches results, bonus answers, the join code, the status or (after the
first run) the deadline: those belong to the admin panel. A new tournament starts as a draft.

To swap a placeholder for the real team, change the team's entry to the real code and names and add
"replaces": "<placeholder code>". Every pick and match follows. Entries can keep "replaces" afterwards.

It refuses to change a tournament whose picks are locked.
"""

import json
import os
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from scripts.tips.common import DATA_DIR, load_env  # noqa: E402

# No l, o, 0 or 1: codes are read aloud and typed on phones.
CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"


class SeedError(Exception):
    pass


def check(data: dict) -> None:
    first_kickoff = min(datetime.fromisoformat(m["kickoff"]) for m in data["matches"])
    if datetime.fromisoformat(data["tournament"]["prediction_deadline"]) > first_kickoff:
        raise SeedError("The deadline is later than the first kickoff")
    codes = [t["code"] for t in data["teams"]]
    numbers = [m["match_no"] for m in data["matches"]]
    if len(set(codes)) != len(codes) or len(set(numbers)) != len(numbers):
        raise SeedError("Duplicate team code or match number")
    unknown = {m[side] for m in data["matches"] for side in ("home", "away") if m.get(side)} - set(codes)
    if unknown:
        raise SeedError(f"Matches use unknown teams: {sorted(unknown)}")


def swap_placeholders(db, tournament_id: int, teams: list[dict]) -> None:
    ids = {t["code"]: t["id"] for t in db.table("teams").select("id,code").execute().data}
    for team in teams:
        old = team.get("replaces")
        if old not in ids:
            continue
        if team["code"] in ids:
            # The real team already exists from another tournament: point this tournament's row at it
            # (picks and matches cascade) and drop the placeholder.
            db.table("tournament_teams").update({"team_id": ids[team["code"]]}).eq("tournament_id", tournament_id).eq(
                "team_id", ids[old]
            ).execute()
            db.table("teams").delete().eq("id", ids[old]).execute()
        else:
            names = {"code": team["code"], "name_sv": team["name_sv"], "name_en": team["name_en"]}
            db.table("teams").update(names).eq("id", ids[old]).execute()


def seed(db, data: dict, now: datetime | None = None) -> tuple[int, str | None]:
    """Returns the tournament id, and the generated join code if the tournament is new."""
    check(data)
    now = now or datetime.now(timezone.utc)
    info = dict(data["tournament"])
    existing = db.table("tournaments").select("*").eq("slug", info["slug"]).execute().data
    join_code = None
    if existing:
        row = existing[0]
        if row["status"] == "archived" or datetime.fromisoformat(row["prediction_deadline"]) <= now:
            raise SeedError("Picks are locked, so the seed will not touch this tournament. Use the admin panel")
        first_kickoff = min(datetime.fromisoformat(m["kickoff"]) for m in data["matches"])
        if datetime.fromisoformat(row["prediction_deadline"]) > first_kickoff:
            raise SeedError("The stored deadline is later than the first kickoff. Change it in the admin panel first")
        del info["prediction_deadline"]
        tid = db.table("tournaments").update(info).eq("id", row["id"]).execute().data[0]["id"]
        swap_placeholders(db, tid, data["teams"])
    else:
        tid = db.table("tournaments").insert(info).execute().data[0]["id"]
        join_code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
        db.table("tournament_secrets").insert({"tournament_id": tid, "join_code": join_code}).execute()

    db.table("tournament_stages").upsert(
        [{"tournament_id": tid, **s} for s in data["stages"]], on_conflict="tournament_id,stage"
    ).execute()
    db.table("teams").upsert(
        [{k: t[k] for k in ("code", "name_sv", "name_en")} for t in data["teams"]], on_conflict="code"
    ).execute()
    codes = [t["code"] for t in data["teams"]]
    ids = {t["code"]: t["id"] for t in db.table("teams").select("id,code").in_("code", codes).execute().data}
    db.table("tournament_teams").upsert(
        [
            {
                "tournament_id": tid,
                "team_id": ids[t["code"]],
                "group_letter": t["group_letter"],
                "fifa_rank": t["fifa_rank"],
                "external_refs": t.get("external_refs", {}),
            }
            for t in data["teams"]
        ],
        on_conflict="tournament_id,team_id",
    ).execute()

    # Knockout teams are left out on purpose: the admin or the results sync fills them in.
    def match_row(m: dict) -> dict:
        row = {"tournament_id": tid, "match_no": m["match_no"], "stage": m["stage"], "kickoff": m["kickoff"]}
        row["external_refs"] = m.get("external_refs", {})
        if m["stage"] == "group":
            return row | {"group_letter": m["group_letter"], "home_team_id": ids[m["home"]], "away_team_id": ids[m["away"]]}
        return row | {"home_source": m["home_source"], "away_source": m["away_source"]}

    rows = [match_row(m) for m in data["matches"]]
    for part in ([r for r in rows if r["stage"] == "group"], [r for r in rows if r["stage"] != "group"]):
        db.table("matches").upsert(part, on_conflict="tournament_id,match_no").execute()

    db.table("bonus_questions").upsert(
        [{"tournament_id": tid, **q} for q in data["bonus_questions"]], on_conflict="tournament_id,question_key"
    ).execute()
    return tid, join_code


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("Usage: uv run scripts/tips/seed.py <slug>")
    load_env()
    from api import admin_client

    data = json.loads((DATA_DIR / f"{sys.argv[1]}.json").read_text())
    print(f"Seeding {sys.argv[1]} into {urlsplit(os.environ['NEXT_PUBLIC_SUPABASE_URL']).hostname}")
    try:
        tid, join_code = seed(admin_client().schema("tips"), data)
    except SeedError as e:
        sys.exit(str(e))
    print(f"Done: tournament {tid}, {len(data['teams'])} teams, {len(data['matches'])} matches")
    if join_code:
        print(f"Join code: {join_code}")


if __name__ == "__main__":
    main()
