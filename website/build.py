#!/usr/bin/env python3
"""Parse all Markdown reports in ../reports into website/data/reports.json and reports.js."""

from __future__ import annotations

import hashlib
import json
import runpy
import re
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPORTS_DIR = ROOT / "reports"
OUT_DIR = Path(__file__).resolve().parent / "data"
UPDATED_TAG_RE = re.compile(r"\[UPDATED(?:\s+(\d{4}-\d{2}-\d{2}))?\]")


def classify_report(rel_path: str, title: str) -> tuple[str, str]:
    """Return (category_zh, track_id)."""
    text = f"{rel_path} {title}"
    for label in ("技术洞察周报", "技术洞察月报"):
        if label in text:
            return label, "daily"
    if "日报" in text:
        return "技术洞察日报", "daily"
    if "车载健康" in text:
        return "车载健康专题", "health"
    if any(k in text for k in ("单芯片", "舱驾一体", "高通", "QCM", "NPU", "芯片")):
        return "芯片与舱驾", "soc"
    if any(k in text for k in ("S-CORE", "Eclipse", "鸿蒙座舱", "HarmonySpace", "中间件", "OS")):
        return "OS与中间件", "os"
    if any(k in text for k in ("星火", "OpenAI", "GPT", "大模型", "后训练", "端侧模型")):
        return "端侧与大模型", "ai"
    if any(k in text for k in ("OTA", "问界", "仰望", "小米", "领克", "新车")):
        return "整车与OTA", "oem"
    return "技术洞察", "daily"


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


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    overrides, published_dates = load_manifest()
    items = []

    diagrams = None
    md_files = sorted(REPORTS_DIR.rglob("*.md"), key=lambda p: str(p), reverse=True)
    for path in md_files:
        rel = path.relative_to(REPORTS_DIR).as_posix()
        date_match = re.match(r"(\d{4}-\d{2}-\d{2})", path.parent.name)
        report_date = date_match.group(1) if date_match else date.today().isoformat()
        mtime_date = datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d")
        content = path.read_text(encoding="utf-8")
        if "](figures/dc-" in content:
            if diagrams is None:
                diagrams = runpy.run_path(str(ROOT / "insight-writer/scripts/render_diagram.py"))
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

        # Count [Doc-XX] references
        doc_refs = sorted(set(re.findall(r"\[Doc-\d+\]", content)))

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

    # Sort: newest push date first, daily digests at top of each push date
    items.sort(
        key=lambda x: (
            x["date"],
            1 if x["track"] == "daily" else 0,
            x["reportDate"],
            x["sourceCount"],
            x["filename"],
        ),
        reverse=True,
    )

    dates = sorted({i["date"] for i in items}, reverse=True)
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

    print(f"Generated {len(items)} reports -> {json_path} & {js_path}")


if __name__ == "__main__":
    main()
