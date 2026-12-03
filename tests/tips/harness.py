"""Embedded Postgres with the Supabase parts the tips schema relies on: the three API roles,
auth.users and auth.uid(). Each TipsTestCase test gets a fresh database cloned from a template.

`Client` stands in for supabase-py. It runs the same kind of SQL PostgREST would
(json_populate_recordset, json_agg) under the same roles, so grants, RLS, constraints and
triggers are the real ones. It supports only what this repo's code uses.
"""

import atexit
import json
import tempfile
import unittest
import uuid
from itertools import count
from pathlib import Path
from types import SimpleNamespace

import pgserver
import psycopg
from postgrest.exceptions import APIError
from psycopg import sql

ROOT = Path(__file__).resolve().parents[2]
SCHEMAS = ["tips-schema.sql", "tips-stage2.sql"]

SUPABASE_SHIM = """
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as
  $$ select (nullif(current_setting('request.jwt.claims', true), '')::json->>'sub')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
create table public.admin_credentials (username text, password_hash text, salt text);
grant select on public.admin_credentials to service_role;
"""

_server = None
_names = count()


def _admin_uri(database: str) -> str:
    global _server
    if _server is None:
        tmp = tempfile.TemporaryDirectory(prefix="tips-pg-")
        server = pgserver.get_server(tmp.name, cleanup_mode="stop")
        atexit.register(lambda: (server.cleanup(), tmp.cleanup()))  # stop before deleting the files
        with psycopg.connect(server.get_uri(), autocommit=True) as c:
            c.execute("create database template_tips")
        with psycopg.connect(server.get_uri("template_tips"), autocommit=True) as c:
            c.execute(SUPABASE_SHIM)
            for name in SCHEMAS:
                path = ROOT / "docs" / "schemas" / name
                if path.exists():
                    c.execute(path.read_text())
        _server = server
    return _server.get_uri(database)


def new_database() -> str:
    name = f"tips_{next(_names)}"
    with psycopg.connect(_admin_uri("postgres"), autocommit=True) as c:
        c.execute(f"create database {name} template template_tips")
    return _admin_uri(name)


class Client:
    """`role` is anon, authenticated (with `user`) or service_role."""

    def __init__(self, uri: str, role: str, user: str | None = None, schema: str = "public"):
        self.uri, self.role, self.user, self._schema = uri, role, user, schema

    def schema(self, name: str) -> "Client":
        return Client(self.uri, self.role, self.user, name)

    def table(self, name: str) -> "Query":
        return Query(self, name)

    def rpc(self, name: str, params: dict) -> "Query":
        args = sql.SQL(", ").join(sql.SQL("{} => {}").format(sql.Identifier(k), sql.Literal(v)) for k, v in params.items())
        call = sql.SQL("select to_json({}({}))").format(sql.Identifier(self._schema, name), args)
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=self.run(call)))

    def run(self, statement, params=()):
        try:
            with psycopg.connect(self.uri) as c:
                c.execute(sql.SQL("set local role {}").format(sql.Identifier(self.role)))
                claims = json.dumps({"sub": self.user, "role": self.role}) if self.user else ""
                c.execute("select set_config('request.jwt.claims', %s, true)", (claims,))
                return c.execute(statement, params).fetchone()[0]
        except psycopg.Error as e:
            raise APIError({"message": e.diag.message_primary, "code": e.sqlstate, "details": e.diag.message_detail, "hint": None})


class Query:
    def __init__(self, client: Client, table: str):
        self.client, self.name = client, table
        self.ident = sql.Identifier(client._schema, table)
        self.op, self.columns, self.rows, self.conflict = "select", "*", [], None
        self.where, self.order_by, self.window, self.want = [], [], sql.SQL(""), "many"

    def select(self, columns="*"):
        self.columns = columns
        return self

    def _write(self, op, rows, conflict=None):
        self.op, self.conflict = op, conflict
        self.rows = rows if isinstance(rows, list) else [rows]
        return self

    def insert(self, rows): return self._write("insert", rows)
    def upsert(self, rows, on_conflict): return self._write("upsert", rows, on_conflict)
    def update(self, row): return self._write("update", row)

    def delete(self):
        self.op = "delete"
        return self

    def _filter(self, template, column, value):
        self.where.append(sql.SQL(template).format(sql.Identifier(column), sql.Literal(value)))
        return self

    def eq(self, c, v): return self._filter("{} = {}", c, v)
    def neq(self, c, v): return self._filter("{} <> {}", c, v)
    def lt(self, c, v): return self._filter("{} < {}", c, v)
    def in_(self, c, v): return self._filter("{} = any({})", c, list(v))
    def ilike(self, c, v): return self._filter("{} ilike {}", c, v)

    def is_(self, c, v):
        assert v == "null"
        self.where.append(sql.SQL("{} is null").format(sql.Identifier(c)))
        return self

    def order(self, column, desc=False):
        self.order_by.append(sql.SQL("{} desc" if desc else "{}").format(sql.Identifier(column)))
        return self

    def range(self, start, end):
        self.window = sql.SQL(" limit {} offset {}").format(sql.Literal(end - start + 1), sql.Literal(start))
        return self

    def limit(self, n):
        self.window = sql.SQL(" limit {}").format(sql.Literal(n))
        return self

    def single(self):
        self.want = "one"
        return self

    def _columns(self):
        if self.columns == "*":
            return sql.SQL("*")
        return sql.SQL(", ").join(sql.Identifier(c.strip()) for c in self.columns.split(","))

    def _where(self):
        return sql.SQL(" where ") + sql.SQL(" and ").join(self.where) if self.where else sql.SQL("")

    def statement(self):
        if self.op == "select":
            order = sql.SQL(" order by ") + sql.SQL(", ").join(self.order_by) if self.order_by else sql.SQL("")
            # PostgREST's max-rows setting
            window = self.window if self.window.as_string() else sql.SQL(" limit 1000")
            return sql.SQL("select {} from {}").format(self._columns(), self.ident) + self._where() + order + window, ()
        if self.op == "delete":
            return sql.SQL("delete from {}").format(self.ident) + self._where() + sql.SQL(" returning *"), ()
        names = list(dict.fromkeys(k for row in self.rows for k in row))
        cols = sql.SQL(", ").join(map(sql.Identifier, names))
        if self.op == "update":
            assignments = sql.SQL(", ").join(sql.SQL("{0} = b.{0}").format(sql.Identifier(n)) for n in names)
            return (
                sql.SQL("update {0} t set {1} from json_populate_record(null::{0}, %s) b").format(self.ident, assignments)
                + (sql.SQL(" where ") + sql.SQL(" and ").join(sql.SQL("t.") + w for w in self.where) if self.where else sql.SQL(""))
                + sql.SQL(" returning t.*"),
                (json.dumps(self.rows[0]),),
            )
        statement = sql.SQL("insert into {0} ({1}) select {1} from json_populate_recordset(null::{0}, %s)").format(self.ident, cols)
        if self.op == "upsert":
            keys = [c.strip() for c in self.conflict.split(",")]
            changed = [n for n in names if n not in keys]
            action = sql.SQL("update set ") + sql.SQL(", ").join(
                sql.SQL("{0} = excluded.{0}").format(sql.Identifier(n)) for n in changed
            ) if changed else sql.SQL("nothing")
            statement += sql.SQL(" on conflict ({}) do ").format(sql.SQL(", ").join(map(sql.Identifier, keys))) + action
        return statement + sql.SQL(" returning *"), (json.dumps(self.rows),)

    def execute(self):
        if self.op in ("insert", "upsert") and not self.rows:
            return SimpleNamespace(data=[])
        statement, params = self.statement()
        if self.op == "select":
            statement = sql.SQL("select coalesce(json_agg(t), '[]') from (") + statement + sql.SQL(") t")
        else:
            statement = sql.SQL("with w as (") + statement + sql.SQL(") select coalesce(json_agg(w), '[]') from w")
        data = self.client.run(statement, params)
        if self.want == "one":
            if len(data) != 1:
                raise APIError({"message": f"{len(data)} rows", "code": "PGRST116", "details": None, "hint": None})
            data = data[0]
        return SimpleNamespace(data=data)


class TipsTestCase(unittest.TestCase):
    def setUp(self):
        self.uri = new_database()
        self.pg = psycopg.connect(self.uri, autocommit=True)
        self.addCleanup(self.pg.close)
        self.service = Client(self.uri, "service_role").schema("tips")
        self.anon = Client(self.uri, "anon").schema("tips")

    def user(self, name: str) -> str:
        """Signs up, going through the profile trigger. Returns the user id. A one-word name gets the
        surname "T", so it shows as "Ann T"."""
        uid = str(uuid.uuid4())
        first, _, last = name.partition(" ")
        meta = json.dumps({"first_name": first, "last_name": last or "T"})
        self.pg.execute("insert into auth.users (id, raw_user_meta_data) values (%s, %s)", (uid, meta))
        return uid

    def as_user(self, uid: str) -> Client:
        return Client(self.uri, "authenticated", uid).schema("tips")

    def deadline(self, slug: str, interval: str):
        self.pg.execute(
            "update tips.tournaments set prediction_deadline = now() + %s::interval where slug = %s", (interval, slug)
        )

    def denied(self, action) -> APIError:
        with self.assertRaises(APIError) as caught:
            action()
        return caught.exception
