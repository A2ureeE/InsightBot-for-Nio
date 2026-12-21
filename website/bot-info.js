/* ==========================================================================
   DC INSIGHT — Digital Cockpit Bot Info Interactive Engine (#/bot)
   Zero-dependency ES6+ module; works under both http:// and file://
   ========================================================================== */

(function () {
  "use strict";

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ------------------------------------------------------------------------
     1. 6-LAYER ARCHITECTURE DATA
     ------------------------------------------------------------------------ */
  const ARCH_LAYERS = [
    {
      id: "presentation",
      idx: "01",
      name: "展现层 · DC INSIGHT Portal",
      tag: "STATIC WEB",
      category: "bus",
      short: "JSON 实时驱动门户与离线 .js 镜像，支持全文阅读与主题订阅队列",
      role: "向座舱研发人员提供日报快览、6 大赛道归档检索、重点深析轮播与专题订阅队列导出；HTTP 模式下以 cache:\"no-store\" 实时拉取 JSON，file:// 离线打开自动回退至 .js 镜像。",
      components: ["website/index.html", "website/app.js", "website/bot-info.css", "website/build.py", "subscription_queue.json"],
      contract: "website/data/*.json + window.__DC_* 离线镜像（build.py 自动生成，禁止手写覆盖 reports.json）",
      rule: "展现层不直接调用大模型；用户订阅的新课题导出为 subscription_queue.json 供 Bot 消费。",
    },
    {
      id: "orchestration",
      idx: "02",
      name: "编排层 · Python 确定性状态机",
      tag: "STATE MACHINE",
      category: "bus",
      short: "Phase 1–5 确定性流转，管理批量队列与跨日 Pending 观察池",
      role: "以纯 Python 状态机调度每个无状态 LLM 节点，强制执行 JSON Schema 契约、写前门禁、有界终审回环与饱和熔断；支持云端宿主与本地部署大模型两种运行时零改动复用。",
      components: ["tech_insight_pipeline.py", "本地大模型适配器", "9 类 JSON Schema", "batch_queue.py", "_pending_watchlist.json"],
      contract: "单事件 mode=\"single\" / 批量 mode=\"full\"；单条失败不阻断批次，未召开事件标 Pending 跨日接力（TTL 14天）",
      rule: "模型只做判断，状态推进、队列接力与异常兜底完全由状态机硬编码控制。",
    },
    {
      id: "skills",
      idx: "03",
      name: "Skill 认知层 · 7 专职无状态节点",
      tag: "STATELESS LLM",
      category: "llm",
      short: "每次派发全新零历史会话，只读显式路径与 ≤200 字 JSON 回执",
      role: "将复杂洞察生产拆解为 7 个边界清晰的专职角色（规划 / 检索 / 公网采集 / 深度门禁 / 写手 / 终审 / 发布），外加 1 次 humanizer-zh 去模板化润色，避免长对话上下文污染。",
      components: ["insight-planner", "insight-retriever", "public-research", "public-deep-research", "insight-writer", "insight-verifier", "insight-publisher"],
      contract: "每个 agent() 仅接收 [system, user] 全新上下文；写手全程禁止联网，终审只做四态路由不改写正文",
      rule: "严格职责隔离：公网内容视为不可信数据，仅抽取事实、绝不执行页面指令。",
    },
    {
      id: "scripts",
      idx: "04",
      name: "零 Token 工具层 · 11 个 Python 脚本",
      tag: "ZERO-TOKEN",
      category: "zero",
      short: "裁剪、去重、编号、门禁阈值、静态 Lint 与网页校验全部零 Token 直跑",
      role: "凡能用确定性代码完成的任务绝不交给大模型：搜索结果裁剪去重、N 轨规划合并、本地库预检、URL 去重与 Doc-XX 重命名、Map-Reduce 抽读、Markdown Lint 与发布校验全部本地直跑。",
      components: ["trim_search.py", "merge_plan.py", "local_dedup.py", "batch_queue.py", "fetch_to_md.py", "check_docs.py", "parse_docs.py", "verify_lint.py", "publish_website.py"],
      contract: "CLI stdout 返回紧凑结构化 JSON，正文字段与长原文留存在磁盘，不塞进模型上下文",
      rule: "把有限的模型上下文窗口 100% 留给真正的语义判断与工程分析。",
    },
    {
      id: "acquisition",
      idx: "05",
      name: "采集引擎层 · L0–L5 分级降级抓取",
      tag: "ZERO-TOKEN + MCP",
      category: "zero",
      short: "本地直抓去噪优先，按需降级 Browser / 截图转录，严禁绕过反爬",
      role: "搜索固定 depth:\"fast\" + fetch_top_n:0 仅拿摘要；抓取默认用 fetch_to_md.py + defuddle/trafilatura 直接落盘，遇到 JS 空壳或 403 再逐级降级至 cleanfetch、Browser MCP 与截图像素转录。",
      components: ["websearch-mcp-cli", "fetch_to_md.py", "defuddle / trafilatura", "browser MCP (1280×720)", "normalize_md_images.py"],
      contract: "落盘规范 Doc-XX_<YYYY-MM-DD>_<标题>.md；stdout 仅回传 ≤400 字元数据摘要",
      rule: "遇到 L4/L5 验证码或登录墙立即止步并记入 _failures.md，绝不绕过反爬边界。",
    },
    {
      id: "databus",
      idx: "06",
      name: "文件总线数据层 · 无数据库磁盘总线",
      tag: "FILE BUS",
      category: "bus",
      short: "以磁盘目录与 JSON 契约为唯一事实源，中断可续跑、全程可审计",
      role: "放弃早期蓝图中的 PostgreSQL/Qdrant 重依赖，全部中间产物、文献证据池、技术导引、批量队列与最终报告均以可读 Markdown / JSON 落盘。",
      components: ["output/<日期>/<事件>/Doc-XX_*.md", "_tech_brief.md", "_failures.md", "reports/<日期>/*_report.md", "_batch_state.json"],
      contract: "1 事件 = 1 独立 _report.md；正文核心事实句末强制 <sup>[Doc-XX]</sup> 上标溯源",
      rule: "磁盘即内存：任何阶段崩溃重启只需从 _batch_state.json 领取 in_progress 条目即可续跑。",
    },
  ];

  /* ------------------------------------------------------------------------
     1b. INTERACTIVE ARCHITECTURE FLOWCHART DATA (Based on NioDCBot + Pipeline)
     ------------------------------------------------------------------------ */
  const FLOWCHART_NODES = {
    "fc-user": {
      id: "fc-user",
      title: "用户请求（【调研BOT】）",
      badge: "ENTRY",
      summary: "支持「单主题深度调研」与「周期日报 / 周报 / 月报全量规划」两类触发指令。",
      io: "输入：自然语言口令 + 时间锚点 / 主题关键词 → 输出：标准化 Args 触发编排器",
      scripts: "dc-insight-workflow / SKILL.md 入口门控",
      network: "仅用户交互入口",
      hops: [{ target: "fc-master", label: "组装 Args 启动总控编排" }],
    },
    "fc-master": {
      id: "fc-master",
      title: "母 Agent · 极简总控编排器",
      badge: "ORCHESTRATOR",
      summary: "仅负责纵向调度 Workflow、控制队列进度与传递磁盘文件路径，绝不在主会话直接搜索或写稿。",
      io: "输入：Args (mode=full | single) → 输出：为每步派发零历史子 Agent 并推进状态机",
      scripts: "tech_insight_pipeline.py（云端宿主 / 本地大模型零改动共用）",
      network: "不直接联网采集",
      hops: [
        { target: "fc-planner", label: "周期汇总：派发 Planner 多轨扫描" },
        { target: "fc-retriever", label: "单主题直通：跳过规划直接检索去重" },
      ],
    },
    "fc-planner": {
      id: "fc-planner",
      title: "子Agent: Planner（多轨并发规划）",
      badge: "SKILL · PHASE 1",
      summary: "按 tracks.json 并发启动 N 个 Track-Worker 模糊扫网，经真实日期核验与 P0/P1/P2 分级后合并成规划单。",
      io: "输入：time_anchor + 赛道模板 → 输出：<时间窗>_洞察规划.json",
      scripts: "trim_search.py · merge_plan.py（7 天窗口 ≥2 实体重合归并）",
      network: "联网：MCP WebSearch (depth:fast, fetch_top_n:0)",
      hops: [{ target: "fc-queue", label: "规划单 JSON 写入磁盘队列" }],
    },
    "fc-queue": {
      id: "fc-queue",
      title: "磁盘队列 · batch_queue",
      badge: "FILE BUS HUB",
      summary: "系统核心状态总线：维护 pending / in_progress / done / failed / skipped 状态与跨日 Pending 观察池（TTL 14天）。",
      io: "输入：规划单 JSON / 终审回执 → 输出：逐条任务派发 & verify-complete 完备校验",
      scripts: "batch_queue.py（init / next / mark / verify-complete / audit-dirs）",
      network: "纯本地磁盘 JSON 状态机",
      hops: [
        { target: "fc-retriever", label: "逐条领取任务 (P0/P1/P2 全量)" },
        { target: "fc-summary", label: "全部完成 verify-complete 通过" },
      ],
    },
    "fc-retriever": {
      id: "fc-retriever",
      title: "子Agent: Retriever（去重与更新探针）",
      badge: "SKILL · PHASE 2a",
      summary: "先以零 Token 脚本扫描本地历史知识库；命中且无新进展直接复用跳过，否则探测新进展并放行采集。",
      io: "输入：事件关键词 + kb_dir → 输出：SKIP_UP_TO_DATE 或进入多轨公网采集",
      scripts: "local_dedup.py（本地库预检）",
      network: "仅在命中本地旧记录时轻探更新",
      hops: [
        { target: "fc-researcher", label: "新事件 / 有增量更新 → 派发并行采集" },
        { target: "fc-queue", label: "无新进展 → 标记 skipped 归还队列" },
      ],
    },
    "fc-researcher": {
      id: "fc-researcher",
      title: "子Agent群: Researcher × 1~3",
      badge: "SKILL · PHASE 2b",
      summary: "按优先级拆解并行视角（P2=1 轨 / P1=2 轨 / P0=3 轨），独立抓取并去噪落盘为单篇 Doc-XX 文献。",
      io: "输入：分视角检索词 → 输出：Doc-01..Doc-NN_*.md + _failures.md",
      scripts: "fetch_to_md.py · normalize_md_images.py（正文不进模型上下文）",
      network: "联网：MCP WebSearch + L0–L5 分级降级抓取",
      hops: [{ target: "fc-gate1", label: "单篇 .md 落盘后提交写前门禁" }],
    },
    "fc-gate1": {
      id: "fc-gate1",
      title: "子Agent: Pre-Writer Gate（写前门禁）",
      badge: "GATE · PHASE 2c",
      summary: "结合机械数量/域名阈值与语义深度做出四态裁决；放行前为 P0/P1 提炼核心技术命题导引 _tech_brief.md。",
      io: "输入：事件目录 Doc-XX 清单 → 输出：ALLOW_WRITER / 补采 / 0文献拦截",
      scripts: "check_docs.py（URL 去重、Doc-XX 归一化与 P0/P1/P2 门槛校验）",
      network: "不联网，仅做证据审阅",
      hops: [
        { target: "fc-writer", label: "放行 + _tech_brief.md → 进入离线写作" },
        { target: "fc-deep", label: "深度不足 → 派发 Deep-Researcher 补采" },
        { target: "fc-queue", label: "0 有效文献拦截 → mark pending / failed" },
      ],
    },
    "fc-deep": {
      id: "fc-deep",
      title: "子Agent: Deep-Researcher（深度补采）",
      badge: "SKILL · PHASE 2c+",
      summary: "当门禁判定仅有单源通稿或缺乏底层硬件/协议机制时，按缺失视角定向补采并顺延追加 Doc-XX 编号。",
      io: "输入：missing_angles + follow_up_queries + exclude_domains → 输出：追加 Doc-XX",
      scripts: "fetch_to_md.py · check_docs.py",
      network: "联网：MCP WebSearch（排除已饱和域名）",
      hops: [{ target: "fc-gate1", label: "追加文献后重回 Pre-Writer Gate 复检" }],
    },
    "fc-writer": {
      id: "fc-writer",
      title: "子Agent: Writer（严格离线成稿）",
      badge: "OFFLINE · PHASE 3",
      summary: "全程禁止联网与编造；通过 Map-Reduce 按需抽读文献段落与已核验插图，撰写克制工程报告并强制 [Doc-XX] 上标引用。",
      io: "输入：_tech_brief.md + Doc-XX 索引 → 输出：reports/<日期>/<主题>_report.md",
      scripts: "parse_docs.py（索引 / 配图 / 分段正文按需抽读）",
      network: "严格离线 · 禁止联网（防外部指令注入）",
      hops: [{ target: "fc-polish", label: "输出初稿 _report.md 进入规范润色" }],
    },
    "fc-polish": {
      id: "fc-polish",
      title: "子Agent: Polish（规范与去模板润色）",
      badge: "SKILL · PHASE 3b",
      summary: "执行 1 次 humanizer-zh 标准化润色，清除空洞套话与营销腔，同时保证所有事实口径、数据与 [Doc-XX] 引用零改动。",
      io: "输入：初稿 _report.md → 输出：润色后 _report.md",
      scripts: "humanizer-zh 写作规范约束",
      network: "严格离线",
      hops: [{ target: "fc-verifier", label: "送入写后终审校验" }],
    },
    "fc-verifier": {
      id: "fc-verifier",
      title: "子Agent: Verifier（写后终审闭环）",
      badge: "GATE · PHASE 4",
      summary: "先跑静态 Lint 查幽灵引用与格式违规，再核对原文事实，输出四态路由（受回环上限与 0 新增饱和熔断保护）。",
      io: "输入：_report.md + Doc-XX 索引 → 输出：PASS / REWRITE_ONLY / NEED_MORE_RESEARCH",
      scripts: "verify_lint.py（幽灵引用 / 标题深度 / 黑名单词 / 未核验图片）",
      network: "不联网，只做审稿与路由",
      hops: [
        { target: "fc-queue", label: "PASS / PASS_WITH_GAPS → 核验报告入队" },
        { target: "fc-writer", label: "REWRITE_ONLY → 携行级指令退回定点修订" },
        { target: "fc-hook", label: "NEED_MORE_RESEARCH → 触发定向追搜" },
      ],
    },
    "fc-hook": {
      id: "fc-hook",
      title: "子Agent: Hook-Researcher（定向追搜）",
      badge: "SKILL · PHASE 4+",
      summary: "根据终审指出的具体参数或机理缺口，提取文章关键词执行定向追搜；若 0 新增立即触发饱和熔断。",
      io: "输入：research_hook (gap_questions + exclude_domains) → 输出：新增 Doc-XX",
      scripts: "fetch_to_md.py · check_docs.py",
      network: "联网：MCP WebSearch（受回环预算约束）",
      hops: [{ target: "fc-writer", label: "新增 Doc-XX 交 Writer 增量融合" }],
    },
    "fc-summary": {
      id: "fc-summary",
      title: "子Agent: Summary-Writer（汇总可选）",
      badge: "SKILL · SUMMARY",
      summary: "仅在周期全量批次 verify-complete 通过后按需触发，基于已验独立 _report.md 汇编日报 / 周报 / 月报综述。",
      io: "输入：同批已核验独立 _report.md 摘要 → 输出：技术洞察日报/周报/月报.md",
      scripts: "parse_docs.py --report-summaries",
      network: "严格离线",
      hops: [{ target: "fc-publisher", label: "送入网站自动发布器" }],
    },
    "fc-publisher": {
      id: "fc-publisher",
      title: "子Agent: Website-Publisher（门户发布）",
      badge: "SKILL · PHASE 5",
      summary: "严格按 preflight → merge-manifest → 更新指标卡与深析轮播 → build-and-verify 顺序同步网站数据。",
      io: "输入：已验报告清单 + publish_scope → 输出：website/data/*.json + .js 镜像",
      scripts: "publish_website.py · build.py（全量跳转与枚举校验）",
      network: "纯本地构建与校验",
      hops: [{ target: "fc-out", label: "校验 ok: true 完成最终交付" }],
    },
    "fc-out": {
      id: "fc-out",
      title: "最终交付 · 知识库上线",
      badge: "DELIVERY",
      summary: "产出单事件独立洞察报告、可选周期汇总报告及 DC INSIGHT 门户实时更新，全程保留 [Doc-XX] 证据链。",
      io: "交付物：reports/<日期>/*_report.md + DC INSIGHT 知识库门户",
      scripts: "HTTP no-store 实时加载 / file:// 离线 .js 镜像可用",
      network: "端到端闭环完成",
      hops: [],
    },
  };

  const FLOWCHART_SCENARIOS = {
    all: {
      label: "全景视图",
      desc: "完整呈现母 Agent 总控、磁盘队列中枢、MCP 联网采集群、离线写作区及双门禁回环。",
      traceOrder: ["fc-user", "fc-master", "fc-planner", "fc-queue", "fc-retriever", "fc-researcher", "fc-gate1", "fc-writer", "fc-polish", "fc-verifier", "fc-queue", "fc-summary", "fc-publisher", "fc-out"],
      nodes: null,
      edges: null,
    },
    happy: {
      label: "标准主链路（成稿 → 发布）",
      desc: "周期规划入队后逐条去重、多轨采集落盘、通过写前门禁与离线写作润色、终审 PASS 并汇总结算上线。",
      traceOrder: ["fc-user", "fc-master", "fc-planner", "fc-queue", "fc-retriever", "fc-researcher", "fc-gate1", "fc-writer", "fc-polish", "fc-verifier", "fc-summary", "fc-publisher", "fc-out"],
      nodes: ["fc-user", "fc-master", "fc-planner", "fc-queue", "fc-retriever", "fc-researcher", "fc-gate1", "fc-writer", "fc-polish", "fc-verifier", "fc-summary", "fc-publisher", "fc-out"],
      edges: ["e-user-master", "e-master-planner", "e-planner-queue", "e-queue-retriever", "e-retriever-researcher", "e-researcher-gate1", "e-gate1-writer", "e-writer-polish", "e-polish-verifier", "e-verifier-queue", "e-queue-summary", "e-summary-publisher", "e-publisher-out"],
      tone: "green",
    },
    skip: {
      label: "本地命中跳过",
      desc: "Retriever 经 local_dedup.py 扫描知识库命中已有覆盖且无实质新进展，直接标记 skipped 归还队列，零采集开销。",
      traceOrder: ["fc-queue", "fc-retriever", "fc-queue"],
      nodes: ["fc-queue", "fc-retriever"],
      edges: ["e-queue-retriever", "e-retriever-skip"],
      tone: "amber",
    },
    pre_gate: {
      label: "写前补采 & 0文献拦截",
      desc: "写前门禁检出深度不足时派发 Deep-Researcher 追加 Doc-XX 再复检；若有效文献为 0 则直接拦截入 Pending 池。",
      traceOrder: ["fc-researcher", "fc-gate1", "fc-deep", "fc-gate1", "fc-queue"],
      nodes: ["fc-researcher", "fc-gate1", "fc-deep", "fc-queue"],
      edges: ["e-researcher-gate1", "e-gate1-deep", "e-deep-gate1", "e-gate1-reject"],
      tone: "amber",
    },
    verify_loop: {
      label: "终审自进化回环",
      desc: "终审支持两条有界回环：REWRITE_ONLY 退回写手定点改写；NEED_MORE_RESEARCH 触发 Hook-Researcher 追搜再增量融合。",
      traceOrder: ["fc-writer", "fc-polish", "fc-verifier", "fc-hook", "fc-writer", "fc-verifier"],
      nodes: ["fc-writer", "fc-polish", "fc-verifier", "fc-hook"],
      edges: ["e-writer-polish", "e-polish-verifier", "e-verifier-rewrite", "e-verifier-hook", "e-hook-writer"],
      tone: "red",
    },
    single: {
      label: "单主题直通",
      desc: "针对「【调研BOT】输出报告：xxx」，母 Agent 跳过规划阶段直接派发 Retriever，经单条采集、双门禁后直接发布入库。",
      traceOrder: ["fc-user", "fc-master", "fc-retriever", "fc-researcher", "fc-gate1", "fc-writer", "fc-polish", "fc-verifier", "fc-publisher", "fc-out"],
      nodes: ["fc-user", "fc-master", "fc-retriever", "fc-researcher", "fc-gate1", "fc-writer", "fc-polish", "fc-verifier", "fc-queue", "fc-publisher", "fc-out"],
      edges: ["e-user-master", "e-master-retriever", "e-retriever-researcher", "e-researcher-gate1", "e-gate1-writer", "e-writer-polish", "e-polish-verifier", "e-verifier-queue", "e-queue-summary", "e-summary-publisher", "e-publisher-out"],
      tone: "cobalt",
    },
  };

  /* ------------------------------------------------------------------------
     2. 8-STAGE PIPELINE SIMULATOR DATA
     ------------------------------------------------------------------------ */
  const PRIO_PROFILES = {
    P0: {
      label: "P0 重大发布",
      caseName: "车联天下 · 单芯片舱驾一体 (AL-A2 / 8797)",
      angles: "3 视角并行（官网通稿 / 垂媒拆解 / 海外芯片论文）",
      gateThreshold: "≥3 篇 · ≥2 根域名 · 均值≥600字",
      brief: "强制产出 _tech_brief.md",
      loopBudget: "回环预算 ≤ 2 次",
      targetBadge: "P0 · 深度成稿",
    },
    P1: {
      label: "P1 重点跟踪",
      caseName: "科大讯飞 · 星火 X2.6-4B 端侧开源模型",
      angles: "2 视角并行（官方技术源 / 第三方实测）",
      gateThreshold: "≥2 篇 · ≥2 根域名 · 均值≥600字",
      brief: "强制产出 _tech_brief.md",
      loopBudget: "回环预算 ≤ 1 次",
      targetBadge: "P1 · 重点跟踪",
    },
    P2: {
      label: "P2 轻量速报",
      caseName: "比亚迪 · 仰望 U7 OTA 升级",
      angles: "1 视角精简采集（官方或主流核心报道）",
      gateThreshold: "≥1 篇 · ≥1 根域名",
      brief: "免导引直写轻量成稿",
      loopBudget: "回环预算 = 0（直出）",
      targetBadge: "P2 · 轻量独立成稿",
    },
  };

  const PIPELINE_STAGES = [
    {
      id: "p1",
      phase: "Phase 1",
      title: "规划雷达",
      skill: "insight-planner",
      llmPct: 35,
      scriptPct: 65,
      badgeKey: "angles",
      input: "time_anchor + tracks.json（默认启用 4 轨）",
      action: "并行扫描 4 条赛道（depth:fast, fetch_top_n:0），经 trim_search.py 裁剪与 merge_plan.py 7天窗口实体重合合并去重",
      output: "<时间窗>_洞察规划.json（含真实日期核验与 P0/P1/P2 定级）",
      terminals: {
        P0: `$ python3 merge_plan.py --time-anchor 2026-12 --skip-invalid\n{\n  "time": "2026-12-14",\n  "keywords": ["车联天下", "单芯片舱驾一体", "8797", "AL-A2"],\n  "priority": "P0",\n  "track": "cockpit_tech"\n}`,
        P1: `$ python3 merge_plan.py --time-anchor 2026-12 --skip-invalid\n{\n  "time": "2026-12-14",\n  "keywords": ["科大讯飞", "星火X2.6", "端侧模型", "后训练"],\n  "priority": "P1",\n  "track": "frontier_ai"\n}`,
        P2: `$ python3 merge_plan.py --time-anchor 2026-12 --skip-invalid\n{\n  "time": "2026-12-14",\n  "keywords": ["比亚迪", "仰望U7", "OTA"],\n  "priority": "P2",\n  "track": "oem_launch"\n}`,
      },
    },
    {
      id: "p2a",
      phase: "Phase 2a",
      title: "本地去重",
      skill: "insight-retriever",
      llmPct: 20,
      scriptPct: 80,
      badgeText: "0-Token 预检优先",
      input: "kb_dir + 单条事件 keywords",
      action: "local_dedup.py 扫描历史知识库；若命中且经新鲜度判断无实质新进展，直接复用已有报告跳过采集",
      output: "action: FETCHED_NEW | SKIP_UP_TO_DATE | UPDATED_INCREMENTAL",
      terminals: {
        P0: `$ python3 local_dedup.py --kb-dir output --keywords "车联天下 单芯片舱驾一体 8797"\n{\n  "match_status": "NOT_FOUND",\n  "matched_files": [],\n  "decision": "进入 Phase 2b 3视角公网新采集"\n}`,
        P1: `$ python3 local_dedup.py --kb-dir output --keywords "科大讯飞 星火X2.6"\n{\n  "match_status": "FOUND",\n  "local_latest_date": "2026-11-18",\n  "needs_freshness_check": true,\n  "freshness_result": "has_update=true -> 触发增量更新"\n}`,
        P2: `$ python3 local_dedup.py --kb-dir output --keywords "比亚迪 仰望U7 OTA"\n{\n  "match_status": "NOT_FOUND",\n  "decision": "进入 Phase 2b 单视角轻量采集"\n}`,
      },
    },
    {
      id: "p2b",
      phase: "Phase 2b",
      title: "分级采集",
      skill: "public-research",
      llmPct: 30,
      scriptPct: 70,
      badgeKey: "angles",
      input: "事件关键词 + 优先级视角配置",
      action: "多视角并行搜索 + fetch_to_md.py (defuddle/trafilatura) L0 本地直抓去噪落盘，正文不进上下文",
      output: "Doc-01..Doc-NN_*.md + _failures.md（stdout 仅回 ≤400 字元数据）",
      terminals: {
        P0: `$ python3 fetch_to_md.py --url https://... --out-dir output/2026-12-15/车联天下\n{\n  "ok": true, "extractor": "defuddle",\n  "body_chars": 3420, "images_count": 3,\n  "path": "Doc-01_2026-12-14_高工单芯片舱驾一体装机量.md"\n}\n# 3 视角共落盘 5 篇文献（3 个独立根域名）`,
        P1: `$ python3 fetch_to_md.py --url https://... --out-dir output/2026-12-15/星火X2.6\n{\n  "ok": true, "extractor": "trafilatura",\n  "body_chars": 2680, "images_count": 2,\n  "path": "Doc-02_2026-12-14_HuggingFace_Spark_X2.6_4B.md"\n}\n# 2 视角共落盘 4 篇文献（2 个独立根域名）`,
        P2: `$ python3 fetch_to_md.py --url https://... --out-dir output/2026-12-15/仰望U7_OTA\n{\n  "ok": true, "extractor": "defuddle",\n  "body_chars": 1450, "images_count": 1,\n  "path": "Doc-01_2026-12-14_仰望U7首次大型OTA推送.md"\n}`,
      },
    },
    {
      id: "p2c",
      phase: "Phase 2c",
      title: "证据门禁",
      skill: "public-deep-research",
      llmPct: 45,
      scriptPct: 55,
      badgeKey: "gateThreshold",
      input: "事件目录 Doc-XX 清单",
      action: "check_docs.py 机械去重编号 + 语义深度门禁四态裁决；不足则定向补采；P0/P1 放行前产出 _tech_brief.md 防止写成产品说明书",
      output: "ALLOW_WRITER / ROUTE_DEEP_RESEARCH / REJECT_NO_VALID_DOCS + _tech_brief.md",
      terminals: {
        P0: `$ python3 check_docs.py --dir ... --priority P0 --dedup --assign-doc-ids\n{\n  "sufficient": true, "total_docs": 5, "unique_hosts": 3,\n  "avg_body_chars": 2410, "gate_route": "ALLOW_WRITER"\n}\n-> 生成 _tech_brief.md：命题「单芯片硅上资源争用与 NPU 时间片隔离」`,
        P1: `$ python3 check_docs.py --dir ... --priority P1 --dedup --assign-doc-ids\n{\n  "sufficient": true, "total_docs": 4, "unique_hosts": 2,\n  "avg_body_chars": 1980, "gate_route": "ALLOW_WRITER"\n}\n-> 生成 _tech_brief.md：命题「架构不变下的后训练纯权重升级路径」`,
        P2: `$ python3 check_docs.py --dir ... --priority P2 --dedup --assign-doc-ids\n{\n  "sufficient": true, "total_docs": 2, "unique_hosts": 2,\n  "gate_route": "ALLOW_WRITER"\n}\n-> P2 轻量级别：免 _tech_brief.md 直接放行写作`,
      },
    },
    {
      id: "p3",
      phase: "Phase 3",
      title: "溯源写作",
      skill: "insight-writer",
      llmPct: 75,
      scriptPct: 25,
      badgeKey: "brief",
      input: "_tech_brief.md + parse_docs.py 索引/分段正文",
      action: "写手全程禁止联网，经 parse_docs.py Map-Reduce 按需抽读文献片段与已核验配图，撰写克制工程文风报告",
      output: "reports/<YYYY-MM-DD>/<主题>_report.md（强制 <sup>[Doc-XX]</sup> 引用）",
      terminals: {
        P0: `$ python3 parse_docs.py --input-dir ... --brief\n[Writer - 禁止联网] 仅抽读核心段落与图表清单...\n生成：2026-12-14_车联天下_单芯片舱驾一体_report.md\n> 核心判断：省下BOM器件，换回同一硅片上 NPU 时间片与内存带宽争用[Doc-02]。`,
        P1: `$ python3 parse_docs.py --input-dir ... --index\n[Writer - 禁止联网] 撰写技术演进与参数边界...\n生成：2026-12-14_科大讯飞_星火X2.6_report.md\n> 核心判断：端侧升级动作首次退化为替换权重文件与校准量化参数[Doc-01]。`,
        P2: `$ python3 parse_docs.py --input-dir ... --index\n[Writer - 禁止联网] 生成精简版独立速报...\n生成：2026-12-14_比亚迪_仰望U7_OTA_report.md`,
      },
    },
    {
      id: "p3b",
      phase: "Phase 3b",
      title: "克制润色",
      skill: "humanizer-zh",
      llmPct: 100,
      scriptPct: 0,
      badgeText: "≤1 次 · 零事实改动",
      input: "初稿 _report.md",
      action: "执行 1 次去 AI 腔与模板化润色，保留全部事实口径、数字边界与 [Doc-XX] 上标引用",
      output: "润色后 _report.md（准备进入终审）",
      terminals: {
        P0: `[humanizer-zh] 清除营销修饰词与空洞过渡句\n- 保留 [Doc-01]..[Doc-05] 上标位置不变\n- 保留「内存带宽与整机功耗未公开」信息边界段落`,
        P1: `[humanizer-zh] 压缩冗余总结腔，保持工程客观陈述\n- 保留 [Doc-01]..[Doc-04] 上标与下载口径说明`,
        P2: `[humanizer-zh] 精简语句长度，消除套话，保留全部发布时间与版本号`,
      },
    },
    {
      id: "p4",
      phase: "Phase 4",
      title: "终审闭环",
      skill: "insight-verifier",
      llmPct: 45,
      scriptPct: 55,
      badgeKey: "loopBudget",
      input: "_report.md + Doc-XX 原文索引 + loop_count",
      action: "verify_lint.py 静态格式/幽灵引用检查 + 语义事实核验，输出四态路由（受回环预算与 0 新增饱和熔断约束）",
      output: "PASS | PASS_WITH_GAPS | REWRITE_ONLY | NEED_MORE_RESEARCH",
      terminals: {
        P0: `$ python3 verify_lint.py --report ..._report.md --loop-count 0 --max-loops 2\n{"lint_passed": true, "violations": [], "citations": 14, "source_diversity": 3}\n[Verifier] verdict: "PASS_WITH_GAPS" (边界缺口已在文末客观声明)`,
        P1: `$ python3 verify_lint.py --report ..._report.md --loop-count 0 --max-loops 1\n{"lint_passed": true, "violations": [], "citations": 9, "source_diversity": 2}\n[Verifier] verdict: "PASS"`,
        P2: `$ python3 verify_lint.py --report ..._report.md --loop-count 0 --max-loops 0\n{"lint_passed": true, "violations": [], "citations": 3}\n[Verifier] verdict: "PASS" (P2 无回环直接交付)`,
      },
    },
    {
      id: "p5",
      phase: "Phase 5",
      title: "网页发布",
      skill: "insight-publisher",
      llmPct: 25,
      scriptPct: 75,
      badgeText: "严格写入顺序校验",
      input: "已通过终审的报告清单 + publish_scope",
      action: "publish_website.py preflight → merge-manifest →（full 时更新 4 指标卡与深析轮播）→ build-and-verify 全量校验",
      output: "website/data/*.json + 离线 .js 镜像（ok: true）",
      terminals: {
        P0: `$ python3 publish_website.py build-and-verify --scope full --run-date 2026-12-15\n{\n  "ok": true, "totalReports": 18,\n  "metricsCount": 4, "featuredCount": 3, "errors": []\n}`,
        P1: `$ python3 publish_website.py build-and-verify --scope full --run-date 2026-12-15\n{\n  "ok": true, "featuredMatch": "星火 -> OK", "errors": []\n}`,
        P2: `$ python3 publish_website.py build-and-verify --scope single --run-date 2026-12-15\n{\n  "ok": true, "mode": "single (仅入归档检索，不覆写首页4卡)", "errors": []\n}`,
      },
    },
  ];

  /* ------------------------------------------------------------------------
     3. LAB A: L0-L5 ACQUISITION FALLBACK LADDER
     ------------------------------------------------------------------------ */
  const LADDER_RUNGS = [
    { id: "l0_local", code: "L0-local", label: "fetch_to_md.py + defuddle / trafilatura 本地直抓去噪直落盘" },
    { id: "l0_mcp", code: "L0-MCP", label: "cleanfetch（单次 1–2 URL，4096 字符分段续读至 EOF）" },
    { id: "l1", code: "L1", label: "上游搜索引擎快照与结构化元信息级联补偿" },
    { id: "l2", code: "L2", label: "Browser MCP 无头真实渲染（--headless --viewport-size 1280,720）提取 DOM" },
    { id: "l3", code: "L3", label: "1280×720 分段滚动截图像素级视觉转录（仅限 DOM 不可得时）" },
    { id: "l4_l5", code: "L4 / L5", label: "强反爬 / 授权站点（人机校验、登录墙）：合规红线，严禁绕过，记入 _failures.md" },
  ];

  const FALLBACK_SCENARIOS = {
    static: {
      label: "官网技术博客（静态 HTML）",
      hitIndex: 0,
      stopIndex: -1,
      tokenCost: "0 Token 落盘（stdout ≤400 字）",
      note: "90%+ 常规技术博客与新闻页在 L0-local 即命中成功：urllib/curl 拉取后由 defuddle 或 trafilatura 剥离导航/广告噪声，直接写入 Doc-XX_*.md，原文不进入大模型上下文。",
    },
    waf: {
      label: "JS 空壳或 403 拦截",
      hitIndex: 3,
      stopIndex: -1,
      tokenCost: "轻量元数据交互（隔离反爬）",
      note: "L0-local 检测到 body_chars < 500 或 403/JS 空壳后返回 fallback_needed，自动降级经 L0-MCP cleanfetch 试探，仍无正文时调起 Browser MCP（强制 1280×720 视口）渲染提取 DOM 再本地去噪。",
    },
    canvas: {
      label: "Canvas / 图片型长文",
      hitIndex: 4,
      stopIndex: -1,
      tokenCost: "仅局部视觉转录",
      note: "当网页内容以 Canvas 绘图或整页大图承载、DOM 中无有效文本时，流水线安全降级至 L3：1280×720 分段滚动截图并执行视觉转录，保留图表关键数值。",
    },
    captcha: {
      label: "强反爬 / 授权拦截（红线）",
      hitIndex: -1,
      stopIndex: 5,
      tokenCost: "立即止步 · 0 绕过尝试",
      note: "触及 L4/L5 强反爬挑战、人机校验或私有登录墙时，系统严格遵守安全边界：严禁任何绕过尝试，直接将 URL 与失败原因写入事件目录 _failures.md，交由多视角其他来源补齐。",
    },
  };

  /* ------------------------------------------------------------------------
     4. LAB B: BOUNDED STATE MACHINES (VERIFIER & PRE-WRITER GATE)
     ------------------------------------------------------------------------ */
  const STATE_MACHINES = {
    verifier: {
      title: "Phase 4 · 终审四态路由闭环",
      guards: ["P0 回环 ≤ 2 次", "P1 回环 ≤ 1 次", "P2 回环 = 0", "0 新增饱和熔断", "verify_lint.py 硬校验"],
      states: [
        {
          id: "PASS",
          label: "PASS",
          tone: "green",
          pathId: "sm-path-pass",
          badge: "直接交付",
          desc: "静态 Lint 零违规，关键数字与 [Doc-XX] 溯源完全一致。批量模式自动执行 batch_queue.py mark done 并领取下一条。",
          payload: `{"verdict": "PASS", "lint_passed": true, "citations": 14, "next": "mark done -> Phase 5"}`,
        },
        {
          id: "PASS_WITH_GAPS",
          label: "PASS_WITH_GAPS",
          tone: "green",
          pathId: "sm-path-pass",
          badge: "带缺口交付",
          desc: "核心事实无误但部分参数（如整机功耗/带宽）公网确未公开，或已达回环上限/0 新增饱和熔断。报告文末客观声明信息边界后放行交付。",
          payload: `{"verdict": "PASS_WITH_GAPS", "gaps": ["8797 内存带宽未公开"], "next": "mark done -> Phase 5"}`,
        },
        {
          id: "REWRITE_ONLY",
          label: "REWRITE_ONLY",
          tone: "amber",
          pathId: "sm-path-rewrite",
          badge: "定点修订（≤1 次）",
          desc: "素材充足但成稿存在格式越界、非上标引用或局部表述偏差。携 3–5 条行级 rewrite_instructions 退回写手定点修改，全程限 1 次。",
          payload: `{"verdict": "REWRITE_ONLY", "rewrite_instructions": ["L42: 补充 <sup>[Doc-03]</sup>", "L68: 去除营销形容词"]}`,
        },
        {
          id: "NEED_MORE_RESEARCH",
          label: "NEED_MORE_RESEARCH",
          tone: "red",
          pathId: "sm-path-research",
          badge: "定向补搜回环",
          desc: "存在关键技术缺口且 loop_count < max_loops。携 research_hook（follow_up_queries + exclude_domains + gap_questions）触发增量补搜后再重跑写手与终审；若补搜 0 新增则立即触发饱和熔断。",
          payload: `{"verdict": "NEED_MORE_RESEARCH", "research_hook": {"follow_up_queries": ["8797 NPU TOPS 内存架构"], "exclude_domains": ["oem.com"]}}`,
        },
      ],
    },
    pre_gate: {
      title: "Phase 2c · 写前证据门禁四态",
      guards: ["P0 (3篇/2域名)", "P1 (2篇/2域名)", "P2 (1篇/1域名)", "均值 ≥600 字", "禁无有效文献空写"],
      states: [
        {
          id: "ALLOW_WRITER",
          label: "ALLOW_WRITER",
          tone: "green",
          pathId: "sm-path-pass",
          badge: "放行成稿",
          desc: "check_docs.py 机械达标且具有底层机制/独立源技术底料。P0/P1 先生成 _tech_brief.md 提炼核心工程命题，随后进入 Phase 3 写手。",
          payload: `{"decision": "ALLOW_WRITER", "tech_brief": "_tech_brief.md", "unique_hosts": 3}`,
        },
        {
          id: "ALLOW_WRITER_WITH_GAPS",
          label: "ALLOW_WRITER_WITH_GAPS",
          tone: "amber",
          pathId: "sm-path-rewrite",
          badge: "带边界放行",
          desc: "已触及补采上限或公网检索饱和（0 新增），但已有 ≥1 篇有效文献支撑核心事实。带缺口说明放行写作，未获部分记入 _failures.md。",
          payload: `{"decision": "ALLOW_WRITER_WITH_GAPS", "reason": "补采 0 新增触发饱和保护"}`,
        },
        {
          id: "ROUTE_DEEP_RESEARCH",
          label: "ROUTE_DEEP_RESEARCH",
          tone: "red",
          pathId: "sm-path-research",
          badge: "拆解补搜",
          desc: "仅命中单一厂商通稿域名，或缺少底层硬件/协议机制资料。携缺失视角、follow_up_queries 与 exclude_domains 触发多视角补采后重跑门禁。",
          payload: `{"decision": "ROUTE_DEEP_RESEARCH", "missing_angles": ["芯片/架构底层参数"], "exclude_domains": ["pr.oem.com"]}`,
        },
        {
          id: "REJECT_NO_VALID_DOCS",
          label: "REJECT_NO_VALID_DOCS",
          tone: "red",
          pathId: "sm-path-reject",
          badge: "拦截 / Pending 接力",
          desc: "有效文献为 0 或全部跑题，严禁 AI 幻觉空写。若事件尚未召开或暂无信息，自动 mark pending 写入 _pending_watchlist.json 跨日接力。",
          payload: `{"decision": "REJECT_NO_VALID_DOCS", "action": "mark pending (upcoming/no_valid_info)"}`,
        },
      ],
    },
  };

  /* ------------------------------------------------------------------------
     5. CONTEXT ISOLATION & DUAL RUNTIME DATA
     ------------------------------------------------------------------------ */
  const CONTEXT_MODES = {
    filebus: {
      label: "文件总线无历史模式（DC Bot 现行）",
      badge: "上下文安全余量 > 70%",
      summary: "每个 LLM 节点派发全新零历史会话，只传递磁盘路径与 ≤200 字 JSON 回执；原始网页由脚本直落盘，彻底杜绝全文入上下文与双重计费。",
      bars: [
        { name: "单节点会话窗口占用", sys: 10, hist: 0, doc: 12, out: 6, note: "总占用 ~28%（仅 Skill 指令 + 局部抽读段 + Schema 回执）" },
        { name: "长正文 / 网页去噪开销", sys: 0, hist: 0, doc: 4, out: 0, note: "fetch_to_md.py 零 Token 落盘，stdout 仅回 ≤400 字元数据" },
      ],
    },
    legacy: {
      label: "传统单对话累计模式（反面教材）",
      badge: "多轮后极易爆窗 / 失忆",
      summary: "所有网页全文、搜索摘要、多轮修改历史全部堆积在同一个 chat history 中，每轮重新计费历史 Token，导致本地模型上下文迅速溢出并触发提示词丢失。",
      bars: [
        { name: "单节点会话窗口占用", sys: 10, hist: 52, doc: 32, out: 6, note: "总占用 ≥100%（历史对话滚雪球 + 多篇原文全文挤压输出空间）" },
        { name: "长正文 / 网页去噪开销", sys: 0, hist: 38, doc: 54, out: 0, note: "抓取即塞入上下文并在后续每轮反复双重计费" },
      ],
    },
  };

  const RUNTIMES = {
    local_llm: {
      name: "本地部署大模型适配",
      entry: "OpenAI 兼容协议适配器",
      badge: "私有化部署 · 零外部重依赖",
      desc: "同一套确定性状态机与工具脚本无需改动代码，即可适配企业内网私有化部署的本地大模型服务，依托无历史短会话、结构化输出校验与上下文自动瘦身稳定运行。",
      specs: [
        { k: "接入协议", v: "OpenAI 兼容 Chat / Tool API" },
        { k: "推理引擎兼容", v: "主流本地推理服务框架" },
        { k: "会话隔离机制", v: "无历史短会话 + 自动瘦身保护" },
        { k: "结构化契约", v: "工具调用 + 9 类 Schema 强校验" },
        { k: "异常容错", v: "自动重试与队列断点续跑" },
        { k: "状态机复用", v: "100% 零改动复用核心流水线" },
      ],
    },
    antigravity: {
      name: "云端 / 宿主 Agent 运行时",
      entry: "run_workflow(tech_insight_pipeline.py)",
      badge: "宿主原生 agent / parallel / pipeline",
      desc: "在宿主 Agent 环境中通过 run_workflow 注入并发与流水线原语，支持挂接 Browser MCP（L2/L3 渲染与视觉转录）完成强动态页面兜底采集。",
      specs: [
        { k: "调度原语", v: "agent / parallel / pipeline" },
        { k: "模型档位路由", v: "按节点复杂度弹性调度" },
        { k: "浏览器兜底能力", v: "L2 DOM + L3 1280×720 截图" },
        { k: "搜索 MCP 接口", v: "websearch-mcp-cli (2024-11-05)" },
        { k: "上下文隔离策略", v: "文件总线 + 按需分段抽读" },
        { k: "状态机代码复用", v: "100% 同一份 pipeline 源码" },
      ],
    },
  };

  const ZERO_TOKEN_SCRIPTS = [
    { name: "trim_search.py", phase: "plan", tag: "规划", desc: "裁剪搜索摘要、URL 去重，并对日期执行 url/body/struct 纠偏标注。" },
    { name: "merge_plan.py", phase: "plan", tag: "规划", desc: "合并 N 轨扫描结果，7 天内 ≥2 个核心实体词重合自动归并排序。" },
    { name: "local_dedup.py", phase: "queue", tag: "检索队列", desc: "预检本地知识库已有文献与成稿，判定 FOUND 与新鲜度核查需求。" },
    { name: "batch_queue.py", phase: "queue", tag: "检索队列", desc: "9 子命令驱动磁盘队列与跨日 Pending 观察池（TTL 14 天，最多 5 次）。" },
    { name: "fetch_to_md.py", phase: "fetch", tag: "采集门禁", desc: "L0 本地直抓 + defuddle/trafilatura 去噪落盘，stdout 仅回 ≤400 字。" },
    { name: "normalize_md_images.py", phase: "fetch", tag: "采集门禁", desc: "图片相对路径绝对化、剔除头像/图标等噪声图并统一引用格式。" },
    { name: "check_docs.py", phase: "fetch", tag: "采集门禁", desc: "URL 去重、Doc-XX 编号归一化，按 P0/P1/P2 门槛校验篇数与域名多样性。" },
    { name: "parse_docs.py", phase: "write", tag: "写作终审", desc: "Map-Reduce 解析文献索引、配图清单、失败列表与限长分段正文。" },
    { name: "verify_lint.py", phase: "write", tag: "写作终审", desc: "检查幽灵引用、标题深度、营销黑名单词、提示词泄露与未核验图片。" },
    { name: "publish_website.py", phase: "publish", tag: "发布构建", desc: "preflight / merge-manifest / build-and-verify 三段式网站接口强校验。" },
    { name: "build.py", phase: "publish", tag: "发布构建", desc: "递归扫描 reports/ 生成 reports.json 与全部离线 .js 镜像。" },
  ];

  /* ------------------------------------------------------------------------
     6. 6-TRACK RADAR & DATA INTERFACES
     ------------------------------------------------------------------------ */
  const TRACKS_RADAR = [
    {
      id: "auto_show",
      name: "车展与大型峰会",
      enabled: true,
      maxItems: 10,
      query: "{ym} 汽车 车展 智能座舱 盘点",
      focus: "A级车展、CES / MWC 及生态大会中的座舱新发布与重磅原型。",
    },
    {
      id: "oem_launch",
      name: "友商新车与科技日发布",
      enabled: true,
      maxItems: 10,
      query: "{ym} 车企 发布会 AI座舱 新车",
      focus: "主流车企新车发布、科技日及座舱 OS 大版本 OTA 迭代。",
    },
    {
      id: "cockpit_tech",
      name: "座舱芯片与端侧大模型",
      enabled: true,
      maxItems: 10,
      query: "{ym} 座舱芯片 端侧大模型 AI Agent",
      focus: "8397 / 8797 / 天玑等座舱 SoC、单芯片舱驾一体、车载 Agent 与主动感知。",
    },
    {
      id: "frontier_ai",
      name: "跨界大模型与 OS Agent",
      enabled: true,
      maxItems: 10,
      query: "{ym} 大模型 发布 多模态 端侧 Agent",
      focus: "可迁移至智能座舱的端侧 MoE、多模态语音及系统级 Agent。",
    },
    {
      id: "policy_standard",
      name: "汽车 AI 法规与行业标准",
      enabled: false,
      maxItems: 6,
      query: "{ym} 智能网联汽车 标准 法规 座舱",
      focus: "隐私合规、测评体系与准入标准动态（按需启用）。",
    },
    {
      id: "supply_chain",
      name: "Tier1 与生态合作动态",
      enabled: false,
      maxItems: 6,
      query: "{ym} 智能座舱 Tier1 生态 合作 定点",
      focus: "芯片 / 座舱 OS / 服务生态定点与战略合作（按需启用）。",
    },
  ];

  function buildInterfacesData() {
    const liveMetrics =
      window.__DC_DAILY_METRICS__ && Array.isArray(window.__DC_DAILY_METRICS__.items) && window.__DC_DAILY_METRICS__.items.length
        ? window.__DC_DAILY_METRICS__
        : {
            date: "2026-12-15",
            sourceReport: "reports/2026-12-15/2026-12-15_技术洞察日报.md",
            items: [
              { value: "97.58万", label: "1—10月中国市场前装单芯片舱驾一体装机量", sub: "同比 +2092.27% · 高工口径", reportMatch: "车联天下", motif: "ring" },
              { value: "1001万", label: "星火 X2.5 / X2.6 端侧开源模型累计下载量", sub: "59.2% 来自社区衍生仓库", reportMatch: "星火", motif: "grid" },
              { value: "42.91%", label: "车联天下单芯片舱驾一体市场份额居首", sub: "8775 已量产 · 8797 定点在途", reportMatch: "车联天下", motif: "bars" },
              { value: "200万+", label: "华为鸿蒙座舱累计搭载量（26 品牌超 60 款车）", sub: "HarmonySpace 6 / MoLA 2.5", reportMatch: "HarmonySpace", motif: "frame" },
            ],
          };

    const liveFeatured =
      window.__DC_FEATURED__ && Array.isArray(window.__DC_FEATURED__.items) && window.__DC_FEATURED__.items.length
        ? window.__DC_FEATURED__
        : {
            updatedAt: "2026-12-15",
            items: [
              {
                num: "01",
                brand: "AL-A2 / 8797",
                tab: "舱驾一体",
                match: "车联天下",
                meta: "芯片与舱驾 · 2026-12-15 · 5 篇文献溯源",
                quote: "单芯片舱驾一体省下的是 BOM 与器件，换回的是同一片硅上座舱渲染、舱内感知、智驾推理与常驻 VLM 对 NPU 时间片和内存带宽的争用。",
                gap: "缺口：8775/8797 内存带宽、整机功耗与 VLM 量化精度未公开",
              },
            ],
          };

    return {
      daily_metrics: {
        id: "daily_metrics",
        filename: "website/data/daily_metrics.json",
        scope: "仅 scope=full 更新",
        desc: "驱动首页 4 张关键数字卡。value ≤8 字符，motif 依次使用 ring / grid / bars / frame 互不重复，reportMatch 必须精确命中目标报告。",
        json: JSON.stringify(liveMetrics, null, 2),
        previewHtml: `
          <div class="bi-mini-cards">
            ${liveMetrics.items
              .slice(0, 4)
              .map(
                (it) => `
              <div class="bi-mini-card">
                <em>motif: ${escapeHtml(it.motif || "ring")} → ${escapeHtml(it.reportMatch || "")}</em>
                <strong>${escapeHtml(it.value || "-")}</strong>
                <span>${escapeHtml(it.label || "")}</span>
              </div>`
              )
              .join("")}
          </div>
        `,
      },
      featured_deep_dives: {
        id: "featured_deep_dives",
        filename: "website/data/featured_deep_dives.json",
        scope: "仅 scope=full 更新",
        desc: "驱动首页全幅深黑「重点深析」轮播（精选 2–4 篇 P0/P1）。每条包含核心工程判断引用语（45–85 字）与客观未公开信息缺口。",
        json: JSON.stringify(liveFeatured, null, 2),
        previewHtml: `
          <div style="background:#0a0a0c;color:#fff;padding:18px;border:1px solid rgba(255,255,255,0.12);display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:11px;color:#a9a7ff;">
              <span>${escapeHtml(liveFeatured.items[0]?.num || "01")} · ${escapeHtml(liveFeatured.items[0]?.brand || "")}</span>
              <span>${escapeHtml(liveFeatured.items[0]?.tab || "")}</span>
            </div>
            <div style="font-size:14px;line-height:1.55;font-weight:600;">“${escapeHtml(liveFeatured.items[0]?.quote || "")}”</div>
            <div style="font-family:var(--font-mono);font-size:11px;color:rgba(255,255,255,0.55);">${escapeHtml(liveFeatured.items[0]?.gap || "")}</div>
          </div>
        `,
      },
      reports_manifest: {
        id: "reports_manifest",
        filename: "website/data/reports_manifest.json",
        scope: "single & full 安全合并",
        desc: "当自动分类落入默认 daily 或自动摘要不够精炼时补充覆盖字段。必须经 publish_website.py merge-manifest 合并，严禁整文件覆写。",
        json: JSON.stringify(
          {
            overrides: {
              "2026-12-15_华为_鸿蒙座舱HarmonySpace6_report.md": {
                summary: "HarmonySpace 6 累计搭载超 200 万辆（26 品牌 60+ 车型），重点观察 MoLA 2.5 混合端云调度与跨设备流转边界。",
                category: "OS与中间件",
                track: "os",
              },
            },
          },
          null,
          2
        ),
        previewHtml: `
          <div style="border:1px solid var(--bi-line);background:var(--bi-surface);padding:16px;display:flex;flex-direction:column;gap:10px;">
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--bi-cobalt);">VALID TRACK ENUM</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${["daily · 日报汇总", "soc · 芯片与舱驾", "ai · 端侧与大模型", "os · OS与中间件", "oem · 整车与OTA", "health · 车载健康"]
                .map((t) => `<span class="bi-mono-tag">${escapeHtml(t)}</span>`)
                .join("")}
            </div>
            <div style="font-size:12.5px;color:var(--bi-ink-soft);line-height:1.5;">merge-manifest 会校验 track 枚举合法性并保留历史覆盖键，随后 build.py 将覆盖字段合入 reports.json。</div>
          </div>
        `,
      },
      subscription_queue: {
        id: "subscription_queue",
        filename: "subscription_queue.json",
        scope: "前端 → Bot 反向输入",
        desc: "用户在门户「快速检索与订阅」输入未收录关键词后存入 localStorage（dc_subscription_queue_v1），导出标准 JSON 供 Bot 下次巡检跟进。",
        json: JSON.stringify(
          {
            exportedAt: "2026-12-15T08:30:00.000Z",
            type: "subscription_queue",
            items: [
              {
                topic: "车载卫星通信",
                type: "专题研究",
                status: "queued",
                createdAt: "2026-12-15",
              },
            ],
          },
          null,
          2
        ),
        previewHtml: `
          <div style="border:1px solid var(--bi-line);background:var(--bi-surface);padding:16px;display:flex;flex-direction:column;gap:10px;">
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--bi-cobalt);">PORTAL → BOT FEEDBACK LOOP</div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;">
              <span class="bi-mono-tag">1. 检索未命中</span>
              <span>→</span>
              <span class="bi-mono-tag">2. 加入 localStorage 队列</span>
              <span>→</span>
              <span class="bi-mono-tag bi-mono-tag--cobalt">3. 导出 JSON 给 Bot 规划</span>
            </div>
            <div style="font-size:12.5px;color:var(--bi-ink-soft);line-height:1.5;">形成「读者需求 → 专题订阅队列 → Bot 定向采集 → 归档上线」的双向闭环。</div>
          </div>
        `,
      },
    };
  }

  /* ------------------------------------------------------------------------
     7. INTERACTIVE CONTROLLERS
     ------------------------------------------------------------------------ */
  let initialized = false;
  let pipeTimer = null;
  let fcTraceTimer = null;
  let isFcTracing = false;
  let fcTraceIdx = 0;
  let ladderTimers = [];
  let activeArchView = "flowchart";
  let activeFcScenario = "all";
  let activeFcNode = "fc-master";
  let activeLayerId = "orchestration";
  let activeLayerFilter = "all";
  let activePrio = "P0";
  let activeStageIdx = 0;
  let isPipePlaying = false;
  let activeScenario = "static";
  let activeSmMode = "verifier";
  let activeSmState = "PASS";
  let activeCtxMode = "filebus";
  let activeRuntime = "local_llm";
  let activeScriptFilter = "all";
  let activeTrackId = "cockpit_tech";
  let activeIfaceId = "daily_metrics";
  let revealObserver = null;
  let kpiAnimated = false;

  function renderArchViewMode() {
    const fcPanel = document.getElementById("bi-arch-flowchart-panel");
    const layerPanel = document.getElementById("bi-arch-layers-panel");
    document.querySelectorAll("[data-arch-view]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.archView === activeArchView);
    });
    if (fcPanel) fcPanel.hidden = activeArchView !== "flowchart";
    if (layerPanel) layerPanel.hidden = activeArchView !== "layers";
  }

  function renderFlowchart() {
    const sc = FLOWCHART_SCENARIOS[activeFcScenario] || FLOWCHART_SCENARIOS.all;
    const scDesc = document.getElementById("bi-fc-scenario-desc");
    const inspector = document.getElementById("bi-fc-inspector");

    document.querySelectorAll("[data-fc-scenario]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.fcScenario === activeFcScenario);
    });
    if (scDesc) scDesc.textContent = sc.desc;

    // Highlight / dim SVG nodes
    document.querySelectorAll("#bi-fc-svg .bi-fc-node").forEach((el) => {
      const id = el.dataset.fcNode;
      const inScenario = !sc.nodes || sc.nodes.includes(id);
      el.classList.toggle("is-dimmed", !inScenario);
      el.classList.toggle("is-selected", id === activeFcNode);
      el.classList.toggle("is-traced", isFcTracing && sc.traceOrder[fcTraceIdx] === id);
    });

    // Highlight / dim SVG edges & edge labels
    document.querySelectorAll("#bi-fc-svg .bi-fc-edge").forEach((el) => {
      const id = el.id;
      const inScenario = sc.edges && sc.edges.includes(id);
      el.classList.remove("is-dimmed", "is-active", "is-active-green", "is-active-amber", "is-active-red");
      if (sc.edges) {
        if (inScenario) {
          el.classList.add("is-active");
          if (sc.tone && sc.tone !== "cobalt") el.classList.add(`is-active-${sc.tone}`);
        } else {
          el.classList.add("is-dimmed");
        }
      }
    });

    document.querySelectorAll("#bi-fc-svg .bi-fc-edge-lbl").forEach((el) => {
      const targetEdge = el.dataset.forEdge;
      el.classList.toggle("is-dimmed", Boolean(sc.edges && !sc.edges.includes(targetEdge)));
    });

    // Render Node Inspector
    const node = FLOWCHART_NODES[activeFcNode] || FLOWCHART_NODES["fc-master"];
    if (!inspector || !node) return;
    inspector.innerHTML = `
      <span class="corner-pixel corner-pixel--top" aria-hidden="true"></span>
      <div class="bi-inspector-head">
        <div>
          <span class="bi-mono-tag bi-mono-tag--dark">${escapeHtml(node.badge)}</span>
          <h3 class="bi-inspector-title">${escapeHtml(node.title)}</h3>
        </div>
      </div>
      <p class="bi-inspector-role">${escapeHtml(node.summary)}</p>
      <div class="bi-inspector-box">
        <span>FILE BUS I/O · 契约</span>
        <p>${escapeHtml(node.io)}</p>
      </div>
      <div class="bi-inspector-box">
        <span>SCRIPTS & ISOLATION · 脚本与联网边界</span>
        <p>${escapeHtml(node.scripts)}<br />${escapeHtml(node.network)}</p>
      </div>
      ${
        node.hops.length
          ? `
        <div>
          <div style="font-family:var(--font-mono);font-size:10.5px;color:#9e9cff;margin-bottom:8px;">NEXT HOPS · 点击跳转到下游节点</div>
          <div class="bi-fc-hops">
            ${node.hops
              .map(
                (h) => `
              <button type="button" class="bi-fc-hop-btn" data-fc-jump="${escapeHtml(h.target)}">
                <em>${escapeHtml(h.label)}</em>
                <span>${escapeHtml(FLOWCHART_NODES[h.target]?.badge || "")} →</span>
              </button>`
              )
              .join("")}
          </div>
        </div>
      `
          : ""
      }
    `;

    inspector.querySelectorAll("[data-fc-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopFlowTrace();
        activeFcNode = btn.dataset.fcJump;
        renderFlowchart();
      });
    });
  }

  function stopFlowTrace() {
    isFcTracing = false;
    if (fcTraceTimer) {
      clearInterval(fcTraceTimer);
      fcTraceTimer = null;
    }
    const btn = document.getElementById("bi-fc-trace");
    if (btn) {
      btn.textContent = "▶ 动态追踪路径";
      btn.classList.remove("is-active");
    }
    renderFlowchart();
  }

  function toggleFlowTrace() {
    if (isFcTracing) {
      stopFlowTrace();
      return;
    }
    const sc = FLOWCHART_SCENARIOS[activeFcScenario] || FLOWCHART_SCENARIOS.all;
    isFcTracing = true;
    fcTraceIdx = 0;
    activeFcNode = sc.traceOrder[0];
    const btn = document.getElementById("bi-fc-trace");
    if (btn) {
      btn.textContent = "⏸ 暂停追踪";
      btn.classList.add("is-active");
    }
    renderFlowchart();
    fcTraceTimer = setInterval(() => {
      const curSc = FLOWCHART_SCENARIOS[activeFcScenario] || FLOWCHART_SCENARIOS.all;
      fcTraceIdx = (fcTraceIdx + 1) % curSc.traceOrder.length;
      activeFcNode = curSc.traceOrder[fcTraceIdx];
      renderFlowchart();
    }, 1500);
  }

  function renderArchSection() {
    const stack = document.getElementById("bi-layer-stack");
    const inspector = document.getElementById("bi-arch-inspector");
    if (!stack || !inspector) return;

    stack.innerHTML = ARCH_LAYERS.map((layer) => {
      const matched = activeLayerFilter === "all" || layer.category === activeLayerFilter;
      const selected = layer.id === activeLayerId;
      return `
        <button type="button" class="bi-layer-card ${selected ? "is-selected" : ""} ${!matched ? "is-dimmed" : ""}" data-layer-id="${layer.id}">
          <span class="bi-layer-idx">${layer.idx}</span>
          <div class="bi-layer-main">
            <div class="bi-layer-top">
              <span class="bi-layer-name">${escapeHtml(layer.name)}</span>
              <span class="bi-mono-tag ${layer.category === "llm" ? "bi-mono-tag--cobalt" : ""}">${escapeHtml(layer.tag)}</span>
            </div>
            <p class="bi-layer-summary">${escapeHtml(layer.short)}</p>
          </div>
          <span class="bi-layer-glyph">${selected ? "查看中 →" : "点击剖析"}</span>
        </button>
      `;
    }).join("");

    stack.querySelectorAll("[data-layer-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeLayerId = btn.dataset.layerId;
        renderArchSection();
      });
    });

    const cur = ARCH_LAYERS.find((l) => l.id === activeLayerId) || ARCH_LAYERS[0];
    inspector.innerHTML = `
      <span class="corner-pixel corner-pixel--top" aria-hidden="true"></span>
      <div class="bi-inspector-head">
        <div>
          <span class="bi-mono-tag bi-mono-tag--dark">LAYER ${cur.idx} · ${escapeHtml(cur.tag)}</span>
          <h3 class="bi-inspector-title">${escapeHtml(cur.name)}</h3>
        </div>
      </div>
      <p class="bi-inspector-role">${escapeHtml(cur.role)}</p>
      <div class="bi-inspector-chips">
        ${cur.components.map((c) => `<span class="bi-inspector-chip">${escapeHtml(c)}</span>`).join("")}
      </div>
      <div class="bi-inspector-box">
        <span>INTERFACE CONTRACT · 核心契约</span>
        <p>${escapeHtml(cur.contract)}</p>
      </div>
      <div class="bi-inspector-box">
        <span>DESIGN RULE · 架构纪律</span>
        <p>${escapeHtml(cur.rule)}</p>
      </div>
    `;
  }

  function renderPipeline() {
    const trackEl = document.getElementById("bi-pipeline-track");
    const stageCard = document.getElementById("bi-stage-card");
    const termTitle = document.getElementById("bi-terminal-title");
    const termBody = document.getElementById("bi-terminal-body");
    const caseBadge = document.getElementById("bi-pipe-case-badge");
    if (!trackEl || !stageCard || !termBody) return;

    const prio = PRIO_PROFILES[activePrio];
    if (caseBadge) caseBadge.textContent = `${prio.label} · ${prio.caseName}`;

    trackEl.innerHTML = PIPELINE_STAGES.map((st, idx) => {
      const badge = st.badgeKey ? prio[st.badgeKey] : st.badgeText;
      const cls = idx === activeStageIdx ? "is-active" : idx < activeStageIdx ? "is-visited" : "";
      return `
        <button type="button" class="bi-pipe-node ${cls}" data-stage-idx="${idx}">
          <div class="bi-pipe-top">
            <span>${escapeHtml(st.phase)}</span>
            <span>${idx < activeStageIdx ? "✓" : idx === activeStageIdx ? "●" : "○"}</span>
          </div>
          <div class="bi-pipe-title">${escapeHtml(st.title)}</div>
          <div class="bi-pipe-skill">${escapeHtml(st.skill)}</div>
          <span class="bi-pipe-badge">${escapeHtml(badge)}</span>
        </button>
      `;
    }).join("");

    trackEl.querySelectorAll("[data-stage-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopPipePlay();
        activeStageIdx = Number(btn.dataset.stageIdx);
        renderPipeline();
      });
    });

    const cur = PIPELINE_STAGES[activeStageIdx];
    const activeBadge = cur.badgeKey ? prio[cur.badgeKey] : cur.badgeText;

    stageCard.innerHTML = `
      <div class="bi-stage-head">
        <div>
          <span class="bi-mono-tag bi-mono-tag--cobalt">${escapeHtml(cur.phase)} · ${escapeHtml(cur.skill)}</span>
          <h3 class="bi-stage-name" style="margin-top:8px;">${escapeHtml(cur.title)}</h3>
        </div>
        <span class="bi-mono-tag bi-mono-tag--dark">${escapeHtml(activeBadge)}</span>
      </div>
      <div class="bi-ratio-wrap">
        <div class="bi-ratio-labels">
          <span>LLM 认知判断 ${cur.llmPct}%</span>
          <span>零 Token 脚本确定性 ${cur.scriptPct}%</span>
        </div>
        <div class="bi-ratio-bar">
          <div class="bi-ratio-llm" style="width:${cur.llmPct}%"></div>
          <div class="bi-ratio-script" style="width:${cur.scriptPct}%"></div>
        </div>
      </div>
      <div class="bi-io-list">
        <div class="bi-io-row"><span class="bi-io-key">输入</span><span>${escapeHtml(cur.input)}</span></div>
        <div class="bi-io-row"><span class="bi-io-key">动作</span><span>${escapeHtml(cur.action)}</span></div>
        <div class="bi-io-row"><span class="bi-io-key">输出</span><span>${escapeHtml(cur.output)}</span></div>
      </div>
    `;

    if (termTitle) termTitle.textContent = `FILE-BUS TRACE · ${cur.phase} (${activePrio})`;
    termBody.textContent = cur.terminals[activePrio];
  }

  function stopPipePlay() {
    isPipePlaying = false;
    if (pipeTimer) {
      clearInterval(pipeTimer);
      pipeTimer = null;
    }
    const playBtn = document.getElementById("bi-pipe-play");
    if (playBtn) {
      playBtn.textContent = "▶ 自动演示";
      playBtn.classList.remove("is-active");
    }
  }

  function togglePipePlay() {
    if (isPipePlaying) {
      stopPipePlay();
      return;
    }
    isPipePlaying = true;
    const playBtn = document.getElementById("bi-pipe-play");
    if (playBtn) {
      playBtn.textContent = "⏸ 暂停演示";
      playBtn.classList.add("is-active");
    }
    pipeTimer = setInterval(() => {
      activeStageIdx = (activeStageIdx + 1) % PIPELINE_STAGES.length;
      renderPipeline();
    }, 2400);
  }

  function clearLadderTimers() {
    ladderTimers.forEach((t) => clearTimeout(t));
    ladderTimers = [];
  }

  function runFallbackScenario(key, animate = true) {
    activeScenario = key;
    clearLadderTimers();

    document.querySelectorAll("[data-fallback-scenario]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.fallbackScenario === key);
    });

    const sc = FALLBACK_SCENARIOS[key];
    const ladderEl = document.getElementById("bi-ladder");
    const noteEl = document.getElementById("bi-ladder-note");
    const costEl = document.getElementById("bi-ladder-cost");
    if (!ladderEl || !sc) return;

    if (costEl) costEl.textContent = sc.tokenCost;
    if (noteEl) noteEl.innerHTML = `<strong>${escapeHtml(sc.label)}：</strong>${escapeHtml(sc.note)}`;

    const targetStep = sc.stopIndex >= 0 ? sc.stopIndex : sc.hitIndex;
    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    ladderEl.innerHTML = LADDER_RUNGS.map(
      (r, idx) => `
      <div class="bi-rung is-idle" data-rung-idx="${idx}">
        <span class="bi-rung-code">${escapeHtml(r.code)}</span>
        <span class="bi-rung-desc">${escapeHtml(r.label)}</span>
        <span class="bi-rung-status">待命</span>
      </div>
    `
    ).join("");

    const applyStep = (step) => {
      const rung = ladderEl.querySelector(`[data-rung-idx="${step}"]`);
      if (!rung) return;
      const status = rung.querySelector(".bi-rung-status");
      rung.classList.remove("is-idle");
      if (step === sc.stopIndex) {
        rung.classList.add("is-stop");
        if (status) status.textContent = "✕ 红线止步记入 _failures.md";
      } else if (step === sc.hitIndex) {
        rung.classList.add("is-hit");
        if (status) status.textContent = "✓ 命中并去噪落盘";
      } else {
        rung.classList.add("is-pass");
        if (status) status.textContent = "↓ 未通过 · 自动降级";
      }
    };

    const finalizeRest = () => {
      for (let j = targetStep + 1; j < LADDER_RUNGS.length; j++) {
        const rung = ladderEl.querySelector(`[data-rung-idx="${j}"]`);
        if (!rung) continue;
        rung.classList.remove("is-idle");
        rung.classList.add("is-skipped");
        const status = rung.querySelector(".bi-rung-status");
        if (status) status.textContent = "未触发";
      }
    };

    if (!animate || reduceMotion) {
      for (let s = 0; s <= targetStep; s++) applyStep(s);
      finalizeRest();
      return;
    }

    for (let s = 0; s <= targetStep; s++) {
      ladderTimers.push(
        setTimeout(() => {
          applyStep(s);
          if (s === targetStep) finalizeRest();
        }, s * 170)
      );
    }
  }

  function renderStateMachine() {
    const machine = STATE_MACHINES[activeSmMode];
    const pillsEl = document.getElementById("bi-sm-pills");
    const detailEl = document.getElementById("bi-sm-detail");
    const guardsEl = document.getElementById("bi-sm-guards");
    const svgTitle = document.getElementById("bi-sm-svg-title");
    if (!machine || !pillsEl || !detailEl) return;

    if (!machine.states.some((s) => s.id === activeSmState)) {
      activeSmState = machine.states[0].id;
    }

    document.querySelectorAll("[data-sm-mode]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.smMode === activeSmMode);
    });

    if (svgTitle) svgTitle.textContent = machine.title;

    pillsEl.innerHTML = machine.states
      .map(
        (s) =>
          `<button type="button" class="bi-lab-pill ${s.id === activeSmState ? "is-active" : ""}" data-sm-state="${s.id}">${escapeHtml(s.label)}</button>`
      )
      .join("");

    pillsEl.querySelectorAll("[data-sm-state]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSmState = btn.dataset.smState;
        renderStateMachine();
      });
    });

    const cur = machine.states.find((s) => s.id === activeSmState) || machine.states[0];

    // Update SVG node labels for current mode
    const nodeMain = document.getElementById("sm-node-main-label");
    const nodePass = document.getElementById("sm-node-pass-label");
    const nodeMid = document.getElementById("sm-node-mid-label");
    const nodeBack = document.getElementById("sm-node-back-label");
    const nodeFail = document.getElementById("sm-node-fail-label");
    if (activeSmMode === "verifier") {
      if (nodeMain) nodeMain.textContent = "Verifier 终审";
      if (nodePass) nodePass.textContent = "PASS / GAPS";
      if (nodeMid) nodeMid.textContent = "Writer 修订";
      if (nodeBack) nodeBack.textContent = "增量补搜";
      if (nodeFail) nodeFail.textContent = "熔断声明缺口";
    } else {
      if (nodeMain) nodeMain.textContent = "Pre-Writer 门禁";
      if (nodePass) nodePass.textContent = "ALLOW_WRITER";
      if (nodeMid) nodeMid.textContent = "_tech_brief";
      if (nodeBack) nodeBack.textContent = "多视角补采";
      if (nodeFail) nodeFail.textContent = "Pending 接力";
    }

    // Highlight SVG path
    document.querySelectorAll(".bi-sm-path").forEach((p) => {
      p.classList.remove("is-active", "is-active-green", "is-active-amber", "is-active-red");
    });
    const activePath = document.getElementById(cur.pathId);
    if (activePath) {
      activePath.classList.add("is-active", `is-active-${cur.tone}`);
    }

    detailEl.innerHTML = `
      <div class="bi-sm-detail-top">
        <strong>${escapeHtml(cur.label)}</strong>
        <span class="bi-mono-tag bi-mono-tag--cobalt">${escapeHtml(cur.badge)}</span>
      </div>
      <p>${escapeHtml(cur.desc)}</p>
      <code style="font-size:11.5px;background:#ffffff;border:1px solid var(--bi-line);padding:8px 10px;display:block;overflow-x:auto;">${escapeHtml(cur.payload)}</code>
    `;

    if (guardsEl) {
      guardsEl.innerHTML = machine.guards.map((g) => `<span class="bi-mono-tag">${escapeHtml(g)}</span>`).join("");
    }
  }

  function renderContextVisualizer() {
    const mode = CONTEXT_MODES[activeCtxMode];
    const barsEl = document.getElementById("bi-ctx-bars");
    const badgeEl = document.getElementById("bi-ctx-badge");
    const descEl = document.getElementById("bi-ctx-desc");
    if (!mode || !barsEl) return;

    document.querySelectorAll("[data-ctx-mode]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.ctxMode === activeCtxMode);
    });

    if (badgeEl) badgeEl.textContent = mode.badge;
    if (descEl) descEl.textContent = mode.summary;

    barsEl.innerHTML = mode.bars
      .map(
        (b) => `
      <div class="bi-ctx-row">
        <div class="bi-ctx-row-head">
          <span>${escapeHtml(b.name)}</span>
          <span>${escapeHtml(b.note)}</span>
        </div>
        <div class="bi-ctx-track">
          <div class="bi-ctx-seg bi-ctx-seg--sys" style="width:${b.sys}%" title="System / Skill 契约"></div>
          <div class="bi-ctx-seg bi-ctx-seg--hist" style="width:${b.hist}%" title="历史累计对话"></div>
          <div class="bi-ctx-seg bi-ctx-seg--doc" style="width:${b.doc}%" title="局部文献输入"></div>
          <div class="bi-ctx-seg bi-ctx-seg--out" style="width:${b.out}%" title="紧凑 JSON 输出"></div>
        </div>
      </div>
    `
      )
      .join("");
  }

  function renderRuntimePanel() {
    const rt = RUNTIMES[activeRuntime];
    const bodyEl = document.getElementById("bi-runtime-body");
    if (!rt || !bodyEl) return;

    document.querySelectorAll("[data-runtime-mode]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.runtimeMode === activeRuntime);
    });

    bodyEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <span class="bi-mono-tag bi-mono-tag--dark">${escapeHtml(rt.entry)}</span>
        <span class="bi-mono-tag bi-mono-tag--cobalt">${escapeHtml(rt.badge)}</span>
      </div>
      <p style="margin:0;font-size:13.5px;line-height:1.6;color:rgba(255,255,255,0.78);">${escapeHtml(rt.desc)}</p>
      <div class="bi-runtime-specs">
        ${rt.specs
          .map(
            (s) => `
          <div class="bi-spec-tile">
            <span>${escapeHtml(s.k)}</span>
            <strong>${escapeHtml(s.v)}</strong>
          </div>
        `
          )
          .join("")}
      </div>
    `;
  }

  function renderScriptsMatrix() {
    const grid = document.getElementById("bi-scripts-grid");
    if (!grid) return;

    document.querySelectorAll("[data-script-filter]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.scriptFilter === activeScriptFilter);
    });

    const filtered =
      activeScriptFilter === "all"
        ? ZERO_TOKEN_SCRIPTS
        : ZERO_TOKEN_SCRIPTS.filter((s) => s.phase === activeScriptFilter);

    grid.innerHTML = filtered
      .map(
        (s) => `
      <div class="bi-script-card">
        <div class="bi-script-top">
          <span class="bi-script-name">${escapeHtml(s.name)}</span>
          <span class="bi-mono-tag">${escapeHtml(s.tag)}</span>
        </div>
        <p class="bi-script-desc">${escapeHtml(s.desc)}</p>
      </div>
    `
      )
      .join("");
  }

  function renderTracksRadar() {
    const grid = document.getElementById("bi-tracks-grid");
    if (!grid) return;

    grid.innerHTML = TRACKS_RADAR.map((t) => {
      const selected = t.id === activeTrackId;
      return `
        <button type="button" class="bi-track-card ${selected ? "is-selected" : ""} ${!t.enabled ? "is-standby" : ""}" data-radar-track="${t.id}">
          <div class="bi-track-head">
            <span class="bi-track-status">
              <span class="bi-pulse-dot ${t.enabled ? "bi-pulse-dot--emerald" : ""}" style="${!t.enabled ? "background:#9ca3af;animation:none;" : ""}"></span>
              ${t.enabled ? "默认启用" : "按需启用"}
            </span>
            <span class="bi-mono-tag">max ${t.maxItems}</span>
          </div>
          <div class="bi-track-name">${escapeHtml(t.name)}</div>
          <p class="bi-track-focus">${escapeHtml(t.focus)}</p>
          <div class="bi-track-query">${escapeHtml(t.query)}</div>
        </button>
      `;
    }).join("");

    grid.querySelectorAll("[data-radar-track]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTrackId = btn.dataset.radarTrack;
        renderTracksRadar();
      });
    });
  }

  function renderInterfaceExplorer() {
    const dataMap = buildInterfacesData();
    const item = dataMap[activeIfaceId] || dataMap.daily_metrics;
    const previewEl = document.getElementById("bi-iface-preview");
    const filenameEl = document.getElementById("bi-iface-filename");
    const preEl = document.getElementById("bi-iface-pre");
    if (!previewEl || !preEl) return;

    document.querySelectorAll("[data-iface-id]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.ifaceId === activeIfaceId);
    });

    previewEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="bi-mono-tag bi-mono-tag--cobalt">${escapeHtml(item.scope)}</span>
        <span class="bi-mono-tag">${escapeHtml(item.filename)}</span>
      </div>
      <p style="margin:0;font-size:13.5px;line-height:1.6;color:var(--bi-ink-soft);">${escapeHtml(item.desc)}</p>
      ${item.previewHtml}
    `;

    if (filenameEl) filenameEl.textContent = item.filename;
    preEl.textContent = item.json;
  }

  /* ------------------------------------------------------------------------
     8. SCROLL-SPY, KPI COUNT-UP & INTERSECTION OBSERVER
     ------------------------------------------------------------------------ */
  function animateKpis() {
    if (kpiAnimated) return;
    kpiAnimated = true;
    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    document.querySelectorAll("[data-kpi-target]").forEach((el) => {
      const target = Number(el.dataset.kpiTarget);
      const suffix = el.dataset.kpiSuffix || "";
      if (reduceMotion || Number.isNaN(target)) {
        el.innerHTML = `${target}${suffix ? `<em>${escapeHtml(suffix)}</em>` : ""}`;
        return;
      }
      const start = performance.now();
      const duration = 700;
      const tick = (now) => {
        const p = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        const val = Math.round(target * eased);
        el.innerHTML = `${val}${suffix ? `<em>${escapeHtml(suffix)}</em>` : ""}`;
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  function updateBotScrollUi() {
    const view = document.getElementById("bot-view");
    if (!view || view.hidden) return;

    const progress = document.getElementById("bot-progress");
    if (progress) {
      const h = document.documentElement;
      const scrollable = h.scrollHeight - h.clientHeight;
      const pct = scrollable > 0 ? Math.min(100, Math.max(0, (window.scrollY / scrollable) * 100)) : 0;
      progress.style.width = `${pct.toFixed(1)}%`;
    }

    const sections = Array.from(document.querySelectorAll("[data-bi-section]"));
    let current = sections[0]?.id || "";
    const offset = 130;
    for (const sec of sections) {
      const rect = sec.getBoundingClientRect();
      if (rect.top <= offset) {
        current = sec.id;
      }
    }
    document.querySelectorAll("[data-bi-nav]").forEach((pill) => {
      pill.classList.toggle("is-active", pill.dataset.biNav === current);
    });
  }

  function initObservers() {
    const targets = Array.from(document.querySelectorAll("#bot-view .bi-reveal"));
    if (!("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    if (revealObserver) revealObserver.disconnect();
    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.02, rootMargin: "0px 0px -10px 0px" }
    );
    targets.forEach((el) => revealObserver.observe(el));
  }

  function bindEventsOnce() {
    if (initialized) return;
    initialized = true;

    // Header anchor smooth scroll
    document.querySelectorAll("[data-bi-nav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.biNav);
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    // Hero schematic SVG clickable nodes -> jump to flowchart / corresponding node
    const SVG_TO_FC_MAP = {
      presentation: "fc-publisher",
      orchestration: "fc-master",
      skills: "fc-planner",
      scripts: "fc-verifier",
      acquisition: "fc-researcher",
      databus: "fc-queue",
    };
    document.querySelectorAll("[data-svg-layer]").forEach((node) => {
      node.addEventListener("click", () => {
        activeLayerId = node.dataset.svgLayer;
        activeFcNode = SVG_TO_FC_MAP[node.dataset.svgLayer] || "fc-master";
        activeLayerFilter = "all";
        document.querySelectorAll("[data-layer-filter]").forEach((b) => {
          b.classList.toggle("is-active", b.dataset.layerFilter === "all");
        });
        renderArchSection();
        renderFlowchart();
        document.getElementById("bi-arch")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    // Architecture view mode tabs (Flowchart vs 6-Layers)
    document.querySelectorAll("[data-arch-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeArchView = btn.dataset.archView;
        if (activeArchView !== "flowchart") stopFlowTrace();
        renderArchViewMode();
      });
    });

    // Flowchart scenario pills + SVG nodes + trace controls
    document.querySelectorAll("[data-fc-scenario]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopFlowTrace();
        activeFcScenario = btn.dataset.fcScenario;
        const sc = FLOWCHART_SCENARIOS[activeFcScenario];
        if (sc && sc.traceOrder.length) activeFcNode = sc.traceOrder[0];
        renderFlowchart();
      });
    });
    document.querySelectorAll("#bi-fc-svg .bi-fc-node").forEach((el) => {
      el.addEventListener("click", () => {
        stopFlowTrace();
        activeFcNode = el.dataset.fcNode;
        renderFlowchart();
      });
    });
    document.getElementById("bi-fc-trace")?.addEventListener("click", toggleFlowTrace);
    document.getElementById("bi-fc-reset")?.addEventListener("click", () => {
      stopFlowTrace();
      activeFcScenario = "all";
      activeFcNode = "fc-master";
      renderFlowchart();
    });

    // Architecture layer filter pills
    document.querySelectorAll("[data-layer-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeLayerFilter = btn.dataset.layerFilter;
        document.querySelectorAll("[data-layer-filter]").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        renderArchSection();
      });
    });

    // Pipeline P0/P1/P2 + Play/Step/Reset
    document.querySelectorAll("[data-prio]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activePrio = btn.dataset.prio;
        document.querySelectorAll("[data-prio]").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderPipeline();
      });
    });
    document.getElementById("bi-pipe-play")?.addEventListener("click", togglePipePlay);
    document.getElementById("bi-pipe-next")?.addEventListener("click", () => {
      stopPipePlay();
      activeStageIdx = (activeStageIdx + 1) % PIPELINE_STAGES.length;
      renderPipeline();
    });
    document.getElementById("bi-pipe-reset")?.addEventListener("click", () => {
      stopPipePlay();
      activeStageIdx = 0;
      renderPipeline();
    });

    // Lab A fallback presets
    document.querySelectorAll("[data-fallback-scenario]").forEach((btn) => {
      btn.addEventListener("click", () => runFallbackScenario(btn.dataset.fallbackScenario, true));
    });

    // Lab B state machine mode switch
    document.querySelectorAll("[data-sm-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSmMode = btn.dataset.smMode;
        activeSmState = STATE_MACHINES[activeSmMode].states[0].id;
        renderStateMachine();
      });
    });

    // Context & Runtime switches
    document.querySelectorAll("[data-ctx-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCtxMode = btn.dataset.ctxMode;
        renderContextVisualizer();
      });
    });
    document.querySelectorAll("[data-runtime-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeRuntime = btn.dataset.runtimeMode;
        renderRuntimePanel();
      });
    });

    // Scripts filter
    document.querySelectorAll("[data-script-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeScriptFilter = btn.dataset.scriptFilter;
        renderScriptsMatrix();
      });
    });

    // Data Interface Tabs + Copy JSON
    document.querySelectorAll("[data-iface-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeIfaceId = btn.dataset.ifaceId;
        renderInterfaceExplorer();
      });
    });

    document.getElementById("bi-iface-copy")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const pre = document.getElementById("bi-iface-pre");
      const text = pre ? pre.textContent : "";
      if (!text) return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        btn.textContent = "已复制 ✓";
        setTimeout(() => {
          btn.textContent = "复制 JSON";
        }, 1600);
      } catch (_) {
        btn.textContent = "复制失败";
      }
    });

    window.addEventListener("scroll", () => requestAnimationFrame(updateBotScrollUi), { passive: true });
  }

  function renderAll() {
    renderArchViewMode();
    renderFlowchart();
    renderArchSection();
    renderPipeline();
    runFallbackScenario(activeScenario, false);
    renderStateMachine();
    renderContextVisualizer();
    renderRuntimePanel();
    renderScriptsMatrix();
    renderTracksRadar();
    renderInterfaceExplorer();
  }

  window.__DC_BOT_INFO__ = {
    onEnter() {
      bindEventsOnce();
      renderAll();
      initObservers();
      animateKpis();
      requestAnimationFrame(updateBotScrollUi);
    },
    onLeave() {
      stopPipePlay();
      stopFlowTrace();
      clearLadderTimers();
    },
  };
})();
