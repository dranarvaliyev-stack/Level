"""Who may do what, and how often. Nothing here writes an address or a name to disk."""
from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque
from datetime import date

import jwt
from fastapi import HTTPException, Request

from .config import settings


class Limiter:
    """Sliding window in memory, keyed by a hash whose salt changes every day and is never stored.

    Counts are per process. Behind several workers, put a shared limiter in front as well.
    """

    def __init__(self) -> None:
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.salt, self.day = secrets.token_bytes(16), date.today()

    def who(self, request: Request) -> str:
        if date.today() != self.day:
            self.salt, self.day = secrets.token_bytes(16), date.today()
            self.hits.clear()
        ip = request.client.host if request.client else "?"
        if settings().trust_proxy and (f := request.headers.get("x-forwarded-for")):
            ip = f.split(",")[-1].strip()  # the entry our own proxy added
        return hashlib.blake2b(ip.encode(), key=self.salt, digest_size=12).hexdigest()

    def check(self, request: Request, action: str, limit: int, seconds: int, key: str = "") -> None:
        q = self.hits[f"{action}:{self.who(request)}:{key}"]
        now = time.monotonic()
        while q and q[0] < now - seconds:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(429, "Too many requests. Please try again later.", headers={"Retry-After": str(int(q[0] + seconds - now) + 1)})
        q.append(now)


limiter = Limiter()


def moderator(request: Request) -> str:
    """Name of the moderator, from a personal key or a Supabase session whose role is moderator."""
    limiter.check(request, "auth", 60, 60)
    token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(401, "A moderator key is needed.")
    found = ""
    for pair in settings().moderator_keys.split(","):
        name, _, key = pair.strip().partition(":")
        if key and len(key) >= 16 and hmac.compare_digest(key.encode(), token.encode()):
            found = name
    if found:
        return found
    if settings().supabase_jwt_secret and token.count(".") == 2:
        try:
            c = jwt.decode(token, settings().supabase_jwt_secret, algorithms=["HS256"], audience="authenticated")
            if c.get("app_metadata", {}).get("role") == "moderator":  # set by an administrator, not by the user
                return f"supabase:{c['sub'][:8]}"
        except jwt.InvalidTokenError:
            pass
    raise HTTPException(403, "This key is not valid.")
