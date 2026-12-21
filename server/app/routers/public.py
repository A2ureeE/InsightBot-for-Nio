"""读者侧接口：赞/踩、访问量、订阅队列。"""

from __future__ import annotations

from typing import Any, Dict

from fastapi import APIRouter, Depends

from .. import security
from ..errors import ApiError, envelope
from ..schemas import SubscriptionCreate, VoteRequest
from ..services import reports as reports_service
from ..services import stats as stats_service
from ..services import subscriptions as subscriptions_service

router = APIRouter(prefix="/api", tags=["public"])


def _ensure_report(report_id: str) -> None:
    if not reports_service.report_exists(report_id):
        raise ApiError(404, "report_not_found", "报告不存在")


@router.get("/reports/{report_id}/feedback")
def get_feedback(report_id: str, client_id: str = Depends(security.client_id_dep)) -> Dict[str, Any]:
    _ensure_report(report_id)
    return envelope(data=stats_service.get_feedback(report_id, client_id))


@router.post("/reports/{report_id}/feedback", dependencies=[Depends(security.require_same_origin)])
def post_feedback(
    report_id: str,
    body: VoteRequest,
    client_id: str = Depends(security.client_id_dep),
) -> Dict[str, Any]:
    _ensure_report(report_id)
    security.VOTE_LIMITER.check(f"{client_id}:{report_id}")
    return envelope(data=stats_service.set_vote(report_id, client_id, body.vote))


@router.post("/reports/{report_id}/view", dependencies=[Depends(security.require_same_origin)])
def post_view(report_id: str, client_id: str = Depends(security.client_id_dep)) -> Dict[str, Any]:
    _ensure_report(report_id)
    security.VIEW_LIMITER.check(f"{client_id}:{report_id}")
    return envelope(data={"views": stats_service.record_view(report_id, client_id)})


@router.get("/subscriptions")
def get_subscriptions(client_id: str = Depends(security.client_id_dep)) -> Dict[str, Any]:
    return envelope(data=subscriptions_service.list_for_client(client_id))


@router.post("/subscriptions", dependencies=[Depends(security.require_same_origin)])
def add_subscription(
    body: SubscriptionCreate,
    client_id: str = Depends(security.client_id_dep),
) -> Dict[str, Any]:
    security.SUBSCRIPTION_LIMITER.check(client_id)
    topic = subscriptions_service.clean_topic(body.topic)
    return envelope(data=subscriptions_service.add(client_id, topic, body.type))


@router.delete("/subscriptions/{topic}", dependencies=[Depends(security.require_same_origin)])
def remove_subscription(
    topic: str,
    client_id: str = Depends(security.client_id_dep),
) -> Dict[str, Any]:
    security.SUBSCRIPTION_LIMITER.check(client_id)
    cleaned = subscriptions_service.clean_topic(topic)
    return envelope(data=subscriptions_service.remove(client_id, cleaned))
