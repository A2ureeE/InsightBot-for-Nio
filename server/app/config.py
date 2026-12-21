"""运行期配置：全部通过环境变量注入，默认值面向本机开发。"""

from __future__ import annotations

import os
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent
DC_ROOT = Path(os.environ.get("DC_ROOT", SERVER_DIR.parent)).resolve()

WEBSITE_DIR = DC_ROOT / "website"
REPORTS_DIR = DC_ROOT / "reports"
DATA_DIR = WEBSITE_DIR / "data"
BUILD_SCRIPT = WEBSITE_DIR / "build.py"
PUBLISH_SCRIPT = DC_ROOT / "insight-publisher" / "scripts" / "publish_website.py"

DB_PATH = Path(os.environ.get("DC_DB_PATH", SERVER_DIR / "data" / "dc_insight.db")).resolve()
LOCK_PATH = DB_PATH.parent / ".publish.lock"

ADMIN_TOKEN = os.environ.get("DC_ADMIN_TOKEN", "").strip()

ALLOWED_HOSTS = [
    h.strip()
    for h in os.environ.get("DC_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
    if h.strip()
]

CLIENT_COOKIE = "dc_client_id"
COOKIE_SECURE = os.environ.get("DC_COOKIE_SECURE", "0").strip() == "1"
COOKIE_MAX_AGE = 365 * 24 * 3600

MAX_BODY_BYTES = 256 * 1024
MAX_TOPIC_LENGTH = 100
VIEW_DEDUP_SECONDS = 30 * 60
