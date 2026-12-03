-- One-off for a database created from an earlier tips-schema.sql (display names instead of
-- first name and surname). Safe to run whether or not tips-profile-setup.sql was run before.
-- Existing profiles are split at the first space; a name without one gets the surname "-".
-- Fix those on /tips/account afterwards.
begin;

alter table tips.profiles add column first_name text, add column last_name text;
update tips.profiles set
  first_name = split_part(btrim(display_name), ' ', 1),
  last_name  = coalesce(nullif(btrim(substr(btrim(display_name), length(split_part(btrim(display_name), ' ', 1)) + 1)), ''), '-');
alter table tips.profiles
  alter column first_name set not null,
  alter column last_name set not null,
  add check (first_name = btrim(first_name) and char_length(first_name) between 1 and 40),
  add check (last_name = btrim(last_name) and char_length(last_name) between 1 and 40),
  drop constraint if exists profiles_display_name_check;
drop index tips.profiles_display_name_key;

create function tips.set_display_name() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.display_name := new.first_name || ' ' || new.last_name;
  return new;
end $$;
create trigger set_display_name before insert or update on tips.profiles
  for each row execute function tips.set_display_name();
update tips.profiles set first_name = first_name;  -- fills display_name through the trigger

create or replace function tips.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.raw_user_meta_data ? 'first_name' and new.raw_user_meta_data ? 'last_name' then
    insert into tips.profiles (user_id, first_name, last_name)
    values (new.id, btrim(new.raw_user_meta_data->>'first_name'), btrim(new.raw_user_meta_data->>'last_name'));
  end if;
  return new;
end $$;

drop policy read_all on tips.profiles;
create policy read_signed_in on tips.profiles for select to authenticated using (true);
drop policy if exists create_own on tips.profiles;
create policy create_own on tips.profiles for insert to authenticated
  with check (user_id = (select auth.uid()));

revoke select, insert, update on tips.profiles from anon;
revoke insert, update on tips.profiles from authenticated;
grant insert (user_id, first_name, last_name) on tips.profiles to authenticated;
grant update (first_name, last_name) on tips.profiles to authenticated;

commit;
