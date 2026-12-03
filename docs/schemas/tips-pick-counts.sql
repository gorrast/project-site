-- One-off for a database created from an earlier tips-schema.sql: adds tips.pick_counts.

-- How many picks each participant has made, never which: lets the leaderboard show who is done
-- before the deadline, while RLS still hides the picks themselves. Bonus picks count only for
-- active questions, like the form.
create function tips.pick_counts(p_tournament_id bigint) returns table (user_id uuid, picks bigint)
language sql stable security definer set search_path = '' as $$
  select p.user_id,
         (select count(*) from tips.predictions_match x
          where x.tournament_id = p.tournament_id and x.user_id = p.user_id)
       + (select count(*) from tips.predictions_advancement x
          where x.tournament_id = p.tournament_id and x.user_id = p.user_id)
       + (select count(*) from tips.predictions_bonus x
          join tips.bonus_questions q using (tournament_id, question_key)
          where x.tournament_id = p.tournament_id and x.user_id = p.user_id and q.active)
  from tips.tournament_participants p
  where p.tournament_id = p_tournament_id;
$$;
revoke execute on function tips.pick_counts(bigint) from public, anon;
grant  execute on function tips.pick_counts(bigint) to authenticated;
