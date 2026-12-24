#!/usr/bin/env python3
"""Parse all Markdown reports in ../reports into website/data/reports.json and reports.js."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import runpy
import re
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path(__file__).resolve().parent / "data"


def resolve_reports_dir(cli_reports_dir: str = "") -> Path:
    if cli_reports_dir.strip():
        return Path(cli_reports_dir).resolve()
    env_dir = os.environ.get("DC_REPORTS_DIR", "").strip()
    if env_dir:
        return Path(env_dir).resolve()
    local_reports = ROOT / "reports"
    if local_reports.is_dir():
        return local_reports.resolve()
    return (ROOT.parent / "DC_Bot_report").resolve()


def resolve_render_diagram_script() -> Path | None:
    candidates: list[Path] = []
    env_bot = os.environ.get("DC_BOT_DIR", "").strip()
    if env_bot:
        candidates.append(Path(env_bot).resolve() / "insight-writer/scripts/render_diagram.py")
    candidates.extend(
        [
            ROOT / "insight-writer/scripts/render_diagram.py",
            ROOT.parent / "DC_Bot/insight-writer/scripts/render_diagram.py",
            Path.home() / ".agents/skills/insight-writer/scripts/render_diagram.py",
        ]
    )
    for c in candidates:
        if c.is_file():
            return c
    return None


REPORTS_DIR = resolve_reports_dir()
UPDATED_TAG_RE = re.compile(r"\[UPDATED(?:\s+(\d{4}-\d{2}-\d{2}))?\]")


PERIODIC_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    (("技术洞察月报", "月度报告", "月报"), "技术洞察月报"),
    (("技术洞察周报", "每周报告", "周报"), "技术洞察周报"),
    (("技术洞察季报", "季度报告", "季报"), "技术洞察季报"),
    (("技术洞察年报", "年度报告", "年报"), "技术洞察年报"),
    (("技术洞察日报", "每日报告", "日报"), "技术洞察日报"),
)

TOPIC_RULES: tuple[tuple[tuple[str, ...], str, str], ...] = (
    (("车载健康", "健康监测", "生命体征", "儿童遗留"), "车载健康专题", "health"),
    (("单芯片", "舱驾一体", "高通", "QCM", "NPU", "芯片", "SoC", "BPU", "UFS", "存储", "征程", "星空"), "芯片与舱驾", "soc"),
    (("S-CORE", "Eclipse", "鸿蒙座舱", "HarmonySpace", "中间件", "MB.OS", "AIOS", "OS"), "OS与中间件", "os"),
    (
        (
            "星火", "OpenAI", "GPT", "大模型", "后训练", "端侧模型",
            "豆包", "火山引擎", "语音模型", "语音助手", "Claude", "Anthropic",
            "Mistral", "Voxtral", "Gemini", "DeepSeek", "Kimi", "Agent",
            "Muse", "多模态", "端云双擎", "端侧",
        ),
        "端侧与大模型",
        "ai",
    ),
    (("OTA", "问界", "仰望", "小米", "领克", "新车", "奔驰", "大众", "东风奕派", "岚图", "蔚来", "国标"), "整车与OTA", "oem"),
)


def classify_report(rel_path: str, title: str) -> tuple[str, str]:
    """Return (category_zh, track_id). Only periodic reports map to 'daily'."""
    text = f"{rel_path} {title}"
    for keywords, label in PERIODIC_RULES:
        if any(k in text for k in keywords):
            return label, "daily"
    for keywords, label, track_id in TOPIC_RULES:
        if any(k in text for k in keywords):
            return label, track_id
    # Never fall back to "daily" (周期简讯) for non-periodic topic reports
    return "技术洞察", "ai"


def strip_md_inline(text: str) -> str:
    text = UPDATED_TAG_RE.sub("", text)
    text = re.sub(r"<sup>.*?</sup>", "", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"[*_`#>]+", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def extract_title_and_summary(md: str, fallback: str) -> tuple[str, str]:
    title = fallback
    summary_parts: list[str] = []
    lines = md.splitlines()

    for line in lines:
        s = line.strip()
        if s.startswith("# "):
            title = strip_md_inline(s[2:])
            break

    # Prefer "> **今日速览**" blockquote if present
    for line in lines:
        s = line.strip()
        if s.startswith(">"):
            cleaned = strip_md_inline(s.lstrip("> "))
            cleaned = re.sub(r"^(?:今日速览|今日导语|本周导语|本月导语|核心要闻|导读)[：:\s]*", "", cleaned)
            if len(cleaned) >= 24:
                return title, cleaned[:160] + ("…" if len(cleaned) > 160 else "")

    # Otherwise grab the first substantial paragraph
    for line in lines:
        s = line.strip()
        if not s or s.startswith("#") or s.startswith("![") or s.startswith("*") or s.startswith("|") or s.startswith("-"):
            continue
        cleaned = strip_md_inline(s)
        if len(cleaned) >= 30 and not cleaned.startswith("以下为"):
            summary_parts.append(cleaned)
            break

    summary = " ".join(summary_parts) if summary_parts else "数字座舱技术洞察与工程边界分析。"
    if len(summary) > 150:
        summary = summary[:150].rstrip("，。；、 ") + "…"
    return title, summary


def make_id(rel_path: str) -> str:
    stem = Path(rel_path).stem
    # Safe deterministic slug keeping ASCII and Chinese
    slug = re.sub(r"[^\w\u4e00-\u9fff-]+", "-", stem).strip("-")
    return slug.lower()


def load_manifest() -> tuple[dict, dict]:
    manifest_path = OUT_DIR / "reports_manifest.json"
    if not manifest_path.exists():
        return {}, {}
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return {}, {}
        overrides = data.get("overrides", {})
        published_dates = data.get("publishedDates", {})
        return (
            overrides if isinstance(overrides, dict) else {},
            published_dates if isinstance(published_dates, dict) else {},
        )
    except Exception:
        return {}, {}


def article_metadata(path: Path, override: dict) -> dict:
    """Only trust explicit grades and event ids tied to the archived report."""
    meta = {}
    sidecar = path.with_suffix(".meta.json")
    if sidecar.is_file():
        meta = json.loads(sidecar.read_text(encoding="utf-8"))
        if not isinstance(meta, dict) or meta.get("sha256") != hashlib.sha256(path.read_bytes()).hexdigest():
            return {}
    if re.search(r"_技术洞察[日周月]报\.md$", path.name):
        events = meta.get("events")
        if isinstance(events, list) and all(isinstance(x, str) and (not x or re.fullmatch("[a-f0-9]{20}", x)) for x in events):
            return {"eventIds": events}
        return {}
    priority = meta.get("priority") if meta else (override.get("priority") if isinstance(override, dict) else None)
    if priority not in ("P0", "P1"):
        return {}
    info = {"priority": priority}
    event = meta.get("event")
    if isinstance(event, str) and re.fullmatch("[a-f0-9]{20}", event):
        info["eventId"] = event
    return info


def effective_date(item: dict) -> str:
    if item.get("isUpdated") and item.get("updatedDate"):
        return str(item["updatedDate"])
    return str(item.get("date", ""))


def report_sort_key(item: dict) -> tuple:
    return (
        effective_date(item),
        1 if item.get("track") == "daily" else 0,
        str(item.get("reportDate", "")),
        int(item.get("sourceCount", 0)),
        str(item.get("filename", "")),
    )


def article_key(report_id: str) -> str:
    return hashlib.sha256(report_id.encode("utf-8")).hexdigest()[:16]


def content_hash(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()[:12]


def build_index_payload(payload: dict) -> dict:
    index_reports = []
    for item in payload.get("reports", []):
        entry = {k: v for k, v in item.items() if k != "content"}
        chash = content_hash(item.get("content", ""))
        key = article_key(item["id"])
        entry["contentHash"] = chash
        entry["contentFile"] = f"data/articles/{key}.json"
        index_reports.append(entry)
    return {
        "generatedAt": payload.get("generatedAt", ""),
        "totalReports": payload.get("totalReports", len(index_reports)),
        "dates": payload.get("dates", []),
        "reports": index_reports,
    }


def write_split_artifacts(out_dir: Path, payload: dict) -> tuple[Path, int]:
    """Write compact reports_index.json and per-article content JSON files."""
    index_payload = build_index_payload(payload)
    index_path = out_dir / "reports_index.json"
    index_text = json.dumps(index_payload, ensure_ascii=False, separators=(",", ":"))
    index_path.write_text(index_text, encoding="utf-8")

    articles_dir = out_dir / "articles"
    articles_dir.mkdir(parents=True, exist_ok=True)
    expected_files: set[str] = set()
    written_count = 0
    for item in payload.get("reports", []):
        key = article_key(item["id"])
        fname = f"{key}.json"
        expected_files.add(fname)
        art_path = articles_dir / fname
        art_text = json.dumps(
            {
                "id": item["id"],
                "contentHash": content_hash(item.get("content", "")),
                "content": item.get("content", ""),
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )
        art_bytes = art_text.encode("utf-8")
        if not art_path.exists() or art_path.read_bytes() != art_bytes:
            art_path.write_bytes(art_bytes)
            written_count += 1

    # Clean up stale article JSON files not belonging to this build
    for existing in articles_dir.glob("*.json"):
        if existing.name not in expected_files:
            existing.unlink(missing_ok=True)

    return index_path, len(expected_files)


def main() -> None:
    parser = argparse.ArgumentParser(description="Build website/data reports index, full JSON, offline JS, and split articles.")
    parser.add_argument("--reports-dir", default="", help="Override reports directory (defaults to DC_REPORTS_DIR, ./reports, or ../DC_Bot_report)")
    args = parser.parse_args()
    reports_dir = resolve_reports_dir(args.reports_dir)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    overrides, published_dates = load_manifest()
    items = []

    diagrams = None
    md_files = sorted(reports_dir.rglob("*.md"), key=lambda p: str(p), reverse=True)
    for path in md_files:
        rel = path.relative_to(reports_dir).as_posix()
        rel_parts = path.relative_to(reports_dir).parts
        date_match = (
            (re.match(r"^(\d{4}-\d{2}-\d{2})$", rel_parts[0]) if len(rel_parts) >= 2 else None)
            or re.match(r"(\d{4}-\d{2}-\d{2})", path.parent.name)
            or re.match(r"(\d{4}-\d{2}-\d{2})", path.name)
        )
        report_date = date_match.group(1) if date_match else date.today().isoformat()
        mtime_date = datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d")
        content = path.read_text(encoding="utf-8")
        if "](figures/dc-" in content:
            if diagrams is None:
                renderer_script = resolve_render_diagram_script()
                if renderer_script is None:
                    raise FileNotFoundError("Cannot locate insight-writer/scripts/render_diagram.py (set DC_BOT_DIR)")
                diagrams = runpy.run_path(str(renderer_script))
            diagrams["transfer"](content, path.parent, OUT_DIR.parent)
        title, summary = extract_title_and_summary(content, path.stem)
        category, track = classify_report(rel, title)

        # Apply explicit manifest overrides if provided (keyed by filename or id)
        rid = make_id(rel)
        ov = overrides.get(path.name) or overrides.get(rid) or {}
        upd_matches = list(UPDATED_TAG_RE.finditer(content))
        upd_tag_dates = [m.group(1) for m in upd_matches if m.group(1)]
        if isinstance(ov, dict):
            title = ov.get("title", title)
            summary = ov.get("summary", summary)
            category = ov.get("category", category)
            track = ov.get("track", track)
            report_date = ov.get("reportDate", report_date)
            published_date = (
                ov.get("publishedDate")
                or ov.get("date")
                or published_dates.get(path.name)
                or published_dates.get(rid)
                or mtime_date
            )
            is_updated = bool(upd_matches) or bool(ov.get("updated"))
            ov_upd_date = str(ov.get("updatedDate", "")).strip()
        else:
            published_date = (
                published_dates.get(path.name)
                or published_dates.get(rid)
                or mtime_date
            )
            is_updated = bool(upd_matches)
            ov_upd_date = ""

        if ov_upd_date:
            updated_date = ov_upd_date
        elif upd_tag_dates:
            updated_date = max(upd_tag_dates)
        elif is_updated:
            updated_date = published_date
        else:
            updated_date = ""

        # Estimate reading time (Chinese ~380 chars/min)
        char_count = len(re.sub(r"\s+", "", content))
        read_minutes = max(2, round(char_count / 380))

        # Count [Doc-XX] / [Doc-XX, Doc-YY] / 【Doc-XX，Doc-YY】 references
        doc_refs_set = set()
        for grp in re.findall(r"(?:\[|【)((?:Doc-\d+)(?:(?:\s*[,，、;；/]\s*|\s+)Doc-\d+)*)(?:\]|】)", content):
            for tag in re.findall(r"Doc-\d+", grp):
                doc_refs_set.add(f"[{tag}]")
        doc_refs = sorted(doc_refs_set)

        items.append(
            {
                "id": rid,
                "filename": path.name,
                "relPath": rel,
                **article_metadata(path, ov),
                "date": published_date,
                "publishedDate": published_date,
                "reportDate": report_date,
                "isUpdated": is_updated,
                "updatedDate": updated_date,
                "title": title,
                "summary": summary,
                "category": category,
                "track": track,
                "readMinutes": read_minutes,
                "charCount": char_count,
                "sourceCount": len(doc_refs),
                "content": content,
            }
        )

    # Sort: newest effective activity date (updatedDate if updated, else publishedDate) first,
    # daily digests at top of each date
    items.sort(key=report_sort_key, reverse=True)

    dates = sorted({effective_date(i) for i in items}, reverse=True)
    generated_at = dates[0] if dates else date.today().isoformat()

    payload = {
        "generatedAt": generated_at,
        "totalReports": len(items),
        "dates": dates,
        "reports": items,
    }

    json_path = OUT_DIR / "reports.json"
    js_path = OUT_DIR / "reports.js"
    json_text = json.dumps(payload, ensure_ascii=False, indent=2)
    json_path.write_text(json_text, encoding="utf-8")
    js_path.write_text(f"window.__DC_REPORTS__ = {json_text};\n", encoding="utf-8")

    index_path, article_count = write_split_artifacts(OUT_DIR, payload)

    # Mirror dynamic JSON interfaces -> .js for offline file:// fallback (never overwrite JSON)
    mirrors = [
        ("daily_metrics.json", "daily_metrics.js", "__DC_DAILY_METRICS__"),
        ("featured_deep_dives.json", "featured_deep_dives.js", "__DC_FEATURED__"),
    ]
    for src_name, dst_name, var_name in mirrors:
        src_path = OUT_DIR / src_name
        dst_path = OUT_DIR / dst_name
        if src_path.exists():
            src_text = src_path.read_text(encoding="utf-8").strip()
            dst_path.write_text(f"window.{var_name} = {src_text};\n", encoding="utf-8")

    print(
        f"Generated {len(items)} reports -> {json_path}, {js_path}, "
        f"{index_path} & {article_count} articles/"
    )


if __name__ == "__main__":
    main()
