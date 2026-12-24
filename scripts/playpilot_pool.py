"""
Samples public PlayPilot users and stores their ratings in Supabase (schema "playpilot",
docs/schemas/playpilot-pool.sql), for "For everyone" recommendations on /playpilot.

Run it again to refresh: it re-fetches everyone already stored, drops those who went private
or emptied their ratings, then samples new users until the pool has --target people.

    uv run python scripts/playpilot_pool.py                 # refresh + top up to 400
    uv run python scripts/playpilot_pool.py --target 600    # grow the pool
    uv run python scripts/playpilot_pool.py --no-new        # only refresh
    uv run python scripts/playpilot_pool.py --dry-run out.json   # no Supabase, just a file

Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (from .env.local or .env).

How users are found: atlas.playpilot.tech/api/v1/profiles/ lists profiles, but only about the
first 100 pages of 50 can be fetched (higher pages answer HTTP 400), so the sample is random
within those ~5,000 profiles, not among all PlayPilot users. Ratings come from the same
titles/browse request the site makes, Swedish catalog only, latest --max-rating-pages × 250.
Only the UUID and ratings are stored, never usernames or names.
"""

import argparse
import json
import random
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
from tqdm import tqdm

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

ATLAS = "https://atlas.playpilot.tech/api/v1/"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept": "application/json",
}
LISTING_PAGE_SIZE = 50
RATINGS_PAGE_SIZE = 250


class Blocked(Exception):
    """PlayPilot refused us (403/429 after retries): stop instead of storing a half-empty pool."""


def load_env_file(path: Path) -> None:
    import os

    if not path.exists():
        return
    for raw in path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


class Atlas:
    def __init__(self, pause: float):
        self.pause = pause
        self.session = requests.Session()
        self.session.headers.update(HEADERS)

    def get(self, path: str, **params) -> dict | list | None:
        """JSON, or None for HTTP 400/404 (past the last listing page, or a profile gone)."""
        for attempt in range(4):
            time.sleep(self.pause)
            try:
                res = self.session.get(ATLAS + path, params=params, timeout=60)
            except requests.RequestException as e:
                if attempt == 3:
                    raise
                tqdm.write(f"  network error ({e.__class__.__name__}), retrying")
                time.sleep(2**attempt)
                continue
            if res.status_code in (400, 404):
                return None
            if res.status_code in (403, 429) or res.status_code >= 500:
                if attempt == 3:
                    if res.status_code in (403, 429):
                        raise Blocked(f"HTTP {res.status_code} from {res.url}")
                    res.raise_for_status()
                time.sleep(5 * 2**attempt)
                continue
            res.raise_for_status()
            return res.json()
        return None

    def genre_names(self) -> dict[str, str]:
        data = self.get("genres/browse/", region="se", language="sv-SE") or []
        return {g["slug"]: g["name"] for g in data}

    def listing(self, page: int) -> list[dict] | None:
        data = self.get("profiles/", page_size=LISTING_PAGE_SIZE, page=page)
        return None if data is None else data.get("results", [])

    def last_listing_page(self) -> int:
        """Doubles until a page fails, then halves the gap."""
        lo, hi = 1, 2
        while self.listing(hi) is not None:
            lo, hi = hi, hi * 2
            if hi > 100_000:
                return lo
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if self.listing(mid) is not None:
                lo = mid
            else:
                hi = mid
        return lo

    def ratings(self, uuid: str, max_pages: int) -> list[dict]:
        """Title dicts with this user's score under "score", latest first."""
        out: list[dict] = []
        for page in range(1, max_pages + 1):
            data = self.get(
                "titles/browse/",
                region="se",
                language="sv-SE",
                include_count="true",
                exclude_hidden_titles="true",
                device="desktop",
                rated_by=uuid,
                rating_score_min="1",
                include_ratings_by=uuid,
                page_size=RATINGS_PAGE_SIZE,
                ordering="-rated_at,-score",
                page=page,
            )
            if not data:
                break
            for item in data.get("results", []):
                score = (item.get("rating_scores") or {}).get(uuid)
                if item.get("sid") and isinstance(score, (int, float)) and 1 <= score <= 10:
                    out.append({**item, "score": score})
            if not data.get("next"):
                break
        return out


def streaming_services(item: dict) -> list[str]:
    """Subscription and ad-funded services. Same rule as lib/playpilot/fetchRatings.ts: a
    reseller listing ("Tele2 Play ⎥ Viaplay") is dropped when the service is listed directly."""
    names = [
        p["name"]
        for p in item.get("providers") or []
        if ((p.get("extra_info") or {}).get("category") or "") in ("SVOD", "AVOD")
    ]
    direct = {n.lower() for n in names}
    out: list[str] = []
    for name in dict.fromkeys(names):
        parts = name.split("⎥")
        if len(parts) > 1 and parts[1].strip().lower() in direct:
            continue
        out.append(name)
    return out


def title_row(item: dict, genres: dict[str, str]) -> dict:
    kind = item.get("type")
    return {
        "sid": item["sid"],
        "title": item.get("title") or item.get("original_title") or "Unknown title",
        "type": kind if kind in ("movie", "series") else None,
        "year": item.get("year"),
        "genres": [genres.get(slug, slug) for slug in item.get("genres") or []],
        "streaming": streaming_services(item),
    }


class SupabaseStore:
    def __init__(self):
        load_env_file(PROJECT_ROOT / ".env.local")
        load_env_file(PROJECT_ROOT / ".env")
        from api import admin_client
        from api.clients import fetch_all

        self.db = admin_client().schema("playpilot")
        self.fetch_all = fetch_all

    def existing(self) -> list[str]:
        return [r["uuid"] for r in self.fetch_all(lambda: self.db.table("raters").select("uuid").order("uuid"))]

    def save(self, uuid: str, ratings: list[list], titles: list[dict]) -> None:
        # Titles first, so a stored rater never points at titles that aren't there.
        for i in range(0, len(titles), 500):
            self.db.table("titles").upsert(titles[i : i + 500]).execute()
        self.db.table("raters").upsert(
            {"uuid": uuid, "ratings": ratings, "rating_count": len(ratings), "fetched_at": datetime.now(timezone.utc).isoformat()}
        ).execute()

    def delete(self, uuid: str) -> None:
        self.db.table("raters").delete().eq("uuid", uuid).execute()


class FileStore:
    """--dry-run: the same data in one JSON file, for a look before writing to Supabase."""

    def __init__(self, path: Path):
        self.path = path
        self.data = json.loads(path.read_text()) if path.exists() else {"raters": {}, "titles": {}}

    def existing(self) -> list[str]:
        return list(self.data["raters"])

    def save(self, uuid: str, ratings: list[list], titles: list[dict]) -> None:
        self.data["titles"].update({t["sid"]: t for t in titles})
        self.data["raters"][uuid] = ratings
        self.path.write_text(json.dumps(self.data, ensure_ascii=False))

    def delete(self, uuid: str) -> None:
        self.data["raters"].pop(uuid, None)
        self.path.write_text(json.dumps(self.data, ensure_ascii=False))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--target", type=int, default=400, help="pool size to top up to (default 400)")
    ap.add_argument("--min-ratings", type=int, default=50, help="skip profiles with fewer ratings (default 50)")
    ap.add_argument("--per-page", type=int, default=4, help="most users taken from one listing page (default 4)")
    ap.add_argument("--max-rating-pages", type=int, default=4, help="pages of 250 ratings per user (default 4)")
    ap.add_argument("--pause", type=float, default=0.35, help="seconds before every request (default 0.35)")
    ap.add_argument("--no-refresh", action="store_true", help="don't re-fetch users already stored")
    ap.add_argument("--no-new", action="store_true", help="don't sample new users")
    ap.add_argument("--seed", type=int, help="random seed, for a repeatable sample")
    ap.add_argument("--dry-run", type=Path, metavar="FILE", help="write to this JSON file instead of Supabase")
    args = ap.parse_args(argv)

    rng = random.Random(args.seed)
    atlas = Atlas(args.pause)
    store = FileStore(args.dry_run) if args.dry_run else SupabaseStore()
    started = time.time()
    written_titles: set[str] = set()  # upsert each title once per run

    def fetch_and_save(uuid: str) -> int:
        items = atlas.ratings(uuid, args.max_rating_pages)
        if len(items) < args.min_ratings:
            return len(items)
        fresh = [title_row(i, genres) for i in items if i["sid"] not in written_titles]
        store.save(uuid, [[i["sid"], i["score"]] for i in items], fresh)
        written_titles.update(t["sid"] for t in fresh)
        return len(items)

    existing = store.existing()
    pool = set(existing)
    print(f"{len(existing)} users stored", flush=True)

    try:
        genres = atlas.genre_names()
        if existing and not args.no_refresh:
            for n, uuid in enumerate(tqdm(existing, desc="Refreshing", unit="user"), 1):
                try:
                    count = fetch_and_save(uuid)
                except requests.RequestException as e:
                    tqdm.write(f"  [{n}/{len(existing)}] kept old ratings, fetch failed: {e}")
                    continue
                if count < args.min_ratings:
                    store.delete(uuid)
                    pool.discard(uuid)
                    tqdm.write(f"  [{n}/{len(existing)}] removed: now {count} visible ratings")

        if not args.no_new and len(pool) < args.target:
            last = atlas.last_listing_page()
            print(f"profile listing ends around page {last}; sampling up to {args.target - len(pool)} new users", flush=True)
            with tqdm(total=args.target - len(pool), desc="New users", unit="user") as bar:
                for page in rng.sample(range(1, last + 1), last):
                    if len(pool) >= args.target:
                        break
                    profiles = [
                        p["profile"]
                        for p in atlas.listing(page) or []
                        if (p.get("profile") or {}).get("public_profile")
                        and ((p["profile"].get("counts") or {}).get("ratings") or 0) >= args.min_ratings
                        and p["profile"].get("uuid") not in pool
                    ]
                    for profile in rng.sample(profiles, min(args.per_page, len(profiles))):
                        if len(pool) >= args.target:
                            break
                        uuid = profile["uuid"]
                        try:
                            count = fetch_and_save(uuid)
                        except requests.RequestException as e:
                            tqdm.write(f"  skipped one user, fetch failed: {e}")
                            continue
                        if count >= args.min_ratings:
                            pool.add(uuid)
                            bar.update()
            if len(pool) < args.target:
                print(f"ran out of listing pages at {len(pool)} users; raise --per-page to take more per page", flush=True)
    except Blocked as e:
        print(f"\nPlayPilot refused the requests ({e}). Stopped; everything saved so far is kept.", file=sys.stderr)
        print("Try again later, from another network, or with a longer --pause.", file=sys.stderr)
        return 2

    print(f"done: {len(pool)} users, {len(written_titles)} titles written, {round(time.time() - started)} s", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
