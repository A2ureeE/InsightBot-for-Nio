"""Single-article editing & index-safe deletion with atomic writes and full rollback."""
from __future__ import annotations

import fcntl
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from .. import config, db
from ..errors import ApiError
from . import publisher
from . import reports as reports_service


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _effective_date(entry: Dict[str, Any]) -> str:
    if entry.get("isUpdated") and entry.get("updatedDate"):
        return str(entry["updatedDate"])
    return str(entry.get("date", ""))


def _report_sort_key(entry: Dict[str, Any]) -> tuple:
    return (
        _effective_date(entry),
        1 if entry.get("track") == "daily" else 0,
        str(entry.get("reportDate", "")),
        int(entry.get("sourceCount", 0)),
        str(entry.get("filename", "")),
    )


def _article_key(rid: str) -> str:
    return hashlib.sha256(rid.encode("utf-8")).hexdigest()[:16]


def _content_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]


def _build_index_payload(inventory: Dict[str, Any]) -> Dict[str, Any]:
    index_reports = []
    for entry in inventory["reports"]:
        idx_entry = {k: v for k, v in entry.items() if k != "content"}
        idx_entry["contentHash"] = _content_hash(entry.get("content", ""))
        idx_entry["contentFile"] = f"data/articles/{_article_key(entry['id'])}.json"
        index_reports.append(idx_entry)
    return {
        "generatedAt": inventory.get("generatedAt", ""),
        "totalReports": inventory.get("totalReports", len(index_reports)),
        "dates": inventory.get("dates", []),
        "reports": index_reports,
    }


def _atomic_write_bytes(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=path.name + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        os.replace(tmp_name, path)
    except Exception:
        Path(tmp_name).unlink(missing_ok=True)
        raise


def _today_cst() -> str:
    return datetime.now(timezone(timedelta(hours=8))).date().isoformat()


def resolve(report_id: str):
    inventory = read_json(config.DATA_DIR / "reports.json")
    matches = [r for r in inventory["reports"] if r["id"] == report_id]
    if not matches:
        raise ApiError(404, "unknown_report", "文章不在已发布索引中")
    if len(matches) != 1:
        raise ApiError(409, "duplicate_id", "文章编号重复，请先核对索引")
    item = matches[0]
    root = config.REPORTS_DIR.resolve()
    source = root / item["relPath"]
    if (source.is_symlink() or not source.is_file() or source.resolve() != source
            or not source.is_relative_to(root) or source.suffix != ".md" or source.name != item["filename"]
            or Path(item["relPath"]).is_absolute()):
        raise ApiError(409, "source_unavailable", "找不到对应的 Markdown 原稿，请核对发布目录")
    original = source.read_bytes()
    if original.decode("utf-8").replace("\r\n", "\n") != item["content"]:
        raise ApiError(409, "source_changed", "原稿与网站索引不同步，请先核对后台文件")
    return inventory, item, source, original


def get_article(report_id: str) -> Dict[str, Any]:
    with publisher.publish_lock():
        _, item, _, original = resolve(report_id)
        return dict(item, content=original.decode("utf-8"), revision=digest(original))


def rebuild(item, source, original, content, manifest, today):
    """Run the normal generator on a single, isolated source and its existing diagrams."""
    name = item["filename"]
    overrides = manifest.setdefault("overrides", {})
    key = name if name in overrides or item["id"] not in overrides else item["id"]
    override = overrides.setdefault(key, {})
    old_heading = next((s.strip() for s in item["content"].splitlines() if s.strip().startswith("# ")), "")
    if content.lstrip().splitlines()[0].strip() != old_heading:
        override.pop("title", None)
    override.pop("summary", None)
    override.update(updated=True, updatedDate=today, category=item["category"], track=item["track"],
                    publishedDate=item["publishedDate"], reportDate=item["reportDate"])
    sidecar = source.with_suffix(".meta.json")
    if sidecar.is_symlink():
        raise ApiError(409, "invalid_metadata", "请核对文章元数据")
    metadata = read_json(sidecar) if sidecar.exists() else None
    if metadata is not None:
        if metadata.get("sha256") != digest(original):
            raise ApiError(409, "stale_metadata", "文章版本和元数据不一致")
        metadata.setdefault("editedFrom", digest(original))
        metadata["sha256"] = digest(content.encode())
        # Preserve links when sections move. Ambiguous or renamed sections get no guessed link.
        if "events" in metadata:
            def headings(text):
                return [h for h in re.findall(r"^## (.+)$", text, re.M)
                        if h not in ("今日一览", "本周一览", "本月一览")]
            old = headings(item["content"])
            mapping = dict(zip(old, metadata["events"])) if len(old) == len(metadata["events"]) else {}
            new = headings(content)
            metadata["events"] = [mapping.get(h, "") if old.count(h) == new.count(h) == 1 else "" for h in new]
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        article = work / "reports" / item["relPath"]
        article.parent.mkdir(parents=True, exist_ok=True)
        article.write_text(content, encoding="utf-8")
        if metadata is not None:
            article.with_suffix(".meta.json").write_text(json.dumps(metadata), encoding="utf-8")
        if "](figures/dc-" in content:
            renderer = Path("insight-writer/scripts/render_diagram.py")
            (work / renderer).parent.mkdir(parents=True)
            shutil.copy2(config.RENDER_DIAGRAM_SCRIPT, work / renderer)
            for filename in set(re.findall(r"\]\(figures/(dc-[\w-]+\.svg)\)", content)):
                fig = source.parent / "figures" / filename
                if not fig.is_file() or fig.is_symlink() or fig.parent.is_symlink() or not (config.WEBSITE_DIR / "figures" / filename).is_file():
                    raise ApiError(400, "invalid_figure", "请使用本文已有的图表文件")
                (article.parent / "figures").mkdir(exist_ok=True)
                shutil.copy2(fig, article.parent / "figures")
        data = work / "website/data"
        data.mkdir(parents=True)
        (data / "reports_manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        script = data.parent / "build.py"
        shutil.copy2(config.BUILD_SCRIPT, script)
        build_env = os.environ.copy()
        build_env.pop("DC_REPORTS_DIR", None)
        build_env["DC_BOT_DIR"] = str(config.BOT_ROOT)
        run = subprocess.run([sys.executable, str(script)], capture_output=True, timeout=30, env=build_env)
        if run.returncode:
            raise ApiError(400, "build_failed", "渲染失败，请检查 Markdown、图片与引用。已保留原稿。")
        records = read_json(data / "reports.json")["reports"]
        if len(records) != 1:
            raise ApiError(409, "invalid_build", "构建结果异常，未覆盖原文")
        record = records[0]
        keys = ("id", "filename", "relPath", "date", "publishedDate", "reportDate", "track", "category", "priority", "eventId")
        if (any(record.get(k) != item.get(k) for k in keys) or not record["title"].strip()
                or record["content"] != content or not record["isUpdated"] or record["updatedDate"] != today):
            raise ApiError(409, "invalid_build", "文章标识或更新时间校验失败，已保留原稿")
        return record, metadata


def update_article(report_id: str, revision: str, content: str) -> Dict[str, Any]:
    content = content.removeprefix("\ufeff").replace("\r\n", "\n").replace("\r", "\n")
    lines = content.strip().splitlines()
    if (not lines or not re.fullmatch(r"#\s+\S.*", lines[0]) or not any(x.strip() for x in lines[1:])
            or "\x00" in content or "\ufffd" in content):
        raise ApiError(400, "invalid_markdown", "请上传 UTF-8 Markdown，首行使用 # 标题，并保留正文")
    if len(content.encode()) > config.MAX_BODY_BYTES:
        raise ApiError(413, "too_large", "文章超过上传限制")
    # Use both the admin writer lock and the workflow's release lock.
    with publisher.publish_lock(), config.BUILD_SCRIPT.open("rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        inventory, item, source, original = resolve(report_id)
        if revision != digest(original):
            raise ApiError(409, "version_conflict", "原文已被其他人更新。请先下载当前草稿，再重新载入最新版")
        if content == item["content"]:
            return dict(item, revision=revision, changed=False)
        today = _today_cst()
        data = config.DATA_DIR
        manifest_path = data / "reports_manifest.json"
        manifest = read_json(manifest_path) if manifest_path.is_file() else {}
        try:
            record, meta = rebuild(item, source, original, content, manifest, today)
        except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
            raise ApiError(500, "build_failed", "构建未完成，原文保持不变") from exc
        item.update(record)
        inventory["reports"].sort(key=_report_sort_key, reverse=True)
        inventory["dates"] = sorted({_effective_date(entry) for entry in inventory["reports"]}, reverse=True)
        if inventory["dates"]:
            inventory["generatedAt"] = inventory["dates"][0]

        def dump(value):
            return json.dumps(value, ensure_ascii=False, indent=2)

        files = {source: content, manifest_path: dump(manifest) + "\n"}
        if meta is not None:
            files[source.with_suffix(".meta.json")] = dump(meta) + "\n"
        payload = dump(inventory)
        files[data / "reports.js"] = "window.__DC_REPORTS__ = " + payload + ";\n"
        files[data / "reports.json"] = payload
        index_payload = _build_index_payload(inventory)
        files[data / "reports_index.json"] = json.dumps(index_payload, ensure_ascii=False, separators=(",", ":"))
        art_key = _article_key(item["id"])
        files[data / "articles" / f"{art_key}.json"] = json.dumps(
            {
                "id": item["id"],
                "contentHash": _content_hash(item.get("content", "")),
                "content": item.get("content", ""),
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )
        previous: Dict[Path, Optional[bytes]] = {}
        try:
            for path, text in files.items():
                previous[path] = path.read_bytes() if path.exists() else None
                publisher.atomic_write_text(path, text)
        except OSError as exc:
            for path, old_bytes in reversed(list(previous.items())):
                if old_bytes is None:
                    path.unlink(missing_ok=True)
                elif not path.exists() or path.read_bytes() != old_bytes:
                    _atomic_write_bytes(path, old_bytes)
            reports_service.invalidate_cache()
            raise ApiError(500, "write_failed", "保存失败，已回滚，请保留本地草稿") from exc
        reports_service.invalidate_cache()
        return dict(record, revision=digest(content.encode()), changed=True)


def _analyze_delete_impact(
    inventory: Dict[str, Any],
    item: Dict[str, Any],
    source: Path,
    original: bytes,
) -> Dict[str, Any]:
    reports = inventory["reports"]
    remaining = [r for r in reports if r["id"] != item["id"]]
    find_exact = reports_service.publish_module().find_report_exact
    blockers: List[Dict[str, str]] = []

    if len(remaining) == 0:
        blockers.append({
            "code": "last_report",
            "message": "这是知识库中最后一篇文章，不允许删除（至少保留 1 篇）。",
        })

    # Check daily_metrics.json references
    daily_metrics_refs: List[Dict[str, Any]] = []
    daily_metrics_source_ref = False
    metrics_path = config.DATA_DIR / "daily_metrics.json"
    if metrics_path.is_file():
        try:
            metrics = read_json(metrics_path)
            if isinstance(metrics, dict):
                src_rep = str(metrics.get("sourceReport", "")).strip()
                if src_rep:
                    src_name = Path(src_rep).name
                    norm_src = src_rep
                    for prefix in ("reports/", "DC_Bot_report/"):
                        if norm_src.startswith(prefix):
                            norm_src = norm_src[len(prefix):]
                    if (
                        src_name == item.get("filename")
                        or norm_src == item.get("relPath")
                    ) and find_exact(remaining, src_name) is None:
                        daily_metrics_source_ref = True
                for idx, m_item in enumerate(metrics.get("items") or []):
                    if not isinstance(m_item, dict):
                        continue
                    rm = str(m_item.get("reportMatch", "")).strip()
                    eid = str(m_item.get("eventId") or m_item.get("event_id") or "").strip()
                    hit_by_match = False
                    if rm:
                        hit_before = find_exact(reports, rm)
                        hit_after = find_exact(remaining, rm)
                        hit_by_match = bool(hit_before and hit_before.get("id") == item["id"] and hit_after is None)
                    hit_by_event = bool(
                        eid
                        and item.get("eventId") == eid
                        and item.get("priority") in ("P0", "P1")
                        and not any(
                            r.get("eventId") == eid and r.get("priority") in ("P0", "P1")
                            for r in remaining
                        )
                    )
                    if hit_by_match or hit_by_event:
                        daily_metrics_refs.append({
                            "index": idx,
                            "label": str(m_item.get("label", "")),
                            "value": str(m_item.get("value", "")),
                            "reportMatch": rm or eid,
                        })
        except Exception:
            pass

    if daily_metrics_refs or daily_metrics_source_ref:
        parts = []
        if daily_metrics_refs:
            parts.append(f"{len(daily_metrics_refs)} 张卡片（" + "、".join(f"BOX {r['index'] + 1}" for r in daily_metrics_refs) + "）")
        if daily_metrics_source_ref:
            parts.append("来源报告字段 sourceReport")
        blockers.append({
            "code": "referenced_by_daily_metrics",
            "message": f"该文章正被「首页关键数字」引用（{' 与 '.join(parts)}），请先到首页关键数字更换关联报告后再删除。",
        })

    # Check featured_deep_dives.json references
    featured_refs: List[Dict[str, Any]] = []
    featured_total = 0
    featured_path = config.DATA_DIR / "featured_deep_dives.json"
    if featured_path.is_file():
        try:
            featured = read_json(featured_path)
            if isinstance(featured, dict):
                f_items = [x for x in (featured.get("items") or []) if isinstance(x, dict)]
                featured_total = len(f_items)
                for f_item in f_items:
                    mk = str(f_item.get("match", "")).strip()
                    if not mk:
                        continue
                    hit_before = find_exact(reports, mk)
                    hit_after = find_exact(remaining, mk)
                    if hit_before and hit_before.get("id") == item["id"] and hit_after is None:
                        featured_refs.append({
                            "num": str(f_item.get("num", "")),
                            "brand": str(f_item.get("brand", "")),
                            "match": mk,
                        })
        except Exception:
            pass

    featured_remaining = max(0, featured_total - len(featured_refs))
    can_cleanup_featured = bool(featured_refs) and featured_remaining >= 1
    if featured_refs and featured_remaining == 0:
        blockers.append({
            "code": "referenced_by_featured_last",
            "message": "该文章是「重点深析」中仅存的条目，不能直接清空。请先在重点深析推送中加入其他文章。",
        })

    # Check bulletin eventIds cross-links (non-blocking)
    bulletin_event_refs: List[Dict[str, str]] = []
    event_id = item.get("eventId")
    if event_id and item.get("priority") in ("P0", "P1"):
        for r in remaining:
            eids = r.get("eventIds")
            if isinstance(eids, list) and event_id in eids:
                bulletin_event_refs.append({
                    "id": r["id"],
                    "title": r.get("title", r["id"]),
                    "date": r.get("date", ""),
                })

    # Check direct Markdown links in other articles (non-blocking)
    markdown_link_refs: List[Dict[str, str]] = []
    fname = str(item.get("filename", ""))
    hash_target = f"#/report/{item['id']}"
    for r in remaining:
        body = str(r.get("content", ""))
        if (fname and fname in body) or hash_target in body:
            markdown_link_refs.append({
                "id": r["id"],
                "title": r.get("title", r["id"]),
                "date": r.get("date", ""),
            })

    # Check orphan figures (SVG files only referenced by this article)
    own_figures = set(re.findall(r"\]\(figures/(dc-[\w-]+\.svg)\)", item.get("content", "")))
    orphan_figures: List[str] = []
    if own_figures:
        other_figures = set()
        for r in remaining:
            other_figures.update(re.findall(r"\]\(figures/(dc-[\w-]+\.svg)\)", str(r.get("content", ""))))
        orphan_figures = sorted(own_figures - other_figures)

    # Check SQLite stats
    db_views = db_up = db_down = 0
    try:
        with db.get_conn() as conn:
            db_views = int(conn.execute("SELECT COUNT(*) FROM views WHERE report_id = ?", (item["id"],)).fetchone()[0])
            db_up = int(conn.execute("SELECT COUNT(*) FROM votes WHERE report_id = ? AND vote = 'up'", (item["id"],)).fetchone()[0])
            db_down = int(conn.execute("SELECT COUNT(*) FROM votes WHERE report_id = ? AND vote = 'down'", (item["id"],)).fetchone()[0])
    except Exception:
        pass

    return {
        "id": item["id"],
        "title": item.get("title", item["id"]),
        "filename": item.get("filename", ""),
        "relPath": item.get("relPath", ""),
        "date": item.get("date", ""),
        "priority": item.get("priority"),
        "revision": digest(original),
        "canDelete": len(blockers) == 0,
        "blockers": blockers,
        "dailyMetricsRefs": daily_metrics_refs,
        "dailyMetricsSourceRef": daily_metrics_source_ref,
        "featuredRefs": featured_refs,
        "featuredRemainingCount": featured_remaining,
        "canCleanupFeatured": can_cleanup_featured,
        "bulletinEventRefs": bulletin_event_refs,
        "markdownLinkRefs": markdown_link_refs,
        "dbStats": {"views": db_views, "up": db_up, "down": db_down},
        "orphanFigures": orphan_figures,
    }


def get_delete_impact(report_id: str) -> Dict[str, Any]:
    with publisher.publish_lock():
        inventory, item, source, original = resolve(report_id)
        return _analyze_delete_impact(inventory, item, source, original)


def delete_article(
    report_id: str,
    revision: Optional[str] = None,
    cleanup_featured: bool = False,
) -> Dict[str, Any]:
    with publisher.publish_lock(), config.BUILD_SCRIPT.open("rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        inventory, item, source, original = resolve(report_id)
        if revision and revision != digest(original):
            raise ApiError(409, "version_conflict", "文章已被他人更新，请刷新后重试")

        impact = _analyze_delete_impact(inventory, item, source, original)
        if impact["blockers"]:
            primary = impact["blockers"][0]
            raise ApiError(409, primary["code"], primary["message"], data=impact)

        if impact["featuredRefs"] and not cleanup_featured:
            raise ApiError(
                409,
                "referenced_by_featured",
                "该文章正被「重点深析」引用，请勾选同步移除后再删除。",
                data=impact,
            )

        data = config.DATA_DIR
        remaining = [r for r in inventory["reports"] if r["id"] != item["id"]]
        remaining.sort(key=_report_sort_key, reverse=True)
        inventory["reports"] = remaining
        inventory["totalReports"] = len(remaining)
        inventory["dates"] = sorted({_effective_date(entry) for entry in remaining}, reverse=True)
        inventory["generatedAt"] = inventory["dates"][0] if inventory["dates"] else _today_cst()

        writes: Dict[Path, str] = {}
        deletes: List[Path] = []

        # 1. Reports indexes
        reports_payload = json.dumps(inventory, ensure_ascii=False, indent=2)
        writes[data / "reports.json"] = reports_payload
        writes[data / "reports.js"] = "window.__DC_REPORTS__ = " + reports_payload + ";\n"
        index_payload = _build_index_payload(inventory)
        writes[data / "reports_index.json"] = json.dumps(index_payload, ensure_ascii=False, separators=(",", ":"))

        # 2. Manifest cleanup (publishedDates & overrides)
        manifest_path = data / "reports_manifest.json"
        if manifest_path.is_file():
            manifest = read_json(manifest_path)
            if isinstance(manifest, dict):
                fname = item.get("filename", "")
                rid = item["id"]
                for section_key in ("publishedDates", "overrides"):
                    sec = manifest.get(section_key)
                    if isinstance(sec, dict):
                        sec.pop(fname, None)
                        sec.pop(rid, None)
                writes[manifest_path] = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"

        # 3. Optional featured_deep_dives.json cascade cleanup & renumber
        cleaned_featured = 0
        if cleanup_featured and impact["featuredRefs"]:
            featured_path = data / "featured_deep_dives.json"
            featured_data = read_json(featured_path)
            drop_matches = {ref["match"] for ref in impact["featuredRefs"]}
            kept_items = [
                f_item for f_item in (featured_data.get("items") or [])
                if isinstance(f_item, dict) and str(f_item.get("match", "")).strip() not in drop_matches
            ]
            renumbered = []
            for idx, f_item in enumerate(kept_items, 1):
                entry = dict(f_item)
                entry["num"] = f"{idx:02d}"
                renumbered.append(entry)
            cleaned_featured = len(impact["featuredRefs"])
            featured_payload = {
                "updatedAt": _today_cst(),
                "items": renumbered,
            }
            featured_text = json.dumps(featured_payload, ensure_ascii=False, indent=2) + "\n"
            writes[featured_path] = featured_text
            writes[data / "featured_deep_dives.js"] = "window.__DC_FEATURED__ = " + featured_text.strip() + ";\n"

        # 4. Files to unlink
        art_path = data / "articles" / f"{_article_key(item['id'])}.json"
        if art_path.exists() and not art_path.is_symlink():
            deletes.append(art_path)
        deletes.append(source)
        sidecar = source.with_suffix(".meta.json")
        if sidecar.exists() and not sidecar.is_symlink():
            deletes.append(sidecar)
        for fig_name in impact["orphanFigures"]:
            src_fig = source.parent / "figures" / fig_name
            if src_fig.exists() and not src_fig.is_symlink():
                deletes.append(src_fig)
            web_fig = config.WEBSITE_DIR / "figures" / fig_name
            if web_fig.exists() and not web_fig.is_symlink():
                deletes.append(web_fig)

        # Snapshot bytes for full rollback on any write/unlink error
        all_paths = list(writes.keys()) + [p for p in deletes if p not in writes]
        snapshots: Dict[Path, Optional[bytes]] = {}
        for path in all_paths:
            snapshots[path] = path.read_bytes() if path.exists() else None

        try:
            for path, text in writes.items():
                publisher.atomic_write_text(path, text)
            for path in deletes:
                path.unlink(missing_ok=True)
        except OSError as exc:
            for path, old_bytes in reversed(list(snapshots.items())):
                try:
                    if old_bytes is None:
                        path.unlink(missing_ok=True)
                    elif not path.exists() or path.read_bytes() != old_bytes:
                        _atomic_write_bytes(path, old_bytes)
                except OSError:
                    pass
            reports_service.invalidate_cache()
            raise ApiError(500, "delete_failed", "删除失败，已完整回滚所有文件与索引") from exc

        # Prune empty directories only (never rmtree — preserves drafts in same folder)
        reports_root = config.REPORTS_DIR.resolve()
        for candidate in (source.parent / "figures", source.parent, source.parent.parent):
            try:
                if candidate != reports_root and candidate.is_relative_to(reports_root) and candidate.is_dir():
                    candidate.rmdir()
            except OSError:
                pass

        # Clean SQLite votes & views for this report
        cleaned_db = dict(impact["dbStats"])
        with db.get_conn() as conn:
            conn.execute("DELETE FROM votes WHERE report_id = ?", (item["id"],))
            conn.execute("DELETE FROM views WHERE report_id = ?", (item["id"],))

        reports_service.invalidate_cache()

        return {
            "deleted": True,
            "id": item["id"],
            "title": item.get("title", item["id"]),
            "filename": item.get("filename", ""),
            "totalReports": len(remaining),
            "cleanedFeatured": cleaned_featured,
            "cleanedDbStats": cleaned_db,
        }
