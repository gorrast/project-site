-- ============================================================
-- One-off migration, December 2026. Run once in the Supabase SQL editor; delete this file
-- after it has run in production. tips-schema.sql already contains it.
--
-- The results sync now keeps the top scorer's goals in the bonus answer as the tournament goes.
-- This makes that answer score only once the final has been played.
-- ============================================================

begin;

create or replace view tips.v_bonus_points with (security_invoker = true) as
  select b.tournament_id, b.user_id, b.question_key,
         0.75 * n.n * case q.answer_type
           when 'number' then case
             when b.answer_number = q.correct_number then 1
             else 0.75 * greatest(0, 1 - abs(b.answer_number - q.correct_number) / q.tolerance) end
           when 'team'   then (b.answer_team_id = any (q.correct_teams))::int
           when 'choice' then (b.answer_choice  = any (q.correct_choices))::int
         end as points
  from tips.predictions_bonus b
  join tips.bonus_questions q using (tournament_id, question_key)
  join tips.v_n n             using (tournament_id)
  where q.active
    and coalesce(q.correct_number::text, q.correct_teams::text, q.correct_choices::text) is not null
    -- The results sync keeps the top scorer's goals up to date; the count is provisional until the
    -- final is played. Same rule in scripts/tips/model.py and lib/tips/bonusFacts.ts.
    and (q.question_key <> 'top_scorer_goals' or exists (
      select 1 from tips.matches f where f.tournament_id = b.tournament_id and f.stage = 'final' and f.home_score is not null));

commit;
