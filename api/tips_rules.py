"""Match rules shared by the admin API and the results sync. Pure functions, no I/O."""

from typing import Optional


def winner_side(match: dict) -> Optional[str]:
    """'home', 'away', or None for a match that is unplayed, level or missing its shootout."""
    home, away = match["home_score"], match["away_score"]
    if home is None:
        return None
    if home == away:
        home, away = match["home_pens"] or 0, match["away_pens"] or 0
    return "home" if home > away else "away" if away > home else None


def late_decided(goals: list[tuple[str, int]], pens: Optional[tuple[int, int]] = None) -> bool:
    """Plan, decision A: the outcome at 85:00 differs from the final one, extra time and penalties included.

    `goals` is (side that got the goal, minute it was scored in), without the shootout. A goal in the
    85th minute (84:00-84:59) comes before 85:00, and stoppage time counts as the minute it follows.
    """

    def outcome(until: float) -> int:
        diff = sum((1 if side == "home" else -1) for side, minute in goals if minute <= until)
        return (diff > 0) - (diff < 0)

    final = outcome(float("inf"))
    if final == 0 and pens:
        final = 1 if pens[0] > pens[1] else -1
    return outcome(85) != final


def advancing_teams(matches: list[dict]) -> list[tuple[dict, str, int]]:
    """Knockout slots that a finished match decides ('W57', 'L61') and that do not hold that team yet.
    Slots fed by group placings ('1A') are not included: the group tie-breaks are not modelled."""
    teams = {}
    for m in matches:
        side = winner_side(m) if m["stage"] != "group" else None
        if side and m["home_team_id"] and m["away_team_id"]:
            ids = (m["home_team_id"], m["away_team_id"])
            winner, loser = ids if side == "home" else ids[::-1]
            teams[f"W{m['match_no']}"], teams[f"L{m['match_no']}"] = winner, loser
    return [
        (m, side, teams[m[f"{side}_source"]])
        for m in matches
        for side in ("home", "away")
        if m["home_score"] is None and teams.get(m[f"{side}_source"]) not in (None, m[f"{side}_team_id"])
    ]
