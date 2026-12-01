"""Win chances for a running tournament. Run by .github/workflows/tips-simulate.yml.

    uv run --no-dev --group simulation scripts/tips/simulate.py refresh_and_simulate|simulate_only [slug]

refresh_and_simulate fetches odds first (1 credit for match odds, 1 more if a winner market is configured).
simulate_only reuses tips.odds_cache. Only active tournaments past their deadline are simulated: before
that the picks are not final.
"""

import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from statistics import median

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import numpy as np  # noqa: E402
import requests  # noqa: E402

from api.clients import fetch_all  # noqa: E402
from scripts.tips.common import gha, load_env  # noqa: E402
from scripts.tips.model import Model, facts  # noqa: E402
from scripts.tips.scoring import COMPONENTS, Scorer, ranks  # noqa: E402

ITERATIONS = 20_000
KEEP_ODDS = 3  # rows kept per market
MODES = ("refresh_and_simulate", "simulate_only")


class ParityError(Exception):
    pass


def load(db, tournament: dict) -> dict:
    def table(name: str, *order: str) -> list[dict]:
        def query():
            q = db.table(name).select("*").eq("tournament_id", tournament["id"])
            for column in order:
                q = q.order(column)
            return q

        return fetch_all(query)

    teams = table("tournament_teams", "team_id")
    names = {t["id"]: t for t in db.table("teams").select("*").in_("id", [t["team_id"] for t in teams]).execute().data}
    return {
        "tournament": tournament,
        "teams": [{**t, "code": names[t["team_id"]]["code"], "name_en": names[t["team_id"]]["name_en"]} for t in teams],
        "matches": table("matches", "match_no"),
        "stages": table("tournament_stages", "sort_order"),
        "bonus": table("bonus_questions", "sort_order"),
        "participants": table("tournament_participants", "user_id"),
        "predictions_match": table("predictions_match", "user_id", "match_id"),
        "predictions_advancement": table("predictions_advancement", "user_id", "stage", "team_id"),
        "predictions_bonus": table("predictions_bonus", "user_id", "question_key"),
        "leaderboard": table("leaderboard", "user_id"),
    }


def check_parity(data: dict, scorer: Scorer) -> None:
    """The numpy scorer on the real results so far must equal tips.leaderboard, or nothing is published."""
    scores = scorer.score(*facts(data, scorer.team_index))
    rank = ranks(sum(scores.values()))[0]
    rows = {r["user_id"]: r for r in data["leaderboard"]}
    differences = []
    for i, user in enumerate(scorer.players):
        for c in COMPONENTS:
            if abs(scores[c][0, i] - float(rows[user][c])) > 1e-6:
                differences.append(f"{c} of {rows[user]['display_name']}: numpy {scores[c][0, i]}, SQL {rows[user][c]}")
        if rank[i] != rows[user]["rank"]:
            differences.append(f"rank of {rows[user]['display_name']}: numpy {rank[i]}, SQL {rows[user]['rank']}")
    if differences:
        raise ParityError("The numpy scorer disagrees with tips.leaderboard: " + "; ".join(differences[:5]))


# -- odds ---------------------------------------------------------------------


def devig(prices: list[float]) -> list[float]:
    raw = [1 / p for p in prices]
    return [p / sum(raw) for p in raw]


def team_names(data: dict) -> dict[str, int]:
    """Odds API names. A team's external_refs.odds overrides its English name."""
    return {(t["external_refs"].get("odds") or t["name_en"]).casefold(): t["team_id"] for t in data["teams"]}


def match_odds(data: dict, payload: list[dict], fetched_at: datetime) -> dict[int, tuple[float, float, float]]:
    """match id -> devigged (home, draw, away): the median over bookmakers, in our home/away order.

    Events that had kicked off when the odds were fetched are skipped: live odds already know the score.
    """
    names = team_names(data)
    by_pair: dict[frozenset, list[dict]] = {}
    for m in data["matches"]:
        if m["home_team_id"] and m["away_team_id"] and m["home_score"] is None:
            by_pair.setdefault(frozenset((m["home_team_id"], m["away_team_id"])), []).append(m)
    result, unknown = {}, set()
    for event in payload:
        if datetime.fromisoformat(event["commence_time"].replace("Z", "+00:00")) <= fetched_at:
            continue
        home, away = (names.get(event[k].casefold()) for k in ("home_team", "away_team"))
        unknown |= {event[k] for k, t in (("home_team", home), ("away_team", away)) if t is None}
        matches = by_pair.get(frozenset((home, away)), [])
        if len(matches) != 1:  # unknown, or the same pairing twice (group and knockout)
            continue
        probabilities = []
        for book in event["bookmakers"]:
            for market in book["markets"]:
                prices = {o["name"]: o["price"] for o in market["outcomes"]}
                if market["key"] == "h2h" and set(prices) == {event["home_team"], event["away_team"], "Draw"}:
                    probabilities.append(devig([prices[event["home_team"]], prices["Draw"], prices[event["away_team"]]]))
        if probabilities:
            p = [median(column) for column in zip(*probabilities)]
            if matches[0]["home_team_id"] == away:
                p.reverse()
            result[matches[0]["id"]] = tuple(x / sum(p) for x in p)
    if unknown:
        gha("warning", f"Odds for unknown teams, set external_refs.odds in the seed: {', '.join(sorted(unknown))}")
    return result


def winner_odds(data: dict, payload: list[dict]) -> dict[int, float]:
    """team id -> devigged title chance (median over bookmakers)."""
    names, chances = team_names(data), {}
    for event in payload:
        for book in event["bookmakers"]:
            for market in book["markets"]:
                if market["key"] == "outrights":
                    outcomes = market["outcomes"]
                    for o, p in zip(outcomes, devig([o["price"] for o in outcomes])):
                        if o["name"].casefold() in names:
                            chances.setdefault(names[o["name"].casefold()], []).append(p)
    result = {t: median(ps) for t, ps in chances.items()}
    total = sum(result.values())
    return {t: p / total for t, p in result.items()}


def fetch_odds(sport: str, market: str) -> list[dict]:
    response = requests.get(
        f"https://api.the-odds-api.com/v4/sports/{sport}/odds",
        params={"apiKey": os.environ["ODDS_API_KEY"], "regions": "eu", "markets": market, "oddsFormat": "decimal"},
        timeout=20,
    )
    if response.status_code != 200:
        # Not raise_for_status(): its message contains the URL, and the URL contains the key.
        raise RuntimeError(f"The odds API answered {response.status_code} for {sport} {market}")
    return response.json()


def refresh_odds(db, tournament: dict, fetch) -> None:
    refs = tournament["external_refs"]
    for market, sport in (("h2h", refs.get("odds")), ("outrights", refs.get("odds_winner"))):
        if not sport:
            continue
        try:
            payload = fetch(sport, market)
        except (RuntimeError, requests.RequestException) as e:
            # Old odds or plain ratings are better than no update at all.
            gha("warning", f"Odds not refreshed ({type(e).__name__}): {e}" if isinstance(e, RuntimeError) else "Odds not refreshed: the request failed")
            continue
        db.table("odds_cache").insert({"tournament_id": tournament["id"], "market": market, "payload": payload}).execute()
        rows = (
            db.table("odds_cache").select("fetched_at").eq("tournament_id", tournament["id"]).eq("market", market)
            .order("fetched_at", desc=True).execute().data
        )
        for row in rows[KEEP_ODDS:]:
            db.table("odds_cache").delete().eq("tournament_id", tournament["id"]).eq("market", market).eq("fetched_at", row["fetched_at"]).execute()


def cached_odds(db, tournament: dict, market: str) -> dict | None:
    rows = (
        db.table("odds_cache").select("*").eq("tournament_id", tournament["id"]).eq("market", market)
        .order("fetched_at", desc=True).limit(1).execute().data
    )
    return rows[0] if rows else None


# -- run ----------------------------------------------------------------------


def simulate_tournament(db, tournament: dict, mode: str, rng, iterations: int = ITERATIONS) -> dict[str, dict]:
    data = load(db, tournament)
    if not data["participants"]:
        return {}
    scorer = Scorer(data)
    check_parity(data, scorer)

    h2h, winner = cached_odds(db, tournament, "h2h"), cached_odds(db, tournament, "outrights")
    odds = match_odds(data, h2h["payload"], datetime.fromisoformat(h2h["fetched_at"])) if h2h else {}
    model = Model(data, odds)
    if winner:
        fetched = datetime.fromisoformat(winner["fetched_at"])
        # Title odds from before the latest result would pull knocked-out teams back in.
        if all(datetime.fromisoformat(m["kickoff"]) < fetched for m in data["matches"] if m["home_score"] is not None):
            model.fit_to_winner_market(winner_odds(data, winner["payload"]), rng)

    sample = model.simulate(rng, iterations)
    total = sum(scorer.score(sample["outcomes"], sample["reached"], sample["bonus"]).values())
    rank = ranks(total)
    results = {
        user: {
            "p_win": round(float((rank[:, i] == 1).mean()), 5),
            "p_top3": round(float((rank[:, i] <= 3).mean()), 5),
            "expected_points": round(float(total[:, i].mean()), 3),
        }
        for i, user in enumerate(scorer.players)
    }
    run = (
        db.table("simulation_runs")
        .insert({
            "tournament_id": tournament["id"], "mode": mode, "iterations": iterations,
            "matches_played": sum(m["home_score"] is not None for m in data["matches"]),
            "odds_fetched_at": h2h["fetched_at"] if h2h else None,
        })
        .execute().data[0]
    )
    db.table("simulation_results").insert([{"run_id": run["id"], "user_id": u, **r} for u, r in results.items()]).execute()
    return results


def run(db, mode: str, slug: str | None, now: datetime, rng, fetch=fetch_odds, iterations: int = ITERATIONS) -> list[str]:
    done = []
    for t in db.table("tournaments").select("*").eq("status", "active").order("id").execute().data:
        if (slug and t["slug"] != slug) or datetime.fromisoformat(t["prediction_deadline"]) > now:
            continue
        if mode == "refresh_and_simulate":
            refresh_odds(db, t, fetch)
        results = simulate_tournament(db, t, mode, rng, iterations)
        done.append(f"{t['slug']}: {len(results)} players")
    return done


def main() -> None:
    if len(sys.argv) not in (2, 3) or sys.argv[1] not in MODES:
        sys.exit(f"Usage: simulate.py {'|'.join(MODES)} [slug]")
    load_env()
    from api import admin_client

    slug = sys.argv[2] if len(sys.argv) == 3 and sys.argv[2] else None
    try:
        done = run(admin_client().schema("tips"), sys.argv[1], slug, datetime.now(timezone.utc), np.random.default_rng())
    except ParityError as e:
        gha("error", str(e))
        sys.exit(1)
    gha("notice", "; ".join(done) or "No tournament is running")


if __name__ == "__main__":
    main()
