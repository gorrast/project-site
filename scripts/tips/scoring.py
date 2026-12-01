"""The scoring rules of docs/schemas/tips-schema.sql, in numpy, for many outcomes at once.

Two implementations drift unless they are checked, so every simulation run first scores the real
results here and compares each column with tips.leaderboard (simulate.check_parity).

Arrays: S outcomes, M group matches, T teams, P players.
"""

import numpy as np

COMPONENTS = ("match_points", "advancement_points", "bonus_points", "medal_points")
OUTCOMES = {"1": 0, "X": 1, "2": 2}
UNPLAYED = 3


class Scorer:
    def __init__(self, data: dict):
        self.players = [p["user_id"] for p in data["participants"]]
        self.teams = [t["team_id"] for t in data["teams"]]
        self.matches = [m["id"] for m in data["matches"] if m["stage"] == "group"]
        self.n = len(self.players)
        player = {u: i for i, u in enumerate(self.players)}
        self.team_index = {t: i for i, t in enumerate(self.teams)}
        match = {m: i for i, m in enumerate(self.matches)}
        self.stages = {s["stage"]: float(s["multiplier"]) for s in data["stages"]}
        self.questions = [q for q in data["bonus"] if q["active"]]

        # [match, outcome, player]; the last outcome is "unplayed" and stays 0
        self.match_points = np.zeros((len(self.matches), 4, self.n))
        for p in data["predictions_match"]:
            if p["match_id"] in match:
                self.match_points[match[p["match_id"]], OUTCOMES[p["pick"]], player[p["user_id"]]] = 1
        self.match_points = self._share(self.match_points)

        # [stage, team, player]
        self.picked = {s: np.zeros((len(self.teams), self.n)) for s in self.stages}
        for p in data["predictions_advancement"]:
            self.picked[p["stage"]][self.team_index[p["team_id"]], player[p["user_id"]]] = 1
        self.stage_points = {s: mult * self._share(self.picked[s]) for s, mult in self.stages.items()}

        self.answers = {q["question_key"]: np.full(self.n, np.nan) for q in self.questions}
        self.choices: dict[str, list] = {q["question_key"]: [None] * self.n for q in self.questions}
        for b in data["predictions_bonus"]:
            key, i = b["question_key"], player[b["user_id"]]
            if key not in self.answers:
                continue
            if b["answer_number"] is not None:
                self.answers[key][i] = float(b["answer_number"])
            if b["answer_team_id"] is not None:
                self.choices[key][i] = b["answer_team_id"]
            elif b["answer_choice"] is not None:
                self.choices[key][i] = b["answer_choice"]

    def _share(self, picked: np.ndarray) -> np.ndarray:
        """0.5 x (1 + 2N - C) for everyone who picked it, C = how many did."""
        return picked * 0.5 * (1 + 2 * self.n - picked.sum(axis=-1, keepdims=True))

    def score(self, outcomes: np.ndarray, reached: dict, bonus: dict) -> dict[str, np.ndarray]:
        """outcomes [S, M] of 0/1/2/UNPLAYED; reached[stage] bool [S, T]; bonus[key] is an answer column:
        numbers [S], teams bool [S, T], choices [S] of str or a tuple of correct ones. A missing key scores 0. Returns [S, P]."""
        size = len(outcomes)
        out = {c: np.zeros((size, self.n)) for c in COMPONENTS}
        for m in range(len(self.matches)):
            out["match_points"] += self.match_points[m][outcomes[:, m]]
        for stage, points in self.stage_points.items():
            out["advancement_points"] += reached[stage] @ points
        base = 0.75 * self.n
        for q in self.questions:
            key = q["question_key"]
            if key not in bonus:
                continue
            answer = bonus[key]
            if q["answer_type"] == "number":
                error = np.abs(answer[:, None] - self.answers[key][None, :])
                share = np.where(error == 0, 1.0, 0.75 * np.maximum(0, 1 - error / float(q["tolerance"])))
                out["bonus_points"] += base * np.nan_to_num(share)
            elif q["answer_type"] == "team":
                for i, team in enumerate(self.choices[key]):
                    if team is not None:
                        out["bonus_points"][:, i] += base * answer[:, self.team_index[team]]
            else:
                for i, choice in enumerate(self.choices[key]):
                    if choice is not None:
                        hit = choice in answer if isinstance(answer, tuple) else answer == choice
                        out["bonus_points"][:, i] += base * hit
        if "bronze" in self.stages:
            right = lambda s: reached[s].astype(float) @ self.picked[s]  # noqa: E731
            medal = (right("champion") + right("bronze") == 2) & (right("final") == 2)
            out["medal_points"] += base * medal
        return out


def ranks(total: np.ndarray) -> np.ndarray:
    """[S, P] like rank() over (order by total desc): ties share a rank. Rounded, because sums that are
    equal in SQL's exact numerics can differ in the last float bit here."""
    t = np.round(total, 6)
    return 1 + (t[:, None, :] > t[:, :, None]).sum(axis=2)
