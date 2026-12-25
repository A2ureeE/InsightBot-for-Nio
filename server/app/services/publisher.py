"""落盘与发布：文件锁 + 原子写 + 调用 publish_website.py / build.py。"""

from __future__ import annotations

import fcntl
import json
import os
import re
import subprocess
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Dict, Iterator, List

from .. import config
from ..errors import ApiError
from . import reports as reports_service

FILENAME_RE = re.compile(r"^[\w\u4e00-\u9fff.\-]+\.md$")


@contextmanager
def publish_lock() -> Iterator[None]:
    config.LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(config.LOCK_PATH, "w", encoding="utf-8") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=path.name + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(text)
        os.replace(tmp_name, path)
    except Exception:
        Path(tmp_name).unlink(missing_ok=True)
        raise


def atomic_write_json(path: Path, payload: Any) -> None:
    atomic_write_text(path, json.dumps(payload, ensure_ascii=False, indent=2) + "\n")


def _subprocess_env() -> Dict[str, str]:
    env = os.environ.copy()
    env["DC_WEB_DIR"] = str(config.WEB_ROOT)
    env["DC_BOT_DIR"] = str(config.BOT_ROOT)
    env["DC_REPORTS_DIR"] = str(config.REPORTS_DIR)
    return env


def _run_script(script: Path, args: List[str]) -> Dict[str, Any]:
    proc = subprocess.run(
        [sys.executable, str(script), *args],
        cwd=str(config.WEB_ROOT),
        capture_output=True,
        text=True,
        check=False,
        env=_subprocess_env(),
    )
    try:
        payload = json.loads(proc.stdout)
        if not isinstance(payload, dict):
            raise ValueError("stdout is not a JSON object")
    except Exception:
        detail = (proc.stderr or proc.stdout or "").strip() or f"{script.name} exited with {proc.returncode}"
        payload = {"ok": False, "errors": [detail]}
    payload.setdefault("ok", proc.returncode == 0)
    if proc.returncode != 0:
        payload["ok"] = False
    return payload


def run_publish(args: List[str]) -> Dict[str, Any]:
    return _run_script(config.PUBLISH_SCRIPT, args)


def run_build() -> Dict[str, Any]:
    proc = subprocess.run(
        [sys.executable, str(config.BUILD_SCRIPT), "--reports-dir", str(config.REPORTS_DIR)],
        cwd=str(config.WEB_ROOT),
        capture_output=True,
        text=True,
        check=False,
        env=_subprocess_env(),
    )
    return {
        "ok": proc.returncode == 0,
        "stdout": proc.stdout.strip(),
        "stderr": proc.stderr.strip(),
    }


def _write_temp_json(payload: Any) -> Path:
    fd, tmp_name = tempfile.mkstemp(prefix="dc-publish-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False)
    return Path(tmp_name)


def validate_daily_metrics(payload: Dict[str, Any]) -> List[str]:
    module = reports_service.publish_module()
    errors: List[str] = []

    if not module.DATE_STR_RE.match(str(payload.get("date", "")).strip()):
        errors.append("date 必须为 YYYY-MM-DD")

    items = payload.get("items")
    if not isinstance(items, list) or len(items) != 4:
        errors.append("items 必须恰好 4 项")
        return errors

    reports = reports_service.list_reports()
    anchor_re = re.compile(r"^[A-Za-z0-9_-]+$")
    for idx, item in enumerate(items):
        for field in ("value", "label", "sub", "motif"):
            if not str(item.get(field, "")).strip():
                errors.append(f"items[{idx}] 缺少必填字段 {field}")
        if item.get("motif") not in module.VALID_MOTIFS:
            errors.append(f"items[{idx}].motif={item.get('motif')!r} 不在 {sorted(module.VALID_MOTIFS)} 内")
        prio = str(item.get("priority", "")).strip().upper()
        if prio and prio not in ("P0", "P1", "P2"):
            errors.append(f"items[{idx}].priority={prio!r} 必须为 P0/P1/P2 或空串")
        event_id = str(item.get("eventId") or item.get("event_id") or "").strip()
        anchor = str(item.get("anchor", "")).strip().lstrip("#")
        if anchor and not anchor_re.match(anchor):
            errors.append(f"items[{idx}].anchor={anchor!r} 格式无效")
        match = str(item.get("reportMatch", "")).strip()
        if not match:
            if prio not in ("P0", "P1") and not event_id:
                errors.append(f"items[{idx}] 缺少关联报告 reportMatch")
        elif module.find_report_exact(reports, match) is None:
            errors.append(f"items[{idx}].reportMatch={match!r} 未命中任何报告")
    return errors


def save_daily_metrics(payload: Dict[str, Any]) -> Dict[str, Any]:
    errors = validate_daily_metrics(payload)
    if errors:
        raise ApiError(400, "invalid_daily_metrics", "；".join(errors), data={"errors": errors})

    path = config.DATA_DIR / "daily_metrics.json"
    with publish_lock():
        original = path.read_text(encoding="utf-8") if path.exists() else None
        atomic_write_json(path, payload)
        build = run_build()
        verify = run_publish(
            [
                "build-and-verify",
                "--website-dir",
                str(config.WEBSITE_DIR),
                "--reports-dir",
                str(config.REPORTS_DIR),
                "--scope",
                "single",
                "--skip-build",
                "--skip-image-check",
            ]
        )
        if not build["ok"] or not verify.get("ok"):
            if original is not None:
                atomic_write_text(path, original)
            else:
                path.unlink(missing_ok=True)
            run_build()
            rollback_errors = list(verify.get("errors", []))
            if not build["ok"]:
                rollback_errors.append(build["stderr"] or "website/build.py 执行失败")
            raise ApiError(
                400,
                "verify_failed",
                "；".join(rollback_errors) or "校验未通过，已回滚",
                data={"errors": rollback_errors, "warnings": verify.get("warnings", [])},
            )
    return {"metrics": payload, "verify": verify}


def save_featured(mode: str, items: List[Dict[str, Any]], updated_at: str = "") -> Dict[str, Any]:
    tmp = _write_temp_json(items)
    try:
        args = [
            "upsert-featured",
            "--website-dir",
            str(config.WEBSITE_DIR),
            "--item-file",
            str(tmp),
            "--mode",
            mode,
        ]
        if updated_at:
            args += ["--updated-at", updated_at]
        with publish_lock():
            result = run_publish(args)
            if not result.get("ok"):
                raise ApiError(
                    400,
                    "invalid_featured",
                    "；".join(result.get("errors", [])) or "重点深析校验未通过",
                    data={"errors": result.get("errors", [])},
                )
            build = run_build()
            if not build["ok"]:
                raise ApiError(500, "build_failed", build["stderr"] or "website/build.py 执行失败")
    finally:
        tmp.unlink(missing_ok=True)
    return result


def publish_report(payload: Dict[str, Any]) -> Dict[str, Any]:
    module = reports_service.publish_module()

    filename = str(payload.get("filename", "")).strip()
    if not FILENAME_RE.match(filename) or ".." in filename:
        raise ApiError(400, "invalid_filename", "filename 只能包含中英文、数字、下划线、连字符与点，且必须以 .md 结尾")

    report_date = str(payload.get("date", "")).strip()
    if not module.DATE_STR_RE.match(report_date):
        raise ApiError(400, "invalid_date", "date 必须为 YYYY-MM-DD")

    track = str(payload.get("track", "")).strip()
    if track not in module.VALID_TRACKS:
        raise ApiError(400, "invalid_track", f"track 必须属于 {sorted(module.VALID_TRACKS)}")

    title = str(payload.get("title", "")).strip()
    if not title:
        raise ApiError(400, "invalid_title", "title 不能为空")

    content = str(payload.get("content", ""))
    if not content.strip():
        raise ApiError(400, "invalid_content", "content 不能为空")

    override: Dict[str, Any] = {"title": title, "track": track}
    for field in ("summary", "category"):
        value = str(payload.get(field, "")).strip()
        if value:
            override[field] = value

    target = config.REPORTS_DIR / report_date / Path(filename).stem / filename
    with publish_lock():
        if target.exists() or any(r.get("filename") == filename for r in reports_service.list_reports()):
            raise ApiError(409, "article_exists", "文件名已存在，请在文章管理中选择原文进行更新")
        target.parent.mkdir(parents=True, exist_ok=True)
        original = target.read_text(encoding="utf-8") if target.exists() else None
        atomic_write_text(target, content)

        tmp = _write_temp_json({filename: override})
        try:
            manifest_result = run_publish(
                [
                    "merge-manifest",
                    "--website-dir",
                    str(config.WEBSITE_DIR),
                    "--overrides-file",
                    str(tmp),
                ]
            )
        finally:
            tmp.unlink(missing_ok=True)
        if not manifest_result.get("ok"):
            _rollback_report(target, original)
            raise ApiError(
                400,
                "manifest_failed",
                "；".join(manifest_result.get("errors", [])) or "reports_manifest 合并失败",
                data={"errors": manifest_result.get("errors", [])},
            )

        verify = run_publish(
            [
                "build-and-verify",
                "--website-dir",
                str(config.WEBSITE_DIR),
                "--reports-dir",
                str(config.REPORTS_DIR),
                "--scope",
                "single",
                "--expected-files",
                filename,
                "--publish-date",
                report_date,
                "--skip-image-check",
            ]
        )
        if not verify.get("ok"):
            _rollback_report(target, original)
            raise ApiError(
                400,
                "verify_failed",
                "；".join(verify.get("errors", [])) or "构建校验未通过，已回滚",
                data={"errors": verify.get("errors", []), "warnings": verify.get("warnings", [])},
            )
    return verify


def _rollback_report(target: Path, original: str | None) -> None:
    if original is not None:
        atomic_write_text(target, original)
    else:
        target.unlink(missing_ok=True)
        try:
            target.parent.rmdir()
        except OSError:
            pass
    run_build()
