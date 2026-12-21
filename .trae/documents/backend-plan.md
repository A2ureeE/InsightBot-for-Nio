# DC INSIGHT 后端实施方案（FastAPI + SQLite，内网常驻）

## 1. 目标与范围

为纯静态站点 `website/` 补齐「预留后端」，并把 [admin-console-plan.md](file:///Users/azure.zhang/Desktop/work/DC_techreport/.trae/documents/admin-console-plan.md) 中**尚未落地**的后台前端一并补齐，使以下能力真正跨用户生效：

| 能力 | 现状 | 目标 |
|---|---|---|
| 文章赞/踩 | 仅本机 `localStorage["dc_report_feedback_v1"]`（[app.js](file:///Users/azure.zhang/Desktop/work/DC_techreport/website/app.js#L1239-L1289)） | 服务端按 `report_id` 聚合，跨用户可见 |
| 文章访问量 | 无埋点（计划文档 L28 只留展示位） | 阅读页上报，服务端计数 |
| 订阅队列 | 仅本机 `localStorage["dc_subscription_queue_v1"]`（[app.js](file:///Users/azure.zhang/Desktop/work/DC_techreport/website/app.js#L568-L637)） | 入库，后台可查、可导出给 Bot |
| 首页 4 个关键数字 | 只能手改 `data/daily_metrics.json` | 后台编辑 → 校验 → 落盘 → 镜像刷新 |
| 重点深析轮播 | 只能跑 `publish_website.py upsert-featured` | 后台选择/编辑 → 校验 → 落盘 |
| 手动推送文章 | 只能手放 `reports/` + 跑 `build.py` | 后台表单 → 落盘 `reports/` → 构建校验 |
| 后台页面 | **不存在**（全仓仅计划 md） | 补建 `admin.html / admin-api.js / admin.js / admin.css` |

**明确不做**（避免过度设计）：全文搜索仍走前端内存检索（29 篇 / `reports.json` 487K 完全够用）；不做读者登录/注册/评论；不做订阅队列自动喂给 Bot（只提供导出接口，格式沿用 [DATA_INTERFACE.md](file:///Users/azure.zhang/Desktop/work/DC_techreport/website/DATA_INTERFACE.md) 第 5 节）。

## 2. 现状关键事实（实现必须对齐）

- 数据加载双模：`index.html` L1321-1325 用 `<script>` 注入 `window.__DC_REPORTS__ / __DC_DAILY_METRICS__ / __DC_FEATURED__`；HTTP 下 [app.js](file:///Users/azure.zhang/Desktop/work/DC_techreport/website/app.js#L245-L259) 与 [app.js](file:///Users/azure.zhang/Desktop/work/DC_techreport/website/app.js#L1294-L1324) 再 `fetch("data/*.json", {cache:"no-store"})` 覆盖；`file:` 协议直接 return。**改造必须保留这一离线兜底**。
- [build.py](file:///Users/azure.zhang/Desktop/work/DC_techreport/website/build.py#L105-L226) 会**整体重写** `data/reports.json` + `reports.js`，并把 `daily_metrics.json` / `featured_deep_dives.json` 镜像成 `.js`（不覆盖 JSON）。后端不得手写 `reports.json`。
- [publish_website.py](file:///Users/azure.zhang/Desktop/work/DC_techreport/insight-publisher/scripts/publish_website.py) 已实现全部契约校验：`VALID_TRACKS`(L26)、`VALID_MOTIFS`(L27)、`find_report_exact`(L148-160，与前端 `findReportByMatch` 同规则但**无静默回退**)、`stamp_published_dates`(L172-196)、`cmd_merge_manifest`(L512)、`cmd_upsert_featured`(L570)、`cmd_build_and_verify`(L685)。后端**复用它，不重写校验**。
- `build-and-verify` 的硬护栏（改动前端时不可破坏）：`index.html` 的 `<meta name="referrer" content="no-referrer">`、`app.js` 的 `referrerpolicy="no-referrer"` 与 `reader-img-fallback`（L199-230 `verify_frontend_image_guardrails`）。
- `scope="full"` 会硬校验 `daily_metrics.sourceReport` 必须是周期汇总报告（L783-794）；后台手动编辑四个 Box 时**不能**用 `full`，用 `scope="single"`（此时 items 必填字段 / motif 枚举 / reportMatch 命中仍按 error 校验，L797-805）。
- 运行环境：Python 3.13.9，**未安装** fastapi/uvicorn；Node 22 可用但不用。工作区非 git 仓库。

## 3. 技术栈与目录

**技术栈**：Python 3.13 + FastAPI + Uvicorn（单 worker）+ SQLite（标准库 `sqlite3`，WAL 模式）+ Pydantic v2；测试用 pytest + httpx。静态站点由同一进程 `StaticFiles` 托管（同源，零 CORS）。

```
DC_techreport/
├── server/                      # 新增，全部后端代码（不污染 website/）
│   ├── app/
│   │   ├── main.py              # FastAPI 实例、路由注册、静态挂载、中间件
│   │   ├── config.py            # DC_ROOT / DC_ADMIN_TOKEN / DC_DB_PATH / DC_COOKIE_SECURE
│   │   ├── db.py                # sqlite3 连接、schema 初始化与迁移
│   │   ├── security.py          # admin token 校验、client_id cookie、同源校验、限流
│   │   ├── schemas.py           # Pydantic 请求/响应模型
│   │   ├── routers/
│   │   │   ├── public.py        # /api/reports/*、/api/subscriptions
│   │   │   └── admin.py         # /api/admin/*
│   │   └── services/
│   │       ├── reports.py       # 读 reports.json、id 校验、find_report_exact 复用
│   │       ├── stats.py         # 赞踩 / 访问量聚合
│   │       ├── subscriptions.py # 订阅队列 CRUD + 导出
│   │       └── publisher.py     # 文件锁 + 调 publish_website.py / build.py + 原子写
│   ├── data/dc_insight.db       # 运行时生成
│   ├── tests/test_api.py
│   ├── requirements.txt
│   └── run.sh
└── deploy/dc-insight-api.service  # systemd 单元
```

依赖：`fastapi`、`uvicorn[standard]`、`pydantic`、`httpx`、`pytest`（内网服务器需内网 PyPI 镜像或离线 wheel）。

## 4. 数据模型（SQLite）

```sql
-- 赞/踩：每 client 每篇一票，语义与现有 localStorage 一致（再点同类型=撤销）
CREATE TABLE IF NOT EXISTS votes (
  report_id  TEXT NOT NULL,
  client_id  TEXT NOT NULL,
  vote       TEXT NOT NULL CHECK (vote IN ('up','down')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (report_id, client_id)
);

-- 访问量：原始流水 + 30 分钟同 client 去重
CREATE TABLE IF NOT EXISTS views (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id  TEXT NOT NULL,
  client_id  TEXT NOT NULL,
  viewed_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_views_report ON views(report_id, client_id, viewed_at);

-- 订阅队列：topic 唯一（按 client 维度去重，与前端 addToQueue 去重规则一致）
CREATE TABLE IF NOT EXISTS subscriptions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  topic      TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('专题研究','专题跟进')),
  status     TEXT NOT NULL DEFAULT 'queued',
  client_id  TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (topic, client_id)
);
```

`report_id` 一律使用 `reports.json` 中的 `id`（由 `build.py make_id()` 生成的 slug）；写入前校验该 id 存在，否则 404。

## 5. API 契约

统一响应包：`{ "ok": bool, "mode": "remote", "data": ..., "message": str, "error": str|null }`（与 admin-console-plan.md L47 对齐）。

### 5.1 读者侧（无需登录，靠 HttpOnly cookie 标识）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/reports/{id}/feedback` | 返回 `{up, down, myVote}`；id 不存在 → 404 |
| POST | `/api/reports/{id}/feedback` | body `{"vote":"up"\|"down"\|null}`；`null` 或与当前相同 → 撤销；返回最新 `{up, down, myVote}` |
| POST | `/api/reports/{id}/view` | 记录一次阅读（同 client 同篇 30 分钟内去重），返回 `{views}` |
| GET | `/api/subscriptions` | 当前 client 的订阅列表 |
| POST | `/api/subscriptions` | body `{"topic","type"}`；重复 topic → 409；返回列表 |
| DELETE | `/api/subscriptions/{topic}` | 移除（URL 编码） |

客户端标识：首次请求由后端 `Set-Cookie: dc_client_id=<uuid4>; HttpOnly; SameSite=Lax; Max-Age=31536000; Path=/`（`Secure` 由 `DC_COOKIE_SECURE` 控制，默认关，因内网走 HTTP）。前端一律 `credentials: "same-origin"`，不自造 ID。

### 5.2 管理侧（全部要求 `X-Admin-Token`，与计划文档 L48 一致）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/admin/stats` | `{totals:{up,down,views,reports,queue}, reports:[{id,title,category,date,up,down,views}]}`；`reports` 元数据取自 `reports.json` |
| GET | `/api/admin/daily-metrics` | 读 `data/daily_metrics.json` |
| PUT | `/api/admin/daily-metrics` | 校验 → 原子写 JSON → 跑 `build.py` 刷 `.js` 镜像 → `build-and-verify --scope single --skip-build --skip-image-check` 复核；失败则回滚原文件并返回 `errors` |
| GET | `/api/admin/featured` | 读 `data/featured_deep_dives.json` |
| PUT | `/api/admin/featured` | body `{mode:"append"\|"replace", items:[...]}` → `publish_website.py upsert-featured`（内部校验 `match` 命中、自动编号、上限 4）→ `build.py` |
| GET | `/api/admin/reports` | 报告清单（**不含 `content`**，避免 487K 传输） |
| POST | `/api/admin/reports` | body `{title,date,category,track,summary,filename,content}` → 落盘 `reports/<date>/<filename>.md` → `merge-manifest`（写 summary/category/track 覆盖）→ `build-and-verify --scope single --expected-files <filename> --publish-date <date>`；返回校验 JSON |
| GET | `/api/admin/subscriptions` | 全量订阅（分页 `limit/offset`） |
| DELETE | `/api/admin/subscriptions/{id}` | 删除单条 |
| GET | `/api/admin/subscriptions/export` | 返回 `{exportedAt, type:"subscription_queue", items:[{topic,type,status,createdAt}]}`（DATA_INTERFACE.md 第 5 节格式，供 Bot 读取） |

**写入策略（关键）**：`services/publisher.py` 用 `fcntl.flock` 锁 `server/data/.publish.lock` 串行化所有落盘操作（与流水线 CLI 并发时互斥）；JSON 一律「写临时文件 → `os.replace`」原子替换；子进程调用 `sys.executable publish_website.py ...`，解析其 stdout JSON 作为结果回传。所有落盘类接口在锁内完成，接口为同步 `def`（FastAPI 线程池执行），避免阻塞事件循环。

## 6. 前端改造

### 6.1 新增 `website/dc-api.js`（读者侧 API 客户端）

暴露 `window.DCApi`，与 `AdminAPI` 同风格的降级语义：`{ok, mode:"remote"|"local", data, error}`；`file:` 协议或网络异常时 `mode:"local"`，由调用方回落到 localStorage。方法：`getFeedback(id)`、`vote(id,type)`、`trackView(id)`、`listSubscriptions()`、`addSubscription(topic,type)`、`removeSubscription(topic)`。

### 6.2 `website/app.js` 最小侵入改动（保留 localStorage 兜底）

- [app.js](file:///Users/azure.zhang/Desktop/work/DC_techreport/website/app.js#L1236-L1289) 反馈区：`renderReaderFeedback(id)` 打开文章时先渲染本地值，再 `DCApi.getFeedback(id)` 用服务端 `{up,down,myVote}` 覆盖；`voteReaderFeedback(type)` 保持本地乐观更新后调 `DCApi.vote()`，成功则用返回值校正，失败保留本地结果。
- [app.js](file:///Users/azure.zhang/Desktop/work/DC_techreport/website/app.js#L1169) `showReader()` 末尾追加 `DCApi.trackView(report.id)`（仅 HTTP 协议）。
- [app.js](file:///Users/azure.zhang/Desktop/work/DC_techreport/website/app.js#L568-L637) 订阅队列：`loadQueue()` 启动时以服务端列表为准覆盖本地（同源时）；`addToQueue` / 移除 / 清空 同步调用 `DCApi`；导出 JSON 逻辑不变。
- `index.html` L1321-1325 脚本顺序追加 `<script src="dc-api.js?v=...">`（放在 `app.js` 之前）。
- **禁止删除** `referrerpolicy="no-referrer"`、`reader-img-fallback`、`<meta name="referrer" content="no-referrer">`。

### 6.3 补建后台前端（按 admin-console-plan.md 落地）

新增 `website/admin.html`、`admin-api.js`、`admin.js`、`admin.css`：

- `admin-api.js`：`window.AdminAPI` 按计划文档 L39-49 实现，`config.baseUrl=""`（同源）、`config.token` 存 `sessionStorage`；保留 remote → local 草稿（`dc_admin_overrides_v1`）→ `data/*.json` 三级降级，后端不可达时后台仍可用。
- `admin.html`：脚本顺序 `data/reports.js` → `data/daily_metrics.js` → `data/featured_deep_dives.js` → `admin-api.js` → `admin.js`，**不加载 `app.js`**；页头 `#adm-mode-badge` 根据 `AdminAPI` 探测结果显示「已连接后端」或「本地草稿 · 未发布」。
- 五个区块按计划文档 L28-32：数据总览（真实赞/踩/访问量，不再渲染 `—`）、四个数据 Box 编辑 + 实时预览、精华选择与推送、手动推送文章、订阅队列（改为读服务端，保留导出）。
- `admin.css`：只增量新增，token 全部取自 [styles.css](file:///Users/azure.zhang/Desktop/work/DC_techreport/website/styles.css#L6-L48)（`--cobalt` 现为 `#00959a`，`--sand-*`、`--rule`、`--chip-bg`、`--font-mono`、`--gutter`）。
- 入口与鉴权：不在 `index.html` 加链接（沿用计划文档决策）；token 在页面顶部输入框填写。

## 7. 鉴权与安全

- 管理端：`X-Admin-Token` 与环境变量 `DC_ADMIN_TOKEN` 常量比较（`secrets.compare_digest`）；未设置该环境变量时**启动即失败**（fail-fast）。401 统一返回 `{ok:false, error:"unauthorized"}`。
- 读者端：仅同源接受（校验 `Origin`/`Referer` host 与请求 Host 一致，缺失则拒绝写操作）；`TrustedHostMiddleware` 限制 Host；请求体上限 256KB；`topic` 长度 ≤ 100、去除控制字符；`filename` 必须匹配 `^[\w\u4e00-\u9fff.\-]+\.md$` 且禁止 `..`/绝对路径（防目录穿越）。
- 限流：内存滑动窗口，按 `client_id + report_id` 60 次/分钟（投票/访问），按 `client_id` 20 次/分钟（订阅）。
- 内网 HTTP 下 cookie 不设 `Secure`；若后续加 HTTPS，设 `DC_COOKIE_SECURE=1`。

## 8. 部署与运维（内网常驻）

- 启动：`uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1`（**必须单 worker**：文件锁、SQLite 写、build.py 子进程都依赖单进程语义）。
- systemd：`deploy/dc-insight-api.service`，`Environment=DC_ROOT=/opt/DC_techreport`、`DC_ADMIN_TOKEN=...`、`Restart=always`、`WorkingDirectory=%E{DC_ROOT}/server`；日志走 journald。
- 备份：每日 cron `sqlite3 server/data/dc_insight.db ".backup ..."` + `tar czf website-data-$(date +%F).tgz website/data`。
- 静态资源缓存：`StaticFiles` 对 `data/*.json` 仍由前端 `cache:"no-store"` 保证实时；HTML/JS 沿用现有 `?v=` 版本串。

## 9. 实施步骤

1. 搭 `server/` 骨架：`config.py`、`db.py`（建表）、`security.py`、`main.py`（健康检查 + 静态挂载），`pip install` 依赖，本地起服务验证首页可访问且 `data/*.json` 正常。
2. 实现读者侧 API（feedback / view / subscriptions）+ `services/stats.py`、`services/subscriptions.py`，写 pytest 覆盖投票幂等、撤销、访问去重、订阅唯一、限流、同源校验。
3. 实现 `services/publisher.py`（文件锁 + 子进程调用 + 原子写）与 `/api/admin/*` 全部接口；重点验证 `daily-metrics` 保存后 `build-and-verify --scope single` 通过、失败回滚。
4. 新增 `website/dc-api.js` 并按 6.2 改 `app.js` / `index.html`；回归 `file://` 双击打开行为不变。
5. 补建 `admin.html / admin-api.js / admin.js / admin.css`，对接真实接口。
6. 写 `deploy/dc-insight-api.service` 与 `run.sh`，部署到内网服务器并做端到端验收。

## 10. 验证清单

- `pytest server/tests` 全绿。
- `curl` 冒烟：无 token 访问 `/api/admin/stats` → 401；带 token → 200 且 `reports` 长度 = `reports.json` 的 `totalReports`。
- 端到端：后台改一个 Box 保存 → 首页刷新即生效；`daily_metrics.json` 仍为 4 项、`motif` 合法、`reportMatch` 全部命中。
- 赞/踩：浏览器 A 点赞 → 清 cookie 的浏览器 B 打开同篇显示相同总数；再次点击撤销后总数 -1。
- 访问量：同一篇连续刷新 3 次只计 1 次；换 cookie 计 2 次。
- 订阅：前台加入 2 条 → 后台队列显示 2 条，导出 JSON 与 DATA_INTERFACE.md 第 5 节格式一致。
- 手动推送文章：非法 `track`/日期被 400 拦截；合法提交后 `reports/<date>/` 出现 md，首页归档可见，`build-and-verify` 返回 `ok: true`。
- 回归：`python3 insight-publisher/scripts/publish_website.py build-and-verify --website-dir website --scope single --skip-image-check` 仍 `ok: true`（护栏未被破坏）。
- 并发：后台保存 metrics 的同时在另一终端跑 `publish_website.py build-and-verify`，两者不产生损坏 JSON（文件锁生效）。

## 11. 假设与决策

- 内网服务器为 Linux + systemd（若为 macOS，用 launchd 等价替换，代码不变）。
- 手动推送文章**会落盘到 `reports/`**（与流水线产物同目录），这是「手动推送」的既定语义；文件名与路径经正则白名单校验。
- 读者身份用匿名 cookie，不引入账号体系；因此「谁点的赞」不可追溯，只做聚合。
- 后台不做 RBAC，单 token 即可；内网自用，不做审计日志表（仅 journald 访问日志）。
- 现有 `data/*.json` 契约与 `build.py` / `publish_website.py` 行为**零改动**，后端只做调用方。
