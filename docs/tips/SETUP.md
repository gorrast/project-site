# Setting up /tips

Everything that has to be done by hand, in order. The code is deployed with the site; until step 3 is done, the `/tips` pages show an error instead of data and nothing else on the site is affected.

## 1. Close the ICA tables (before anything else)

In the Supabase SQL editor:

1. Run `docs/schemas/ica-lockdown.sql`. Its last query must return no rows.
2. Open Food Expenses and check that it still loads.
3. Run `docs/schemas/rls-audit.sql` one query at a time and read the comments. `admin_credentials` must not be in the first result.

## 2. Create the tips schema

1. Run `docs/schemas/tips-schema.sql`, then `docs/schemas/tips-stage2.sql`. If you ran an earlier `tips-schema.sql` with Swedish team names, run `docs/schemas/tips-english-only.sql` once instead, then seed again (step 4). Also run `docs/schemas/tips-real-names.sql` once if your profiles still have only a display name (it switches to first name and surname, makes names visible to signed-in users only, and lets accounts made outside /tips sign-up create their profile). Run `docs/schemas/tips-pick-counts.sql` once if `tips.pick_counts` is missing (the leaderboard's prediction progress before the deadline).
2. Project Settings → API → Exposed schemas: add `tips`.

## 3. Email and sign-up

1. **Gmail (the dev account):** turn on 2-Step Verification, then create an app password under Google Account → Security → App passwords. The account is shared with another project, so both send against the same daily limit (about 500 recipients).
2. **Supabase → Authentication → Emails → SMTP Settings** ([link](https://supabase.com/dashboard/project/_/auth/smtp)): turn on custom SMTP. Host `smtp.gmail.com`, port 465, username = the Gmail address, password = the app password, sender email = the same Gmail address, sender name `Tips`.
3. **Authentication → URL Configuration:** site URL `https://wigh.nu`; redirect URLs `https://wigh.nu/tips/**` and `http://localhost:3000/tips/**`.
4. **Authentication → Sign In / Providers**, then click **Email** in the provider list ([link](https://supabase.com/dashboard/project/_/auth/providers?provider=Email)): check that "Confirm email" is on (the default for hosted projects) and set the minimum password length to 8.
5. **Authentication → Emails → Templates** ([link](https://supabase.com/dashboard/project/_/auth/templates)): open "Confirm sign up" and "Reset password" and replace the subject and body of each with the ones at the end of this file.
6. **Authentication → Sign In / Providers:** check that "Allow new users to sign up" is on. Create an account with a Gmail and a Hotmail address (not the sending account), and reset the password of both. Check that the mails are not in spam.

The links use `_` in place of the project; Supabase asks which project to open.

## 4. Create the tournaments

```bash
uv run scripts/tips/seed.py wwc2027     # prints the join code
uv run scripts/tips/seed.py test2023    # optional, for the rehearsal in step 6
```

Both start as drafts, hidden from players. `https://wigh.nu/tips/wwc2027/admin` (an account with the `tips_admin` or `god` role, see step 7) sets the status, join code, deadline, results and bonus answers.

**The 2027 file holds dummy data:** real dates and bracket, but placeholder teams (everyone except Brazil), rankings and kickoff times. After the draw on 11 December, edit `scripts/tips/data/wwc2027.json` and run the seed again. For each team, set the real code, names, `fifa_rank` and `external_refs.fifa_points`, change the matches to the new code, and add `"replaces": "B2"` with the placeholder's code. Do the same in February for the last three. The results sync finds teams by FIFA code, so the code must match ESPN's (`external_refs.espn` overrides it). If the odds API spells a name differently, set `external_refs.odds`.

## 5. GitHub and Vercel

| Where | Name | For |
|---|---|---|
| GitHub secrets | `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NTFY_TOPIC`, `ODDS_API_KEY` | already there for the other workflows |
| Vercel env | `GITHUB_DISPATCH_TOKEN` | the "Recalculate win chances" button. Fine-grained token for this repo, Actions read/write. Expires after at most a year |

The keep-alive cron is in `vercel.json` and needs nothing.

## 6. Rehearsal

Run `test2023` through the real system before inviting anyone. Its matches are in the past, so its deadline is too; open it by hand:

```sql
update tips.tournaments set status = 'active', prediction_deadline = now() + interval '1 hour' where slug = 'test2023';
```

Join with two accounts, predict, and let the hour pass (or set the deadline to `now()`). Then run the "Tips results sync" workflow by hand a few times: each run fills in what the previous one made possible. Run "Tips simulation", enter the bonus answers and archive.

Afterwards remove it, or its result stays in the all-time table. This deletes all its picks and posts:

```sql
begin;
-- In this order: the foreign keys stop a tournament's teams and stages from going while picks point at them.
delete from tips.tournament_participants where tournament_id = (select id from tips.tournaments where slug = 'test2023');
delete from tips.matches where tournament_id = (select id from tips.tournaments where slug = 'test2023');
delete from tips.tournaments where slug = 'test2023';
commit;
```

## 7. Admin accounts

Every admin page (Blue Bay Cup, Food Expenses, tips) signs in with a Supabase Auth account. Access comes from roles in the account's `app_metadata`, which only the service key can change:

| Role | Opens |
|---|---|
| `god` | Everything, but only after a two-step login with an authenticator app |
| `tips_admin` | The tips admin panel |
| `kivra_admin` | Food Expenses |

Blue Bay Cup admin has no role of its own: god only.

1. **Authentication → Multi-Factor:** check that "TOTP (App Authenticator)" is enabled.
2. Give your account its role in the SQL editor (any existing account works, also one made through /tips sign-up):
   ```sql
   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"roles": ["god"]}'
   where email = 'you@example.com';
   ```
   Several roles: `'{"roles": ["tips_admin", "kivra_admin"]}'`. To take a role away, write the list without it.
3. Sign out and in again on the admin page: a role change reaches the browser with the next login (or within the hour, when the session refreshes). The first god sign-in shows a QR code for the authenticator app.
4. After deploying, and after signing in on all three admin pages: run `docs/schemas/drop-admin-credentials.sql` and delete `ADMIN_SESSION_SECRET` in Vercel.

## Running the tests

```bash
uv run --group test python -m unittest discover -s tests/tips -t .   # schema, RLS, API, seed, sync, simulation
node --test "lib/**/*.test.mjs"                                      # standings, pick warnings, redirects
```

The Python tests start their own Postgres from a wheel. They need no Docker, no Supabase CLI and no network, and never read `.env.local`.

## Email templates

The links open a page with a button. Hotmail and other mail scanners open every link in a mail, which would use up a one-time link before the reader clicks it.

**Confirm signup**, subject `Confirm your account`:

```html
<p>Hi! Confirm your account at wigh.nu/tips:</p>
<p><a href="{{ .SiteURL }}/tips/auth/confirm?token_hash={{ .TokenHash }}&type=email">Confirm the account</a></p>
```

**Reset password**, subject `New password`:

```html
<p>Hi! Choose a new password at wigh.nu/tips. If you did not ask for this, ignore this email.</p>
<p><a href="{{ .SiteURL }}/tips/auth/confirm?token_hash={{ .TokenHash }}&type=recovery">Choose a new password</a></p>
```
