import logging
import random
import sys
from datetime import datetime, timezone

import lightgbm as lgb
import numpy as np
import pandas as pd

from config import (
    BASELINE_WINDOW_GAMEWEEKS,
    CURRENT_SEASON,
    DEFAULT_SEASON_WEIGHT,
    HYPERPARAM_SEARCH_RANGES,
    N_RANDOM_SEARCH_TRIALS,
    SEASON_SAMPLE_WEIGHTS,
    VALIDATION_WINDOW_GAMEWEEKS,
)
from supabase_client import admin_client, delete_stale_rows, fetch_all_rows, upsert_in_batches

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    stream=sys.stdout,
)
log = logging.getLogger("train_and_predict")

# chance_of_playing isn't a feature: it only exists for this season, and api/fpl.py already
# multiplies the prediction by it.
EXCLUDED_COLUMNS = {"player_id", "season", "gw", "fixture", "target_points", "chance_of_playing"}
CATEGORICAL_FEATURES = ["position", "opponent_team"]
ODDS_COLUMNS = ["team_win_prob", "team_draw_prob", "team_loss_prob", "implied_total_goals"]
RANDOM_SEED = 0
# FPL renamed the club between seasons; one name, so the model sees one opponent.
TEAM_NAME_FIXES = {"Ipswich Town": "Ipswich"}


def load_and_prepare(client) -> pd.DataFrame:
    """Fetch the whole fpl.features table and cast text feature columns to
    pandas category dtype on the COMBINED table (train+predict rows together),
    so category codes are identical between what the model is fit on and what
    it later predicts on. postgrest serializes Postgres `numeric` columns as
    JSON strings (to avoid float-precision loss), and a column that's all-None
    in the response stays `object` dtype -- both need coercing to numeric or
    LightGBM rejects them outright."""
    rows = fetch_all_rows(client, "features")
    df = pd.DataFrame(rows)
    non_numeric = set(CATEGORICAL_FEATURES) | {"season"}
    for col in df.columns:
        if col in non_numeric:
            continue
        if df[col].dtype == "object" or df[col].dtype == "bool":
            df[col] = pd.to_numeric(df[col], errors="coerce")
    df["opponent_team"] = df["opponent_team"].replace(TEAM_NAME_FIXES)
    for col in CATEGORICAL_FEATURES:
        df[col] = df[col].astype("category")
    return df


def split_played_predict(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    played = df[df["target_points"].notna()].copy()
    predict = df[df["target_points"].isna()].copy()
    return played, predict


def most_recent_complete_season(played: pd.DataFrame) -> str | None:
    """Plain lexicographic max over seasons other than CURRENT_SEASON -- the
    zero-padded YYYY-YY format sorts correctly as a string, so this self-updates
    as seasons roll forward rather than needing a hardcoded season name."""
    candidates = sorted(s for s in played["season"].unique() if s != CURRENT_SEASON)
    return candidates[-1] if candidates else None


def determine_validation_window(played: pd.DataFrame) -> tuple[str | None, list[int]]:
    """held_out_gws = last_n_played_gameweeks(n=VALIDATION_WINDOW_GAMEWEEKS,
    prefer=CURRENT_SEASON, fallback=most_recent_complete_season)."""
    current_gws = sorted(played.loc[played["season"] == CURRENT_SEASON, "gw"].unique())
    if len(current_gws) >= VALIDATION_WINDOW_GAMEWEEKS:
        val_season = CURRENT_SEASON
    else:
        val_season = most_recent_complete_season(played)

    if val_season is None:
        return None, []

    val_gws = sorted(played.loc[played["season"] == val_season, "gw"].unique())[-VALIDATION_WINDOW_GAMEWEEKS:]
    return val_season, val_gws


def rows_before(played: pd.DataFrame, season: str, gw: int) -> pd.Series:
    """Rows played before `gw` of `season`. Training only on these keeps every evaluation honest,
    including the fallback case where validation is the end of last season."""
    return (played["season"] < season) | ((played["season"] == season) & (played["gw"] < gw))


def compute_sample_weights(train_df: pd.DataFrame) -> pd.Series:
    return train_df["season"].map(SEASON_SAMPLE_WEIGHTS).fillna(DEFAULT_SEASON_WEIGHT)


def compute_gameweek_baseline(played: pd.DataFrame) -> pd.DataFrame:
    """Naive baseline: a true GAMEWEEK-windowed (not fixture-windowed) moving
    average of past points. Distinct from the existing form_points_3/5 feature
    columns, which are fixture-windowed and would double-count on double-gameweeks.
    Sums target_points per (player, season, gw) to collapse double-gameweeks into
    one gameweek total, then shifts before rolling for leakage-safety -- same
    technique as feature_utils.add_shifted_form_features, grouped by player_id
    alone so the window can span a season boundary."""
    gw_points = (
        played.groupby(["player_id", "season", "gw"], as_index=False)["target_points"]
        .sum()
        .sort_values(["player_id", "season", "gw"])
    )
    gw_points["baseline_points"] = gw_points.groupby("player_id")["target_points"].transform(
        lambda s: s.shift(1).rolling(BASELINE_WINDOW_GAMEWEEKS, min_periods=1).mean()
    )
    return gw_points[["player_id", "season", "gw", "baseline_points"]]


def join_baseline_onto_validation(val_df: pd.DataFrame, gw_baseline: pd.DataFrame, train_df: pd.DataFrame) -> pd.Series:
    merged = val_df.merge(gw_baseline, on=["player_id", "season", "gw"], how="left")
    fallback = train_df["target_points"].mean()
    return merged["baseline_points"].fillna(fallback)


def rmse(y_true, y_pred) -> float:
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)
    return float(np.sqrt(np.mean((y_true - y_pred) ** 2)))


def build_feature_matrix(df: pd.DataFrame, feature_cols: list[str]) -> pd.DataFrame:
    return df[feature_cols]


def sample_hyperparameters(rng: random.Random) -> dict:
    ranges = HYPERPARAM_SEARCH_RANGES
    return {
        "num_leaves": rng.randint(*ranges["num_leaves"]),
        "learning_rate": rng.uniform(*ranges["learning_rate"]),
        "min_child_samples": rng.randint(*ranges["min_child_samples"]),
        "feature_fraction": rng.uniform(*ranges["feature_fraction"]),
    }


def with_masked_odds(df: pd.DataFrame) -> pd.DataFrame:
    """The rows plus a copy with the odds blanked. Most predict-rows past the next gameweek or two
    have no odds; a model that never saw missing odds reads them as 0 (a sure loss)."""
    masked = df.copy()
    masked[ODDS_COLUMNS] = np.nan
    return pd.concat([df, masked], ignore_index=True)


def fit(params: dict, train_df: pd.DataFrame, feature_cols: list[str], n_estimators: int, eval_df=None) -> lgb.LGBMRegressor:
    """Early-stops on `eval_df` when given; otherwise fits exactly `n_estimators` trees."""
    train = with_masked_odds(train_df)
    model = lgb.LGBMRegressor(
        objective="regression",
        n_estimators=n_estimators,
        random_state=RANDOM_SEED,
        verbosity=-1,
        **params,
    )
    extra = {}
    if eval_df is not None:
        extra = {
            "eval_set": [(build_feature_matrix(eval_df, feature_cols), eval_df["target_points"])],
            "eval_metric": "rmse",
            "callbacks": [lgb.early_stopping(stopping_rounds=50, verbose=False)],
        }
    model.fit(
        build_feature_matrix(train, feature_cols),
        train["target_points"],
        sample_weight=compute_sample_weights(train),
        categorical_feature=CATEGORICAL_FEATURES,
        **extra,
    )
    return model


def run_random_search(train_df, select_df, feature_cols) -> tuple[dict, int, float]:
    """Picks parameters and tree count on `select_df` only, so the score reported afterwards comes
    from gameweeks the search never saw."""
    rng = random.Random(RANDOM_SEED)
    best_params, best_trees, best_rmse = None, 0, float("inf")
    for trial in range(1, N_RANDOM_SEARCH_TRIALS + 1):
        params = sample_hyperparameters(rng)
        model = fit(params, train_df, feature_cols, n_estimators=1000, eval_df=select_df)
        val_rmse = rmse(select_df["target_points"], model.predict(build_feature_matrix(select_df, feature_cols)))
        log.info("Trial %d/%d: params=%s trees=%d val_rmse=%.4f", trial, N_RANDOM_SEARCH_TRIALS, params, model.best_iteration_, val_rmse)
        if val_rmse < best_rmse:
            best_params, best_trees, best_rmse = params, model.best_iteration_, val_rmse
    return best_params, best_trees, best_rmse


def log_feature_importance(model: lgb.LGBMRegressor) -> None:
    importances = sorted(zip(model.feature_name_, model.feature_importances_), key=lambda t: -t[1])
    log.info("Feature importances (split counts):")
    for name, score in importances:
        log.info("  %-32s %d", name, score)


def build_prediction_payload(model: lgb.LGBMRegressor, predict_df: pd.DataFrame, feature_cols: list[str]) -> list[dict]:
    X_predict = build_feature_matrix(predict_df, feature_cols)
    preds = model.predict(X_predict)
    rows = []
    for (_, row), xpts in zip(predict_df.iterrows(), preds):
        rows.append(
            {
                "player_id": int(row["player_id"]),
                "season": row["season"],
                "gw": int(row["gw"]),
                "fixture": int(row["fixture"]),
                "xpts_mean": float(xpts),
                "xpts_p10": None,
                "xpts_p50": None,
                "xpts_p90": None,
            }
        )
    return rows


if __name__ == "__main__":
    log.info("Starting train_and_predict")
    client = admin_client()

    df = load_and_prepare(client)
    log.info("Loaded %d rows from fpl.features", len(df))

    played_df, predict_df = split_played_predict(df)
    log.info("Split: %d played rows, %d predict rows", len(played_df), len(predict_df))

    if played_df.empty:
        log.info("No played rows with known target_points -- nothing to train on, exiting")
        raise SystemExit(0)

    val_season, val_gws = determine_validation_window(played_df)
    log.info("Validation window: season=%s gws=%s", val_season, val_gws)
    if len(val_gws) < 2:
        log.info("Not enough played gameweeks for a validation window -- exiting")
        raise SystemExit(0)

    # First half of the window picks the parameters, second half scores them.
    half = len(val_gws) // 2
    select_gws, test_gws = val_gws[:half], val_gws[half:]
    in_season = played_df["season"] == val_season
    select_df = played_df[in_season & played_df["gw"].isin(select_gws)]
    test_df = played_df[in_season & played_df["gw"].isin(test_gws)]
    train_df = played_df[rows_before(played_df, val_season, select_gws[0])]
    log.info("Train rows: %d, selection rows: %d, test rows: %d", len(train_df), len(select_df), len(test_df))
    if train_df.empty or select_df.empty or test_df.empty:
        log.info("A split is empty -- exiting without training")
        raise SystemExit(0)

    feature_cols = [c for c in df.columns if c not in EXCLUDED_COLUMNS]
    best_params, best_trees, select_rmse = run_random_search(train_df, select_df, feature_cols)
    log.info("Best params: %s, trees: %d, selection RMSE: %.4f", best_params, best_trees, select_rmse)

    scored_model = fit(best_params, played_df[rows_before(played_df, val_season, test_gws[0])], feature_cols, best_trees)
    test_rmse = rmse(test_df["target_points"], scored_model.predict(build_feature_matrix(test_df, feature_cols)))
    gw_baseline = compute_gameweek_baseline(played_df)
    baseline_rmse = rmse(test_df["target_points"], join_baseline_onto_validation(test_df, gw_baseline, train_df))
    log.info(
        "Test gws %s: model RMSE %.4f vs %d-gameweek baseline %.4f -- beats it by %.1f%%",
        test_gws,
        test_rmse,
        BASELINE_WINDOW_GAMEWEEKS,
        baseline_rmse,
        (baseline_rmse - test_rmse) / baseline_rmse * 100,
    )

    # The model that predicts is refit on every played row, including the latest gameweeks.
    best_model = fit(best_params, played_df, feature_cols, best_trees)
    log_feature_importance(best_model)

    if predict_df.empty:
        log.info("No predict-rows (target_points is null) this run -- nothing to upsert")
    else:
        predict_rows = build_prediction_payload(best_model, predict_df, feature_cols)
        upsert_in_batches(client, "predictions", predict_rows)
        log.info("Upserted %d prediction rows into fpl.predictions", len(predict_rows))

        # fpl.predictions only keeps the latest forecast per fixture; this keeps every run's,
        # so forecasts made 2-5 gameweeks ahead can be scored later.
        # shortcut: predict-rows of matches that kicked off before their gameweek finished are
        # re-predicted (and snapshotted) after kickoff; filter on kickoff_time when scoring.
        run_at = datetime.now(timezone.utc).isoformat()
        horizon = dict(zip(zip(predict_df["player_id"], predict_df["fixture"]), predict_df["gameweeks_ahead"]))
        snapshots = [
            {"run_at": run_at, "gameweeks_ahead": int(horizon[(r["player_id"], r["fixture"])]), **r}
            for r in predict_rows
        ]
        upsert_in_batches(client, "prediction_snapshots", snapshots)

    # Predictions whose feature row is gone (players who left, a transferred player's old club).
    # Predictions for played fixtures stay: their feature rows do.
    current = df[df["season"] == CURRENT_SEASON]
    deleted = delete_stale_rows(
        client, "predictions", CURRENT_SEASON, keep=set(zip(current["player_id"], current["fixture"])), max_share=0.5
    )
    log.info("Deleted %d stale prediction rows", deleted)

    log.info("train_and_predict complete")
