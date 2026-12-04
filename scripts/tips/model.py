"""Simulates the rest of a tournament many times (docs/tips/TIPS_MASTER_PLAN.md, section 9.3).

Results that exist are fixed. Everything else is drawn from team ratings, corrected by match odds and,
where one exists, a winner market. There is no scoreline model, so goal questions use rates.
"""

import numpy as np

from api.tips_rules import winner_side
from scripts.tips.baselines import BASELINES
from scripts.tips.common import gha
from scripts.tips.scoring import UNPLAYED

# How strongly the odds of a single match may move a team's rating away from its FIFA points.
RIDGE = 0.15
DEFAULT_POINTS = 1500.0


class Model:
    def __init__(self, data: dict, h2h: dict[int, tuple[float, float, float]] | None = None):
        """h2h: match id -> devigged (home, draw, away)."""
        if data["tournament"]["best_thirds"]:
            # shortcut: no best-third formats, add FIFA's/UEFA's third-place allocation table for the first one.
            raise NotImplementedError("Best-third formats need the official third-place allocation table")
        self.data = data
        self.h2h = h2h or {}
        self.base = BASELINES[data["tournament"]["competition_type"]]
        self.team_index = {t["team_id"]: i for i, t in enumerate(data["teams"])}
        self.points = np.array([self._points(t) for t in data["teams"]], dtype=float)
        self.fifa_rank = np.array([t["fifa_rank"] or 0 for t in data["teams"]])
        self.groups: dict[str, list[int]] = {}
        for i, t in enumerate(data["teams"]):
            self.groups.setdefault(t["group_letter"], []).append(i)
        self.matches = sorted(data["matches"], key=lambda m: m["match_no"])
        self._fit_to_odds()

    @staticmethod
    def _points(team: dict) -> float:
        """FIFA points if the seed has them, else a straight line through the ranking."""
        points = team["external_refs"].get("fifa_points")
        if points:
            return float(points)
        return 2060 - 10 * team["fifa_rank"] if team["fifa_rank"] else DEFAULT_POINTS

    # -- match model --------------------------------------------------------

    def expectancy(self, gap):
        return 1 / (1 + 10 ** (-np.asarray(gap, dtype=float) / self.base.elo_scale))

    def probabilities(self, gap) -> np.ndarray:
        """[..., 3]: home, draw, away after 90 minutes. Win expectancy = P(win) + P(draw) / 2."""
        we = self.expectancy(gap)
        draw = self.base.draw_max * np.exp(-np.square(gap) / (2 * self.base.draw_sigma**2))
        draw = np.minimum(draw, 1.9 * np.minimum(we, 1 - we))
        return np.stack([we - draw / 2, draw, 1 - we - draw / 2], axis=-1)

    def _fit_to_odds(self) -> None:
        """Ridge regression: shift ratings so the gap in each match with odds moves to the market's gap."""
        rows, targets = [], []
        for m in self.matches:
            odds = self.h2h.get(m["id"])
            if odds and m["home_team_id"] and m["away_team_id"]:
                h, a = self.team_index[m["home_team_id"]], self.team_index[m["away_team_id"]]
                we = np.clip(odds[0] + odds[1] / 2, 0.01, 0.99)
                row = np.zeros(len(self.points))
                row[h], row[a] = 1, -1
                rows.append(row)
                targets.append(self.base.elo_scale * np.log10(we / (1 - we)) - (self.points[h] - self.points[a]))
        if rows:
            x = np.array(rows)
            self.points = self.points + np.linalg.solve(x.T @ x + RIDGE * np.eye(x.shape[1]), x.T @ np.array(targets))

    def fit_to_winner_market(self, chances: dict[int, float], rng, rounds: int = 12, size: int = 4000) -> None:
        """Tunes ratings until the simulated title chances match the devigged winner market."""
        target = np.zeros(len(self.points))
        for team, p in chances.items():
            target[self.team_index[team]] = p
        for _ in range(rounds):
            champion = self.simulate(rng, size)["reached"]["champion"].mean(axis=0)
            known = target > 0.002
            step = np.log(target[known] / np.maximum(champion[known], 0.0005))
            self.points[known] += 60 * np.clip(step, -1, 1)

    # -- simulation ---------------------------------------------------------

    def _draw(self, rng, p: np.ndarray, size: int) -> np.ndarray:
        """0 home, 1 draw, 2 away, from [3] or [S, 3] probabilities."""
        u = rng.random(size)
        return (u >= p[..., 0]).astype(int) + (u >= p[..., 0] + p[..., 1])

    def simulate(self, rng, size: int) -> dict:
        teams = len(self.points)
        group_matches = [m for m in self.matches if m["stage"] == "group"]
        outcomes = np.empty((size, len(group_matches)), dtype=int)
        points = np.zeros((size, teams))
        played = np.zeros((size, teams))     # simulated matches per team, for the goal rates
        goals = np.zeros((size, teams))      # real goals so far
        difference = np.zeros(teams)
        open_groups = {m["group_letter"] for m in group_matches if m["home_score"] is None}

        for m in self.matches:
            if m["home_score"] is not None:
                h, a = self.team_index[m["home_team_id"]], self.team_index[m["away_team_id"]]
                goals[:, h] += m["home_score"]
                goals[:, a] += m["away_score"]
                if m["stage"] == "group":
                    difference[h] += m["home_score"] - m["away_score"]
                    difference[a] += m["away_score"] - m["home_score"]

        for i, m in enumerate(group_matches):
            h, a = self.team_index[m["home_team_id"]], self.team_index[m["away_team_id"]]
            if m["home_score"] is not None:
                outcomes[:, i] = 0 if m["home_score"] > m["away_score"] else 2 if m["home_score"] < m["away_score"] else 1
            else:
                odds = self.h2h.get(m["id"])
                p = np.array(odds) if odds else self.probabilities(self.points[h] - self.points[a])
                outcomes[:, i] = self._draw(rng, p, size)
                played[:, [h, a]] += 1
            points[:, h] += np.choose(outcomes[:, i], [3, 1, 0])
            points[:, a] += np.choose(outcomes[:, i], [0, 1, 3])

        slots: dict[str, np.ndarray] = {}
        for letter, members in self.groups.items():
            if letter in open_groups:  # ties at random, weighted by rating
                tie = self.points[members] / 400 + rng.normal(size=(size, len(members)))
                key = points[:, members] + np.tanh(tie / 10) * 0.45
            else:  # finished: the real tie-breaks, as far as they are modelled
                real = difference[members] + goals[0, members] / 100
                key = points[:, members] + np.tanh(real / 50) * 0.45
            order = np.argsort(-key, axis=1, kind="stable")
            for place in range(len(members)):
                slots[f"{place + 1}{letter}"] = np.array(members)[order[:, place]]

        stages = {m["stage"] for m in self.matches} - {"group", "bronze"} | {"champion", "bronze"}
        reached = {s: np.zeros((size, teams), dtype=bool) for s in stages}
        rows = np.arange(size)
        for m in self.matches:
            if m["stage"] == "group":
                continue
            side = []
            for which in ("home", "away"):
                known = m[f"{which}_team_id"]
                side.append(np.full(size, self.team_index[known]) if known else slots[m[f"{which}_source"]])
            home, away = side
            if m["home_score"] is not None:
                home_wins = np.full(size, winner_side(m) == "home")
            else:
                gap = self.points[home] - self.points[away]
                odds = self.h2h.get(m["id"])
                p = np.broadcast_to(np.array(odds), (size, 3)) if odds else self.probabilities(gap)
                # level after 90 minutes: extra time and penalties follow the win expectancy
                home_wins = rng.random(size) < p[:, 0] + p[:, 1] * self.expectancy(gap)
                played[rows, home] += 1
                played[rows, away] += 1
            winner, loser = np.where(home_wins, home, away), np.where(home_wins, away, home)
            slots[f"W{m['match_no']}"], slots[f"L{m['match_no']}"] = winner, loser
            if m["stage"] != "bronze":
                reached[m["stage"]][rows, home] = True
                reached[m["stage"]][rows, away] = True
            if m["stage"] == "final":
                reached["champion"][rows, winner] = True
            if m["stage"] == "bronze":
                reached["bronze"][rows, winner] = True
        return {"outcomes": outcomes, "reached": reached, "bonus": self._bonus(rng, size, reached, played, goals)}

    # -- bonus questions ----------------------------------------------------

    def _bonus(self, rng, size: int, reached: dict, played: np.ndarray, goals: np.ndarray) -> dict:
        strength = np.clip((self.points - self.points.mean()) / 400, -1.5, 1.5)
        rate = self.base.goals * np.exp(self.base.goals_slope * strength)
        final_goals = goals + rng.poisson(rate * played)
        unplayed = [m for m in self.matches if m["home_score"] is None]
        done = [m for m in self.matches if m["home_score"] is not None]
        total = lambda m: m["home_score"] + m["away_score"]  # noqa: E731

        def simulated(key: str):
            if key == "sweden_goals":
                sweden = [i for i, t in enumerate(self.data["teams"]) if t["code"] == "SWE"]
                return final_goals[:, sweden[0]] if sweden else None
            if key == "top_scoring_team":
                return final_goals == final_goals.max(axis=1, keepdims=True)
            if key == "top_scorer_goals":
                # The sync keeps the count so far in the answer: the final total is at least that.
                so_far = next((q["correct_number"] for q in self.data["bonus"] if q["question_key"] == key), None)
                return np.maximum(rng.choice(np.array(self.base.top_scorer, dtype=float), size), float(so_far or 0))
            if key == "late_decided_matches":
                return sum(bool(m["late_decided"]) for m in done) + rng.binomial(len(unplayed), self.base.late_decided, size).astype(float)
            if key == "group_matches_5plus_goals":
                left = sum(m["stage"] == "group" for m in unplayed)
                real = sum(m["stage"] == "group" and total(m) >= 5 for m in done)
                return real + rng.binomial(left, self.base.group_5plus, size).astype(float)
            if key == "lowest_rank_in_qf":
                return np.where(reached["qf"], self.fifa_rank, 0).max(axis=1).astype(float)
            if key == "last_match_4plus_goals":
                # Goes through the rounds in order; the last one with a 4+ goal match wins.
                answer = np.full(size, "earlier_or_none", dtype=object)
                for stage in ("qf", "sf", "bronze", "final"):
                    for m in (m for m in self.matches if m["stage"] == stage):
                        if m["home_score"] is not None:
                            hit = np.full(size, total(m) >= 4)
                        else:
                            hit = rng.random(size) < self.base.knockout_4plus
                        answer[hit] = stage
                return answer
            return None

        answers = {}
        for q in self.data["bonus"]:
            if not q["active"]:
                continue
            answer = None if provisional(q, self.matches) else real_answer(q, self.team_index, size)
            if answer is None:
                answer = simulated(q["question_key"])
            if answer is None:
                gha("warning", f"Bonus question {q['question_key']} is not simulated and scores 0 for everyone")
            else:
                answers[q["question_key"]] = answer
        return answers


def provisional(q: dict, matches: list[dict]) -> bool:
    """The top scorer's goals is a running count until the final is played (tips.v_bonus_points)."""
    return q["question_key"] == "top_scorer_goals" and not any(m["stage"] == "final" and m["home_score"] is not None for m in matches)


def real_answer(q: dict, team_index: dict, size: int):
    """The answer the admin entered, in the shape Scorer.score wants, or None."""
    if q["answer_type"] == "number" and q["correct_number"] is not None:
        return np.full(size, float(q["correct_number"]))
    if q["answer_type"] == "team" and q["correct_teams"]:
        right = np.zeros((size, len(team_index)), dtype=bool)
        right[:, [team_index[t] for t in q["correct_teams"]]] = True
        return right
    if q["answer_type"] == "choice" and q["correct_choices"]:
        return tuple(q["correct_choices"])
    return None


def facts(data: dict, team_index: dict) -> tuple[np.ndarray, dict, dict]:
    """What is true right now, as tips.v_match_points, v_team_stage and v_bonus_points see it (S = 1)."""
    group = [m for m in data["matches"] if m["stage"] == "group"]
    outcomes = np.full((1, len(group)), UNPLAYED)
    for i, m in enumerate(group):
        if m["home_score"] is not None:
            outcomes[0, i] = 0 if m["home_score"] > m["away_score"] else 2 if m["home_score"] < m["away_score"] else 1
    reached = {s["stage"]: np.zeros((1, len(team_index)), dtype=bool) for s in data["stages"]}
    for m in data["matches"]:
        ids = (m["home_team_id"], m["away_team_id"])
        if m["stage"] not in ("group", "bronze") and m["stage"] in reached:
            for t in ids:
                if t:
                    reached[m["stage"]][0, team_index[t]] = True
        top = {"final": "champion", "bronze": "bronze"}.get(m["stage"])
        side = winner_side(m) if top in reached else None
        if side:
            reached[top][0, team_index[ids[side == "away"]]] = True
    answers = {q["question_key"]: real_answer(q, team_index, 1) for q in data["bonus"] if q["active"] and not provisional(q, data["matches"])}
    return outcomes, reached, {k: v for k, v in answers.items() if v is not None}
