"""鉴权、匿名客户端标识、同源校验与限流。"""

from __future__ import annotations

import re
import secrets
import threading
import time
import uuid
from collections import deque
from urllib.parse import urlsplit

from fastapi import Request, Response

from . import config
from .errors import ApiError

_CLIENT_ID_RE = re.compile(r"^[0-9a-f]{32}$")


class SlidingWindowLimiter:
    def __init__(self, limit: int, window_seconds: float) -> None:
        self._limit = limit
        self._window = window_seconds
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            bucket = self._hits.setdefault(key, deque())
            while bucket and now - bucket[0] > self._window:
                bucket.popleft()
            if len(bucket) >= self._limit:
                raise ApiError(429, "rate_limited", "请求过于频繁，请稍后再试")
            bucket.append(now)


VOTE_LIMITER = SlidingWindowLimiter(limit=60, window_seconds=60)
VIEW_LIMITER = SlidingWindowLimiter(limit=60, window_seconds=60)
SUBSCRIPTION_LIMITER = SlidingWindowLimiter(limit=20, window_seconds=60)
SYSTEM_FEEDBACK_LIMITER = SlidingWindowLimiter(limit=15, window_seconds=60)


def require_admin(request: Request) -> None:
    token = request.headers.get("X-Admin-Token", "")
    if not config.ADMIN_TOKEN or not secrets.compare_digest(token, config.ADMIN_TOKEN):
        raise ApiError(401, "unauthorized", "缺少或无效的 X-Admin-Token")


def client_id_dep(request: Request, response: Response) -> str:
    client_id = request.cookies.get(config.CLIENT_COOKIE, "")
    if not _CLIENT_ID_RE.match(client_id):
        client_id = uuid.uuid4().hex
        response.set_cookie(
            key=config.CLIENT_COOKIE,
            value=client_id,
            max_age=config.COOKIE_MAX_AGE,
            httponly=True,
            samesite="lax",
            secure=config.COOKIE_SECURE,
            path="/",
        )
    return client_id


def require_same_origin(request: Request) -> None:
    host = request.headers.get("host", "").lower()
    candidate = request.headers.get("origin") or request.headers.get("referer")
    if not candidate:
        raise ApiError(403, "forbidden_origin", "缺少 Origin/Referer，拒绝跨站写操作")
    if urlsplit(candidate).netloc.lower() != host:
        raise ApiError(403, "forbidden_origin", "仅允许同源写操作")
