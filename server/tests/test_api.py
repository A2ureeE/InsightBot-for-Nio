"""端到端接口测试。所有落盘操作都在临时 DC_ROOT 副本内进行，不触碰真实工作区。"""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent
WEB_ROOT = SERVER_DIR.parent
PARENT_ROOT = WEB_ROOT.parent
BOT_ROOT = PARENT_ROOT / "DC_Bot"
REPORTS_SRC = PARENT_ROOT / "DC_Bot_report"
sys.path.insert(0, str(SERVER_DIR))

_TMP_ROOT = Path(tempfile.mkdtemp(prefix="dc-insight-test-"))
_TMP_WEB = _TMP_ROOT / "DC_Web"
_TMP_BOT = _TMP_ROOT / "DC_Bot"
_TMP_REPORTS = _TMP_ROOT / "DC_Bot_report"
shutil.copytree(WEB_ROOT / "website", _TMP_WEB / "website")
shutil.copytree(REPORTS_SRC, _TMP_REPORTS)
_SCRIPTS_DIR = _TMP_BOT / "insight-publisher" / "scripts"
_SCRIPTS_DIR.mkdir(parents=True)
shutil.copy2(
    BOT_ROOT / "insight-publisher" / "scripts" / "publish_website.py",
    _SCRIPTS_DIR / "publish_website.py",
)
_WRITER_SCRIPTS_DIR = _TMP_BOT / "insight-writer" / "scripts"
_WRITER_SCRIPTS_DIR.mkdir(parents=True)
shutil.copy2(
    BOT_ROOT / "insight-writer" / "scripts" / "render_diagram.py",
    _WRITER_SCRIPTS_DIR / "render_diagram.py",
)

os.environ["DC_WEB_DIR"] = str(_TMP_WEB)
os.environ["DC_BOT_DIR"] = str(_TMP_BOT)
os.environ["DC_REPORTS_DIR"] = str(_TMP_REPORTS)
os.environ["DC_ADMIN_TOKEN"] = "test-token"
os.environ["DC_ALLOWED_HOSTS"] = "testserver,localhost,127.0.0.1"
os.environ["DC_DB_PATH"] = str(_TMP_ROOT / "server-data" / "test.db")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

ADMIN = {"X-Admin-Token": "test-token"}
ORIGIN = {"Origin": "http://testserver"}
WEBSITE_DIR = _TMP_WEB / "website"
DATA_DIR = WEBSITE_DIR / "data"
REPORTS_DIR = _TMP_REPORTS


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="module")
def report_id(client) -> str:
    res = client.get("/api/admin/reports", headers=ADMIN)
    assert res.status_code == 200
    return res.json()["data"][0]["id"]


def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["data"]["status"] == "ok"


def test_static_site_served(client):
    assert client.get("/").status_code == 200
    assert client.get("/data/reports.json").status_code == 200


def test_feedback_vote_toggle_and_cross_client(client, report_id):
    first = client.post(f"/api/reports/{report_id}/feedback", json={"vote": "up"}, headers=ORIGIN)
    assert first.status_code == 200
    assert first.json()["data"] == {"up": 1, "down": 0, "myVote": "up"}

    # 再次点击同一类型 = 撤销
    undone = client.post(f"/api/reports/{report_id}/feedback", json={"vote": "up"}, headers=ORIGIN)
    assert undone.json()["data"] == {"up": 0, "down": 0, "myVote": None}

    # 切换为踩
    client.post(f"/api/reports/{report_id}/feedback", json={"vote": "up"}, headers=ORIGIN)
    switched = client.post(f"/api/reports/{report_id}/feedback", json={"vote": "down"}, headers=ORIGIN)
    assert switched.json()["data"] == {"up": 0, "down": 1, "myVote": "down"}

    # 另一客户端看到聚合值，但自己的投票为空
    other = TestClient(app)
    seen = other.get(f"/api/reports/{report_id}/feedback").json()["data"]
    assert seen == {"up": 0, "down": 1, "myVote": None}
    other.close()

    client.post(f"/api/reports/{report_id}/feedback", json={"vote": None}, headers=ORIGIN)


def test_feedback_unknown_report(client):
    assert client.get("/api/reports/does-not-exist/feedback").status_code == 404
    assert (
        client.post(
            "/api/reports/does-not-exist/feedback", json={"vote": "up"}, headers=ORIGIN
        ).status_code
        == 404
    )


def test_view_dedup(client, report_id):
    first = client.post(f"/api/reports/{report_id}/view", headers=ORIGIN)
    assert first.json()["data"]["views"] == 1
    for _ in range(2):
        assert client.post(f"/api/reports/{report_id}/view", headers=ORIGIN).json()["data"]["views"] == 1

    other = TestClient(app)
    assert other.post(f"/api/reports/{report_id}/view", headers=ORIGIN).json()["data"]["views"] == 2
    other.close()


def test_same_origin_required_for_writes(client, report_id):
    assert client.post(f"/api/reports/{report_id}/view").status_code == 403
    assert (
        client.post(
            f"/api/reports/{report_id}/view", headers={"Origin": "http://evil.example"}
        ).status_code
        == 403
    )


def test_subscriptions_crud_and_export(client):
    added = client.post(
        "/api/subscriptions",
        json={"topic": "车载卫星通信", "type": "专题研究"},
        headers=ORIGIN,
    )
    assert added.status_code == 200
    assert added.json()["data"][0]["topic"] == "车载卫星通信"

    duplicate = client.post(
        "/api/subscriptions",
        json={"topic": "车载卫星通信", "type": "专题研究"},
        headers=ORIGIN,
    )
    assert duplicate.status_code == 409

    listed = client.get("/api/subscriptions").json()["data"]
    assert any(item["topic"] == "车载卫星通信" for item in listed)

    export = client.get("/api/admin/subscriptions/export", headers=ADMIN).json()["data"]
    assert export["type"] == "subscription_queue"
    assert {"topic", "type", "status", "createdAt"} <= set(export["items"][0].keys())

    admin_list = client.get("/api/admin/subscriptions", headers=ADMIN).json()["data"]
    target = next(item for item in admin_list["items"] if item["topic"] == "车载卫星通信")
    assert client.delete(f"/api/admin/subscriptions/{target['id']}", headers=ADMIN).status_code == 200

    removed = client.delete("/api/subscriptions/车载卫星通信", headers=ORIGIN)
    assert removed.status_code == 404


def test_system_feedback_crud_and_export(client):
    assert (
        client.post(
            "/api/system-feedback",
            json={"content": "跨站写入", "category": "功能建议"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/system-feedback",
            json={"content": "   ", "category": "功能建议"},
            headers=ORIGIN,
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/system-feedback",
            json={"content": "x" * 501, "category": "功能建议"},
            headers=ORIGIN,
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/system-feedback",
            json={"content": "非法分类", "category": "其他"},
            headers=ORIGIN,
        ).status_code
        == 400
    )

    added = client.post(
        "/api/system-feedback",
        json={"content": "希望支持按车型对比芯片方案", "category": "功能建议", "contact": "tester"},
        headers=ORIGIN,
    )
    assert added.status_code == 200
    items = added.json()["data"]
    assert len(items) == 1
    created_id = items[0]["id"]
    assert items[0]["category"] == "功能建议"
    assert items[0]["contact"] == "tester"
    assert items[0]["content"] == "希望支持按车型对比芯片方案"

    # 跨客户端隔离：其他客户端看不到也不能删除
    other = TestClient(app)
    assert other.get("/api/system-feedback").json()["data"] == []
    assert other.delete(f"/api/system-feedback/{created_id}", headers=ORIGIN).status_code == 404
    other_added = other.post(
        "/api/system-feedback",
        json={"content": "另一位读者的反馈", "category": "问题反馈"},
        headers=ORIGIN,
    )
    assert other_added.status_code == 200
    other_id = other_added.json()["data"][0]["id"]
    other.close()

    # 管理员列表、导出与删除
    admin_list = client.get("/api/admin/system-feedback", headers=ADMIN).json()["data"]
    assert admin_list["total"] >= 2
    assert any(item["id"] == created_id and "clientId" in item for item in admin_list["items"])

    export = client.get("/api/admin/system-feedback/export", headers=ADMIN).json()["data"]
    assert export["type"] == "system_feedback"
    assert {"id", "category", "content", "contact", "status", "createdAt"} <= set(export["items"][0].keys())

    assert client.delete(f"/api/admin/system-feedback/{other_id}", headers=ADMIN).status_code == 200
    assert client.delete(f"/api/admin/system-feedback/{other_id}", headers=ADMIN).status_code == 404

    # 读者删除自己的反馈
    removed = client.delete(f"/api/system-feedback/{created_id}", headers=ORIGIN)
    assert removed.status_code == 200
    assert removed.json()["data"] == []
    assert client.delete(f"/api/system-feedback/{created_id}", headers=ORIGIN).status_code == 404


def test_admin_requires_token(client):
    assert client.get("/api/admin/stats").status_code == 401
    assert client.get("/api/admin/stats", headers={"X-Admin-Token": "wrong"}).status_code == 401


def test_admin_stats_shape(client):
    data = client.get("/api/admin/stats", headers=ADMIN).json()["data"]
    reports_json = json.loads((DATA_DIR / "reports.json").read_text(encoding="utf-8"))
    assert len(data["reports"]) == reports_json["totalReports"]
    assert set(data["totals"]) == {"up", "down", "views", "reports", "queue"}
    analytics = data["analytics"]
    assert set(analytics) == {
        "uniqueReaders",
        "feedbackTotal",
        "dailyViews",
        "dailyVotes",
        "subscriptionsByType",
        "feedbackByCategory",
    }
    assert isinstance(analytics["uniqueReaders"], int)
    assert isinstance(analytics["feedbackTotal"], int)
    assert isinstance(analytics["dailyViews"], list)
    assert isinstance(analytics["dailyVotes"], list)
    assert isinstance(analytics["subscriptionsByType"], dict)
    assert isinstance(analytics["feedbackByCategory"], dict)
    sample = data["reports"][0]
    for key in ("track", "priority", "charCount", "readMinutes", "sourceCount", "isUpdated"):
        assert key in sample


def test_admin_daily_metrics_validation(client):
    original = json.loads((DATA_DIR / "daily_metrics.json").read_text(encoding="utf-8"))
    original_text = (DATA_DIR / "daily_metrics.json").read_text(encoding="utf-8")

    bad_count = dict(original)
    bad_count["items"] = original["items"][:3]
    assert client.put("/api/admin/daily-metrics", json=bad_count, headers=ADMIN).status_code == 400

    bad_motif = json.loads(json.dumps(original))
    bad_motif["items"][0]["motif"] = "triangle"
    assert client.put("/api/admin/daily-metrics", json=bad_motif, headers=ADMIN).status_code == 400

    bad_match = json.loads(json.dumps(original))
    bad_match["items"][0]["reportMatch"] = "不存在的报告关键词"
    assert client.put("/api/admin/daily-metrics", json=bad_match, headers=ADMIN).status_code == 400

    bad_empty_p2 = json.loads(json.dumps(original))
    bad_empty_p2["items"][0]["priority"] = "P2"
    bad_empty_p2["items"][0]["eventId"] = ""
    bad_empty_p2["items"][0]["reportMatch"] = ""
    assert client.put("/api/admin/daily-metrics", json=bad_empty_p2, headers=ADMIN).status_code == 400

    bad_anchor = json.loads(json.dumps(original))
    bad_anchor["items"][0]["anchor"] = "brief 3!"
    assert client.put("/api/admin/daily-metrics", json=bad_anchor, headers=ADMIN).status_code == 400

    assert (DATA_DIR / "daily_metrics.json").read_text(encoding="utf-8") == original_text


def test_admin_daily_metrics_pending_p0_and_p2_anchor(client):
    dm_path = DATA_DIR / "daily_metrics.json"
    original_raw = dm_path.read_text(encoding="utf-8")
    payload = json.loads(original_raw)
    try:
        payload["items"][0]["priority"] = "P0"
        payload["items"][0]["eventId"] = "abcdef12345678901234"
        payload["items"][0]["reportMatch"] = ""
        payload["items"][0]["anchor"] = ""
        payload["items"][3]["priority"] = "P2"
        payload["items"][3]["eventId"] = ""
        payload["items"][3]["reportMatch"] = "2026-12-25_技术洞察日报"
        payload["items"][3]["anchor"] = "brief-2"
        res = client.put("/api/admin/daily-metrics", json=payload, headers=ADMIN)
        assert res.status_code == 200, res.text
        saved = json.loads(dm_path.read_text(encoding="utf-8"))
        assert saved["items"][0]["reportMatch"] == ""
        assert saved["items"][3]["anchor"] == "brief-2"
    finally:
        client.put("/api/admin/daily-metrics", json=json.loads(original_raw), headers=ADMIN)


def test_admin_daily_metrics_save(client):
    payload = json.loads((DATA_DIR / "daily_metrics.json").read_text(encoding="utf-8"))
    payload["items"][0]["value"] = "88.88万"
    new_motifs = ["radar", "wave", "chip", "dial"]
    for item, motif in zip(payload["items"], new_motifs):
        item["motif"] = motif

    res = client.put("/api/admin/daily-metrics", json=payload, headers=ADMIN)
    assert res.status_code == 200, res.text
    saved = json.loads((DATA_DIR / "daily_metrics.json").read_text(encoding="utf-8"))
    assert saved["items"][0]["value"] == "88.88万"
    assert [item["motif"] for item in saved["items"]] == new_motifs
    assert len(saved["items"]) == 4
    assert (DATA_DIR / "daily_metrics.js").is_file()


def test_admin_featured_replace(client):
    current = json.loads((DATA_DIR / "featured_deep_dives.json").read_text(encoding="utf-8"))
    items = current["items"][:1]

    res = client.put(
        "/api/admin/featured",
        json={"mode": "replace", "items": items},
        headers=ADMIN,
    )
    assert res.status_code == 200, res.text
    saved = json.loads((DATA_DIR / "featured_deep_dives.json").read_text(encoding="utf-8"))
    assert saved["items"][0]["num"] == "01"

    bad = json.loads(json.dumps(items))
    bad[0]["match"] = "不存在的报告关键词"
    assert (
        client.put("/api/admin/featured", json={"mode": "replace", "items": bad}, headers=ADMIN).status_code
        == 400
    )


def test_admin_publish_report(client):
    bad_filename = client.post(
        "/api/admin/reports",
        json={
            "title": "非法文件名",
            "date": "2026-12-16",
            "filename": "../../etc/passwd.md",
            "content": "# x",
            "track": "oem",
        },
        headers=ADMIN,
    )
    assert bad_filename.status_code == 400

    bad_track = client.post(
        "/api/admin/reports",
        json={
            "title": "非法赛道",
            "date": "2026-12-16",
            "filename": "2026-12-16_测试报告_report.md",
            "content": "# x",
            "track": "unknown",
        },
        headers=ADMIN,
    )
    assert bad_track.status_code == 400

    res = client.post(
        "/api/admin/reports",
        json={
            "title": "测试报告",
            "date": "2026-12-16",
            "filename": "2026-12-16_测试报告_report.md",
            "content": "# 测试报告\n\n用于接口测试的正文。",
            "category": "整车与OTA",
            "track": "oem",
            "summary": "接口测试摘要。",
        },
        headers=ADMIN,
    )
    assert res.status_code == 200, res.text
    assert (REPORTS_DIR / "2026-12-16" / "2026-12-16_测试报告_report" / "2026-12-16_测试报告_report.md").is_file()
    assert res.json()["data"]["ok"] is True

    listed = client.get("/api/admin/reports", headers=ADMIN).json()["data"]
    assert any(item["filename"] == "2026-12-16_测试报告_report.md" for item in listed)


def test_rate_limit(client):
    limiter_client = TestClient(app)
    res = limiter_client.get("/api/admin/reports", headers=ADMIN)
    target_id = res.json()["data"][-1]["id"]
    statuses = [
        limiter_client.post(f"/api/reports/{target_id}/view", headers=ORIGIN).status_code
        for _ in range(61)
    ]
    assert statuses[-1] == 429
    limiter_client.close()


def article_target():
    return next(r for r in json.loads((DATA_DIR/"reports.json").read_text())["reports"] if r.get("priority") == "P1")


def test_article_edit_round_trip(client):
    from datetime import datetime, timedelta, timezone
    before = json.loads((DATA_DIR/"reports.json").read_text())
    item = article_target()
    route = "/api/admin/reports/" + item["id"]
    assert client.get(route).status_code == 401
    doc = client.get(route, headers=ADMIN).json()["data"]
    src = REPORTS_DIR / doc["relPath"]
    assert doc["content"] == src.read_text()
    untouched = {p:p.read_bytes() for p in DATA_DIR.iterdir() if p.name.startswith(("daily_", "featured_"))}
    private = src.parent / "未发布私稿.md"
    private.write_text("# 不得进入索引")
    edit = dict(revision=doc["revision"], content="# 修改后文章\n\n这是一段重新编辑的正文。\n\n## 新章节\n\n**内容**")
    assert client.put(route, json=edit).status_code == 401
    assert client.put(route, headers=ADMIN, json=dict(edit, filename="other.md")).status_code == 400
    assert client.put(route, headers=ADMIN, json=dict(edit, content="# 标题\n")).status_code == 400
    res = client.put(route, headers=ADMIN, json=edit)
    assert res.status_code == 200, res.text[:200]
    result = res.json()["data"]
    assert result["changed"] and result["isUpdated"] and result["title"] == "修改后文章"
    assert result["updatedDate"] == datetime.now(timezone(timedelta(hours=8))).date().isoformat()
    assert result["revision"] != doc["revision"]
    assert src.read_text() == edit["content"]
    assert all(result[k] == item[k] for k in ("priority","track","date","publishedDate","relPath","id"))
    assert client.put(route, headers=ADMIN, json=edit).status_code == 409
    assert client.get("/api/admin/reports/no-such-doc", headers=ADMIN).status_code == 404
    r = client.put(route, headers=ADMIN, json=dict(edit, revision=result["revision"]))
    assert r.json()["data"]["changed"] is False
    after = json.loads((DATA_DIR/"reports.json").read_text())
    assert [x for x in before["reports"] if x["id"] != doc["id"]] == [x for x in after["reports"] if x["id"] != doc["id"]]
    assert (DATA_DIR/"reports.js").read_text() == "window.__DC_REPORTS__ = "+(DATA_DIR/"reports.json").read_text()+";\n"
    assert all(p.read_bytes()==b for p,b in untouched.items())
    private.unlink()
    from app.services import publisher
    assert publisher.run_build()["ok"]
    latest = client.get(route, headers=ADMIN).json()["data"]
    assert latest["title"] == "修改后文章" and latest["isUpdated"] and latest["priority"] == "P1"


def test_edit_failure_rolls_back(client, monkeypatch):
    from app.services import publisher
    record = article_target()
    endpoint = "/api/admin/reports/" + record["id"]
    item = client.get(endpoint, headers=ADMIN).json()["data"]
    paths = [DATA_DIR/p for p in ("reports_manifest.json", "reports.js", "reports.json")]
    paths.append(REPORTS_DIR / item["relPath"])
    snapshot = {p:p.read_bytes() for p in paths}
    original = publisher.atomic_write_text
    def fail_on_index(path, text):
        if path.name == "reports.json":
            raise OSError("simulated write failure")
        original(path,text)
    monkeypatch.setattr(publisher,"atomic_write_text",fail_on_index)
    res = client.put(endpoint,headers=ADMIN,json=dict(revision=item["revision"],content="# 故障测试\n\n即将回滚。"))
    assert res.status_code == 500
    assert all(p.read_bytes() == b for p,b in snapshot.items())


def test_edit_keeps_workflow_metadata(client):
    import hashlib
    item = next(r for r in json.loads((DATA_DIR/"reports.json").read_text())["reports"] if r.get("priority") == "P0")
    endpoint = "/api/admin/reports/" + item["id"]
    source = REPORTS_DIR / item["relPath"]
    sidecar = source.with_suffix(".meta.json")
    meta = dict(priority="P0",event="d"*20,sha256=hashlib.sha256(source.read_bytes()).hexdigest(),workflow="2.2")
    sidecar.write_text(json.dumps(meta))
    from app.services import publisher
    assert publisher.run_build()["ok"]
    before = client.get(endpoint,headers=ADMIN).json()["data"]
    edit = dict(revision=before["revision"],content=before["content"]+"\n\n新的验证说明。")
    updated = client.put(endpoint,headers=ADMIN,json=edit).json()["data"]
    assert updated["priority"]=="P0" and updated["eventId"] == "d"*20
    marker = json.loads(sidecar.read_text())
    assert marker["editedFrom"]==meta["sha256"] and marker["sha256"] == updated["revision"]


def test_edited_bulletin_overview_is_not_an_event(client):
    import hashlib
    from app.services import publisher
    day = "2026-12-20"
    path = REPORTS_DIR / day / (day + "_技术洞察日报") / (day + "_技术洞察日报.md")
    path.parent.mkdir(exist_ok=True, parents=True)
    header = "# 日报\n\n> **今日导语** 新技术。\n\n## 今日一览\n\n[第一项](#brief-1)\n\n"
    path.write_text(header+"## 甲\n\n原文\n\n## 乙\n\n详情")
    meta = dict(events=["a"*20,"b"*20],sha256=hashlib.sha256(path.read_bytes()).hexdigest(),workflow="2.2")
    path.with_suffix(".meta.json").write_text(json.dumps(meta))
    assert publisher.run_build()["ok"]
    endpoint = "/api/admin/reports/"+path.stem
    article = client.get(endpoint,headers=ADMIN).json()["data"]
    res = client.put(endpoint,headers=ADMIN,json=dict(revision=article["revision"],content=header+"## 乙\n\n新说明\n\n## 甲\n\n修订"))
    assert res.status_code == 200
    edited = res.json()["data"]
    assert edited["eventIds"] == ["b"*20,"a"*20] and edited["isUpdated"]


def test_split_index_articles_and_gzip(client):
    idx_res = client.get("/data/reports_index.json", headers={"Accept-Encoding": "gzip"})
    assert idx_res.status_code == 200
    assert idx_res.headers.get("content-encoding") == "gzip"
    assert idx_res.headers.get("cache-control") == "no-cache"
    idx_data = idx_res.json()
    reports_json = json.loads((DATA_DIR / "reports.json").read_text(encoding="utf-8"))
    assert idx_data["totalReports"] == reports_json["totalReports"]
    assert len(idx_data["reports"]) == len(reports_json["reports"])
    sample = idx_data["reports"][0]
    assert "content" not in sample
    assert sample["contentFile"].startswith("data/articles/") and sample["contentFile"].endswith(".json")
    assert len(sample["contentHash"]) == 12

    art_res = client.get(f"/{sample['contentFile']}?v={sample['contentHash']}", headers={"Accept-Encoding": "gzip"})
    assert art_res.status_code == 200
    assert art_res.headers.get("cache-control") == "public, max-age=31536000, immutable"
    art_data = art_res.json()
    assert art_data["id"] == sample["id"]
    assert art_data["contentHash"] == sample["contentHash"]
    full_sample = next(r for r in reports_json["reports"] if r["id"] == sample["id"])
    assert art_data["content"] == full_sample["content"]


def test_search_reports_meta_and_body(client):
    target = article_target()
    # Metadata query
    meta_res = client.get("/api/reports/search", params={"q": target["title"][:6]})
    assert meta_res.status_code == 200
    meta_data = meta_res.json()["data"]
    assert meta_data["total"] >= 1
    assert any(m["id"] == target["id"] for m in meta_data["matches"])

    # Body-only unique phrase
    unique_phrase = "独特的正文检索测试短语9876"
    route = "/api/admin/reports/" + target["id"]
    doc = client.get(route, headers=ADMIN).json()["data"]
    updated_content = doc["content"] + f"\n\n{unique_phrase}。"
    put_res = client.put(route, headers=ADMIN, json={"revision": doc["revision"], "content": updated_content})
    assert put_res.status_code == 200

    body_res = client.get("/api/reports/search", params={"q": unique_phrase})
    assert body_res.status_code == 200
    hits = body_res.json()["data"]["matches"]
    assert len(hits) == 1 and hits[0]["id"] == target["id"]
    assert unique_phrase in hits[0].get("snippet", "")

    # Confirm split index & per-article file stayed synced after PUT
    idx_data = json.loads((DATA_DIR / "reports_index.json").read_text(encoding="utf-8"))
    idx_item = next(r for r in idx_data["reports"] if r["id"] == target["id"])
    art_data = json.loads((DATA_DIR.parent / idx_item["contentFile"]).read_text(encoding="utf-8"))
    assert art_data["content"] == updated_content
    assert art_data["contentHash"] == idx_item["contentHash"]


def test_edit_failure_rolls_back_split_artifacts(client, monkeypatch):
    from app.services import publisher
    record = article_target()
    endpoint = "/api/admin/reports/" + record["id"]
    item = client.get(endpoint, headers=ADMIN).json()["data"]
    idx_data = json.loads((DATA_DIR / "reports_index.json").read_text(encoding="utf-8"))
    idx_item = next(r for r in idx_data["reports"] if r["id"] == record["id"])
    art_path = DATA_DIR.parent / idx_item["contentFile"]
    idx_path = DATA_DIR / "reports_index.json"
    snap_idx = idx_path.read_bytes()
    snap_art = art_path.read_bytes()

    original = publisher.atomic_write_text

    def fail_on_split(path, text):
        if path.name == "reports_index.json":
            raise OSError("simulated split write failure")
        original(path, text)

    monkeypatch.setattr(publisher, "atomic_write_text", fail_on_split)
    res = client.put(endpoint, headers=ADMIN, json={"revision": item["revision"], "content": "# 拆分回滚测试\n\n即将回滚。"})
    assert res.status_code == 500
    assert idx_path.read_bytes() == snap_idx
    assert art_path.read_bytes() == snap_art


def test_featured_gap_optional(client):
    from app.services import publisher
    reports = json.loads((DATA_DIR / "reports.json").read_text(encoding="utf-8"))["reports"]
    r0 = reports[0]
    r1 = reports[1]
    items = [
        {
            "brand": "测试品牌A",
            "tab": "测试A",
            "match": r0["filename"],
            "meta": f"{r0['category']} · {r0['date']}",
            "quote": "允许 gap 为空字符串。",
            "gap": "",
        },
        {
            "brand": "测试品牌B",
            "tab": "测试B",
            "match": r1["filename"],
            "meta": f"{r1['category']} · {r1['date']}",
            "quote": "允许省略 gap 字段。",
        },
    ]
    res = client.put("/api/admin/featured", json={"mode": "replace", "items": items}, headers=ADMIN)
    assert res.status_code == 200, res.text
    saved = json.loads((DATA_DIR / "featured_deep_dives.json").read_text(encoding="utf-8"))
    assert len(saved["items"]) == 2
    assert saved["items"][0]["gap"] == ""
    assert saved["items"][1]["gap"] == ""
    assert (DATA_DIR / "featured_deep_dives.js").is_file()
    verify = publisher.run_publish([
        "build-and-verify",
        "--website-dir", str(WEBSITE_DIR),
        "--reports-dir", str(REPORTS_DIR),
        "--scope", "featured",
        "--skip-build",
        "--skip-image-check",
    ])
    assert verify.get("ok"), verify


def test_article_delete_blocked_by_daily_metrics(client):
    metrics = json.loads((DATA_DIR / "daily_metrics.json").read_text(encoding="utf-8"))
    reports = json.loads((DATA_DIR / "reports.json").read_text(encoding="utf-8"))["reports"]
    match_kw = metrics["items"][0]["reportMatch"]
    target = next(r for r in reports if match_kw in r["filename"] or match_kw in r["title"] or r["id"] == match_kw)
    impact_res = client.get(f"/api/admin/reports/{target['id']}/delete-impact", headers=ADMIN)
    assert impact_res.status_code == 200, impact_res.text
    impact = impact_res.json()["data"]
    assert impact["canDelete"] is False
    assert any(b["code"] == "referenced_by_daily_metrics" for b in impact["blockers"])
    del_res = client.delete(f"/api/admin/reports/{target['id']}", headers=ADMIN)
    assert del_res.status_code == 409
    assert (REPORTS_DIR / target["relPath"]).is_file()


def test_article_delete_featured_guard_and_cascade(client):
    from app.services import publisher
    reports = json.loads((DATA_DIR / "reports.json").read_text(encoding="utf-8"))["reports"]
    metrics = json.loads((DATA_DIR / "daily_metrics.json").read_text(encoding="utf-8"))
    metric_kws = {m["reportMatch"] for m in metrics["items"]}
    candidates = [
        r for r in reports
        if not any(kw in r["filename"] or kw in r["title"] or kw == r["id"] for kw in metric_kws)
    ]
    # Publish two clean disposable reports so we don't delete real fixture reports needed later
    f1 = "2026-12-16_删除联动测试A_report.md"
    f2 = "2026-12-16_删除联动测试B_report.md"
    for fname, title in ((f1, "删除联动测试A"), (f2, "删除联动测试B")):
        pr = client.post(
            "/api/admin/reports",
            json={
                "title": title,
                "date": "2026-12-16",
                "filename": fname,
                "content": f"# {title}\n\n用于测试重点深析联动删除。",
                "category": "整车与OTA",
                "track": "oem",
                "summary": f"{title} 摘要。",
            },
            headers=ADMIN,
        )
        assert pr.status_code == 200, pr.text
    all_reports = client.get("/api/admin/reports", headers=ADMIN).json()["data"]
    r1 = next(r for r in all_reports if r["filename"] == f1)
    r2 = next(r for r in all_reports if r["filename"] == f2)
    assert client.put(
        "/api/admin/featured",
        json={
            "mode": "replace",
            "items": [
                {"brand": "A", "tab": "A", "match": f1, "meta": "m", "quote": "q", "gap": ""},
                {"brand": "B", "tab": "B", "match": f2, "meta": "m", "quote": "q", "gap": ""},
            ],
        },
        headers=ADMIN,
    ).status_code == 200

    # Without cleanup_featured -> 409
    blocked = client.delete(f"/api/admin/reports/{r1['id']}", headers=ADMIN)
    assert blocked.status_code == 409
    assert blocked.json()["error"] == "referenced_by_featured"

    # With cleanup_featured=true -> 200, featured renumbered
    ok_res = client.delete(f"/api/admin/reports/{r1['id']}?cleanup_featured=true", headers=ADMIN)
    assert ok_res.status_code == 200, ok_res.text
    assert ok_res.json()["data"]["cleanedFeatured"] == 1
    featured = json.loads((DATA_DIR / "featured_deep_dives.json").read_text(encoding="utf-8"))
    assert len(featured["items"]) == 1
    assert featured["items"][0]["num"] == "01"
    assert featured["items"][0]["match"] == f2
    assert (DATA_DIR / "featured_deep_dives.js").is_file()
    assert publisher.run_build()["ok"]
    verify = publisher.run_publish([
        "build-and-verify",
        "--website-dir", str(WEBSITE_DIR),
        "--reports-dir", str(REPORTS_DIR),
        "--scope", "featured",
        "--skip-build",
        "--skip-image-check",
    ])
    assert verify.get("ok"), verify
    # Cleanup r2 by restoring featured to a non-disposable candidate first
    keep = candidates[0]
    assert client.put(
        "/api/admin/featured",
        json={
            "mode": "replace",
            "items": [{"brand": "Keep", "tab": "Keep", "match": keep["filename"], "meta": "m", "quote": "q", "gap": ""}],
        },
        headers=ADMIN,
    ).status_code == 200
    assert client.delete(f"/api/admin/reports/{r2['id']}", headers=ADMIN).status_code == 200


def test_article_delete_round_trip_and_index_cleanup(client):
    from app.services import publisher
    fname = "2026-12-16_彻底删除测试_report.md"
    unique_phrase = "待删除文章专属检索短语775511"
    pr = client.post(
        "/api/admin/reports",
        json={
            "title": "彻底删除测试",
            "date": "2026-12-16",
            "filename": fname,
            "content": f"# 彻底删除测试\n\n{unique_phrase}。",
            "category": "整车与OTA",
            "track": "oem",
            "summary": "彻底删除测试摘要。",
        },
        headers=ADMIN,
    )
    assert pr.status_code == 200, pr.text
    all_reports = client.get("/api/admin/reports", headers=ADMIN).json()["data"]
    target = next(r for r in all_reports if r["filename"] == fname)
    before_total = len(all_reports)
    src = REPORTS_DIR / target["relPath"]
    draft = src.parent / "未发布私稿.md"
    draft.write_text("# 保留同目录私稿", encoding="utf-8")

    # Record view & vote
    assert client.post(f"/api/reports/{target['id']}/view", headers=ORIGIN).status_code == 200
    assert client.post(f"/api/reports/{target['id']}/feedback", json={"vote": "up"}, headers=ORIGIN).status_code == 200

    impact = client.get(f"/api/admin/reports/{target['id']}/delete-impact", headers=ADMIN).json()["data"]
    assert impact["canDelete"] is True
    assert impact["dbStats"]["views"] == 1
    assert impact["dbStats"]["up"] == 1

    # Delete article
    idx_before = json.loads((DATA_DIR / "reports_index.json").read_text(encoding="utf-8"))
    idx_entry = next(r for r in idx_before["reports"] if r["id"] == target["id"])
    art_file = DATA_DIR.parent / idx_entry["contentFile"]
    assert art_file.is_file()

    del_res = client.delete(
        f"/api/admin/reports/{target['id']}",
        params={"revision": impact["revision"]},
        headers=ADMIN,
    )
    assert del_res.status_code == 200, del_res.text
    assert del_res.json()["data"]["totalReports"] == before_total - 1

    assert not src.exists()
    assert not art_file.exists()
    assert draft.is_file()  # draft in same folder must remain untouched

    after_json = json.loads((DATA_DIR / "reports.json").read_text(encoding="utf-8"))
    assert after_json["totalReports"] == before_total - 1
    assert all(r["id"] != target["id"] for r in after_json["reports"])
    assert (DATA_DIR / "reports.js").read_text(encoding="utf-8") == (
        "window.__DC_REPORTS__ = " + (DATA_DIR / "reports.json").read_text(encoding="utf-8") + ";\n"
    )
    after_idx = json.loads((DATA_DIR / "reports_index.json").read_text(encoding="utf-8"))
    assert after_idx["totalReports"] == before_total - 1
    assert all(r["id"] != target["id"] for r in after_idx["reports"])

    manifest = json.loads((DATA_DIR / "reports_manifest.json").read_text(encoding="utf-8"))
    assert fname not in manifest.get("publishedDates", {})
    assert fname not in manifest.get("overrides", {})

    assert client.get(f"/api/admin/reports/{target['id']}", headers=ADMIN).status_code == 404
    assert client.get("/api/reports/search", params={"q": unique_phrase}).json()["data"]["total"] == 0
    stats_after = client.get("/api/admin/stats", headers=ADMIN).json()["data"]
    assert all(r["id"] != target["id"] for r in stats_after["reports"])

    # Ensure rebuild doesn't resurrect it
    draft.unlink()
    assert publisher.run_build()["ok"]
    rebuilt = json.loads((DATA_DIR / "reports.json").read_text(encoding="utf-8"))
    assert all(r["id"] != target["id"] for r in rebuilt["reports"])


def test_article_delete_failure_rolls_back(client, monkeypatch):
    from app.services import publisher
    fname = "2026-12-16_删除回滚测试_report.md"
    pr = client.post(
        "/api/admin/reports",
        json={
            "title": "删除回滚测试",
            "date": "2026-12-16",
            "filename": fname,
            "content": "# 删除回滚测试\n\n模拟写入异常触发回滚。",
            "category": "整车与OTA",
            "track": "oem",
            "summary": "删除回滚摘要。",
        },
        headers=ADMIN,
    )
    assert pr.status_code == 200, pr.text
    all_reports = client.get("/api/admin/reports", headers=ADMIN).json()["data"]
    target = next(r for r in all_reports if r["filename"] == fname)
    src = REPORTS_DIR / target["relPath"]
    idx_data = json.loads((DATA_DIR / "reports_index.json").read_text(encoding="utf-8"))
    idx_entry = next(r for r in idx_data["reports"] if r["id"] == target["id"])
    art_path = DATA_DIR.parent / idx_entry["contentFile"]
    tracked = [
        src,
        art_path,
        DATA_DIR / "reports.json",
        DATA_DIR / "reports.js",
        DATA_DIR / "reports_index.json",
        DATA_DIR / "reports_manifest.json",
    ]
    snaps = {p: p.read_bytes() for p in tracked}

    original = publisher.atomic_write_text

    def fail_on_index(path, text):
        if path.name == "reports_index.json":
            raise OSError("simulated delete index write failure")
        original(path, text)

    monkeypatch.setattr(publisher, "atomic_write_text", fail_on_index)
    res = client.delete(f"/api/admin/reports/{target['id']}", headers=ADMIN)
    assert res.status_code == 500
    for p, b in snaps.items():
        assert p.exists() and p.read_bytes() == b
    # Clean up after rollback check
    monkeypatch.setattr(publisher, "atomic_write_text", original)
    assert client.delete(f"/api/admin/reports/{target['id']}", headers=ADMIN).status_code == 200
