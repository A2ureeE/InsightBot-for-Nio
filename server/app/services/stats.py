"""赞/踩与访问量聚合。"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from .. import config, db
from . import reports as reports_service


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_feedback(report_id: str, client_id: str) -> Dict[str, Any]:
    with db.get_conn() as conn:
        mine = conn.execute(
            "SELECT vote FROM votes WHERE report_id = ? AND client_id = ?",
            (report_id, client_id),
        ).fetchone()
        up = conn.execute(
            "SELECT COUNT(*) FROM votes WHERE report_id = ? AND vote = 'up'", (report_id,)
        ).fetchone()[0]
        down = conn.execute(
            "SELECT COUNT(*) FROM votes WHERE report_id = ? AND vote = 'down'", (report_id,)
        ).fetchone()[0]
    return {"up": up, "down": down, "myVote": mine["vote"] if mine else None}


def set_vote(report_id: str, client_id: str, vote: Optional[str]) -> Dict[str, Any]:
    with db.get_conn() as conn:
        row = conn.execute(
            "SELECT vote FROM votes WHERE report_id = ? AND client_id = ?",
            (report_id, client_id),
        ).fetchone()
        current = row["vote"] if row else None
        if vote is None or vote == current:
            conn.execute(
                "DELETE FROM votes WHERE report_id = ? AND client_id = ?",
                (report_id, client_id),
            )
        else:
            conn.execute(
                """
                INSERT INTO votes (report_id, client_id, vote, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT (report_id, client_id)
                DO UPDATE SET vote = excluded.vote, updated_at = excluded.updated_at
                """,
                (report_id, client_id, vote, _now_iso()),
            )
    return get_feedback(report_id, client_id)


def record_view(report_id: str, client_id: str) -> int:
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(seconds=config.VIEW_DEDUP_SECONDS)).isoformat()
    with db.get_conn() as conn:
        recent = conn.execute(
            "SELECT 1 FROM views WHERE report_id = ? AND client_id = ? AND viewed_at >= ? LIMIT 1",
            (report_id, client_id, cutoff),
        ).fetchone()
        if not recent:
            conn.execute(
                "INSERT INTO views (report_id, client_id, viewed_at) VALUES (?, ?, ?)",
                (report_id, client_id, now.isoformat()),
            )
        total = conn.execute(
            "SELECT COUNT(*) FROM views WHERE report_id = ?", (report_id,)
        ).fetchone()[0]
    return int(total)


def aggregate() -> Dict[str, Any]:
    reports = reports_service.list_reports()
    with db.get_conn() as conn:
        vote_rows = conn.execute(
            "SELECT report_id, vote, COUNT(*) AS n FROM votes GROUP BY report_id, vote"
        ).fetchall()
        view_rows = conn.execute(
            "SELECT report_id, COUNT(*) AS n FROM views GROUP BY report_id"
        ).fetchall()
        queue = conn.execute("SELECT COUNT(*) FROM subscriptions").fetchone()[0]

    votes = {(row["report_id"], row["vote"]): row["n"] for row in vote_rows}
    views = {row["report_id"]: row["n"] for row in view_rows}

    rows = []
    total_up = total_down = total_views = 0
    for report in reports:
        report_id = report.get("id")
        up = int(votes.get((report_id, "up"), 0))
        down = int(votes.get((report_id, "down"), 0))
        view_count = int(views.get(report_id, 0))
        total_up += up
        total_down += down
        total_views += view_count
        rows.append(
            {
                "id": report_id,
                "title": report.get("title"),
                "category": report.get("category"),
                "date": report.get("date"),
                "up": up,
                "down": down,
                "views": view_count,
            }
        )

    return {
        "totals": {
            "up": total_up,
            "down": total_down,
            "views": total_views,
            "reports": len(rows),
            "queue": int(queue),
        },
        "reports": rows,
    }
