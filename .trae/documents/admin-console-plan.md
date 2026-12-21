# DC INSIGHT 后台管理员页面（纯前端 + 预留接口）

## Context

站点 `website/` 目前是纯静态（`index.html` + `app.js` + `styles.css` + `data/*.json`，由 `build.py` 生成数据），没有任何后端、鉴权和访问量埋点。运营侧需要一个后台页面，集中查看点赞数与文章访问量、手动推送文章、查看订阅队列、编辑首页四个数据 Box、手动挑选精华文章推送到主页。

已确认的边界（用户明确决策）：

- **只做前端**，后端接口先留出（预留 API 层 + 桩实现），不写任何服务端代码。
- 点赞数 / 访问量：**后台只留展示位**，不改文章页、不加埋点。
- 入口与鉴权：**先留空**，不在 `index.html` 加入口链接或路由，不做登录。
- 「新闻」= 首页四个数据 Box（`daily_metrics.json` 的 4 项），不新增新闻板块。
- 编辑后的四个数据**默认不注入首页**（`app.js` 零改动），后台内做实时预览 + 导出 JSON；若后续需要同浏览器即时生效，再在 `loadDailyMetrics()`（app.js L236）加读本地覆盖层的开关。

## 文件清单（现有文件零改动）

| 文件 | 职责 |
|---|---|
| `website/admin.html`（新增） | 页面骨架；`<link>` 顺序 `styles.css` → `admin.css`；脚本顺序 `data/reports.js` → `data/daily_metrics.js` → `data/featured_deep_dives.js` → `admin-api.js` → `admin.js`。**不加载 `app.js`**（避免其路由与滚动动效初始化）。head 沿用 index.html 的 Google Fonts 与 title 规范。 |
| `website/admin-api.js`（新增） | 暴露 `window.AdminAPI`，后台页唯一数据出入口：remote（预留）→ local 草稿 → `data/*.json` 三级降级 + 导出 JSON 工具。 |
| `website/admin.js`（新增） | IIFE，各区块渲染与表单交互，只调用 `AdminAPI`。 |
| `website/admin.css`（新增） | 只增量新增组件（表单 / 表格 / 徽标 / 栅格 / 浅色队列），token 全部取自 `styles.css`。 |

## 页面结构（命名沿用现有风格）

页头 `.adm-header`：`.brand-lockup`（`.brand-square` + DC INSIGHT）+ `.eyebrow`「ADMIN CONSOLE · 后端未接入」+ `#adm-mode-badge`「本地草稿 · 未发布」。

1. **`#adm-overview` 数据总览**：`.adm-stat-grid` 四个 `.adm-stat`（赞合计 / 踩合计 / 报告数 / 队列条数）；下方 `.adm-table` 文章明细（标题 / 分类 / 日期 / up / down / 访问量）。点赞与访问量来自 `AdminAPI.getStats()`，未接入时渲染 `—` + `.adm-badge--reserved`「接口预留」，不伪造数字。
2. **`#adm-metrics` 四个数据 Box**：`#adm-metrics-date`、`#adm-metrics-source` + 4 张 `.adm-metric-editor`（`value` / `label` / `sub` / `reportMatch` 输入，`motif` 为 `<select>` ring|grid|bars|frame）；右侧 `.adm-metric-preview` 复用 `.metric-card.grain-dark` 与 `.motif-ring/.motif-grid/.motif-bars/.motif-frame` 做即时预览；按钮 `#adm-metrics-save` / `#adm-metrics-reset` / `#adm-metrics-export`。校验 `items.length === 4`、motif 枚举。
3. **`#adm-featured` 精华选择与推送**：左 `#adm-report-picker`（`#adm-picker-search` + 复选列表，数据源 `reports.json`），右 `#adm-featured-list`（每项可编辑 `num/brand/tab/match/meta/quote/gap`，可排序 / 删除）；按钮 `#adm-featured-push`、`#adm-featured-export`。保存前按 app.js `findReportByMatch` 同规则预校验 `match`，失配标 `.adm-badge--warn`。
4. **`#adm-push` 手动推送文章**：`#adm-push-form`（title / date / category / track `<select>` / summary / relPath / content `<textarea>`）。校验 title 非空、date 为 `YYYY-MM-DD`、track ∈ daily|soc|ai|os|oem|health、content 非空 → `AdminAPI.publishReport()`；降级为导出 `report_push_<id>.json`，并提示「并入 `data/reports.json` 或放入 `reports/` 后跑 `build.py`」。
5. **`#adm-queue` 订阅队列**：只读 `localStorage["dc_subscription_queue_v1"]`（与首页同 key），渲染 `.adm-queue-list/.adm-queue-item`；按钮 `#adm-queue-export`（沿用 `{exportedAt,type:"subscription_queue",items}` 格式）、`#adm-queue-clear`（二次确认）。

每个区块 head 右侧放 `.adm-status`（等宽 12px + 左侧 1px 钴蓝竖线），保存后写「已存本地草稿 · HH:MM:SS」。

## 预留接口层 `AdminAPI`

```js
window.AdminAPI = {
  config: { baseUrl: "", token: "" },   // baseUrl 为空 → 纯本地草稿
  getStats(), getDailyMetrics(), saveDailyMetrics(payload), resetDailyMetrics(),
  getFeatured(), pushFeatured(items), publishReport(report),
  getSubscriptionQueue(), clearSubscriptionQueue(), exportJSON(filename, obj)
};
```

- 统一返回 `{ ok, mode: "remote"|"local", data, message, error }`；`data` 严格对齐 `website/DATA_INTERFACE.md` 契约（metrics `{date,sourceReport,items[4]}`、featured `{updatedAt,items}`、stats `{reports:[{id,title,up,down,views:null}]}`）。
- remote：`fetch(baseUrl + "/api/admin/<resource>", { method, headers: { "Content-Type": "application/json", "X-Admin-Token": token }, body })`；非 2xx 或异常自动降级 local，message 提示「后端未接入，已存本地草稿」。
- local：覆盖层 `localStorage["dc_admin_overrides_v1"] = { updatedAt, dailyMetrics, featured, publishedReports }`；读优先级 remote → 覆盖层 → `data/*.json`（`file://` 回退 `window.__DC_*`）；每次写入后均可一键导出 JSON 供人工覆写。

## 视觉方案

`admin.html` 先 link `styles.css` 再 link `admin.css`，只增量不复制 token。复用：`.section-gutter`、`.eyebrow(.--on-dark)`、`.eyebrow-dot--cobalt`、`.hairline-rule`、`.section-heading`、`.pill(.--solid/--ghost/--light/--lg)`、`.grain-dark`、`.corner-pixel--bottom`、`.metric-card`、`.motif-*`、`.filter-pill`、`.page-btn`、`.brand-square`。

`admin.css` 新增：`.adm-grid-2/-4`（gap `var(--gutter)`）；`.adm-field` + `.adm-label`（JetBrains Mono 11px 大写）；`input/select/textarea` 统一 `border: 1px solid var(--rule); border-radius: 0; background: transparent`，focus `border-color: var(--cobalt)`（沿用 `.archive-search-wrap input` 语言）；`.adm-table`（th 等宽 11px、td 13px、行分隔 `var(--rule-light)`、hover `var(--sand-2)`）；`.adm-badge`（`--ok` 钴蓝实底白字、`--warn` amber 描边、`--reserved` `var(--chip-bg)`）；`.adm-status`。现有 `.queue-*` 是深底白字，浅底页面写浅色变体。

## 验证

```bash
cd /Users/azure.zhang/Desktop/work/DC_techreport/website && python3 -m http.server 8765
```

打开 `http://127.0.0.1:8765/admin.html`，检查点：

1. Network 中 `data/reports.json`、`daily_metrics.json`、`featured_deep_dives.json` 均 200，控制台无报错。
2. 改一个 Box 保存 → Local Storage 出现 `dc_admin_overrides_v1` 且 `items.length === 4`，预览卡片同步更新；导出的 JSON 与原文件 diff 仅改字段。
3. 精华选择 2–4 条且 `match` 全部命中；点「推送」显示接口预留提示而非静默失败。
4. 推送文章表单的非法 track / 日期被拦截，合法输入可导出条目 JSON。
5. 先在 `index.html` 加两条订阅再回后台，队列条数一致、导出格式与 `DATA_INTERFACE.md` 第 5 节一致。
6. `file://` 双击 `admin.html` 可运行（走 `window.__DC_*` 镜像）；`index.html` 行为与改动前完全一致。

## 风险与注意事项

- `build.py` 会整体重写 `data/reports.json` 与 `.js` 镜像 → 后台不直写文件，只导出 JSON；正式发布仍走「放 `reports/` + 跑 `build.py`」。
- localStorage 按 origin 隔离（`file://` / `localhost` / 线上域名互不共享），草稿不会同步给他人 → 页头常驻「本地草稿 · 未发布」并提供 reset。
- 点赞来自读者浏览器的 `dc_report_feedback_v1`，后台只能看到本机数据；访问量无埋点 → 展示位留空。
- 无鉴权、URL 可直接访问 → 仅本地自用，上线前必须加网关或 Basic Auth。
- `track` 越枚举会破坏首页筛选；精华 `match` 失配会让首页「阅读」按钮失效，故保存前必须预校验。
