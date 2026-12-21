"""统一响应包与异常处理。"""

from __future__ import annotations

from typing import Any, Optional

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


def envelope(
    data: Any = None,
    message: str = "",
    error: Optional[str] = None,
    ok: bool = True,
    mode: str = "remote",
) -> dict:
    return {"ok": ok, "mode": mode, "data": data, "message": message, "error": error}


class ApiError(Exception):
    def __init__(self, status_code: int, error: str, message: str = "", data: Any = None):
        super().__init__(message or error)
        self.status_code = status_code
        self.error = error
        self.message = message
        self.data = data


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _handle_api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=envelope(ok=False, data=exc.data, message=exc.message, error=exc.error),
        )

    @app.exception_handler(RequestValidationError)
    async def _handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=400,
            content=envelope(
                ok=False,
                data=exc.errors(),
                message="请求参数校验失败",
                error="invalid_request",
            ),
        )

    @app.exception_handler(StarletteHTTPException)
    async def _handle_http_exception(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=envelope(ok=False, message=str(exc.detail), error=f"http_{exc.status_code}"),
        )
