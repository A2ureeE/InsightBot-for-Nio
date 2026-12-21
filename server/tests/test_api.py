"""端到端接口测试。所有落盘操作都在临时 DC_ROOT 副本内进行，不触碰真实工作区。"""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = SERVER_DIR.parent
sys.path.insert(0, str(SERVER_DIR))

_TMP_ROOT = Path(tempfile.mkdtemp(prefix="dc-insight-test-"))
shutil.copytree(REPO_ROOT / "website", _TMP_ROOT / "website")
shutil.copytree(REPO_ROOT / "reports", _TMP_ROOT / "reports")
_SCRIPTS_DIR = _TMP_ROOT / "insight-publisher" / "scripts"
_SCRIPTS_DIR.mkdir(parents=True)
shutil.copy2(
    REPO_ROOT / "insight-publisher" / "scripts" / "publish_website.py",
    _SCRIPTS_DIR / "publish_website.py",
)

os.environ["DC_ROOT"] = str(_TMP_ROOT)
os.environ["DC_ADMIN_TOKEN"] = "test-token"
os.environ["DC_ALLOWED_HOSTS"] = "testserver,localhost,127.0.0.1"
os.environ["DC_DB_PATH"] = str(_TMP_ROOT / "server-data" / "test.db")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

ADMIN = {"X-Admin-Token": "test-token"}
ORIGIN = {"Origin": "http://testserver"}
WEBSITE_DIR = _TMP_ROOT / "website"
DATA_DIR = WEBSITE_DIR / "data"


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


def test_admin_requires_token(client):
    assert client.get("/api/admin/stats").status_code == 401
    assert client.get("/api/admin/stats", headers={"X-Admin-Token": "wrong"}).status_code == 401


def test_admin_stats_shape(client):
    data = client.get("/api/admin/stats", headers=ADMIN).json()["data"]
    reports_json = json.loads((DATA_DIR / "reports.json").read_text(encoding="utf-8"))
    assert len(data["reports"]) == reports_json["totalReports"]
    assert set(data["totals"]) == {"up", "down", "views", "reports", "queue"}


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

    assert (DATA_DIR / "daily_metrics.json").read_text(encoding="utf-8") == original_text


def test_admin_daily_metrics_save(client):
    payload = json.loads((DATA_DIR / "daily_metrics.json").read_text(encoding="utf-8"))
    payload["items"][0]["value"] = "88.88万"

    res = client.put("/api/admin/daily-metrics", json=payload, headers=ADMIN)
    assert res.status_code == 200, res.text
    saved = json.loads((DATA_DIR / "daily_metrics.json").read_text(encoding="utf-8"))
    assert saved["items"][0]["value"] == "88.88万"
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
    assert (_TMP_ROOT / "reports" / "2026-12-16" / "2026-12-16_测试报告_report.md").is_file()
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
    src = _TMP_ROOT / "reports" / doc["relPath"]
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
    paths.append(_TMP_ROOT/"reports"/item["relPath"])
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
    source = _TMP_ROOT / "reports" / item["relPath"]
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
    path = _TMP_ROOT / "reports"/day/(day+"_技术洞察日报.md")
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
