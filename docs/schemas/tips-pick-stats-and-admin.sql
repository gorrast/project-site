-- ============================================================
-- One-off migration, December 2026. Run once in the Supabase SQL editor; delete this file
-- after it has run in production. tips-schema.sql already contains all of it.
--
-- Adds: how everyone picked (after the deadline), the caller's progress for the /tips cards,
-- rank snapshots per matchday, the admin "paid" flag and the sign-up switch.
-- ============================================================

begin;

create table tips.settings (
  id            boolean primary key default true check (id),
  signups_open  boolean not null default true
);
insert into tips.settings default values;

create table tips.payments (
  tournament_id bigint not null,
  user_id       uuid   not null,
  paid_at       timestamptz not null default now(),
  primary key (tournament_id, user_id),
  foreign key (tournament_id, user_id) references tips.tournament_participants on delete cascade
);

create table tips.rank_snapshots (
  tournament_id bigint not null references tips.tournaments on delete cascade,
  taken_before  timestamptz not null,
  user_id       uuid not null references tips.profiles on delete cascade,
  rank          int not null,
  total         numeric not null,
  primary key (tournament_id, taken_before, user_id)
);

create or replace function tips.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is null and new.invited_at is null
     and not coalesce((select signups_open from tips.settings), true) then
    raise exception 'sign-ups are closed';
  end if;
  if new.raw_user_meta_data ? 'first_name' and new.raw_user_meta_data ? 'last_name' then
    insert into tips.profiles (user_id, first_name, last_name)
    values (new.id, btrim(new.raw_user_meta_data->>'first_name'), btrim(new.raw_user_meta_data->>'last_name'));
  end if;
  return new;
end $$;

create function tips.my_progress() returns table (tournament_id bigint, picks bigint, needed bigint)
language sql stable set search_path = '' as $$
  select p.tournament_id,
         (select c.picks from tips.pick_counts(p.tournament_id) c where c.user_id = p.user_id),
         (select count(*) from tips.matches m where m.tournament_id = p.tournament_id and m.stage = 'group')
       + (select coalesce(sum(s.slots), 0) from tips.tournament_stages s where s.tournament_id = p.tournament_id)
       + (select count(*) from tips.bonus_questions q where q.tournament_id = p.tournament_id and q.active)
  from tips.tournament_participants p
  where p.user_id = (select auth.uid());
$$;
revoke execute on function tips.my_progress() from public, anon;
grant  execute on function tips.my_progress() to authenticated;

create function tips.snapshot_ranks() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.home_score is null and new.home_score is not null
     and not exists (select 1 from tips.rank_snapshots s
                     where s.tournament_id = new.tournament_id and s.taken_before > new.kickoff - interval '16 hours') then
    insert into tips.rank_snapshots (tournament_id, taken_before, user_id, rank, total)
    select l.tournament_id, new.kickoff, l.user_id, l.rank, l.total
    from tips.leaderboard l where l.tournament_id = new.tournament_id;
  end if;
  return new;
end $$;
create trigger snapshot_ranks before update of home_score on tips.matches
  for each row execute function tips.snapshot_ranks();

create view tips.match_pick_split with (security_invoker = true) as
  select tournament_id, match_id, pick, count(*)::int as players
  from tips.predictions_match group by 1, 2, 3;

create view tips.stage_pick_split with (security_invoker = true) as
  select tournament_id, stage, team_id, count(*)::int as players
  from tips.predictions_advancement group by 1, 2, 3;

create view tips.rank_moves with (security_invoker = true) as
  select s.tournament_id, s.user_id, s.rank as previous_rank
  from tips.rank_snapshots s
  where s.taken_before = (select max(x.taken_before) from tips.rank_snapshots x where x.tournament_id = s.tournament_id)
    and exists (select 1 from tips.rank_snapshots x
                where x.tournament_id = s.tournament_id and x.taken_before = s.taken_before and x.total > 0);

alter table tips.settings       enable row level security;
alter table tips.payments       enable row level security;
alter table tips.rank_snapshots enable row level security;
create policy read_all on tips.settings       for select to anon, authenticated using (true);
create policy read_all on tips.rank_snapshots for select to anon, authenticated using (true);

grant select on tips.settings, tips.rank_snapshots, tips.match_pick_split, tips.stage_pick_split, tips.rank_moves
  to anon, authenticated;
grant all on tips.settings, tips.payments, tips.rank_snapshots, tips.match_pick_split, tips.stage_pick_split, tips.rank_moves
  to service_role;

commit;
