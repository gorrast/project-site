import os
from typing import Callable, Optional

from postgrest import SyncPostgrestClient
from supabase import Client, create_client

_anon_client: Optional[Client] = None
_admin_client: Optional[Client] = None


def anon_client() -> Client:
    global _anon_client
    if _anon_client is None:
        _anon_client = create_client(
            os.environ["NEXT_PUBLIC_SUPABASE_URL"],
            os.environ["NEXT_PUBLIC_SUPABASE_ANON_KEY"],
        )
    return _anon_client


def admin_client() -> Client:
    global _admin_client
    if _admin_client is None:
        _admin_client = create_client(
            os.environ["NEXT_PUBLIC_SUPABASE_URL"],
            os.environ["SUPABASE_SERVICE_ROLE_KEY"],
        )
    return _admin_client


def user_client(access_token: str, schema: str) -> SyncPostgrestClient:
    """Acts as the signed-in user behind `access_token`, so RLS applies. A new client per request:
    the shared clients above must never carry a user's token."""
    return SyncPostgrestClient(
        f"{os.environ['NEXT_PUBLIC_SUPABASE_URL']}/rest/v1",
        schema=schema,
        headers={"apikey": os.environ["NEXT_PUBLIC_SUPABASE_ANON_KEY"], "Authorization": f"Bearer {access_token}"},
    )


def fetch_all(build_query: Callable[[], object], page_size: int = 1000) -> list[dict]:
    """PostgREST caps unfiltered selects around ~1000 rows; page through with
    .range() until a short page signals the end."""
    rows: list[dict] = []
    offset = 0
    while True:
        page = build_query().range(offset, offset + page_size - 1).execute().data
        rows.extend(page)
        if len(page) < page_size:
            return rows
        offset += page_size
