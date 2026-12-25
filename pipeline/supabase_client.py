import os
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))


def load_env_file(path: Path) -> None:
    if not path.exists():
        return

    for raw_line in path.read_text().splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue

        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


load_env_file(PROJECT_ROOT / ".env.local")
load_env_file(PROJECT_ROOT / ".env")

from supabase import Client, create_client

_admin_client: Client | None = None


def admin_client() -> Client:
    global _admin_client
    if _admin_client is None:
        _admin_client = create_client(
            os.environ["NEXT_PUBLIC_SUPABASE_URL"],
            os.environ["SUPABASE_SERVICE_ROLE_KEY"],
        )
    return _admin_client


def upsert_in_batches(client: Client, table: str, rows: list[dict], batch_size: int = 500) -> None:
    for i in range(0, len(rows), batch_size):
        client.schema("fpl").table(table).upsert(rows[i : i + batch_size]).execute()


def fetch_all_rows(
    client: Client,
    table: str,
    select: str = "*",
    filters: list[tuple[str, object]] | None = None,
    page_size: int = 1000,
) -> list[dict]:
    """Pages through an entire fpl.<table> select, since Supabase caps rows per request.

    `filters` is a list of (column, value) pairs applied as `.eq(column, value)`.
    """
    rows: list[dict] = []
    offset = 0
    while True:
        query = client.schema("fpl").table(table).select(select)
        for column, value in filters or []:
            query = query.eq(column, value)
        resp = query.range(offset, offset + page_size - 1).execute()
        rows.extend(resp.data)
        if len(resp.data) < page_size:
            break
        offset += page_size
    return rows


def delete_stale_rows(
    client: Client,
    table: str,
    season: str,
    keep: set[tuple[int, int]],
    in_scope=lambda key: True,
    max_share: float = 1.0,
) -> int:
    """Deletes this season's fpl.<table> rows whose (player_id, fixture) is in scope but not in `keep`.

    Upserts never delete, so rows written under an old assumption (a player's previous club, a
    fixture they no longer have) otherwise live forever. Refuses, without deleting anything, when
    more than `max_share` of the in-scope rows would go: that means `keep` is incomplete.
    """
    existing = fetch_all_rows(client, table, select="player_id,fixture", filters=[("season", season)])
    scoped = [(r["player_id"], r["fixture"]) for r in existing if in_scope((r["player_id"], r["fixture"]))]
    stale: dict[int, list[int]] = {}
    for player_id, fixture in scoped:
        if (player_id, fixture) not in keep:
            stale.setdefault(player_id, []).append(fixture)

    count = sum(len(fixtures) for fixtures in stale.values())
    if scoped and count > max_share * len(scoped):
        raise RuntimeError(f"{table}: refusing to delete {count} of {len(scoped)} rows -- keep set looks incomplete")
    for player_id, fixtures in stale.items():
        client.schema("fpl").table(table).delete().eq("season", season).eq("player_id", player_id).in_(
            "fixture", fixtures
        ).execute()
    return count
