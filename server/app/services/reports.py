"""读取 website/data/reports.json，并复用 publish_website.py 的匹配与枚举常量。"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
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
    "eventId",
    "eventIds",
)

OPTIONAL_META_KEYS = ("eventId", "eventIds")


def article_key(report_id: str) -> str:
    return hashlib.sha256(report_id.encode("utf-8")).hexdigest()[:16]


def content_hash(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()[:12]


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


def invalidate_cache() -> None:
    with _cache_lock:
        _cache["mtime"] = None
        _cache["data"] = None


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
    result: List[Dict[str, Any]] = []
    for report in list_reports():
        meta = {key: report.get(key) for key in META_KEYS if key not in OPTIONAL_META_KEYS or key in report}
        if "id" in report:
            content = report.get("content", "")
            meta["contentHash"] = content_hash(content)
            meta["contentFile"] = f"data/articles/{article_key(report['id'])}.json"
        result.append(meta)
    return result


def _plain_snippet(content: str, query: str) -> str:
    """Extract a short plain-text snippet around the first case-insensitive match."""
    idx = content.lower().find(query.lower())
    if idx < 0:
        return ""
    start = max(0, idx - 36)
    end = min(len(content), idx + len(query) + 64)
    raw = content[start:end]
    cleaned = re.sub(r"\[UPDATED(?:\s+\d{4}-\d{2}-\d{2})?\]", "", raw)
    cleaned = re.sub(r"<sup>.*?</sup>", "", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"[#>*_`|]+", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if start > 0 and cleaned:
        cleaned = "…" + cleaned
    if end < len(content) and cleaned:
        cleaned = cleaned + "…"
    return cleaned


def search_reports(query: str, limit: int = 50) -> Dict[str, Any]:
    q = query.strip()
    if not q:
        return {"query": "", "total": 0, "matches": []}
    ql = q.lower()
    meta_hits: List[Dict[str, Any]] = []
    body_hits: List[Dict[str, Any]] = []
    for report in list_reports():
        title = str(report.get("title", ""))
        summary = str(report.get("summary", ""))
        category = str(report.get("category", ""))
        filename = str(report.get("filename", ""))
        content = str(report.get("content", ""))
        in_meta = (
            ql in title.lower()
            or ql in summary.lower()
            or ql in category.lower()
            or ql in filename.lower()
        )
        in_body = ql in content.lower()
        if not in_meta and not in_body:
            continue
        item: Dict[str, Any] = {
            "id": report.get("id", ""),
            "title": title,
            "category": category,
            "date": report.get("date", ""),
            "publishedDate": report.get("publishedDate", ""),
            "updatedDate": report.get("updatedDate", ""),
            "isUpdated": bool(report.get("isUpdated")),
            "priority": report.get("priority"),
            "track": report.get("track", ""),
        }
        if not in_meta and in_body:
            snippet = _plain_snippet(content, q)
            if snippet:
                item["snippet"] = snippet
            body_hits.append(item)
        else:
            meta_hits.append(item)
    ordered = meta_hits + body_hits
    return {"query": q, "total": len(ordered), "matches": ordered[:limit]}


def report_exists(report_id: str) -> bool:
    return any(report.get("id") == report_id for report in list_reports())


def find_report_exact(keyword: str) -> Optional[Dict[str, Any]]:
    return publish_module().find_report_exact(list_reports(), keyword)
