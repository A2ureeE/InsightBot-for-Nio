# DC INSIGHT 动态更新接口说明

本站点所有动态内容均通过 `website/data/` 目录下的 JSON 文件驱动。网站在 HTTP 服务下会以 `cache: "no-store"` 实时读取 JSON，**AI 任务覆写文件后只需刷新浏览器即可生效**（若需 `file://` 双击离线打开，再运行一次 `python3 website/build.py` 即可将 JSON 同步镜像为 `.js`，脚本**不会覆盖**你已更新的 JSON）。

---

## 1. 新文章自动化导入：`reports/` → `website/data/reports.json`

### 方式 A（推荐）：放 Markdown + 跑构建脚本
1. 将新报告 `.md` 文件放入 `reports/YYYY-MM-DD/` 目录。
2. 执行：
   ```bash
   python3 website/build.py
   ```
3. 自动扫描并生成 `website/data/reports.json`（及离线镜像 `reports.js`）。

### 方式 B：直接覆写/追加 `website/data/reports.json`
每条报告对象格式：
```json
{
  "id": "2026-12-15_技术洞察日报",
  "filename": "2026-12-15_技术洞察日报.md",
  "relPath": "2026-12-15/2026-12-15_技术洞察日报.md",
  "date": "2026-12-15",
  "title": "技术洞察日报 · 2026-12-15（数字座舱）",
  "summary": "摘要预览文案（显示在首页归档悬停展开区域及日报入口处）",
  "category": "技术洞察日报",
  "track": "daily",
  "readMinutes": 10,
  "charCount": 3800,
  "sourceCount": 4,
  "content": "# 完整 Markdown 正文..."
}
```
- `track` 可选值：`daily` | `soc` | `ai` | `os` | `oem` | `health`

---

## 2. 摘要预览与元数据覆盖：`website/data/reports_manifest.json`

默认情况下，`build.py` 会这样提取摘要预览（`summary`）：
1. 若正文含 `> **今日速览**：...` 引用块，优先取该引用块（去掉前缀后最多 160 字）。
2. 否则取正文第一段长度 ≥ 30 字的普通自然段（最多 150 字）。

如果 AI 希望**显式指定某篇报告的摘要预览或分类**而不改原始 Markdown，只需写入 `website/data/reports_manifest.json`：
```json
{
  "overrides": {
    "2026-12-15_技术洞察日报.md": {
      "summary": "这里是自定义的首页摘要预览文案。",
      "category": "技术洞察日报",
      "track": "daily"
    }
  }
}
```
然后重新执行 `python3 website/build.py`。

---

## 3. 首页四个关键数字：`website/data/daily_metrics.json`

AI 每日跑完日报后覆写此文件，刷新浏览器立即生效：
```json
{
  "date": "2026-12-15",
  "sourceReport": "reports/2026-12-15/2026-12-15_技术洞察日报.md",
  "items": [
    {
      "value": "97.58万",
      "label": "1—10月中国市场前装单芯片舱驾一体装机量",
      "sub": "同比 +2092.27% · 高工口径",
      "reportMatch": "车联天下",
      "motif": "ring"
    }
  ]
}
```
- `motif` 可选：`ring` / `grid` / `bars` / `frame`
- `reportMatch`：点击卡片后跳转匹配的报告关键词、文件名片段或报告 `id`

---

## 4. 重点深析轮播：`website/data/featured_deep_dives.json`

覆写此文件即可更新首页黑色「重点深析」轮播卡片：
```json
{
  "updatedAt": "2026-12-15",
  "items": [
    {
      "num": "01",
      "brand": "AL-A2 / 8797",
      "tab": "舱驾一体",
      "match": "车联天下",
      "meta": "芯片与舱驾 · 2026-12-15 · 5 篇文献溯源",
      "quote": "核心工程判断引用语...",
      "gap": "缺口：未公开项说明"
    }
  ]
}
```

---

## 5. 订阅队列导出格式：`subscription_queue.json`

用户在「快速检索与订阅」中输入知识库未收录的关键词并点击「加入订阅队列（专题研究）」后，保存在浏览器 `localStorage`，点击「导出 JSON」可下载标准队列文件供 Bot 读取：
```json
{
  "exportedAt": "2026-12-15T07:00:00.000Z",
  "type": "subscription_queue",
  "items": [
    {
      "topic": "车载卫星通信",
      "type": "专题研究",
      "status": "queued",
      "createdAt": "2026-12-15"
    }
  ]
}
```
