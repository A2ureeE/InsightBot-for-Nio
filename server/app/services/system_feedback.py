"""系统反馈 CRUD 与导出。"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

from .. import config, db
from ..errors import ApiError

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_BJT = timezone(timedelta(hours=8))


def clean_content(raw: str) -> str:
    content = _CONTROL_CHARS_RE.sub("", str(raw or "")).strip()
    if not content:
        raise ApiError(400, "invalid_feedback", "反馈内容不能为空")
    if len(content) > config.MAX_FEEDBACK_LENGTH:
        raise ApiError(
            400,
            "invalid_feedback",
            f"反馈内容不能超过 {config.MAX_FEEDBACK_LENGTH} 字",
        )
    return content


def clean_contact(raw: str) -> str:
    contact = _CONTROL_CHARS_RE.sub("", str(raw or "")).strip()
    if len(contact) > config.MAX_CONTACT_LENGTH:
        raise ApiError(
            400,
            "invalid_contact",
            f"联系方式不能超过 {config.MAX_CONTACT_LENGTH} 字",
        )
    return contact


def _now_bjt() -> str:
    return datetime.now(_BJT).strftime("%Y-%m-%d %H:%M")


def _row_to_item(row: Any) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "category": row["category"],
        "content": row["content"],
        "contact": row["contact"],
        "status": row["status"],
        "createdAt": row["created_at"],
    }


def list_for_client(client_id: str) -> List[Dict[str, Any]]:
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT id, category, content, contact, status, created_at "
            "FROM system_feedback WHERE client_id = ? ORDER BY id DESC",
            (client_id,),
        ).fetchall()
    return [_row_to_item(row) for row in rows]


def add(client_id: str, category: str, content: str, contact: str) -> List[Dict[str, Any]]:
    with db.get_conn() as conn:
        conn.execute(
            "INSERT INTO system_feedback (category, content, contact, status, client_id, created_at) "
            "VALUES (?, ?, ?, 'new', ?, ?)",
            (category, content, contact, client_id, _now_bjt()),
        )
    return list_for_client(client_id)


def remove_for_client(client_id: str, feedback_id: int) -> List[Dict[str, Any]]:
    with db.get_conn() as conn:
        cursor = conn.execute(
            "DELETE FROM system_feedback WHERE id = ? AND client_id = ?",
            (feedback_id, client_id),
        )
        if cursor.rowcount == 0:
            raise ApiError(404, "not_found", "反馈项不存在")
    return list_for_client(client_id)


def list_all(limit: int, offset: int) -> Dict[str, Any]:
    with db.get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) FROM system_feedback").fetchone()[0]
        rows = conn.execute(
            "SELECT id, category, content, contact, status, created_at, client_id "
            "FROM system_feedback ORDER BY id DESC LIMIT ? OFFSET ?",
            (limit, offset),
        ).fetchall()
    return {
        "total": int(total),
        "items": [
            {**_row_to_item(row), "clientId": row["client_id"]} for row in rows
        ],
    }


def delete_by_id(feedback_id: int) -> None:
    with db.get_conn() as conn:
        cursor = conn.execute("DELETE FROM system_feedback WHERE id = ?", (feedback_id,))
        if cursor.rowcount == 0:
            raise ApiError(404, "not_found", "反馈项不存在")


def export_payload() -> Dict[str, Any]:
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT id, category, content, contact, status, created_at "
            "FROM system_feedback ORDER BY id DESC"
        ).fetchall()
    return {
        "exportedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "type": "system_feedback",
        "items": [_row_to_item(row) for row in rows],
    }
