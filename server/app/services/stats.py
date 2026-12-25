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
        unique_readers = conn.execute("SELECT COUNT(DISTINCT client_id) FROM views").fetchone()[0]
        feedback_total = conn.execute("SELECT COUNT(*) FROM system_feedback").fetchone()[0]
        daily_view_rows = conn.execute(
            "SELECT substr(viewed_at, 1, 10) AS d, COUNT(*) AS views, "
            "COUNT(DISTINCT client_id) AS readers FROM views GROUP BY d ORDER BY d ASC"
        ).fetchall()
        daily_vote_rows = conn.execute(
            "SELECT substr(updated_at, 1, 10) AS d, "
            "SUM(CASE WHEN vote='up' THEN 1 ELSE 0 END) AS up, "
            "SUM(CASE WHEN vote='down' THEN 1 ELSE 0 END) AS down "
            "FROM votes GROUP BY d ORDER BY d ASC"
        ).fetchall()
        sub_type_rows = conn.execute(
            "SELECT type, COUNT(*) AS n FROM subscriptions GROUP BY type"
        ).fetchall()
        fb_cat_rows = conn.execute(
            "SELECT category, COUNT(*) AS n FROM system_feedback GROUP BY category"
        ).fetchall()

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
                "track": report.get("track") or "",
                "priority": report.get("priority"),
                "charCount": int(report.get("charCount") or 0),
                "readMinutes": int(report.get("readMinutes") or 0),
                "sourceCount": int(report.get("sourceCount") or 0),
                "isUpdated": bool(report.get("isUpdated")),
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
        "analytics": {
            "uniqueReaders": int(unique_readers),
            "feedbackTotal": int(feedback_total),
            "dailyViews": [
                {"date": row["d"], "views": int(row["views"]), "readers": int(row["readers"])}
                for row in daily_view_rows
            ],
            "dailyVotes": [
                {"date": row["d"], "up": int(row["up"] or 0), "down": int(row["down"] or 0)}
                for row in daily_vote_rows
            ],
            "subscriptionsByType": {row["type"]: int(row["n"]) for row in sub_type_rows},
            "feedbackByCategory": {row["category"]: int(row["n"]) for row in fb_cat_rows},
        },
    }
