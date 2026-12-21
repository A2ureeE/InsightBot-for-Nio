"""SQLite 连接与 schema 初始化。"""

from __future__ import annotations

import sqlite3
import threading
from contextlib import contextmanager
from typing import Iterator

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS votes (
  report_id  TEXT NOT NULL,
  client_id  TEXT NOT NULL,
  vote       TEXT NOT NULL CHECK (vote IN ('up','down')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (report_id, client_id)
);

CREATE TABLE IF NOT EXISTS views (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id  TEXT NOT NULL,
  client_id  TEXT NOT NULL,
  viewed_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_views_report ON views(report_id, client_id, viewed_at);

CREATE TABLE IF NOT EXISTS subscriptions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  topic      TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('专题研究','专题跟进')),
  status     TEXT NOT NULL DEFAULT 'queued',
  client_id  TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (topic, client_id)
);
"""

_init_lock = threading.Lock()


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(config.DB_PATH), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with _init_lock:
        with get_conn() as conn:
            conn.executescript(SCHEMA)
