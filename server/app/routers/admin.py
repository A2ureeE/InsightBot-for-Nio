"""管理侧接口：全部要求 X-Admin-Token。"""

from __future__ import annotations

import json
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Query

from .. import config, security
from ..errors import ApiError, envelope
from ..schemas import DailyMetricsPayload, FeaturedPayload, ReportCreate, ArticleUpdate
from ..services import publisher, article_edits
from ..services import reports as reports_service
from ..services import stats as stats_service
from ..services import subscriptions as subscriptions_service
from ..services import system_feedback as system_feedback_service

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(security.require_admin)])


def _read_data_json(name: str) -> Dict[str, Any]:
    path = config.DATA_DIR / name
    if not path.is_file():
        raise ApiError(404, "not_found", f"{name} 不存在")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise ApiError(500, "invalid_json", f"{name} 解析失败: {exc}")


@router.get("/stats")
def get_stats() -> Dict[str, Any]:
    return envelope(data=stats_service.aggregate())


@router.get("/daily-metrics")
def get_daily_metrics() -> Dict[str, Any]:
    return envelope(data=_read_data_json("daily_metrics.json"))


@router.put("/daily-metrics")
def put_daily_metrics(body: DailyMetricsPayload) -> Dict[str, Any]:
    result = publisher.save_daily_metrics(body.model_dump())
    return envelope(data=result, message="首页四个关键数字已更新")


@router.get("/featured")
def get_featured() -> Dict[str, Any]:
    return envelope(data=_read_data_json("featured_deep_dives.json"))


@router.put("/featured")
def put_featured(body: FeaturedPayload) -> Dict[str, Any]:
    items = [item.model_dump(exclude_none=True) for item in body.items]
    result = publisher.save_featured(body.mode, items, body.updatedAt or "")
    return envelope(data=result, message="重点深析已更新")


@router.get("/reports")
def get_reports() -> Dict[str, Any]:
    return envelope(data=reports_service.list_reports_meta())


@router.get("/reports/{report_id}")
def get_article(report_id: str) -> Dict[str, Any]:
    return envelope(data=article_edits.get_article(report_id))


@router.put("/reports/{report_id}")
def put_article(report_id: str, body: ArticleUpdate) -> Dict[str, Any]:
    result = article_edits.update_article(report_id, body.revision, body.content)
    return envelope(data=result, message="已更新并重新渲染" if result["changed"] else "正文无变化")


@router.get("/reports/{report_id}/delete-impact")
def get_article_delete_impact(report_id: str) -> Dict[str, Any]:
    return envelope(data=article_edits.get_delete_impact(report_id))


@router.delete("/reports/{report_id}")
def delete_article(
    report_id: str,
    revision: Optional[str] = Query(None),
    cleanup_featured: bool = Query(False),
) -> Dict[str, Any]:
    result = article_edits.delete_article(
        report_id,
        revision=revision,
        cleanup_featured=cleanup_featured,
    )
    return envelope(data=result, message="文章已删除并同步更新全部索引")


@router.post("/reports")
def post_report(body: ReportCreate) -> Dict[str, Any]:
    result = publisher.publish_report(body.model_dump())
    return envelope(data=result, message="报告已落盘并通过构建校验")


@router.get("/subscriptions/export")
def export_subscriptions() -> Dict[str, Any]:
    return envelope(data=subscriptions_service.export_payload())


@router.get("/subscriptions")
def list_subscriptions(
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    return envelope(data=subscriptions_service.list_all(limit, offset))


@router.delete("/subscriptions/{subscription_id}")
def delete_subscription(subscription_id: int) -> Dict[str, Any]:
    subscriptions_service.delete_by_id(subscription_id)
    return envelope(data={"id": subscription_id}, message="订阅项已删除")


@router.get("/system-feedback/export")
def export_system_feedback() -> Dict[str, Any]:
    return envelope(data=system_feedback_service.export_payload())


@router.get("/system-feedback")
def list_system_feedback(
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    return envelope(data=system_feedback_service.list_all(limit, offset))


@router.delete("/system-feedback/{feedback_id}")
def delete_system_feedback(feedback_id: int) -> Dict[str, Any]:
    system_feedback_service.delete_by_id(feedback_id)
    return envelope(data={"id": feedback_id}, message="反馈项已删除")
