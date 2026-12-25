# FPL pipeline bugs

Found while rebuilding the pipeline in `app/fpl-pred/fpl-pred.ipynb`. Evidence is from 2026-12-01, when
GW1-12 were played, read from `fpl.features` and `fpl.predictions`. "Notebook" says whether the notebook
already does it right. All 18 are fixed in `pipeline/`. The stored data stays wrong until the
steps below have run.

## Deploying the fixes

1. In the Supabase SQL editor:
   ```sql
   alter table fpl.raw_gameweek_stats add column kickoff_time timestamptz;
   create table fpl.prediction_snapshots (
     run_at timestamptz not null,
     player_id bigint references fpl.players(code),
     season text not null,
     gw int not null,
     fixture bigint not null,
     gameweeks_ahead int,
     xpts_mean numeric, xpts_p10 numeric, xpts_p50 numeric, xpts_p90 numeric,
     primary key (run_at, player_id, season, fixture)
   );
   alter table fpl.prediction_snapshots enable row level security;
   ```
   Without the column, the current-season sync fails on its first upsert.
2. Run the workflows in this order: "FPL historical backfill" (GKP, assistant managers, kickoff
   times), "FPL scheduled update" (current-season stats and kickoff times, and deletes the wrong-club
   rows), "FPL historical odds backfill" (replaces this season's stored odds), "FPL feature backfill",
   then "FPL scheduled update" again.
3. `api/fpl.py:77` (GK to GKP) can go once step 2 has run.

## Fix first: wrong data in the model or on the site

### [x] 1. In-play odds overwrite pre-match odds
- **Where:** `sync_odds.py:62` skips finished matches but not ones that have kicked off.
- **What:** the Odds API also returns live matches, so a run during a match stores odds that already know
  the score. GitHub starts the 07:23 UTC job hours late, often mid-match.
- **Evidence:** 8 matches are more than 0.08 off both the pre-match and closing odds; the largest
  pre-match-to-closing move on any match is 0.084. All 8 kicked off shortly before that day's run.
  Man Utd 0-4 Brentford (GW12): 0.45 pre-match, 0.08 stored, run at 16:14, kickoff 15:00.
- **Fix:** skip matches FPL marks as `started`. Re-load this season's odds from football-data.co.uk,
  then recompute features.
- **Notebook:** correct (football-data.co.uk pre-match odds).

### [x] 2. Production model never sees the latest 8 gameweeks
- **Where:** `train_and_predict.py:82-95` and `168-181`.
- **What:** the model fitted for validation is the one used to predict. With the validation window at GW5-12,
  it has only seen GW1-4 of this season.
- **Fix:** after choosing the parameters, refit on all played rows with the best number of trees.

### [x] 3. Club transfers attach stats to the wrong match
- **Where:** `sync_current_season.py:100`, `163` and `205` use today's club for every past gameweek.
- **Evidence:** 25 GW1-2 rows (17 players) are on the new club's match, so they have the wrong opponent, odds
  and home/away. 6 of them have real minutes, e.g. Ndiaye's 9 points in GW1. After the January window,
  re-syncing should also add a second row per gameweek, since `fixture` is part of the key.
- **Fix:** take the club from the match, using `element-summary` history (`fixture` + `was_home`).
- **Notebook:** correct.

### [x] 4. Old club's predict rows survive a transfer, and the API adds them up
- **Where:** `compute_features.py:170-180` only deletes rows of players who left the league. `api/fpl.py:116`
  selects `gameweeks_ahead = 1` without a gameweek.
- **Evidence:** Stephen Mfuni has 5 leftover rows (GW4-8). The API returns 3.34 for GW13: 3.27 plus
  0.07 from the old GW4 match, and shows the GW4 opponent (Man Utd).
- **Fix:** delete predict rows that weren't regenerated this run. That removes the leftover rows, so
  the API no longer adds them; it still doesn't filter on the gameweek.

### [x] 5. Injury chance may be counted twice
- **Where:** `chance_of_playing` is a model feature, and `api/fpl.py:157` multiplies the prediction by it.
- **Evidence:** played rows this season hold 3,006 values, but only 249 (GW4) are in the training rows,
  because of bug 2. For GW13 regulars the model already predicts 0.91 at 75% and 1.31 at 0%, against 3.0
  with no flag. Small sample (5 and 10 players). An empty value means "no news" for upcoming rows, but
  "unknown" for past seasons.
- **Fix:** drop it as a feature and keep the API's multiplication.

## Training and prediction rows differ

### [x] 6. Three of the five predicted gameweeks have no odds
- **Evidence:** every GW15-17 row is missing odds, while 98.7% of training rows have them. The 1.3% is this
  season's GW1-2 (1,236 rows, before odds syncing started), so that's all the model knows about missing odds.
- **Effect:** in a production-like model, blanking odds lowers regulars' mean prediction from 2.99 to 2.83.
  **Filling GW1-2 makes this worse:** with no missing odds left, LightGBM reads them as 0, and predictions
  rise from 2.88 to 3.45 (actual 2.96). Do the fix below first.
- **Fix:** train on a second copy of the rows with odds blanked. In the notebook this takes RMSE on missing
  odds from 2.688 to 2.640 and removes a +0.37 bias.

### [x] 7. Goalkeepers are two different positions
- **Where:** vaastav says `GK` (`backfill_historical.py`), the FPL API says `GKP`.
- **Evidence:** 9,709 past-season rows are `GK`; all 873 of this season's and all predict rows are `GKP`.
  `api/fpl.py:77` works around it for display only.
- **Fix:** store `GKP` in the backfill; the re-run updates existing rows. The API workaround stays
  until then.
- **Notebook:** correct.

### [x] 8. Form restarts each season in the backfill, but not in current-season rows
- **Where:** `backfill_features.py:56` computes one season at a time; `compute_features.py` uses all seasons.
- **Evidence:** 5,334 of 86,755 past rows differ from continuous form, 3,901 of them in GW1-5. Includes the
  effects of bugs 9 and 10.
- **Fix:** compute form once over all seasons.
- **Notebook:** correct.

### [x] 9. Second match of a double gameweek sees the first match's result
- **Where:** `feature_utils.py:36`. It isn't known at the deadline.
- **Evidence:** changes form on 873 of 1,756 second matches. No double gameweek yet this season.
- **Fix:** copy the first match's form to the second.
- **Notebook:** correct.

### [x] 10. Matches in a gameweek are ordered by id, not by kickoff
- **Where:** `feature_utils.py:26` (`SORT_KEY`), also used for the form on predict rows. `raw_gameweek_stats`
  doesn't store the kickoff time, so it has to be added.
- **Evidence:** form is wrong on 1,382 first or single matches, because averages cut between the wrong two matches.
- **Notebook:** correct.

### [x] 11. "Ipswich" and "Ipswich Town" are two opponents
- **Evidence:** 1,387 rows (2024-25) and 567 rows (2026-27).
- **Fix:** one name per club in `train_and_predict.py`. The stored names are unchanged.
- **Notebook:** correct.

### [x] 12. Assistant managers are training rows
- **Evidence:** 322 `AM` rows in 2024-25. Also 20 of them are in `fpl.players`.
- **Fix:** skip them in `backfill_historical.py` and delete the stored rows.
- **Notebook:** correct.

## Measuring the model

### [x] 13. Reported RMSE is too good
- **Where:** `train_and_predict.py:158` and `168-181`. The same 8 gameweeks stop the training, pick the best of
  30 trials and give the reported score.
- **Fix:** the first half of the window picks the parameters, the second half gives the score.

### [x] 14. Unseeded search
- **Where:** `train_and_predict.py:137-140`. Two runs on the same data give different models. In a test, two
  parameter draws shared 44 of the top 50 GW13 players.
- **Fix:** seed `random` and LightGBM.

### [x] 15. Fallback validation trains on the future
- **Where:** `train_and_predict.py:82-95`. Early in a season, validation is the end of last season and training
  includes this season's matches.
- **Evidence:** from code; not active now (GW5-12 is the window).

### [x] 16. Only the last forecast before each match is kept
- **Where:** `fpl.predictions` is overwritten on every run, so 2-5 gameweek forecasts can't be scored.
- **Evidence:** next-gameweek forecasts for GW4-12 are still there and can be scored (some may have been made with in-play odds, bug 1).
- **Fix:** append-only `fpl.prediction_snapshots`. Rows of matches already under way are re-predicted
  after kickoff, so filter on kickoff time when scoring.

## Minor

- [x] 17. Predictions of players who left the league are never deleted: GW4-8 have 1,223-1,229 rows
  each, against about 670 for later gameweeks.
- [x] 18. `train_and_predict.py:186` says "gain-based" but LightGBM's default importance counts splits.

## Suspected, not confirmed

- `fetch_all_rows` (`supabase_client.py:65`) pages without `ORDER BY`, so Postgres may skip or repeat rows.
  No harm seen: row counts match the sources.
- During a gameweek, `chance_of_playing_next_round` is about the next gameweek, but `compute_features.py`
  attaches it to the current one.
- `fpl.fixture_odds` is keyed by gameweek, so a match moved to another gameweek loses its odds until re-synced.

## Checked, not bugs

- **Player ids** (open in `TODO.md`): fixed. Every player-match in the three past seasons matches on the
  stable `code`, with identical points. That TODO can be closed.
- **`target_points`:** 0 mismatches across all 94,641 rows present in both.
- **API row cap:** all 675 players get a prediction.
- **Past-season odds:** identical to football-data.co.uk.
