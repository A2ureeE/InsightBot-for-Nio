"""请求体模型。"""

from __future__ import annotations

from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict

VoteType = Literal["up", "down"]
SubscriptionType = Literal["专题研究", "专题跟进"]
FeedbackCategory = Literal["功能建议", "内容质量", "体验优化", "问题反馈"]


class VoteRequest(BaseModel):
    vote: Optional[VoteType] = None


class SubscriptionCreate(BaseModel):
    topic: str
    type: SubscriptionType = "专题研究"


class SystemFeedbackCreate(BaseModel):
    content: str
    category: FeedbackCategory = "功能建议"
    contact: str = ""


class MetricItem(BaseModel):
    model_config = ConfigDict(extra="allow")

    value: str
    label: str
    sub: str
    reportMatch: str = ""
    motif: str
    priority: str = ""
    eventId: str = ""
    anchor: str = ""


class DailyMetricsPayload(BaseModel):
    model_config = ConfigDict(extra="allow")

    date: str
    sourceReport: str = ""
    items: List[MetricItem]


class FeaturedItem(BaseModel):
    model_config = ConfigDict(extra="allow")

    brand: str
    tab: str
    match: str
    meta: str
    quote: str
    gap: str = ""
    num: Optional[str] = None


class FeaturedPayload(BaseModel):
    mode: Literal["append", "replace"] = "replace"
    items: List[FeaturedItem]
    updatedAt: Optional[str] = None


class ReportCreate(BaseModel):
    title: str
    date: str
    filename: str
    content: str
    category: str = "技术洞察"
    track: str = "daily"
    summary: str = ""


class ArticleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: str
    content: str
