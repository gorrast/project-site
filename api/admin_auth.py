"""Admin access through Supabase Auth roles.

An account's roles live in `app_metadata.roles` (only the service key can write it; `user_metadata`
is user-editable and never trusted). `god` passes every admin check but only with a two-step login
(`aal2`). Each area also accepts its own role: `tips_admin`, `kivra_admin`. Blue Bay Cup has none.

The access token comes from the `Authorization: Bearer` header, or else from the session cookie that
@supabase/ssr's browser client writes, so the admin pages' plain fetch() calls need no changes.
That cookie is SameSite=Lax, which keeps other sites from sending it with a POST.
"""

import base64
import json
import os
from typing import Callable, Optional
from urllib.parse import urlsplit

from fastapi import HTTPException, Request

from .clients import anon_client

GOD = "god"


def _session_cookie_name() -> str:
    # Same as supabase-js: sb-<first label of the Supabase host>-auth-token
    host = urlsplit(os.environ["NEXT_PUBLIC_SUPABASE_URL"]).hostname or ""
    return f"sb-{host.split('.')[0]}-auth-token"


def _token_from_cookie(request: Request) -> Optional[str]:
    name = _session_cookie_name()
    if name in request.cookies:
        raw = request.cookies[name]
    else:  # large sessions are split into name.0, name.1, ...
        chunks, i = [], 0
        while f"{name}.{i}" in request.cookies:
            chunks.append(request.cookies[f"{name}.{i}"])
            i += 1
        raw = "".join(chunks)
    if not raw:
        return None
    try:
        if raw.startswith("base64-"):
            raw = base64.urlsafe_b64decode(raw[7:] + "=" * (-len(raw[7:]) % 4)).decode()
        return json.loads(raw).get("access_token")
    except (ValueError, AttributeError):
        return None


def access_token(request: Request) -> Optional[str]:
    header = request.headers.get("authorization", "")
    if header.startswith("Bearer "):
        return header.removeprefix("Bearer ")
    return _token_from_cookie(request)


def verify_claims(token: str) -> dict:
    """The token's claims once Supabase Auth has vouched for it. Raises on a bad or expired token."""
    response = anon_client().auth.get_claims(jwt=token)
    if not response:
        raise ValueError("no claims")
    return dict(response["claims"])


def signed_in_claims(request: Request) -> Optional[dict]:
    """Claims of a valid session, or None when there is none or it does not verify."""
    token = access_token(request)
    if not token:
        return None
    try:
        return verify_claims(token)
    except Exception:
        return None


def roles(claims: dict) -> list[str]:
    return (claims.get("app_metadata") or {}).get("roles") or []


def has_access(claims: dict, role: str) -> bool:
    """`role`, or god with a two-step login. `require_role(GOD)` is god only."""
    if GOD in roles(claims):
        return claims.get("aal") == "aal2"
    return role != GOD and role in roles(claims)


def require_role(role: str) -> Callable[[Request], str]:
    """FastAPI dependency: `role`, or god with a two-step login. Returns the account's email (or id)."""

    def _dependency(request: Request) -> str:
        claims = signed_in_claims(request)
        if claims is None:
            raise HTTPException(status_code=401, detail="Sign in to continue")
        if not has_access(claims, role):
            detail = "Two-step login required" if GOD in roles(claims) else "This account has no access here"
            raise HTTPException(status_code=403, detail=detail)
        return claims.get("email") or claims.get("sub", "")

    return _dependency
