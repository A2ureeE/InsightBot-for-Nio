# DC INSIGHT 动态更新接口说明

本站点所有动态内容均通过 `website/data/` 目录下的 JSON 文件驱动。网站在 HTTP 服务下会以 `cache: "no-store"` 实时读取 JSON，**AI 任务覆写文件后只需刷新浏览器即可生效**（若需 `file://` 双击离线打开，再运行一次 `python3 website/build.py` 即可将 JSON 同步镜像为 `.js`，脚本**不会覆盖**你已更新的 JSON）。

---

## 1. 新文章自动化导入：`reports/` → `website/data/reports.json`

### 管理员修改已发布文章

从运行 FastAPI 的站点进入 /admin.html，连接后台后在文章管理中选稿。下载原稿可获取 UTF-8 Markdown，也可在线直接编辑。上传修改稿只会载入编辑区，预览并确认发布后才更新原文。离线可以下载或导出草稿。总请求体上限为 256 KB。

- GET /api/admin/reports/{id} 返回正文和 revision，PUT 同一路径提交 revision 与 content。沿用 X-Admin-Token 鉴权，文件位置取自已发布索引。版本冲突时先导出草稿，重新载入最新版并核对。
- 原链接、分类、发布日期和等级保持不变。调整首行一级标题可以更改标题。摘要从修改稿重新提取。编辑会以北京时间写入 updatedDate 和 updated，生成在线 JSON 和离线 JS，正文不插入重复的 UPDATED 字样。保留生成稿的初始指纹，避免工作流重试覆盖管理员的修订。
- 新增、删除或重排周期简讯条目时，同步核对一览的锚点。未能唯一匹配的旧标题不自动关联其他文章。
- 验证可用 python3 -m pytest server/tests -q 和 node server/tests/test_reader.cjs。测试使用临时副本，不写真实文章。

### v2.2 阅读页等级与关联文章

专题 Markdown 旁的同名 .meta.json 包含 priority（P0 或 P1）、event、workflow 和 sha256。构建时核对正文指纹，将等级和事件编号写入 priority、eventId。周期简讯只映射有序 eventIds。阅读页据此关联已发布的专题，保留原文中已存在的链接。

历史专题可在 reports_manifest.json 的 overrides 中按文件名或报告 ID 填入已核实的 priority。周期稿、未定级稿和旧 P2 文章不显示徽章。标题、栏目和重点深析轮播都不用于推测等级。

### 方式 A（推荐）：放 Markdown + 跑构建脚本
1. 将新报告 `.md` 文件放入 `../DC_Bot_report/YYYY-MM-DD/` 目录（可通过 `DC_REPORTS_DIR` 或 `--reports-dir` 覆盖）。
2. 执行：
   ```bash
   python3 website/build.py
   ```
3. 自动扫描并生成 `website/data/reports.json`（及离线镜像 `reports.js`），同时拆分生成轻量首屏索引 `website/data/reports_index.json`（不含正文，附 `contentHash` 与 `contentFile`）及单篇正文文件 `website/data/articles/<sha256前16位>.json`，供前端按需加载与预取。
4. 后端 `GET /api/reports/search?q=<关键词>` 支持服务端全文检索与正文片段预览；未接后端时前端自动回落至本地元数据检索并按需懒加载 `reports.json`。

### 方式 B：直接覆写/追加 `website/data/reports.json`
每条报告对象格式：
```json
{
  "id": "2026-12-15_技术洞察日报",
  "filename": "2026-12-15_技术洞察日报.md",
  "relPath": "2026-12-15/2026-12-15_技术洞察日报.md",
  "date": "2026-12-16",
  "publishedDate": "2026-12-16",
  "reportDate": "2026-12-15",
  "isUpdated": false,
  "updatedDate": "",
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

## 2. 推送日期、摘要预览与元数据覆盖：`website/data/reports_manifest.json`

默认情况下，`build.py` 会：
1. 通过 `publishedDates` 读取每篇报告的实际推送上线日期作为展示与排序依据（`date` / `publishedDate`），未登记时自动回退到 `.md` 文件修改日期，并保留所属目录日期为 `reportDate`；
2. 若正文含 `> **今日速览**：...` 引用块，优先取该引用块作摘要预览（去掉前缀后最多 160 字），否则取正文第一段长度 ≥ 30 字的普通自然段（最多 150 字）。

如果 AI 希望**显式指定某篇报告的推送日期、摘要预览或分类**而不改原始 Markdown，只需写入 `website/data/reports_manifest.json`：
```json
{
  "publishedDates": {
    "2026-12-15_技术洞察日报.md": "2026-12-16"
  },
  "overrides": {
    "2026-12-15_技术洞察日报.md": {
      "summary": "这里是自定义的首页摘要预览文案。",
      "category": "技术洞察日报",
      "track": "daily"
    }
  }
}
```
然后重新执行 `python3 website/build.py`（使用 `../DC_Bot/insight-publisher/scripts/publish_website.py build-and-verify --expected-files ...` 时会自动把新报告登记进 `publishedDates`）。

---

## 3. 首页四个关键数字：`website/data/daily_metrics.json`

**仅在跑完每日报告/周报/月度报告等周期汇总报告时更新**（单主题或无周期汇总报告的普通发布不改动此文件），刷新浏览器立即生效：
```json
{
  "date": "2026-12-15",
  "sourceReport": "reports/2026-12-15/2026-12-15_技术洞察日报.md",
  "items": [
    {
      "value": "97.58万",
      "label": "1—10月中国市场前装单芯片舱驾一体装机量",
      "sub": "同比 +2092.27% · 高工口径",
      "priority": "P0",
      "eventId": "fca726079849abe08672",
      "reportMatch": "车联天下",
      "anchor": "",
      "motif": "ring"
    }
  ]
}
```
- `motif` 可选（共 12 种）：`ring`（同心环）/ `grid`（点阵网格）/ `bars`（频谱柱状）/ `frame`（聚焦框）/ `radar`（雷达扫描）/ `wave`（脉冲波形）/ `orbit`（轨道节点）/ `chip`（芯片封装）/ `dial`（仪表刻度）/ `nodes`（拓扑网络）/ `stack`（架构叠层）/ `steps`（阶梯跃迁）
- `priority` / `eventId` / `reportMatch` / `anchor` 跳转契约：
  - **P0 / P1**：点击直接进入对应专题文章（优先按 `eventId` 匹配已发布的 P0/P1 专题，其次按非周期 `reportMatch` 命中）；若对应专题尚未发布，允许 `reportMatch` 留空（`""`），前端将卡片渲染为待发布不可点击态（`.is-pending`），待专题上线后自动激活（`build-and-verify` 非 `--skip-build` 下会自动回填 `reportMatch`）。
  - **P2**：`reportMatch` 指向当期周期日报，并填写 `anchor`（如 `"brief-3"`）；点击直接进入日报并滚动定位到对应小标题锚点（`#/report/<id>?anchor=brief-3`）。

---

## 4. 重点深析轮播：`website/data/featured_deep_dives.json`

**仅在用户通过 `【调研BOT】【深析】<文章标题>` 手动指定时更新**（日常日报与普通发布不自动覆写本文件），建议使用 `../DC_Bot/insight-publisher/scripts/publish_website.py upsert-featured` 置顶追加或替换：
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

用户在「快速检索与订阅」中加入订阅队列后，保存在浏览器 `localStorage`，点击「导出 JSON」可下载标准队列文件供 Bot 读取。两个入口：检索未命中时点击「加入订阅队列（专题研究）」，`type` 为 `专题研究`（Bot 从零采集）；检索命中时点击「+ 订阅 Bot 推送」，`type` 为 `专题跟进`（课题已收录，Bot 跟进推送后续文章）：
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
    },
    {
      "topic": "S-CORE",
      "type": "专题跟进",
      "status": "queued",
      "createdAt": "2026-12-15"
    }
  ]
}
```

---

## 6. 系统反馈接口与导出格式：`system_feedback.json`

读者在「快速检索、订阅与反馈」中切换至「系统反馈」模式，共用同一输入框提交对报告内容、检索体验、Bot 推送或界面的建议与问题。支持同源 FastAPI + SQLite 持久化，离线或静态托管时自动回落浏览器 `localStorage`（`dc_system_feedback_v1`），并支持导出 JSON：

- 读者侧：`GET /api/system-feedback`、`POST /api/system-feedback`、`DELETE /api/system-feedback/{id}`
- 管理侧（需 `X-Admin-Token`）：`GET /api/admin/system-feedback`、`GET /api/admin/system-feedback/export`、`DELETE /api/admin/system-feedback/{id}`

导出格式：
```json
{
  "exportedAt": "2026-12-23T08:00:00.000Z",
  "type": "system_feedback",
  "items": [
    {
      "id": 1,
      "category": "功能建议",
      "content": "希望能按车型对比座舱芯片方案",
      "contact": "张三 / 飞书",
      "status": "new",
      "createdAt": "2026-12-23 16:00"
    }
  ]
}
```
- `category` 可选值：`功能建议` | `内容质量` | `体验优化` | `问题反馈`
