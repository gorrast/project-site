-- One-off for a database created from an earlier tips-schema.sql: lets a signed-in account
-- without a tips profile (made outside /tips sign-up) create its own on first visit.
begin;
create policy create_own on tips.profiles for insert to authenticated
  with check (user_id = (select auth.uid()));
grant insert (user_id, display_name) on tips.profiles to authenticated;
commit;
