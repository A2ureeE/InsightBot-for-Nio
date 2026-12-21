"""订阅队列 CRUD 与导出。"""

from __future__ import annotations

import re
from datetime import date, datetime, timezone
from typing import Any, Dict, List

from .. import config, db
from ..errors import ApiError

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")


def clean_topic(raw: str) -> str:
    topic = _CONTROL_CHARS_RE.sub("", str(raw or "")).strip()
    if not topic:
        raise ApiError(400, "invalid_topic", "课题不能为空")
    if len(topic) > config.MAX_TOPIC_LENGTH:
        raise ApiError(400, "invalid_topic", f"课题长度不能超过 {config.MAX_TOPIC_LENGTH} 字")
    return topic


def _row_to_item(row: Any) -> Dict[str, Any]:
    return {
        "topic": row["topic"],
        "type": row["type"],
        "status": row["status"],
        "createdAt": row["created_at"],
    }


def list_for_client(client_id: str) -> List[Dict[str, Any]]:
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT topic, type, status, created_at FROM subscriptions WHERE client_id = ? ORDER BY id DESC",
            (client_id,),
        ).fetchall()
    return [_row_to_item(row) for row in rows]


def add(client_id: str, topic: str, type_: str) -> List[Dict[str, Any]]:
    with db.get_conn() as conn:
        duplicate = conn.execute(
            "SELECT 1 FROM subscriptions WHERE client_id = ? AND LOWER(topic) = LOWER(?)",
            (client_id, topic),
        ).fetchone()
        if duplicate:
            raise ApiError(409, "duplicate_topic", "该课题已在订阅队列中")
        conn.execute(
            "INSERT INTO subscriptions (topic, type, status, client_id, created_at) VALUES (?, ?, 'queued', ?, ?)",
            (topic, type_, client_id, date.today().isoformat()),
        )
    return list_for_client(client_id)


def remove(client_id: str, topic: str) -> List[Dict[str, Any]]:
    with db.get_conn() as conn:
        cursor = conn.execute(
            "DELETE FROM subscriptions WHERE client_id = ? AND LOWER(topic) = LOWER(?)",
            (client_id, topic),
        )
        if cursor.rowcount == 0:
            raise ApiError(404, "not_found", "订阅项不存在")
    return list_for_client(client_id)


def list_all(limit: int, offset: int) -> Dict[str, Any]:
    with db.get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) FROM subscriptions").fetchone()[0]
        rows = conn.execute(
            "SELECT id, topic, type, status, created_at, client_id FROM subscriptions ORDER BY id DESC LIMIT ? OFFSET ?",
            (limit, offset),
        ).fetchall()
    return {
        "total": int(total),
        "items": [
            {**_row_to_item(row), "id": row["id"], "clientId": row["client_id"]} for row in rows
        ],
    }


def delete_by_id(subscription_id: int) -> None:
    with db.get_conn() as conn:
        cursor = conn.execute("DELETE FROM subscriptions WHERE id = ?", (subscription_id,))
        if cursor.rowcount == 0:
            raise ApiError(404, "not_found", "订阅项不存在")


def export_payload() -> Dict[str, Any]:
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT topic, type, status, created_at FROM subscriptions ORDER BY id DESC"
        ).fetchall()
    return {
        "exportedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "type": "subscription_queue",
        "items": [_row_to_item(row) for row in rows],
    }
