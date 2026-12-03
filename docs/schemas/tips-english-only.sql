-- One-off for a database created from the earlier tips-schema.sql, which had
-- Swedish and English team names. Keeps the English one as `name`.
-- Afterwards, run `uv run scripts/tips/seed.py wwc2027` again to pick up the English tournament name.
begin;
alter table tips.teams drop column name_sv;
alter table tips.teams rename column name_en to name;
commit;
