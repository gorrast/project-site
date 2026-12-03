# 01: Admin logins for Blue Bay Cup and Food Expenses through Supabase Auth roles

**What to build:** The Blue Bay Cup admin and Food Expenses (Kivra/ICA) admin sign in with a Supabase Auth account instead of the shared username/password table. An account can use an admin area only if its `app_metadata` lists the role for that area (for example `bbc_admin`, `ica`). Being signed in is never enough on its own: anyone can create an account in the same Auth pool. A signed-in account without the role sees "no access", not the data. Password reset and optional MFA come from Supabase Auth.

Decisions already made:

- Roles per area, not clearance levels. Areas do not nest: access to one never implies another.
- Roles live in `app_metadata`, which only the service key can write. Never `user_metadata`: users can edit it.
- The API verifies the Supabase access token sent as a bearer header, then checks the role. The admin routes keep their existing dependency; only what sits behind it changes.
- The Kivra import scripts keep using the service key and do not change.
- A role change takes effect when the token refreshes (within an hour). Acceptable, or look the role up in the database if removal must be instant.

Out of scope: the tips admin login (it moves separately), reading Food Expenses data straight from the browser with role-checking RLS (possible follow-up).

**Blocked by:** None (can start immediately). Roll out after "Confirm email" and the Gmail SMTP are working in Supabase, since reset depends on them.

**Status:** ready-for-agent

- [ ] Assigning a role is a documented one-off step (SQL or a script with the service key); nothing in the UI can grant a role.
- [ ] Blue Bay Cup admin: signing in with an account that has `bbc_admin` reaches the admin panel and every admin route works.
- [ ] Food Expenses: signing in with an account that has `ica` reaches the data and every admin route works.
- [ ] A signed-in account without the role gets 401/403 from every admin route of that area, and the page says so.
- [ ] An account with one area's role cannot use the other area's routes.
- [ ] A role written to `user_metadata` grants nothing.
- [ ] Expired or tampered tokens are rejected.
- [ ] Tests cover the four cases above (role, no role, other area's role, `user_metadata` role) against the real dependency.
- [ ] The old Blue Bay Cup and Food Expenses login endpoints and their cookies are removed.
- [ ] `admin_credentials` and `ADMIN_SESSION_SECRET` are dropped once no login reads them (the tips admin login still does until it moves too).
