-- Run only after the Supabase Auth admin login is deployed and you have signed in with it on
-- every admin page (Blue Bay Cup, Food Expenses, tips). Nothing reads this table any more.
drop table if exists public.admin_credentials;
