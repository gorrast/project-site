-- ============================================================
-- Tips, stage 2: odds and simulated win chances.
-- Run once in the Supabase SQL editor, after tips-schema.sql.
-- It adds tables only; nothing from stage 1 changes.
-- ============================================================

begin;

create table tips.odds_cache (
  tournament_id bigint not null references tips.tournaments on delete cascade,
  market        text   not null check (market in ('h2h','outrights')),
  fetched_at    timestamptz not null default now(),
  payload       jsonb  not null,
  primary key (tournament_id, market, fetched_at)
);
create table tips.simulation_runs (
  id              bigint generated always as identity primary key,
  tournament_id   bigint not null references tips.tournaments on delete cascade,
  created_at      timestamptz not null default now(),
  mode            text not null check (mode in ('refresh_and_simulate','simulate_only')),
  iterations      int  not null,
  matches_played  int  not null,
  odds_fetched_at timestamptz
);
create index simulation_runs_latest_idx on tips.simulation_runs (tournament_id, id desc);
create table tips.simulation_results (
  run_id  bigint not null references tips.simulation_runs on delete cascade,
  user_id uuid   not null references tips.profiles on delete cascade,
  p_win numeric not null, p_top3 numeric not null, expected_points numeric not null,
  primary key (run_id, user_id)
);

alter table tips.odds_cache         enable row level security;   -- no policies: the raw odds are the provider's, so only the simulation reads them
alter table tips.simulation_runs    enable row level security;
alter table tips.simulation_results enable row level security;

create policy read_all on tips.simulation_runs    for select to anon, authenticated using (true);
create policy read_all on tips.simulation_results for select to anon, authenticated using (true);

grant select on tips.simulation_runs, tips.simulation_results to anon, authenticated;
grant all on tips.odds_cache, tips.simulation_runs, tips.simulation_results to service_role;

commit;
