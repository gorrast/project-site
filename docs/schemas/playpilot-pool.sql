-- ============================================================
-- PlayPilot pool — schema "playpilot"
-- Run once in the Supabase SQL editor.
-- Then add "playpilot" under Project Settings -> API -> Exposed schemas,
-- so the service key can reach it through the API.
--
-- Ratings by sampled PlayPilot users, filled by scripts/playpilot_pool.py and read by
-- app/api/playpilot/everyone/route.ts to recommend titles for everyone compared.
-- Only the PlayPilot UUID is kept, never usernames or names. Still other people's
-- ratings, so: no policies and no grants for anon/authenticated. Service role only.
-- ============================================================

begin;

create schema playpilot;

-- One row per title any sampled user has rated, as shown in PlayPilot's Swedish catalog.
create table playpilot.titles (
  sid        text primary key,
  title      text not null,
  type       text check (type in ('movie', 'series')),
  year       int,
  genres     text[] not null default '{}',
  streaming  text[] not null default '{}',  -- subscription and ad-funded services in Sweden
  updated_at timestamptz not null default now()
);

-- One row per sampled user. ratings: [[sid, score], ...], their latest ratings first.
create table playpilot.raters (
  uuid         uuid primary key,
  ratings      jsonb not null check (jsonb_typeof(ratings) = 'array'),
  rating_count int not null,
  fetched_at   timestamptz not null default now()
);

alter table playpilot.titles enable row level security;
alter table playpilot.raters enable row level security;

revoke all on schema playpilot from anon, authenticated;
grant usage on schema playpilot to service_role;
grant all on all tables in schema playpilot to service_role;

commit;

-- Must return no rows.
select 'policy' as kind, tablename as object, roles::text as detail
from pg_policies where schemaname = 'playpilot'
union all
select 'grant', table_name, grantee || ' ' || privilege_type
from information_schema.role_table_grants
where table_schema = 'playpilot' and grantee in ('anon', 'authenticated');
