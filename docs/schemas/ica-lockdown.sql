-- Run once in the Supabase SQL editor BEFORE enabling sign-ups for /tips.
--
-- ica-schema.sql used to give every `authenticated` user full access to the
-- grocery tables. That was harmless while nobody could sign up. The FastAPI
-- router (api/ica_tracking.py) and the importer use the service key, so
-- nothing in the app depends on these policies or grants.

begin;

drop policy if exists authenticated_all on ica.products;
drop policy if exists authenticated_all on ica.receipts;
drop policy if exists authenticated_all on ica.receipt_lines;

revoke all on all tables    in schema ica from anon, authenticated;
revoke all on all sequences in schema ica from anon, authenticated;
revoke usage on schema ica from anon, authenticated;
alter default privileges in schema ica revoke all on tables from anon, authenticated;

commit;

-- Must return no rows.
select 'policy' as kind, tablename as object, roles::text as detail
from pg_policies where schemaname = 'ica'
union all
select 'grant', table_name, grantee || ' ' || privilege_type
from information_schema.role_table_grants
where table_schema = 'ica' and grantee in ('anon', 'authenticated');
