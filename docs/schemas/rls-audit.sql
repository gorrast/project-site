-- Read-only. Run in the Supabase SQL editor before enabling sign-ups for /tips.
-- Lists what `anon` (any visitor) and `authenticated` (anyone with an account)
-- can reach in every schema except Supabase's own.

-- 1. Tables without row level security that either role holds a grant on.
--    Anything listed here is fully open to whoever the grant names.
--    admin_credentials must NOT appear. If it does:
--      alter table public.admin_credentials enable row level security;
--      revoke all on public.admin_credentials from anon, authenticated;
--    (admin_auth.py reads it with the service key, so nothing breaks.)
select n.nspname as schema, c.relname as "table",
       string_agg(distinct g.grantee || ': ' || g.privilege_type, ', ') as open_to
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join information_schema.role_table_grants g
  on g.table_schema = n.nspname and g.table_name = c.relname and g.grantee in ('anon', 'authenticated', 'PUBLIC')
where c.relkind in ('r', 'p') and not c.relrowsecurity
  and n.nspname not in ('auth', 'storage', 'realtime', 'vault', 'extensions', 'graphql', 'graphql_public',
                        'net', 'cron', 'pgbouncer', 'supabase_functions', 'pg_catalog', 'information_schema')
group by 1, 2 order by 1, 2;

-- 2. Policies that apply to `authenticated` or to everyone. Before sign-up this
--    role was only ever you, so check each one still makes sense for a stranger.
select schemaname, tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where roles && array['authenticated', 'public', 'anon']::name[]
  and schemaname not in ('auth', 'storage', 'realtime')
order by schemaname, tablename, policyname;

-- 3. Views without security_invoker run as their owner and skip RLS on the
--    tables underneath. Materialized views cannot have RLS at all.
select n.nspname as schema, c.relname as view, c.relkind, c.reloptions
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('v', 'm')
  and n.nspname not in ('auth', 'storage', 'realtime', 'vault', 'extensions', 'graphql', 'graphql_public',
                        'net', 'cron', 'pgbouncer', 'supabase_functions', 'pg_catalog', 'information_schema')
  and (c.relkind = 'm' or not coalesce(c.reloptions::text, '') ~ 'security_invoker=(true|on|1)')
  and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))
order by 1, 2;

-- 4. security definer functions that either role may call run with their
--    owner's rights.
select n.nspname as schema, p.proname as function
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where p.prosecdef
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
  and n.nspname not in ('auth', 'storage', 'realtime', 'vault', 'extensions', 'graphql', 'graphql_public',
                        'net', 'cron', 'pgbouncer', 'supabase_functions', 'pg_catalog', 'information_schema')
order by 1, 2;
