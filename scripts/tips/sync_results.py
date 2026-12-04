"""Reads results from ESPN into tips.matches, with each match's scorers, and keeps the top scorer's
goals in the bonus answer. Run by .github/workflows/tips-results-sync.yml.

Only looks at active tournaments whose predictions are locked, calls ESPN only when a result or a
knockout pairing is due, and never touches a match with result_locked (entered by hand).
"""

import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import requests  # noqa: E402

from api.clients import fetch_all  # noqa: E402
from api.tips_rules import advancing_teams, late_decided, winner_side  # noqa: E402
from scripts.tips.common import gha, load_env  # noqa: E402

# A match is over about 105 minutes after kickoff; with extra time and penalties it takes longer, and
# the later runs pick it up.
DUE_AFTER = timedelta(minutes=105)
ESPN = "https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/scoreboard?dates={day}"
ESPN_STAGES = {"round-of-32": "r32", "round-of-16": "r16", "quarterfinals": "qf", "semifinals": "sf",
               "3rd-place": "bronze", "final": "final", "group-stage": "group"}
KICKOFF_SLACK = timedelta(hours=3)
TOP_SCORER = "top_scorer_goals"  # provisional until the final is played: tips.v_bonus_points, model.py, bonusFacts.ts


def espn_day(kickoff: str) -> str:
    """ESPN files a match under its US Eastern date. 02:00 UTC is the day before."""
    return datetime.fromisoformat(kickoff).astimezone(ZoneInfo("America/New_York")).strftime("%Y%m%d")


def due_matches(matches: list[dict], now: datetime) -> list[dict]:
    """Matches that should have a result by now, and first-round knockout matches whose groups are done
    but whose teams are not set yet."""
    open_groups = {m["group_letter"] for m in matches if m["stage"] == "group" and m["home_score"] is None}
    due = []
    for m in matches:
        if m["home_score"] is not None or m["result_locked"]:
            continue
        sources = [m["home_source"], m["away_source"]]
        from_groups = m["stage"] != "group" and any(s and not s.startswith(("W", "L")) for s in sources)
        pairing_due = from_groups and not (m["home_team_id"] and m["away_team_id"]) and not open_groups
        if datetime.fromisoformat(m["kickoff"]) + DUE_AFTER < now or pairing_due:
            due.append(m)
    return due


def parse_event(event: dict) -> dict:
    competition = event["competitions"][0]
    sides = {c["homeAway"]: c for c in competition["competitors"]}
    ids = {sides[s]["team"]["id"]: s for s in ("home", "away")}
    goals, readable = [], True
    # Scorers by ESPN athlete id. Own goals count for nobody; a goal without a named scorer makes the
    # list incomplete, and then none is stored.
    scorers: dict[str, dict] | None = {}
    for d in competition.get("details", []):
        if not d.get("scoringPlay") or d.get("shootout"):
            continue
        athlete = (d.get("athletesInvolved") or [{}])[0]
        if scorers is not None and not d.get("ownGoal"):
            if athlete.get("id"):
                entry = scorers.setdefault(athlete["id"], {"name": athlete.get("displayName", ""), "team": d["team"]["id"], "goals": 0})
                entry["goals"] += 1
            else:
                scorers = None
        # ESPN lists an own goal under the team that got the goal. "90'+3'" is the 90th minute.
        minute = d["clock"]["displayValue"].split("'")[0]
        if not minute.isdigit() or d["team"]["id"] not in ids:
            readable = False
            continue
        goals.append((ids[d["team"]["id"]], int(minute)))
    status = competition["status"]["type"]
    done = bool(status.get("completed")) and status["name"] in ("STATUS_FULL_TIME", "STATUS_FINAL_AET", "STATUS_FINAL_PEN")
    score = {s: int(sides[s]["score"]) for s in ("home", "away")} if done else None
    pens = {s: sides[s].get("shootoutScore") for s in ("home", "away")}
    has_pens = None not in pens.values()
    late = None
    # Only trust the goal list if it adds up to the score. Otherwise the admin sets the flag.
    if done and readable and all(sum(1 for g, _ in goals if g == s) == score[s] for s in score):
        late = late_decided(goals, (int(pens["home"]), int(pens["away"])) if has_pens else None)
    return {
        "id": event["id"],
        "stage": ESPN_STAGES.get(event["season"]["slug"]),
        "kickoff": datetime.fromisoformat(event["date"].replace("Z", "+00:00")),
        "teams": {s: {"id": sides[s]["team"]["id"], "code": sides[s]["team"].get("abbreviation")} for s in ("home", "away")},
        "done": done,
        "score": score,
        "pens": {s: int(v) for s, v in pens.items()} if has_pens else None,
        "late_decided": late,
        "scorers": scorers,
    }


def find_match(event: dict, matches: list[dict], teams: dict[str, int | None]) -> dict | None:
    """By stored ESPN id, then by the two teams, then (knockout without teams) by kickoff time."""
    for m in matches:
        if m["external_refs"].get("espn") == event["id"]:
            return m
    candidates = [m for m in matches if m["stage"] == event["stage"]]
    pair = set(teams.values())
    if None not in pair:
        for m in candidates:
            if {m["home_team_id"], m["away_team_id"]} == pair:
                return m
    if event["stage"] in (None, "group"):
        return None
    # A slot that holds one other team is not this match.
    free = [
        m for m in candidates
        if not (m["home_team_id"] and m["away_team_id"])
        and all(m[f"{s}_team_id"] in (None, *pair) for s in ("home", "away"))
        and (abs(datetime.fromisoformat(m["kickoff"]) - event["kickoff"]) <= KICKOFF_SLACK or len(candidates) == 1)
    ]
    free.sort(key=lambda m: abs(datetime.fromisoformat(m["kickoff"]) - event["kickoff"]))
    if len(free) > 1 and abs(datetime.fromisoformat(free[1]["kickoff"]) - event["kickoff"]) == abs(datetime.fromisoformat(free[0]["kickoff"]) - event["kickoff"]):
        return None  # two matches at the same time: cannot tell them apart
    return free[0] if free else None


def match_patch(event: dict, match: dict, teams: dict[str, int | None]) -> dict:
    """Columns to write. Teams already set are kept, and the score follows our home/away order."""
    ours = {"home": match["home_team_id"], "away": match["away_team_id"]}
    swapped = ours["home"] is not None and ours["home"] == teams["away"] or ours["away"] is not None and ours["away"] == teams["home"]
    theirs = {"home": "away", "away": "home"} if swapped else {"home": "home", "away": "away"}
    patch = {}
    for side in ("home", "away"):
        if match["stage"] != "group" and ours[side] is None and teams[theirs[side]]:
            patch[f"{side}_team_id"] = teams[theirs[side]]
    final = {**{f"{s}_team_id": ours[s] for s in ours}, **patch}
    known = all(final[f"{s}_team_id"] == teams[theirs[s]] and teams[theirs[s]] for s in ("home", "away"))
    if event["done"] and known:
        result = {}
        for side in ("home", "away"):
            result[f"{side}_score"] = event["score"][theirs[side]]
            result[f"{side}_pens"] = event["pens"][theirs[side]] if event["pens"] else None
        # A knockout match without a winner is a feed error; leave it for the next run or the admin.
        if event["scorers"] is not None:
            ours = {event["teams"][s]["id"]: teams[s] for s in ("home", "away")}
            result["external_refs"] = {**match["external_refs"], "scorers": [
                {"id": athlete, "name": x["name"], "team_id": ours.get(x["team"]), "goals": x["goals"]}
                for athlete, x in sorted(event["scorers"].items())
            ]}
        if match["stage"] == "group" or winner_side({**match, **result}):
            patch |= result | {"late_decided": event["late_decided"]}
    return patch


def top_scorer_goals(matches: list[dict]) -> int:
    """The most goals one player has from the scorers stored with each synced result."""
    tally: dict[str, int] = {}
    for m in matches:
        for scorer in m["external_refs"].get("scorers") or []:
            tally[scorer["id"]] = tally.get(scorer["id"], 0) + scorer["goals"]
    return max(tally.values(), default=0)


def describe(match: dict, names: dict[int, str]) -> str:
    text = f"{names[match['home_team_id']]}-{names[match['away_team_id']]} {match['home_score']}-{match['away_score']}"
    if match["home_pens"] is not None:
        text += f" ({match['home_pens']}-{match['away_pens']} pens)"
    return text + ", late: " + {True: "YES", False: "no", None: "UNKNOWN, set it by hand"}[match["late_decided"]]


def sync_tournament(db, tournament: dict, now: datetime, fetch, record) -> None:
    """Calls `record(line)` as each result is saved, so a feed error later in the run cannot lose a
    notice. `fetch(league, day)` returns ESPN's scoreboard."""
    tid, league = tournament["id"], tournament["external_refs"]["espn"]
    load = lambda table, key: fetch_all(lambda: db.table(table).select("*").eq("tournament_id", tid).order(key))  # noqa: E731
    matches = load("matches", "match_no")
    due = due_matches(matches, now)
    if not due:
        return
    entries = load("tournament_teams", "team_id")
    teams = {t["id"]: t for t in db.table("teams").select("*").in_("id", [e["team_id"] for e in entries]).execute().data}
    by_ref = {e["external_refs"].get("espn"): e["team_id"] for e in entries if e["external_refs"].get("espn")}
    by_code = {teams[e["team_id"]]["code"]: e["team_id"] for e in entries}
    due_numbers = {m["match_no"] for m in due}
    for day in sorted({espn_day(m["kickoff"]) for m in due}):
        for raw in fetch(league, day)["events"]:
            event = parse_event(raw)
            event_teams = {s: by_ref.get(t["id"]) or by_code.get(t["code"]) for s, t in event["teams"].items()}
            match = find_match(event, matches, event_teams)
            if not match or match["match_no"] not in due_numbers or match["result_locked"]:
                if not match and event["done"]:
                    gha("warning", f"No match for ESPN event {raw['name']} on {day}")
                continue
            patch = match_patch(event, match, event_teams)
            if patch:
                # The filters repeat the checks, in case the admin saved a result since we read the row.
                query = db.table("matches").update(patch).eq("id", match["id"]).eq("result_locked", False).is_("home_score", "null")
                if query.execute().data:
                    match.update(patch)
                    if "home_score" in patch:
                        record(describe(match, {t["id"]: t["name"] for t in teams.values()}))
                        if event["scorers"] is None:
                            gha("warning", f"No scorer list for {raw['name']}: the top scorer's goals may be too low")
        for target, side, team_id in advancing_teams(matches):
            db.table("matches").update({f"{side}_team_id": team_id}).eq("id", target["id"]).execute()
            target[f"{side}_team_id"] = team_id

    # The running count goes into the answer. tips.v_bonus_points scores it only once the final is played.
    goals = top_scorer_goals(matches)
    question = db.table("bonus_questions").select("correct_number").eq("tournament_id", tid).eq("question_key", TOP_SCORER).execute().data
    if goals and question and question[0]["correct_number"] != goals:
        db.table("bonus_questions").update({"correct_number": goals}).eq("tournament_id", tid).eq("question_key", TOP_SCORER).execute()


def run(db, now: datetime, fetch, record) -> None:
    for t in db.table("tournaments").select("*").eq("status", "active").execute().data:
        if t["external_refs"].get("espn") and datetime.fromisoformat(t["prediction_deadline"]) <= now:
            sync_tournament(db, t, now, fetch, record)


def fetch_espn(league: str, day: str) -> dict:
    response = requests.get(ESPN.format(league=league, day=day), timeout=20)
    response.raise_for_status()
    return response.json()


def announce(line: str) -> None:
    gha("notice", line)
    topic = os.environ.get("NTFY_TOPIC")
    if topic:
        # The result is already saved; a failed push must not fail the run.
        try:
            requests.post(f"https://ntfy.sh/{topic}", data=line.encode(), timeout=10)
        except requests.RequestException:
            gha("warning", "Push notification failed")


def main() -> None:
    load_env()
    from api import admin_client

    run(admin_client().schema("tips"), datetime.now(timezone.utc), fetch_espn, announce)


if __name__ == "__main__":
    main()
