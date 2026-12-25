import logging
import sys
from concurrent.futures import ThreadPoolExecutor

import requests

from config import CURRENT_SEASON
from supabase_client import admin_client, delete_stale_rows, upsert_in_batches

BOOTSTRAP_URL = "https://fantasy.premierleague.com/api/bootstrap-static/"
FIXTURES_URL = "https://fantasy.premierleague.com/api/fixtures/"
ELEMENT_SUMMARY_URL = "https://fantasy.premierleague.com/api/element-summary/{player_id}/"

FLOAT_STATS = {
    "expected_goals",
    "expected_assists",
    "expected_goal_involvements",
    "expected_goals_conceded",
    "ict_index",
}

INT_STATS = {
    "total_points",
    "minutes",
    "goals_scored",
    "assists",
    "bonus",
    "saves",
    "bps",
    "clearances_blocks_interceptions",
    "defensive_contribution",
    "recoveries",
    "tackles",
}

BOOL_STATS = {"starts", "clean_sheets"}

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    stream=sys.stdout,
)
log = logging.getLogger("sync_current_season")


def get_json(url: str, params: dict | None = None) -> dict | list:
    try:
        resp = requests.get(url, params=params, timeout=30)
    except requests.RequestException as e:
        log.error("Request to %s failed: %s", url, e)
        sys.exit(1)

    if resp.status_code != 200:
        log.error("%s returned status %d", url, resp.status_code)
        sys.exit(1)

    return resp.json()


def extract_stats(stats: dict) -> dict:
    """Pulls and type-casts the fields shared between the live /event/{gw}/live/
    `stats` dict and an /element-summary/ `history` entry -- both use identical
    field names for these columns."""
    out = {}
    for col in INT_STATS:
        v = stats.get(col)
        out[col] = None if v is None else int(v)
    for col in FLOAT_STATS:
        v = stats.get(col)
        out[col] = None if v is None else float(v)
    for col in BOOL_STATS:
        v = stats.get(col)
        out[col] = None if v is None else bool(int(v))
    return out


def sync_players(
    bootstrap: dict,
) -> tuple[dict[int, int], dict[int, str], dict[int, str], dict[int, int]]:
    """Upserts fpl.players from bootstrap-static and returns
    (team_id_by_player, position_by_player, team_name_by_id, code_by_player).

    team_by_player/position_by_player stay keyed by the live per-season element
    id (bootstrap's "id") since they're used for in-run lookups against
    live["elements"] and fixture data, which are element-id-keyed. code_by_player
    resolves that same element id to FPL's cross-season-stable `code` -- the
    only value actually persisted as player_id, since element ids get
    reassigned every season."""
    teams_by_id = {t["id"]: t["name"] for t in bootstrap["teams"]}
    positions_by_id = {p["id"]: p["singular_name_short"] for p in bootstrap["element_types"]}

    player_rows = []
    team_by_player: dict[int, int] = {}
    position_by_player: dict[int, str] = {}
    code_by_player: dict[int, int] = {}
    for element in bootstrap["elements"]:
        element_id = element["id"]
        team_id = element["team"]
        position = positions_by_id.get(element["element_type"])
        team_by_player[element_id] = team_id
        position_by_player[element_id] = position
        code_by_player[element_id] = element["code"]
        player_rows.append(
            {
                "code": element["code"],
                "name": f"{element['first_name']} {element['second_name']}".strip(),
                "current_team": teams_by_id.get(team_id),
                "current_position": position,
                "currently_in_epl": True,
            }
        )

    client = admin_client()
    upsert_in_batches(client, "players", player_rows)

    # Upsert alone never removes a row's stale state -- a player who's since
    # left the Premier League entirely (transferred abroad, retired) simply
    # stops appearing in bootstrap-static, but their old fpl.players row (and
    # its now-frozen current_team) lingers forever unless explicitly flipped
    # here. This is the source of truth downstream code should check, not the
    # team-name heuristic (a transfer to a non-PL club leaves current_team
    # pointing at a club that's still very much in the league).
    current_codes = [element["code"] for element in bootstrap["elements"]]
    client.schema("fpl").table("players").update({"currently_in_epl": False}).not_.in_(
        "code", current_codes
    ).execute()

    return team_by_player, position_by_player, teams_by_id, code_by_player


def fetch_history(element_id: int) -> list[dict]:
    # Keyed by the live per-season element id, not code.
    return get_json(ELEMENT_SUMMARY_URL.format(player_id=element_id))["history"]


def build_stat_rows(
    finished_gws: set[int],
    position_by_player: dict[int, str],
    teams_by_id: dict[int, str],
    code_by_player: dict[int, int],
) -> list[dict]:
    """One row per player per finished fixture, from each player's per-fixture history. The club is
    taken from the fixture itself, so a mid-season transfer doesn't move old stats to the new
    club's matches, and double gameweeks need no special case."""
    fixtures = {f["id"]: f for f in get_json(FIXTURES_URL)}
    element_ids = list(code_by_player)
    with ThreadPoolExecutor(max_workers=8) as pool:
        histories = list(pool.map(fetch_history, element_ids))

    rows = []
    for element_id, history in zip(element_ids, histories):
        for entry in history:
            if entry["round"] not in finished_gws:
                continue
            fixture = fixtures[entry["fixture"]]
            team_id = fixture["team_h"] if entry["was_home"] else fixture["team_a"]
            rows.append(
                {
                    "player_id": code_by_player[element_id],
                    "season": CURRENT_SEASON,
                    "gw": entry["round"],
                    "fixture": entry["fixture"],
                    "kickoff_time": entry["kickoff_time"],
                    "team": teams_by_id.get(team_id),
                    "position": position_by_player.get(element_id),
                    "opponent_team": teams_by_id.get(entry["opponent_team"]),
                    "was_home": entry["was_home"],
                    **extract_stats(entry),
                }
            )
    return rows


if __name__ == "__main__":
    log.info("Starting current-season sync for %s", CURRENT_SEASON)

    bootstrap = get_json(BOOTSTRAP_URL)
    team_by_player, position_by_player, teams_by_id, code_by_player = sync_players(bootstrap)

    finished_gws = {e["id"] for e in bootstrap["events"] if e.get("finished") and e.get("data_checked")}
    log.info("Finished gameweeks so far this season: %s", sorted(finished_gws))

    rows = build_stat_rows(finished_gws, position_by_player, teams_by_id, code_by_player)
    client = admin_client()
    upsert_in_batches(client, "raw_gameweek_stats", rows)
    log.info("Upserted %d fixture rows across %d gameweeks", len(rows), len(finished_gws))

    # Rows from before this fix, e.g. stats stored on a transferred player's new club's matches.
    # Only players whose history was just fetched are touched; anyone else keeps their rows.
    synced_codes = set(code_by_player.values())
    deleted = delete_stale_rows(
        client,
        "raw_gameweek_stats",
        CURRENT_SEASON,
        keep={(r["player_id"], r["fixture"]) for r in rows},
        in_scope=lambda key: key[0] in synced_codes,
        max_share=0.05,
    )
    log.info("Deleted %d stale fixture rows", deleted)
