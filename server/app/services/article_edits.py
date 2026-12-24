"""Rebuild one published article without importing other drafts or changing the archive order."""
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

from .. import config
from ..errors import ApiError
from . import publisher


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def resolve(report_id):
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


def get_article(report_id):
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
                if not fig.is_file() or fig.is_symlink() or fig.parent.is_symlink() or not (config.WEBSITE_DIR/"figures"/filename).is_file():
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


def update_article(report_id: str, revision: str, content: str):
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
        today = datetime.now(timezone(timedelta(hours=8))).date().isoformat()
        data = config.DATA_DIR
        manifest_path = data / "reports_manifest.json"
        manifest = read_json(manifest_path) if manifest_path.is_file() else {}
        try:
            record, meta = rebuild(item, source, original, content, manifest, today)
        except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
            raise ApiError(500, "build_failed", "构建未完成，原文保持不变") from exc
        item.update(record)
        def effective_date(entry):
            if entry.get("isUpdated") and entry.get("updatedDate"):
                return str(entry["updatedDate"])
            return str(entry.get("date", ""))

        def report_sort_key(entry):
            return (
                effective_date(entry),
                1 if entry.get("track") == "daily" else 0,
                str(entry.get("reportDate", "")),
                int(entry.get("sourceCount", 0)),
                str(entry.get("filename", "")),
            )

        inventory["reports"].sort(key=report_sort_key, reverse=True)
        inventory["dates"] = sorted({effective_date(entry) for entry in inventory["reports"]}, reverse=True)
        if inventory["dates"]:
            inventory["generatedAt"] = inventory["dates"][0]
        def dump(value):
            return json.dumps(value, ensure_ascii=False, indent=2)
        files = {source: content, manifest_path: dump(manifest)+"\n"}
        if meta is not None:
            files[source.with_suffix(".meta.json")] = dump(meta)+"\n"
        payload = dump(inventory)
        files[data / "reports.js"] = "window.__DC_REPORTS__ = " + payload + ";\n"
        files[data / "reports.json"] = payload
        # Keep compact split index and per-article JSON in lockstep (atomic write & rollback)
        def _article_key(rid: str) -> str:
            return hashlib.sha256(rid.encode("utf-8")).hexdigest()[:16]

        def _content_hash(text: str) -> str:
            return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]

        index_reports = []
        for entry in inventory["reports"]:
            idx_entry = {k: v for k, v in entry.items() if k != "content"}
            idx_entry["contentHash"] = _content_hash(entry.get("content", ""))
            idx_entry["contentFile"] = f"data/articles/{_article_key(entry['id'])}.json"
            index_reports.append(idx_entry)
        index_payload = {
            "generatedAt": inventory.get("generatedAt", ""),
            "totalReports": inventory.get("totalReports", len(index_reports)),
            "dates": inventory.get("dates", []),
            "reports": index_reports,
        }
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
        previous = {}
        try:
            for path, text in files.items():
                previous[path] = path.read_bytes().decode("utf-8") if path.exists() else None
                publisher.atomic_write_text(path, text)
        except OSError as exc:
            for path, text in reversed(list(previous.items())):
                if text is None:
                    path.unlink(missing_ok=True)
                elif not path.exists() or path.read_bytes() != text.encode():
                    publisher.atomic_write_text(path, text)
            raise ApiError(500, "write_failed", "保存失败，已回滚，请保留本地草稿") from exc
        return dict(record, revision=digest(content.encode()), changed=True)
