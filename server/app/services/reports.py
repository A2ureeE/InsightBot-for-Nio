"""读取 website/data/reports.json，并复用 publish_website.py 的匹配与枚举常量。"""

from __future__ import annotations

import importlib.util
import json
import threading
from typing import Any, Dict, List, Optional

from .. import config

_cache: Dict[str, Any] = {"mtime": None, "data": None}
_cache_lock = threading.Lock()
_publish_module: Any = None
_module_lock = threading.Lock()

META_KEYS = (
    "id",
    "filename",
    "relPath",
    "date",
    "publishedDate",
    "reportDate",
    "priority",
    "isUpdated",
    "updatedDate",
    "title",
    "summary",
    "category",
    "track",
    "readMinutes",
    "charCount",
    "sourceCount",
)


def publish_module() -> Any:
    """按路径加载 insight-publisher/scripts/publish_website.py（仅导入，不执行 main）。"""
    global _publish_module
    with _module_lock:
        if _publish_module is None:
            spec = importlib.util.spec_from_file_location("publish_website", config.PUBLISH_SCRIPT)
            if spec is None or spec.loader is None:
                raise RuntimeError(f"无法加载发布脚本: {config.PUBLISH_SCRIPT}")
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            _publish_module = module
        return _publish_module


def load_reports_data() -> Dict[str, Any]:
    path = config.DATA_DIR / "reports.json"
    mtime = path.stat().st_mtime
    with _cache_lock:
        if _cache["data"] is not None and _cache["mtime"] == mtime:
            return _cache["data"]
    data = json.loads(path.read_text(encoding="utf-8"))
    with _cache_lock:
        _cache["mtime"] = mtime
        _cache["data"] = data
    return data


def list_reports() -> List[Dict[str, Any]]:
    reports = load_reports_data().get("reports", [])
    return reports if isinstance(reports, list) else []


def list_reports_meta() -> List[Dict[str, Any]]:
    return [{key: report.get(key) for key in META_KEYS} for report in list_reports()]


def report_exists(report_id: str) -> bool:
    return any(report.get("id") == report_id for report in list_reports())


def find_report_exact(keyword: str) -> Optional[Dict[str, Any]]:
    return publish_module().find_report_exact(list_reports(), keyword)
