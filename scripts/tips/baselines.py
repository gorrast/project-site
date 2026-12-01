"""Historical base rates per competition_type, for everything the match model does not cover.

wwc: draw and goal parameters fitted on the 2023 World Cup (48 group matches; 64 for goals), with
approximate FIFA points, so treat them as rough. Rates counted from ESPN's 2023 data.
The others are estimates, partly from the figures quoted in the 2026 form. Review them before the
first tournament of that type.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Baseline:
    elo_scale: float             # rating gap that means a 10:1 win expectancy
    draw_max: float              # draw probability between equal teams
    draw_sigma: float            # how fast it falls with the rating gap
    goals: float                 # a team's goals against an equal opponent
    goals_slope: float           # change in log goals per 400 points of rating gap
    late_decided: float          # share of matches decided after 85:00
    group_5plus: float           # share of group matches with 5+ goals
    knockout_4plus: float        # share of knockout matches with 4+ goals
    top_scorer: tuple[int, ...]  # goals of the top scorer in past tournaments


BASELINES = {
    "wwc": Baseline(800, 0.26, 480, 1.08, 0.69, 7 / 64, 10 / 48, 4 / 16, (10, 6, 7, 7, 7, 5, 6, 6, 5)),
    "wc": Baseline(600, 0.28, 400, 1.25, 0.50, 0.25, 21 / 192, 0.20, (8, 5, 5, 6, 6, 8)),
    "euro": Baseline(600, 0.29, 400, 1.15, 0.50, 0.25, 0.06, 0.18, (5, 5, 3, 6, 5, 3)),
    "weuro": Baseline(800, 0.24, 480, 1.35, 0.65, 0.18, 0.18, 0.25, (6, 5, 5, 6, 4)),
}
