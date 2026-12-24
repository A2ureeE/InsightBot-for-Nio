"""FastAPI 入口：API 路由 + 同源静态站点托管。"""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import config, db
from .errors import envelope, register_exception_handlers
from .routers import admin, public


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    if not config.ADMIN_TOKEN:
        raise RuntimeError("DC_ADMIN_TOKEN 未设置，拒绝启动")
    db.init_db()
    yield


app = FastAPI(title="DC INSIGHT API", version="1.0.0", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=config.ALLOWED_HOSTS)
register_exception_handlers(app)


@app.middleware("http")
async def static_cache_headers(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/api/") or response.status_code != 200:
        return response
    has_version = "v" in request.query_params
    if path.startswith("/data/articles/") and path.endswith(".json") and has_version:
        response.headers.setdefault("Cache-Control", "public, max-age=31536000, immutable")
    elif (path.endswith((".js", ".css")) and has_version) or path.startswith("/figures/"):
        response.headers.setdefault("Cache-Control", "public, max-age=86400")
    elif path in (
        "/data/reports_index.json",
        "/data/daily_metrics.json",
        "/data/featured_deep_dives.json",
        "/data/reports.json",
    ):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


@app.middleware("http")
async def limit_body_size(request: Request, call_next):
    content_length = request.headers.get("content-length")
    if content_length and content_length.isdigit() and int(content_length) > config.MAX_BODY_BYTES:
        return JSONResponse(
            status_code=413,
            content=envelope(ok=False, message="请求体超过 256KB", error="payload_too_large"),
        )
    return await call_next(request)


@app.get("/api/health")
def health():
    return envelope(data={"status": "ok"})


app.include_router(public.router)
app.include_router(admin.router)
app.mount("/", StaticFiles(directory=str(config.WEBSITE_DIR), html=True), name="website")
