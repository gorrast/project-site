-- ============================================================
-- Tips (football prediction pool) — schema "tips"
-- Run once in the Supabase SQL editor, after ica-lockdown.sql.
-- Then add "tips" under Project Settings -> API -> Exposed schemas.
--
-- Background and decisions: docs/tips/TIPS_MASTER_PLAN.md.
-- Tested by: uv run --group test python -m unittest discover -s tests/tips -t .
-- ============================================================

begin;

create schema tips;

-- ------------------------------------------------------------
-- Tables
-- ------------------------------------------------------------

-- Real names, so readable by signed-in users only. Two players may share a name.
create table tips.profiles (
  user_id      uuid primary key references auth.users on delete cascade,
  first_name   text not null check (first_name = btrim(first_name) and char_length(first_name) between 1 and 40),
  last_name    text not null check (last_name = btrim(last_name) and char_length(last_name) between 1 and 40),
  display_name text not null,  -- "first last", kept by tips.set_display_name; what every list shows
  created_at   timestamptz not null default now()
);

create table tips.tournaments (
  id                    bigint generated always as identity primary key,
  slug                  text not null unique check (slug ~ '^[a-z0-9]+$'),
  name                  text not null,
  competition_type      text not null check (competition_type in ('wwc','wc','euro','weuro')),
  status                text not null default 'draft' check (status in ('draft','active','archived')),
  prediction_deadline   timestamptz not null,
  -- format config
  groups_count          int not null,
  advance_per_group     int not null default 2,
  best_thirds           int not null default 0,          -- 0 for WWC 2027
  has_third_place_match boolean not null default true,
  external_refs         jsonb not null default '{}',     -- e.g. {"espn":"fifa.wwc","odds":"soccer_fifa_world_cup_womens"}
  archived_at           timestamptz
);

-- No policies and no grants: service role only.
create table tips.tournament_secrets (
  tournament_id bigint primary key references tips.tournaments on delete cascade,
  join_code     text not null check (char_length(join_code) >= 6)
);

-- One row per advancement stage a player picks. The first row (lowest sort_order)
-- is the first knockout round, which is picked per group.
create table tips.tournament_stages (
  tournament_id bigint  not null references tips.tournaments on delete cascade,
  stage         text    not null check (stage in ('r32','r16','qf','sf','final','bronze','champion')),
  sort_order    int     not null,
  slots         int     not null,             -- number of teams to pick
  multiplier    numeric not null default 1,   -- 2 from the quarter-final on
  primary key (tournament_id, stage)
);
-- wwc2027: r16 16 x1 | qf 8 x2 | sf 4 x2 | final 2 x2 | bronze 1 x2 | champion 1 x2
-- wc 48:   r32 32 x1 | r16 16 x1 | qf 8 x2 | ...
-- euro 24: r16 16 x1 | qf 8 x2 | sf 4 x2 | final 2 x2 | champion 1 x2

create table tips.tournament_participants (
  tournament_id bigint not null references tips.tournaments on delete cascade,
  user_id       uuid   not null references tips.profiles on delete cascade,
  joined_at     timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

-- Frozen final standings; the career table reads only this.
create table tips.tournament_history (
  tournament_id bigint  not null references tips.tournaments on delete cascade,
  user_id       uuid    not null references tips.profiles on delete cascade,
  final_rank    int     not null,
  final_points  numeric not null,
  primary key (tournament_id, user_id)
);

create table tips.teams (
  id      bigint generated always as identity primary key,
  code    text not null unique,     -- FIFA code, or a placeholder code such as 'IC1'
  name    text not null
);

-- References to this table cascade on update, so a placeholder can be swapped for
-- a team that already exists from an earlier tournament and every pick follows.
create table tips.tournament_teams (
  tournament_id bigint not null references tips.tournaments on delete cascade,
  team_id       bigint not null references tips.teams,
  group_letter  char(1) not null,
  fifa_rank     int,                              -- as shown to players; no edits after the deadline
  external_refs jsonb not null default '{}',      -- e.g. {"espn":"17640","fifa_points":2066}
  primary key (tournament_id, team_id)
);

create table tips.matches (
  id            bigint generated always as identity primary key,
  tournament_id bigint not null references tips.tournaments on delete cascade,
  match_no      int    not null,
  stage         text   not null check (stage in ('group','r32','r16','qf','sf','bronze','final')),
  group_letter  char(1),
  kickoff       timestamptz not null,
  home_team_id  bigint,
  away_team_id  bigint,
  home_source   text,        -- bracket wiring: '1A', '2B', 'W49', 'L61'
  away_source   text,
  home_score    int check (home_score between 0 and 99),   -- end of play incl. extra time, excl. shootout; null = not played
  away_score    int check (away_score between 0 and 99),
  home_pens     int check (home_pens between 0 and 99),
  away_pens     int check (away_pens between 0 and 99),
  late_decided  boolean,     -- plan, decision A
  result_locked boolean not null default false,   -- set by a manual edit; the sync skips locked rows
  external_refs jsonb not null default '{}',
  unique (tournament_id, match_no),
  unique (tournament_id, id),                      -- target for the composite FK from predictions_match
  foreign key (tournament_id, home_team_id) references tips.tournament_teams (tournament_id, team_id) on update cascade,
  foreign key (tournament_id, away_team_id) references tips.tournament_teams (tournament_id, team_id) on update cascade,
  check ((home_score is null) = (away_score is null)),
  check ((home_pens is null) = (away_pens is null)),
  -- a shootout needs a level knockout match and a winner
  check (home_pens is null or (stage <> 'group' and home_score = away_score and home_pens <> away_pens))
);

create table tips.predictions_match (
  tournament_id bigint not null,
  user_id       uuid   not null,
  match_id      bigint not null,
  pick          char(1) not null check (pick in ('1','X','2')),
  updated_at    timestamptz not null default now(),
  primary key (user_id, match_id),
  -- Composite on purpose: the lock check uses tournament_id, so a pick must not be able to
  -- name an open tournament while pointing at a locked tournament's match.
  foreign key (tournament_id, match_id) references tips.matches (tournament_id, id) on delete cascade,
  foreign key (tournament_id, user_id) references tips.tournament_participants on delete cascade
);

create table tips.predictions_advancement (
  tournament_id bigint not null,
  user_id       uuid   not null,
  stage         text   not null,
  team_id       bigint not null,
  primary key (tournament_id, user_id, stage, team_id),
  foreign key (tournament_id, user_id)  references tips.tournament_participants on delete cascade,
  foreign key (tournament_id, stage)    references tips.tournament_stages,
  foreign key (tournament_id, team_id)  references tips.tournament_teams on update cascade
);

-- Decision I: type, tolerance and the admin-entered answer. Text lives in code by question_key.
create table tips.bonus_questions (
  tournament_id   bigint not null references tips.tournaments on delete cascade,
  question_key    text   not null,
  answer_type     text   not null check (answer_type in ('number','team','choice')),
  tolerance       numeric check ((answer_type = 'number') = (tolerance is not null) and tolerance > 0),
  sort_order      int    not null,
  active          boolean not null default true,   -- false = dropped (Sweden not qualified)
  correct_number  numeric,
  correct_teams   bigint[],                        -- several if tied
  correct_choices text[],
  primary key (tournament_id, question_key)
);

create table tips.predictions_bonus (
  tournament_id  bigint not null,
  user_id        uuid   not null,
  question_key   text   not null,
  -- The range also rejects 'NaN', which Postgres sorts above every number: a NaN
  -- answer would give a NaN total and first place on the leaderboard.
  answer_number  numeric check (answer_number between 0 and 1000),
  answer_team_id bigint,
  answer_choice  text check (char_length(answer_choice) <= 40),
  primary key (tournament_id, user_id, question_key),
  foreign key (tournament_id, user_id)        references tips.tournament_participants on delete cascade,
  foreign key (tournament_id, question_key)   references tips.bonus_questions,
  foreign key (tournament_id, answer_team_id) references tips.tournament_teams on update cascade
);

create table tips.posts (
  id            bigint generated always as identity primary key,
  tournament_id bigint not null references tips.tournaments on delete cascade,
  user_id       uuid   not null references tips.profiles on delete cascade,
  parent_id     bigint,
  body          text   not null check (char_length(btrim(body)) between 1 and 2000),
  created_at    timestamptz not null default now(),
  unique (tournament_id, id),
  -- a reply stays in its parent's tournament
  foreign key (tournament_id, parent_id) references tips.posts (tournament_id, id) on delete cascade
);
create index posts_feed_idx on tips.posts (tournament_id, created_at desc);

create table tips.post_likes (
  post_id bigint not null references tips.posts on delete cascade,
  user_id uuid   not null references tips.profiles on delete cascade,
  primary key (post_id, user_id)
);

-- One row. Readable by everyone so the sign-in page knows whether to offer sign-up.
create table tips.settings (
  id            boolean primary key default true check (id),
  signups_open  boolean not null default true
);
insert into tips.settings default values;

-- Who has paid the stake. No policies and no grants: service role (the admin panel) only.
create table tips.payments (
  tournament_id bigint not null,
  user_id       uuid   not null,
  paid_at       timestamptz not null default now(),
  primary key (tournament_id, user_id),
  foreign key (tournament_id, user_id) references tips.tournament_participants on delete cascade
);

-- The standings just before a matchday's first result, for the leaderboard's movement column.
-- Written only by tips.snapshot_ranks.
create table tips.rank_snapshots (
  tournament_id bigint not null references tips.tournaments on delete cascade,
  taken_before  timestamptz not null,   -- kickoff of the match whose result triggered it
  user_id       uuid not null references tips.profiles on delete cascade,
  rank          int not null,
  total         numeric not null,
  primary key (tournament_id, taken_before, user_id)
);

-- ------------------------------------------------------------
-- Functions and triggers
-- ------------------------------------------------------------

-- Predictions are frozen once the deadline has passed or the tournament is archived.
-- security definer: draft tournaments are hidden from players, and a hidden row must
-- not read as "locked" — that would make everyone's picks public.
create function tips.is_locked(p_tournament bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select now() >= prediction_deadline or status = 'archived'
                   from tips.tournaments where id = p_tournament), true)
$$;

-- The same rule as a set. The read policies use it because a subquery runs once per statement,
-- while is_locked(tournament_id) would run once per row (7x slower on the leaderboard).
create function tips.locked_tournaments() returns setof bigint
language sql stable set search_path = '' as $$
  select id from tips.tournaments where tips.is_locked(id)
$$;

create function tips.set_display_name() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.display_name := new.first_name || ' ' || new.last_name;
  return new;
end $$;
create trigger set_display_name before insert or update on tips.profiles
  for each row execute function tips.set_display_name();

-- Profile row from sign-up metadata. Guarded so other features can use Auth in this project;
-- their accounts create a profile on their first visit to /tips instead.
create function tips.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- The sign-up switch. Self sign-ups arrive unconfirmed; accounts made in the dashboard arrive
  -- confirmed or invited, so they still work. This relies on "Confirm email" being on.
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
create trigger tips_on_auth_user_created after insert on auth.users
  for each row execute function tips.handle_new_user();

-- Decision E: the only way to become a participant.
create function tips.join_tournament(p_slug text, p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select t.id into v_id
  from tips.tournaments t join tips.tournament_secrets s on s.tournament_id = t.id
  where t.slug = p_slug and t.status = 'active'
    and now() < t.prediction_deadline and s.join_code = p_code;
  if v_id is null then raise exception 'invalid code or tournament closed'; end if;
  insert into tips.tournament_participants (tournament_id, user_id)
  values (v_id, auth.uid()) on conflict do nothing;
end $$;
revoke execute on function tips.join_tournament(text, text) from public, anon;
grant  execute on function tips.join_tournament(text, text) to authenticated;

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

-- The caller's picks made and picks needed, per tournament they have joined. For the /tips cards.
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

-- Before the first result of a matchday is written, keep the standings as they were. A result
-- more than 16 hours after the last snapshot's match starts a new matchday; a day's matches fit
-- well inside that, and the next day's first match is further away.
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

-- Decision F: only counts are enforced. Total per stage, and per group for the first knockout stage.
-- The advisory lock makes one player's inserts wait for each other; without it, parallel
-- requests each count only their own row and a player could end up with two champions.
create function tips.check_stage_pick() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.tournament_id || ':' || new.user_id, 0));
  if (select count(*) from tips.predictions_advancement a
      where a.tournament_id = new.tournament_id and a.user_id = new.user_id and a.stage = new.stage)
     > (select slots from tips.tournament_stages s
        where s.tournament_id = new.tournament_id and s.stage = new.stage) then
    raise exception 'too many picks for stage %', new.stage;
  end if;
  if new.stage = (select stage from tips.tournament_stages s
                  where s.tournament_id = new.tournament_id order by sort_order limit 1)
     and (select count(*) from tips.predictions_advancement a
          join tips.tournament_teams tt using (tournament_id, team_id)
          where a.tournament_id = new.tournament_id and a.user_id = new.user_id and a.stage = new.stage
            and tt.group_letter = (select group_letter from tips.tournament_teams x
                                   where x.tournament_id = new.tournament_id and x.team_id = new.team_id))
         > (select advance_per_group + (best_thirds > 0)::int from tips.tournaments t
            where t.id = new.tournament_id) then
    raise exception 'too many picks from one group';
  end if;
  return new;
end $$;
create trigger check_stage_pick after insert or update on tips.predictions_advancement
  for each row execute function tips.check_stage_pick();

-- ------------------------------------------------------------
-- Scoring views. All security_invoker, so RLS still applies: before the deadline a
-- caller sees only their own picks, afterwards everyone sees everything.
-- ------------------------------------------------------------

create view tips.v_n with (security_invoker = true) as
  select tournament_id, count(*)::numeric as n from tips.tournament_participants group by 1;

-- (a) Group 1X2: 0.5 × (1 + 2N − C), C = players with the same correct pick
create view tips.v_match_points with (security_invoker = true) as
  select p.tournament_id, p.user_id, p.match_id,
         0.5 * (1 + 2 * n.n - count(*) over (partition by p.match_id)) as points
  from tips.predictions_match p
  join tips.matches m on m.id = p.match_id and m.stage = 'group' and m.home_score is not null
  join tips.v_n n on n.tournament_id = p.tournament_id
  where p.pick = case when m.home_score > m.away_score then '1'
                      when m.home_score < m.away_score then '2' else 'X' end;

-- Fact table: team reached stage. Presence in a knockout fixture = reached that round;
-- winner of the final = champion; winner of the third-place match = bronze.
create view tips.v_team_stage with (security_invoker = true) as
  select tournament_id, stage, home_team_id as team_id from tips.matches
   where stage in ('r32','r16','qf','sf','final') and home_team_id is not null
  union
  select tournament_id, stage, away_team_id from tips.matches
   where stage in ('r32','r16','qf','sf','final') and away_team_id is not null
  union
  select tournament_id, case stage when 'final' then 'champion' else 'bronze' end,
         case when home_score > away_score or home_pens > away_pens then home_team_id
              when home_score < away_score or home_pens < away_pens then away_team_id end
  from tips.matches where stage in ('final','bronze') and home_score is not null;

-- (b) Advancement: same formula × stage multiplier
create view tips.v_advancement_points with (security_invoker = true) as
  select a.tournament_id, a.user_id, a.stage, a.team_id,
         s.multiplier * 0.5 * (1 + 2 * n.n
           - count(*) over (partition by a.tournament_id, a.stage, a.team_id)) as points
  from tips.predictions_advancement a
  join tips.v_team_stage r      using (tournament_id, stage, team_id)
  join tips.tournament_stages s using (tournament_id, stage)
  join tips.v_n n               using (tournament_id);

-- (c) Bonus: decision B for numbers, exact match for team and choice
create view tips.v_bonus_points with (security_invoker = true) as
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

-- (d) Medal bonus, assumption 1
create view tips.v_medal_points with (security_invoker = true) as
  select p.tournament_id, p.user_id, 0.75 * n.n as points
  from tips.tournament_participants p join tips.v_n n using (tournament_id)
  where (select count(*) from tips.predictions_advancement a
         join tips.v_team_stage r using (tournament_id, stage, team_id)
         where a.tournament_id = p.tournament_id and a.user_id = p.user_id
           and a.stage in ('champion','bronze')) = 2
    and (select count(*) from tips.predictions_advancement a
         join tips.v_team_stage r using (tournament_id, stage, team_id)
         where a.tournament_id = p.tournament_id and a.user_id = p.user_id
           and a.stage = 'final') = 2;

create view tips.leaderboard with (security_invoker = true) as
  with t as (
    select p.tournament_id, p.user_id,
      coalesce((select sum(points) from tips.v_match_points x
                where x.tournament_id = p.tournament_id and x.user_id = p.user_id), 0) as match_points,
      coalesce((select sum(points) from tips.v_advancement_points x
                where x.tournament_id = p.tournament_id and x.user_id = p.user_id), 0) as advancement_points,
      coalesce((select sum(points) from tips.v_bonus_points x
                where x.tournament_id = p.tournament_id and x.user_id = p.user_id), 0) as bonus_points,
      coalesce((select sum(points) from tips.v_medal_points x
                where x.tournament_id = p.tournament_id and x.user_id = p.user_id), 0) as medal_points
    from tips.tournament_participants p)
  select t.*, pr.display_name,
         match_points + advancement_points + bonus_points + medal_points as total,
         rank() over (partition by tournament_id
                      order by match_points + advancement_points + bonus_points + medal_points desc) as rank
  from t join tips.profiles pr using (user_id);

create view tips.career with (security_invoker = true) as
  select h.user_id, pr.display_name,
         count(*)                               as appearances,
         count(*) filter (where final_rank = 1) as gold,
         count(*) filter (where final_rank = 2) as silver,
         count(*) filter (where final_rank = 3) as bronze,
         min(final_rank)                        as best_finish
  from tips.tournament_history h join tips.profiles pr using (user_id)
  group by 1, 2;

-- How everyone picked. Under RLS this is only the caller's own picks until the deadline.
create view tips.match_pick_split with (security_invoker = true) as
  select tournament_id, match_id, pick, count(*)::int as players
  from tips.predictions_match group by 1, 2, 3;

create view tips.stage_pick_split with (security_invoker = true) as
  select tournament_id, stage, team_id, count(*)::int as players
  from tips.predictions_advancement group by 1, 2, 3;

-- Rank before the latest matchday. Empty until a snapshot has points in it: before the first
-- matchday everyone is level, so there is no movement to show.
create view tips.rank_moves with (security_invoker = true) as
  select s.tournament_id, s.user_id, s.rank as previous_rank
  from tips.rank_snapshots s
  where s.taken_before = (select max(x.taken_before) from tips.rank_snapshots x where x.tournament_id = s.tournament_id)
    and exists (select 1 from tips.rank_snapshots x
                where x.tournament_id = s.tournament_id and x.taken_before = s.taken_before and x.total > 0);

-- ------------------------------------------------------------
-- Row level security
-- ------------------------------------------------------------

alter table tips.profiles                enable row level security;
alter table tips.tournaments             enable row level security;
alter table tips.tournament_secrets      enable row level security;   -- no policies: service role only
alter table tips.tournament_stages       enable row level security;
alter table tips.tournament_participants enable row level security;
alter table tips.tournament_history      enable row level security;
alter table tips.teams                   enable row level security;
alter table tips.tournament_teams        enable row level security;
alter table tips.matches                 enable row level security;
alter table tips.predictions_match       enable row level security;
alter table tips.predictions_advancement enable row level security;
alter table tips.bonus_questions         enable row level security;
alter table tips.predictions_bonus       enable row level security;
alter table tips.posts                   enable row level security;
alter table tips.post_likes              enable row level security;
alter table tips.settings                enable row level security;
alter table tips.payments                enable row level security;   -- no policies: service role only
alter table tips.rank_snapshots          enable row level security;

create policy read_published on tips.tournaments for select to anon, authenticated using (status <> 'draft');

create policy read_signed_in on tips.profiles          for select to authenticated using (true);
create policy read_all on tips.tournament_stages       for select to anon, authenticated using (true);
create policy read_all on tips.tournament_participants for select to anon, authenticated using (true);
create policy read_all on tips.tournament_history      for select to anon, authenticated using (true);
create policy read_all on tips.teams                   for select to anon, authenticated using (true);
create policy read_all on tips.tournament_teams        for select to anon, authenticated using (true);
create policy read_all on tips.matches                 for select to anon, authenticated using (true);
create policy read_all on tips.bonus_questions         for select to anon, authenticated using (true);
create policy read_all on tips.settings                for select to anon, authenticated using (true);
create policy read_all on tips.rank_snapshots          for select to anon, authenticated using (true);

-- Accounts made outside /tips sign-up (other features, the dashboard) create their profile on first visit.
create policy create_own on tips.profiles for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy rename_own on tips.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy leave_until_locked on tips.tournament_participants for delete to authenticated
  using (user_id = (select auth.uid()) and not tips.is_locked(tournament_id));

-- The three prediction tables share this pair of policies.
create policy read_own_or_locked on tips.predictions_match for select to anon, authenticated
  using (user_id = (select auth.uid()) or tournament_id in (select tips.locked_tournaments()));
create policy write_own_until_locked on tips.predictions_match for all to authenticated
  using      (user_id = (select auth.uid()) and not tips.is_locked(tournament_id))
  with check (user_id = (select auth.uid()) and not tips.is_locked(tournament_id));

create policy read_own_or_locked on tips.predictions_advancement for select to anon, authenticated
  using (user_id = (select auth.uid()) or tournament_id in (select tips.locked_tournaments()));
create policy write_own_until_locked on tips.predictions_advancement for all to authenticated
  using      (user_id = (select auth.uid()) and not tips.is_locked(tournament_id))
  with check (user_id = (select auth.uid()) and not tips.is_locked(tournament_id));

create policy read_own_or_locked on tips.predictions_bonus for select to anon, authenticated
  using (user_id = (select auth.uid()) or tournament_id in (select tips.locked_tournaments()));
create policy write_own_until_locked on tips.predictions_bonus for all to authenticated
  using      (user_id = (select auth.uid()) and not tips.is_locked(tournament_id))
  with check (user_id = (select auth.uid()) and not tips.is_locked(tournament_id));

-- The feed: signed-in users read; participants write while the tournament is active.
create policy read_signed_in on tips.posts for select to authenticated using (true);
create policy post_as_participant on tips.posts for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (
    select 1 from tips.tournament_participants p join tips.tournaments t on t.id = p.tournament_id
    where p.tournament_id = posts.tournament_id and p.user_id = (select auth.uid()) and t.status = 'active'));
create policy delete_own on tips.posts for delete to authenticated using (user_id = (select auth.uid()));

create policy read_signed_in on tips.post_likes for select to authenticated using (true);
create policy like_as_participant on tips.post_likes for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (
    select 1 from tips.posts po
    join tips.tournament_participants p on p.tournament_id = po.tournament_id and p.user_id = (select auth.uid())
    join tips.tournaments t on t.id = po.tournament_id
    where po.id = post_likes.post_id and t.status = 'active'));
create policy delete_own on tips.post_likes for delete to authenticated using (user_id = (select auth.uid()));

-- ------------------------------------------------------------
-- Grants
-- ------------------------------------------------------------

grant usage on schema tips to anon, authenticated, service_role;
grant select on all tables in schema tips to anon, authenticated;
revoke all on tips.tournament_secrets, tips.payments from anon, authenticated;
grant insert, update, delete on tips.predictions_match, tips.predictions_advancement,
      tips.predictions_bonus to authenticated;
-- Column grants: a post's id and timestamp are the database's, not the author's.
grant insert (tournament_id, user_id, parent_id, body), delete on tips.posts to authenticated;
grant insert, delete on tips.post_likes to authenticated;
grant delete on tips.tournament_participants to authenticated;
revoke select on tips.profiles from anon;
grant insert (user_id, first_name, last_name) on tips.profiles to authenticated;
grant update (first_name, last_name) on tips.profiles to authenticated;
grant all on all tables in schema tips to service_role;

commit;
