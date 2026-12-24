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

  // Six views of the same workflow. The file directory and both demos share HANDOFFS below.
  const ARCH_LAYERS = [
    { id: "presentation", name: "知识库与阅读", tag: "PORTAL", category: "bus",
      short: "读者从简讯中的事件跳转到专题。",
      role: "简讯的 events 数组按条目顺序预留位置。专题通过审核后，网页用相同的事件编号匹配全文。P2 的位置起初为空，升级后可以回填。",
      components: ["reports.json", "reports.js", "daily_metrics.json", "featured_deep_dives.json"],
      contract: "在线读取 JSON，离线读取同批构建的 JS 镜像。",
      rule: "仅周期发布可更新四项数字。重点深析轮播只在收到明确指令时更新。" },
    { id: "orchestration", name: "任务编排", tag: "ORCHESTRATION", category: "bus",
      short: "按事件调度联网采集与离线写作。",
      role: "背景核实后，单个事件就可以继续深研。周期简讯等待本批背景处理结束。专题按事件推进，全部分支写完后才能交给该篇总主笔。",
      components: ["tech_insight_pipeline.py", "batch_queue.py", "_batch_state.json"],
      contract: "联网池默认 4 个名额，离线池默认 2 个。Python 路径的简讯导语和发布任务另行调度。",
      rule: "路径 A 由 Python 编排，路径 B 由宿主逐步派发。二者在分章、P1 写作和历史稿更新上有差异。" },
    { id: "skills", name: "研究与写作", tag: "WRITING", category: "llm",
      short: "按证据分配章节，按问题组织专题。",
      role: "路径 B 的 P0 先分 2–4 个方向采集，再由大纲规划员根据原文索引划分章节。分支写手交出正文和摘要，总主笔从摘要提炼跨章判断。P1 交给一位写手直接成稿。",
      components: ["qus.json", "tech_plan.json", "tech_report.md", "tech_meta.json", "_chief_plan.json"],
      contract: "路径 A 的 P0 和 P1 都按研究分支写作，再由脚本合成整篇。",
      rule: "总主笔只读背景和分支摘要。参数条件与证据边界需要写进摘要，否则跨章研判可能遗漏限制。" },
    { id: "scripts", name: "组稿与检查", tag: "VALIDATION", category: "zero",
      short: "脚本合成正文，检查引文、配图与格式。",
      role: "组稿脚本按总主笔的计划排列技术稿、处理图片并生成参考来源。润色脚本保护数字、引用和表格。静态检查后，一位审稿人检查导读、图文和排版。",
      components: ["assemble_v2.py", "polish.py", "verify_lint.py", "draft_report.md"],
      contract: "正式专题将 Markdown 正文与同名 .meta.json 一起交付给网站。",
      rule: "引用编号存在只能证明能找到来源。参数是否适用、结论是否有原文支持，仍要在采集和写作时核实。" },
    { id: "acquisition", name: "公开资料采集", tag: "SOURCES", category: "zero",
      short: "按日期核验事件，再查技术原文。",
      role: "周期检索覆盖六个赛道。指定主题从官方发布、生态落地、同类路线三个方向检索。研究员核对日期、口径和实际交付，技术分支再查论文、代码、工程文档和实测。",
      components: ["tracks.json", "recommended_sources.json", "fetch_to_md.py", "check_docs.py"],
      contract: "原文以 Markdown 保存，按同一事件去重编号。失败链接可记入 _failures.md。",
      rule: "同类论文能说明一种做法可行。要认定产品采用了这种做法，还要找到针对该产品的直接证据。" },
    { id: "databus", name: "文件交接与归档", tag: "FILES", category: "bus",
      short: "批次保存进度，事件目录保存原文与草稿。",
      role: "每位代理只接收当步任务、文件位置和必要的结构化结果。规划和队列属于本批任务，文献、分支稿与审核记录属于具体事件。读者只在网站看到正式内容。",
      components: ["*_洞察规划.json", "_batch_state.json", "bg.md", "Doc-*.md", "*_report.meta.json"],
      contract: "同一事件内用 Doc 编号引用原文。简讯与独立报告之间用 20 位事件编号关联。",
      rule: "brief_done 对 P2 表示本条完成，对 P0 和 P1 表示仍需独立报告。待跟进事项另存 _pending_watchlist.json。" },
  ].map((layer, i) => ({ ...layer, idx: String(i + 1).padStart(2, "0") }));

  // Strings beginning with “（” describe in-memory messages, never implied files.
  const plan = "*_洞察规划.json", queue = "_batch_state.json", watch = "_pending_watchlist.json";
  const dropped = "_dropped_fingerprints.json", docs = "Doc-*.md", raw = "<前缀>_<日期>_<标题>.md";
  const bg = "bg.md", meta = "bg_meta.json", qus = "qus.json", draft = "draft_report.md";
  const article = "*_report.md", sidecar = "*_report.meta.json", diagram = "dc-*.svg";
  const brief = "*_技术洞察[日周月]报.md", slots = "*_技术洞察[日周月]报.meta.json";
  const manifest = "reports_manifest.json", metrics = "daily_metrics.json", featured = "featured_deep_dives.json";
  const trackFiles = ["track_*.json", "<赛道>.json", "*_topic_*.json"];
  const fileGroups = { plan:"规划与队列", collect:"采集与简讯", write:"研究与写作", review:"润色与审核", update:"升级与续篇", publish:"归档与发布" };
  function handoff(group, label, owner, input, output, next, note = "") {
    return {group, label, owner, input, output, next, note};
  }
  const HANDOFFS = {
    master: handoff("plan", "任务编排", "dc-insight-workflow",
      ["SKILL.md", "（日期、窗口或主题）"], ["（任务参数与文件路径）"], "规划员或历史稿复用", "路径 A 使用 tech_insight_pipeline.py，路径 B 由宿主派发。"),
    runner: handoff("plan", "本地模型运行", "local_qwen_runner.py", ["tech_insight_pipeline.py", "（任务 JSON 或文件）"], ["run_*.log", "（执行结果 JSON）"], "编排器与运行记录", "可选的路径 A 运行方式。模型会话并发默认 2，与任务池分开设置。"),
    scan: handoff("plan", "赛道与主题扫描", "insight-planner · Planner",
      ["tracks.json", "priority_rules.json", "recommended_sources.json", "track-worker-prompt.md"], trackFiles, "合并规划",
      "依次为 B 的赛道文件示例、A 的赛道文件和 A 的专题视角文件，三选一。"),
    trim: handoff("plan", "检索结果裁剪", "trim_search.py", ["（检索结果或标准输入）"], ["（精简文本或 JSON）"], "赛道扫描员", "仅在结果过长时使用。可重定向保存，例如 *_trim.txt 或 *_trim.json。"),
    merge: handoff("plan", "合并与定级", "merge_plan.py", [...trackFiles, dropped], [plan, dropped], "队列初始化", "按实际入口读取对应的一组扫描结果。"),
    drop: handoff("plan", "噪音过滤", "drop_filter.py", ["（已确认的噪音条目）", dropped], [dropped], "后续规划去重", "聚合页、截断页不写入指纹库。"),
    queue: handoff("plan", "领单与记账", "insight-retriever · batch_queue.py", [plan, queue, watch], [queue, watch, plan], "背景核验或接续专题", "首次运行会建立队列。待跟进清单与规划仅在有变更时回写。"),
    lookup: handoff("collect", "历史查重", "local_dedup.py", ["item_*.json", bg, docs, article, sidecar], ["（命中结果 JSON）"], "研究员", "事件也可直接传入。B 核对旧报告等级和 60 天更新窗口，A 默认执行更新探测。"),
    fresh: handoff("collect", "核对是否有新进展", "FreshCheck", ["（当前事件与历史命中摘要）"], ["（是否更新与理由 JSON）"], "背景研究员或跳过本条", "路径 A 在查重命中时调用，不单独保存结果文件。"),
    fetch: handoff("collect", "原文提取", "fetch_to_md.py", ["（公开链接）"], [raw, "_failures.md"], "背景或技术研究员", "文件前缀由调用方指定，采集失败时由研究员记录链接。"),
    research: handoff("collect", "背景核验与调级", "public-research · Researcher",
      ["（当前事件与查重结果）", "recommended_sources.json", "priority_rules.json", "researcher-prompt.md", raw], [bg, meta, docs, qus], "简讯、深研与队列", "仅 P0、P1 生成 qus.json。无有效信息可转待跟进。"),
    lead: handoff("collect", "周期导语", "BriefLead", [bg, meta], ["lead.txt", "（导语文本）"], "简讯组稿", "B 可用文本文件，A 直接传递导语。"),
    brief: handoff("collect", "周期简讯组稿", "brief_builder.py", [bg, meta, "lead.txt"], [brief, slots], "第一阶段发布", "导语也可直接传入。按条目顺序为 P0、P1 预留事件编号。"),
    deep: handoff("write", "补充技术原文", "public-deep-research · DeepResearcher",
      [bg, qus, "recommended_sources.json", "deep-angles-and-gate.md", docs], [raw, "_failures.md"], "文献去重", "P0 分支保存至 tech/T*/。P1 在 B 使用 sources/，在 A 使用技术分支目录。"),
    docs: handoff("write", "去重与编号", "check_docs.py", [raw, docs, article], [docs, "（文献检查 JSON）"], "大纲规划员或写手", "同一事件统一编号。原地更新才需旧报告来接续编号。"),
    read: handoff("write", "读取原文", "parse_docs.py", [docs], ["（索引、摘录或图片清单）"], "大纲规划员与写手", "按 Doc 编号批量读取，结果不要求另存索引文件。"),
    outline: handoff("write", "P0 章节规划", "insight-writer · Outline-Planner",
      [bg, qus, docs, "_prev_covered.json"], ["tech_plan.json"], "各分支写手", "仅路径 B。通过文献索引分章，续篇才读前篇清单。"),
    writer: handoff("write", "分支写作", "Tech-Writer", ["tech_plan.json", qus, docs, "classic-style-guide.md", "research-questions.md"], ["tech_report.md", "tech_meta.json"], "正文交组稿脚本，摘要交总主笔", "B 的 P0 按章节分工。A 的 P0、P1 直接按 qus.json 分支写作，跳过 tech_plan.json。"),
    chief: handoff("write", "跨章研判", "Chief-Writer", [bg, "tech_meta.json"], ["_chief_plan.json"], "组稿脚本", "标题、导读、章节顺序、综合研判与 NIO 价值在合成全文前确定。"),
    assemble: handoff("write", "合成整稿", "assemble_v2.py", ["_chief_plan.json", "tech_report.md", docs, "_failures.md"], [draft, diagram], "润色员", "图表和失败记录按需处理。"),
    direct: handoff("write", "P1 独立写作", "insight-writer · P1-Writer", [bg, qus, docs], [draft], "润色员", "仅路径 B。无需分章稿或总主笔计划。"),
    diagram: handoff("write", "技术图渲染", "render_diagram.py", ["tech_report.md", draft], [diagram], "组稿与归档", "仅在稿件含有自绘图块时生成。"),
    human: handoff("review", "全文轻润色", "Humanizer-Polisher", [draft, "SKILL.md", "polish.md"], ["_polish.json", "（修改建议 JSON）"], "补丁检查", "B 写修改建议文件。A 将建议直接传给脚本。"),
    polish: handoff("review", "应用修改", "polish.py", [draft, "_polish.json"], ["_before_polish.md", draft, "_polish.json"], "静态检查", "保留原稿。A 成功后写入润色回执，B 读取已有的补丁文件。"),
    lint: handoff("review", "静态检查", "insight-verifier · verify_lint.py", [draft, docs, article], ["lint-*.json", "（检查结果 JSON）"], "格式审稿人", "更新时才传旧报告。A 保存 lint-1.json 等文件，B 可直接传检查结果。"),
    verify: handoff("review", "格式与图文审查", "Format-Reviewer", [draft, meta, "lint-*.json", "_polish.json"], ["format-*.json", draft], "复检或正式归档", "A 保存 format-1.json 等审查结果。B 要求核对润色文件，修补时更新草稿。"),
    reuse: handoff("update", "查找已有材料", "reuse_assets.py · prepare", [bg, meta, qus, docs, article, sidecar, brief, slots], ["（历史材料与已采网址 JSON）", docs], "增量研究员", "升级时跳过重复背景检索，按需复制旧文献。"),
    split: handoff("update", "按章拆分旧稿", "reuse_assets.py · split-base", [article], ["manifest.json", "overview.md", "S*.md", "tail.md"], "更新写手", "可选工具，按小节复用已有内容。"),
    update: handoff("update", "局部修订", "Update-Writer", [article, bg, docs], [draft], "润色与审核", "P1 升至 P0 时改走 P0 分支写作，审核后沿用原文件名。"),
    covered: handoff("update", "提取前篇范围", "reuse_assets.py · extract-covered", [article, sidecar], ["_prev_covered.json"], "续篇规划员", "已有完整 P0 且有重大进展时，另写续篇。"),
    link: handoff("update", "前篇与续篇互链", "reuse_assets.py · link-followup", [article, sidecar], [article, sidecar, "（展示字段更新建议）"], "发布清单", "读取前后两篇，只给前篇顶部添加跳转，并刷新前篇元数据。"),
    patch: handoff("update", "回填原简讯", "reuse_assets.py · patch-brief", [brief, slots, "（新专题事件编号）"], [brief, slots], "网站构建", "P2 升至 P0 或 P1 后，更新原条目等级与跳转位置。"),
    archive: handoff("publish", "专题归档", "assemble_v2.py · write-meta / mark-updated", [draft, diagram, "（等级与事件编号）"], [article, sidecar, diagram], "队列核对与发布", "新稿写入元数据，原地修订时重算正文指纹。配图按需转存。"),
    audit: handoff("publish", "核对完成情况", "batch_queue.py · verify-complete", [queue, plan, bg, article, sidecar, "_polish.json"], ["（完成情况 JSON）"], "编排器", "检查缺稿与元数据。润色记录缺失会产生警告。"),
    combine: handoff("publish", "合并重点深析", "merge_featured_reports.py", [article], [article], "重点深析发布", "仅限指定深析且产生多篇子稿的情况。"),
    publish: handoff("publish", "选择发布范围", "insight-publisher · publish_website.py", [brief, slots, article, sidecar, manifest], [manifest, metrics, featured], "网站构建", "按需合并展示字段。仅 full 可更新四卡，仅 featured 可更新轮播，single 均不改。"),
    build: handoff("publish", "构建网页索引", "build.py", [brief, slots, article, sidecar, manifest, metrics, featured], ["reports.json", "reports.js", "daily_metrics.js", "featured_deep_dives.js"], "知识库与离线阅读", "从正式目录扫描报告，按已有首页数据生成离线镜像。"),
    check: handoff("publish", "发布核对", "publish_website.py · build-and-verify", ["reports.json", "reports.js", metrics, featured, "daily_metrics.js", "featured_deep_dives.js"], ["（校验结果 JSON）"], "编排器", "核对目标文章、数据文件和镜像，按发布范围检查首页内容。"),
    reader: handoff("publish", "知识库阅读与订阅", "app.js", ["reports.json", metrics, featured, "reports.js", "daily_metrics.js", "featured_deep_dives.js"], ["（阅读页）", "subscription_queue.json"], "读者与选题规划", "在线请求 JSON，离线读取 JS。只有导出订阅队列时才生成文件。"),
  };
  // Use the same interfaces for the diagram, walkthrough and searchable directory.
  function step(col, row, tone, badge, title, summary, ids, network) {
    const parts = ids.map(id => HANDOFFS[id]);
    const collect = key => [...new Set(parts.flatMap(part => part[key]))].join(" · ");
    return { col, row, tone, badge, title, summary, ids, network, hops: [],
      input: collect("input"), output: collect("output"), scripts: collect("owner") };
  }
  const FLOWCHART_NODES = {
    "fc-master": step(0,0,"teal","入口","确定任务范围",
      "周期任务指定日期和检索窗口。单独主题可附必读链接。升级旧稿时先查可复用的原文。",["master","runner"],"选择周期、专题或更新任务"),
    "fc-planner": step(1,0,"teal","Planner","发现线索",
      "周期检索默认扫描六个赛道，允许零条结果。专题从官方发布、生态落地与同类路线三个方向查找线索。",["scan","trim"],"中英文检索"),
    "fc-queue": step(2,0,"teal","规划与队列","合并事件与定级",
      "同一事件合并来源，分配事件编号。日报规划初选最多一条 P0，研究员可凭一手原文调级。",["merge","queue"],"按事件记录进度"),
    "fc-drop": step(3,0,"amber","Drop","记录噪音指纹",
      "已确认的噪音不进入简讯和专题。来源不完整时保留核实机会。",["drop"],"复用网址与标题指纹"),
    "fc-researcher": step(2,1,"teal","Researcher","核实背景与调级",
      "核对日期、数据和实际交付。已核实的 P0 至 P2 都可进入简讯，只有 P0、P1 继续回答六个技术问题。",["lookup","fresh","fetch","research"],"查重与原文采集"),
    "fc-brief": step(3,1,"green","第一阶段 · 周期","发布周期简讯",
      "当批背景处理结束后，用有效条目生成导语和分类一览。简讯先为专题留出跳转位置，四卡有足够数据才更新。",["lead","brief","publish","build","check"],"周期发布 · full"),
    "fc-deep": step(1,1,"blue","DeepResearcher","补充技术证据",
      "P0 沿技术分支查原理与工程代价。路径 B 的 P1 由一位研究员补采一轮，路径 A 的 P1 最多拆成两个分支。",["deep"],"查论文、开发文档、代码与实测"),
    "fc-docs": step(0,1,"blue","文献整理","去重与统一编号",
      "按网址合并重复原文，在同一事件内顺序编号。大纲规划员和写手可以按编号调取原文或插图。",["docs","read"],"文献索引直接返回"),
    "fc-outline": step(0,2,"blue","路径 B · P0","看完资料再分章",
      "根据文献索引合并缺少依据的分支，列明每章负责的问题、应避免重复的主题和可用文献。",["outline"],"2–4 个技术方向"),
    "fc-writer": step(1,2,"blue","Tech-Writer","分支独立写作",
      "每位写手交出正文和一份短摘要。路径 B 按大纲分章，路径 A 直接沿用研究分支。",["writer"],"正文与摘要分开传递"),
    "fc-chief": step(2,2,"blue","Chief-Writer","总主笔综合研判",
      "总主笔根据背景和分支摘要撰写标题、导读、体验分析与 NIO 建议，并安排章节顺序。此时整稿尚未合成。",["chief"],"只读背景和分支摘要"),
    "fc-assemble": step(3,2,"blue","组稿脚本","合成完整初稿",
      "按总主笔的顺序放入分支正文，合并图片、图表和参考来源。首次形成可通读的专题。",["assemble"],"本地组稿"),
    "fc-direct": step(0,3,"blue","路径 B · P1","单写手成稿",
      "写手直接对照背景、六问和原文，讲清技术增量、适用场景与验证方法。",["direct"],"跳过分支稿与总主笔计划"),
    "fc-polish": step(1,3,"blue","Humanizer-Polisher","通读与轻润色",
      "润色员提出短句修改，脚本核对原文并保护数字、引用、表格和图链。",["human","polish"],"保留修改前版本"),
    "fc-verifier": step(2,3,"teal","Format-Reviewer","静态检查与审稿",
      "检查引用编号、图片、导读与排版。发现局部问题可提交修改并复检。这里没有独立的专家事实复审。",["lint","verify"],"图文与格式检查"),
    "fc-publisher": step(3,3,"green","第二阶段 · 专题","归档与网页关联",
      "专题和元数据归档后，网站重建索引，按事件编号接通简讯中的「阅读全文」。普通专题不更新四卡或轮播。",["archive","audit","publish","build","check"],"专题发布 · single"),
  };

  const ROUTE_EDGES = [
    ["master","planner","M284 74H326","开始检索"],
    ["planner","queue","M578 74H620","合并线索"],
    ["queue","drop","M872 74H914","确认噪音"],
    ["queue","researcher","M747 116V179","保留的事件"],
    ["researcher","brief","M872 223H914","周期 · P0 至 P2"],
    ["researcher","deep","M622 223H580","P0 或 P1"],
    ["deep","docs","M328 223H286","原文已采集"],
    ["docs","outline","M159 265V328","B · P0 规划章节"],
    ["docs","writer","M248 265V296H453V328","A · P0 和 P1"],
    ["docs","direct","M34 223H12V521H32","B · P1 直接写作"],
    ["outline","writer","M284 372H326","章节与来源已分配"],
    ["writer","chief","M578 372H620","全部分支完成"],
    ["chief","assemble","M872 372H914","按计划引入正文"],
    ["assemble","polish","M1041 414V446H453V477","完整草稿"],
    ["direct","polish","M284 521H326","完整草稿"],
    ["polish","verifier","M578 521H620","提交审查"],
    ["verifier","verifier","M697 563V590H797V565","修补后复检"],
    ["verifier","publisher","M872 521H914","审查通过"],
  ];
  const edgeId = (a,b) => "e-" + a + "-" + b;
  ROUTE_EDGES.forEach(([from,to,,label]) => {
    FLOWCHART_NODES["fc-"+from].hops.push({target:"fc-"+to, label});
  });

  const discovery = ["master","planner","queue"];
  const background = [...discovery,"researcher"];
  const technical = [...background,"deep","docs"];
  const editorial = ["polish","verifier","publisher"];
  const branches = ["writer","chief","assemble",...editorial];
  const longForm = [...technical,"outline",...branches];
  function route(desc, steps, tone = "cobalt") {
    const traceOrder = steps.map(k => "fc-" + k);
    return { desc, traceOrder, nodes: traceOrder, tone,
      edges: steps.slice(1).map((k,i) => edgeId(steps[i],k)) };
  }
  const FLOWCHART_SCENARIOS = {
    all: { desc:"实线表示处理顺序，虚线表示复检。播放默认演示路径 B 的 P0。", traceOrder:longForm.map(k=>"fc-"+k) },
    brief: route("背景处理结束后先发简讯，专题可同时研究。",[...background,"brief"],"green"),
    P0: route("路径 B · 先查原文再划分章节，各章写完后由总主笔综合研判。",longForm),
    P1: route("路径 B · 一轮补采后由一位写手直接成稿。",[...technical,"direct",...editorial],"green"),
    python: route("路径 A · P0、P1 都按原研究分支写作，再由总主笔和脚本组稿。",[...technical,...branches]),
    P2: route("核实后只进简讯，保留日后升级的位置。",[...background,"brief"],"green"),
    Drop: route("已确认的噪音仅记指纹。",[...discovery,"drop"],"amber"),
    single: route("指定主题从三个视角检索，跳过周期简讯。图示为路径 B 的 P0 专题。",longForm),
    review: route("示例演示局部修补后再次检查，未满足要求的稿件留待复核。",["verifier","verifier","publisher"],"amber"),
  };


  function drawRouteMap() {
    const map = document.getElementById("bi-route-map");
    if (!map) return;
    const palette = {teal:["#00777b","#edfbfa"], blue:["#205caa","#f1f6ff"],
                     green:["#137343","#eefbf2"], amber:["#a34f12","#fff6e9"]};
    const lines = ROUTE_EDGES.map(([a,b,d]) =>
      `<path id="${edgeId(a,b)}" d="${d}" class="bi-fc-edge${a===b?" bi-fc-edge--dashed":""}" marker-end="url(#fc-arr)"/>`);
    const tiles = Object.entries(FLOWCHART_NODES).map(([id,n]) => {
      const [ink,bg] = palette[n.tone];
      return `<g class="bi-fc-node" data-fc-node="${id}" transform="translate(${34+n.col*294} ${32+n.row*149})"
        role="button" aria-label="${escapeHtml(n.badge+" "+n.title)}" tabindex="0">
        <rect class="bi-fc-node-box" width="250" height="84" rx="6" fill="${bg}" stroke="${ink}" stroke-opacity=".52"/>
        <text x="18" y="29" font-size="15" font-weight="600" fill="${ink}">${escapeHtml(n.badge)}</text>
        <text x="18" y="60" font-size="21" font-weight="700" fill="#0a1730">${escapeHtml(n.title)}</text>
      </g>`;
    });
    map.innerHTML = [...lines,...tiles].join("");
  }

  // Keep transient files visible in the detailed rows, not as prerequisites of the whole step.
  Object.assign(FLOWCHART_NODES["fc-master"], {input:"SKILL.md · 日期、窗口或主题",output:"任务参数与文件路径",scripts:"dc-insight-workflow · tech_insight_pipeline.py（A）"});
  Object.assign(FLOWCHART_NODES["fc-researcher"], {input:"当前事件 · recommended_sources.json · priority_rules.json · 原文 .md",output:[bg,meta,docs,qus+"（仅 P0、P1）"].join(" · ")});
  Object.assign(FLOWCHART_NODES["fc-planner"], {input:HANDOFFS.scan.input.join(" · "),output:trackFiles.join(" 或 ")});
  Object.assign(FLOWCHART_NODES["fc-queue"], {input:"扫描结果 JSON · "+dropped+" · "+watch,output:[plan,queue].join(" · ")});
  Object.assign(FLOWCHART_NODES["fc-brief"], {input:[bg,meta].join(" · "), scripts:"BriefLead · brief_builder.py · insight-publisher", output:[brief,slots,"reports.json","reports.js"].join(" · ")});
  Object.assign(FLOWCHART_NODES["fc-polish"], {input:"draft_report.md · polish.md · SKILL.md"});
  Object.assign(FLOWCHART_NODES["fc-verifier"], {input:"draft_report.md · Doc-*.md · bg_meta.json",output:"审查结果 · 修订时更新 draft_report.md"});
  Object.assign(FLOWCHART_NODES["fc-publisher"], {input:draft+" · "+manifest, scripts:"assemble_v2.py · batch_queue.py · publish_website.py · build.py",output:[article,sidecar,"reports.json","reports.js"].join(" · ")});
  const PRIO_PROFILES = {
    P0: {label:"P0",caseName:"简讯与深度技术剖析", note:"从座舱响应变化追溯架构、时序与故障恢复。"},
    P1: {label:"P1",caseName:"简讯与前沿技术探索", note:"标准有新要求，解释测量原理及 NIO 可验证的座舱场景。"},
    P2: {label:"P2",caseName:"仅周期简讯", note:"确认装机量、统计时段与来源，区分实际值和预测。"},
    Drop: {label:"Drop",caseName:"保留噪音指纹", note:"只有合作意向，未提供可检查的技术交付物。"},
  };
  function scenarioStep(id, scenario) {
    const node = FLOWCHART_NODES[id];
    if (id === "fc-researcher" && scenario === "P2") {
      return { ...node, title: "核实简讯背景", output: [bg,meta,docs].join(" · "),
        summary: "核实事件时间、来源与数据后写入简讯底稿。P2 到此完成，不生成六问或独立专题。" };
    }
    if (id === "fc-writer" && scenario === "python") {
      return { ...node, input: [qus,docs].join(" · ") };
    }
    if (id === "fc-planner" && scenario !== "all") {
      return { ...node, output: scenario === "single" ? trackFiles[2] : trackFiles[scenario === "python" ? 1 : 0] };
    }
    return node;
  }
  const pipelineStages = () => FLOWCHART_SCENARIOS[activePrio].traceOrder.map(id => scenarioStep(id, activePrio));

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
      tokenCost: "原文保存至本地",
      note: "示例中的技术博客可直接读取。抓取工具去掉导航与广告后保存原文，研究员按需核对相关段落。",
    },
    waf: {
      label: "JS 空壳或 403 拦截",
      hitIndex: 3,
      stopIndex: -1,
      tokenCost: "按宿主能力降级",
      note: "公开页面需要脚本加载时，可在支持浏览器的宿主中读取渲染后的正文。若访问被拒，则记录原因，改查可访问的公开来源。",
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
     4. LAB B: BOUNDED STATE MACHINES (FORMAT REVIEW & SOURCE CHECKS)
     ------------------------------------------------------------------------ */
  function state(id, label, path, tone, badge, desc, payload) {
    return { id, label, pathId: "sm-path-"+path, tone, badge, desc, payload };
  }
  const STATE_MACHINES = {
    verifier: {
      title: "专题审查 · 静态检查与一位格式审稿人",
      labels: ["待审稿","归档专题","定点修改","重新检查","保留草稿"],
      guards: ["导读与层级","引用编号","图链与表格","有限复检"],
      states: [
        state("PASS","通过","pass","green","交付正文与元数据","审稿人核对导读、图文与排版，脚本检查格式和引用。正式稿与同名元数据交给发布器。","*_report.md · *_report.meta.json"),
        state("edit","定点修改","rewrite","amber","局部修补","遇到重复图片、图注位置或标签问题，审稿人提出可定位的短补丁。","draft_report.md · format-1.json（A）"),
        state("recheck","复检","research","amber","再跑静态检查","脚本应用补丁后重新检查修改稿。路径 A 最多进行两轮格式审查。","lint-1-post.json（A，应用修改后）"),
        state("hold","暂缓归档","reject","red","留待核对","检查仍未通过时保留草稿与问题记录。已核实的简讯条目可以单独展示。","draft_report.md"),
      ],
    },
    pre_gate: {
      title: "文献检查 · 数量、来源与正文长度",
      labels: ["原文检查","供写手使用","合并重复来源","定向补搜","缺少原文"],
      guards: ["网址去重","事件内编号","检查来源分布"],
      states: [
        state("direct","有可用原文","pass","green","按编号读取","按同一事件统一编号，写手按需读原文和配图。文献数量与域名分布无法单独证明结论可靠。","Doc-*.md"),
        state("reuse","重复来源","rewrite","amber","保留较完整版本","相同网址的原文合并后再编号。章节可以共享同一篇资料。","check_docs.py"),
        state("gap","文献偏少","research","amber","仅 P0","P0 单个分支不足两篇时可补搜一轮。P1 只做一轮补采。","qus.json · Doc-*.md"),
        state("pending","零篇原文","reject","red","停止深稿","路径 A 在全事件有效文献数为零时停止深稿。篇数偏少、来源单一等信号仍需写手判断。","FAILED_NO_DOCS"),
      ],
    },
  };

  const CONTEXT_MODES = {
    filebus: {badge:"B · P0", rows:[
      ["确定范围","tech_plan.json","只处理分给本章的问题，明确哪些部分由其他章节解释。"],
      ["按编号读原文","Doc-*.md","核对关键数字、基线、适用条件和图注。"],
      ["分开交付","tech_report.md · tech_meta.json","正文交给组稿脚本，摘要和关键判断交给总主笔。"],
    ],summary:"例如语音交互和端云调度都涉及断网回退，可指定一章解释机制，另一章只说明对体验的影响。"},
    chief: {badge:"分支组稿", rows:[
      ["读背景","bg.md","定位事件和产品范围。"],
      ["跨章比较","tech_meta.json","根据各章摘要梳理体验差异与工程取舍。"],
      ["交付组稿计划","_chief_plan.json","给出标题、导读、章节顺序、研判和 NIO 建议。"],
    ],summary:"总主笔不读各章全文。脚本随后引入 tech_report.md 生成整稿，润色员才看到完整文章。"},
    direct: {badge:"B · P1", rows:[
      ["定位变化","bg.md · qus.json","先看背景和六问，找出有哪些新技术值得解释。"],
      ["批量读原文","Doc-*.md","结合技术原文与实测，区分已有能力和应用设想。"],
      ["直接成稿","draft_report.md","独立完成标题、正文、应用判断与验证建议。"],
    ],summary:"这条路线省去分支写手与总主笔之间的交接，成稿后仍进入润色和格式审查。"},
  };

  const RUNTIMES = {
    python: {entry:"tech_insight_pipeline.py", badge:"路径 A",
      desc:"具备原生工作流入口的宿主运行 Python 编排器。事件核验后可提前启动深研，写手和审稿人共用离线池。简讯导语和网页发布单独调度。",
      specs:[
        {k:"联网池默认",v:"4 个任务"},{k:"离线池默认",v:"2 个任务"},
        {k:"P0 / P1",v:"按研究分支写作并组稿"},{k:"发布协调",v:"同一次运行内互斥写入"},
      ]},
    host: {entry:"dc-insight-workflow",badge:"路径 B",
      desc:"宿主逐步派发短会话，由主会话记录进度。支持后台任务时按空位补派。历史稿升级或续篇先复用已有材料。",
      specs:[
        {k:"联网 / 离线",v:"最多 4 / 2 个任务"},{k:"领单与续跑",v:"_batch_state.json"},
        {k:"P0",v:"补采后分章，再组稿"},{k:"P1",v:"单轮补采，单写手成稿"},
      ]},
  };

  const SCRIPT_INDEX = [
    ["local_qwen_runner.py","plan","运行","用本地模型运行 Python 编排器，管理会话并发和日志。"],
    ["tech_insight_pipeline.py","plan","编排","处理周期、专题和指定深析请求。"],
    ["trim_search.py","plan","裁剪","压缩过长的搜索结果，保留标题、链接和短摘要。"],
    ["merge_plan.py","plan","定级","合并重复报道并分配事件编号。"],
    ["drop_filter.py","plan","过滤","记录已确认噪音的网址和标题指纹。"],
    ["batch_queue.py","queue","队列","管理领单、进度、待跟进条目与完成情况。"],
    ["local_dedup.py","queue","查重","匹配旧报告与更新窗口。"],
    ["reuse_assets.py","queue","复用","提取旧稿范围、回填简讯、链接前篇与续篇。"],
    ["fetch_to_md.py","fetch","采集","提取公开原文并保存为 Markdown。"],
    ["check_docs.py","fetch","编号","按网址去重、编号并报告来源是否充足。"],
    ["parse_docs.py","fetch","读取","提供文献索引、原文摘录和插图。"],
    ["brief_builder.py","write","简讯","按板块整理条目，预留专题链接。"],
    ["assemble_v2.py","write","组稿","按总主笔计划合成全文，支持写入和更新元数据。"],
    ["render_diagram.py","write","配图","将结构化图块转换为 SVG。"],
    ["polish.py","write","润色","限制修改范围，保护引文、数字、图链和表格。"],
    ["verify_lint.py","write","检查","检查格式、引用、图表与章节重复等问题。"],
    ["merge_featured_reports.py","publish","深析","按指定主题合并多篇重点深析子稿。"],
    ["publish_website.py","publish","发布","核对发布范围、展示字段、目标稿件和网站数据。"],
    ["build.py","publish","构建","生成报告索引与离线 JS 镜像。"],
  ].map(([name,phase,tag,desc]) => ({name,phase,tag,desc}));

  let activeGroup = "all";
  let selectedModules = null;

  function fileTags(items) {
    return items.map(value => value.startsWith("（")
      ? '<span class="bi-message">' + escapeHtml(value) + '</span>'
      : '<code>' + escapeHtml(value) + '</code>').join(" ");
  }

  function renderFiles() {
    const input = document.getElementById("bi-files-query");
    const body = document.getElementById("bi-files-rows");
    const query = input.value.trim().toLowerCase().slice(0, 180);
    const matches = value => {
      const label = value.toLowerCase();
      if (label.includes(query)) return true;
      // A real filename such as Doc-01_test.md should also find the Doc-*.md entry.
      if (!query.includes(".") || !/[<*]/.test(label)) return false;
      const pattern = label.replace(/\./g, "\\.").replace(/<[^>]+>/g, "[^/]+").replace(/\*/g, ".*");
      return new RegExp("^" + pattern + "$").test(query);
    };
    const rows = Object.entries(HANDOFFS).filter(([id, row]) =>
      (!selectedModules || selectedModules.includes(id)) &&
      (activeGroup === "all" || row.group === activeGroup) &&
      [row.label,row.owner,row.next,...row.input,...row.output].some(matches));
    document.querySelectorAll("[data-files-group]").forEach(btn => {
      const selected = !selectedModules && btn.dataset.filesGroup === activeGroup;
      btn.classList.toggle("is-active", selected);
      btn.setAttribute("aria-pressed",String(selected));
    });
    const total = Object.keys(HANDOFFS).length;
    document.getElementById("bi-files-count").textContent =
      (selectedModules ? "当前节点 · " : "") + rows.length + " / " + total + " 个交接环节";
    body.innerHTML = rows.map(([id, r]) => `
      <tr data-module="${id}">
        <th scope="row"><strong>${escapeHtml(r.label)}</strong><span>${escapeHtml(r.owner)}</span></th>
        <td data-label="输入">${fileTags(r.input)}</td>
        <td data-label="输出">${fileTags(r.output)}</td>
        <td data-label="交给"><strong>${escapeHtml(r.next)}</strong><span>${escapeHtml(r.note)}</span></td>
      </tr>`).join("") || '<tr><td colspan="4" class="bi-files-empty">没有匹配的模块。可清空搜索或切换阶段。</td></tr>';
  }

  function openFiles(ids = null) {
    stopFlowTrace();
    activeArchView = "files";
    selectedModules = ids;
    activeGroup = "all";
    document.getElementById("bi-files-query").value = "";
    renderArchViewMode();
    renderFiles();
    document.getElementById("bi-arch").scrollIntoView({block:"start"});
    document.getElementById("bi-files-title").focus({preventScroll:true});
  }

  function bindFiles() {
    const filters = document.getElementById("bi-files-filter");
    filters.innerHTML = Object.entries({all:"全部", ...fileGroups}).map(([key,text]) =>
      `<button type="button" class="bi-filter-btn" data-files-group="${key}">${text}</button>`).join("");
    filters.addEventListener("click", e => {
      const btn = e.target.closest("[data-files-group]");
      if (!btn) return;
      activeGroup = btn.dataset.filesGroup;
      selectedModules = null;
      renderFiles();
    });
    const input = document.getElementById("bi-files-query");
    input.addEventListener("input", () => {
      selectedModules = null;
      renderFiles();
    });
    document.getElementById("bi-files-reset").addEventListener("click", () => {
      input.value = "";
      activeGroup = "all";
      selectedModules = null;
      renderFiles();
      input.focus({preventScroll:true});
    });
    document.getElementById("bi-release-files").addEventListener("click", () => openFiles());
    document.getElementById("bi-fc-inspector").addEventListener("click", e => {
      if (e.target.closest("[data-open-files]")) openFiles(FLOWCHART_NODES[activeFcNode].ids);
    });
    renderFiles();
  }


  const TRACKS_RADAR = [
    {
      "id": "auto_show",
      "name": "车展与大型峰会",
      "query": "{date_window} 车展 生态大会 科技日 峰会 智能座舱 发布",
      "english": "{date_window} auto show summit tech day digital cockpit announcement",
      "focus": "A级车展、CES/MWC及厂商生态大会/科技日中的座舱新发布（常规OTA请留给oem_launch）"
    },
    {
      "id": "oem_launch",
      "name": "友商新车与科技日发布",
      "query": "{date_window} 智能座舱 OTA 升级 发布 华为 小米 理想 小鹏 极氪 比亚迪 吉利",
      "english": "{date_window} automaker OTA smart cockpit update Tesla Xiaomi Huawei Xpeng Li Auto",
      "focus": "主流车企新车发布、科技日及座舱OS/OTA迭代（含常规OTA供P2简讯归档）"
    },
    {
      "id": "cockpit_tech",
      "name": "座舱芯片与端侧大模型",
      "query": "{date_window} 座舱芯片 SoC 端侧大模型 车载AI Agent 操作系统 发布",
      "english": "{date_window} automotive cockpit SoC on-device LLM voice agent release",
      "focus": "8397/8797/天玑/地平线等座舱SoC、车载Agent、全双工语音、主动感知及创新硬件"
    },
    {
      "id": "frontier_ai",
      "name": "跨界大模型与OS Agent",
      "query": "{date_window} OpenAI Google Anthropic Meta 字节 阿里 大模型 发布 语音 Agent",
      "english": "{date_window} AI model release voice duplex multimodal agent OpenAI Google Anthropic Meta",
      "focus": "可迁移至智能座舱的端侧MoE、全双工多模态语音及系统级Agent（优先追官方一手发布，勿只停在聚合页截断摘要）"
    },
    {
      "id": "policy_standard",
      "name": "汽车AI法规与行业标准",
      "query": "{date_window} 智能网联汽车 国家标准 法规 座舱 语音 数据安全 工信部",
      "english": "{date_window} automotive in-vehicle AI regulation standard safety",
      "focus": "车端AI隐私合规、语音交互安全国标、测评体系与准入标准动态"
    },
    {
      "id": "supply_chain",
      "name": "Tier1与生态合作动态",
      "query": "{date_window} 智能座舱 Tier1 QNX 火山引擎 豆包 AR-HUD 德赛西威 东软 华为 合作",
      "english": "{date_window} automotive Tier 1 digital cockpit QNX Cerence AR-HUD launch",
      "focus": "QNX虚拟化、火山引擎/豆包车端演进、AR-HUD光学与关键座舱供应链（剔除无交付物MOU）"
    }
  ];

  function buildInterfacesData() {
    const metrics = window.__DC_DAILY_METRICS__;
    const featured = window.__DC_FEATURED__;
    const liveMetrics = Array.isArray(metrics?.items) && metrics.items.length === 4 ? metrics : { items: [] };
    const liveFeatured = Array.isArray(featured?.items) ? featured : { items: [] };

    return {
      daily_metrics: {
        id: "daily_metrics",
        filename: "website/data/daily_metrics.json",
        scope: "周期稿 · scope=full",
        desc: "只从当期已收录事件中选择可溯源的实绩数据，优先 P0、P1，缺额由 P2 补足。仍不足四项时保留上期四卡和原日期。无完整历史数据时隐藏数字区。",
        json: JSON.stringify(liveMetrics, null, 2),
        previewHtml: !liveMetrics.items.length ? "<p>暂无完整的四项数字。</p>" : `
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
        scope: "仅 scope=featured 更新",
        desc: "仅在明确指定重点深析时更新轮播。周期简讯和普通专题发布都不自动置顶。卡片链接指向指定文章，并摘录研判和信息缺口。",
        json: JSON.stringify(liveFeatured, null, 2),
        previewHtml: !liveFeatured.items.length ? "<p>暂无指定的重点深析。</p>" : `
          <div style="background:#0b1429;color:#fff;padding:18px;border:1px solid rgba(255,255,255,0.12);display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:11px;color:#6ae6e6;">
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
        scope: "发布清单",
        desc: "构建时读取报告的分类、摘要、历史等级和发布日期。以下示例展示如何保留报告原文并修正展示字段。",
        json: JSON.stringify(
          {
            overrides: {
              "2026-12-15_华为_鸿蒙座舱HarmonySpace6_report.md": {
                summary: "HarmonySpace 6 累计搭载超 200 万辆（26 品牌 60+ 车型），重点观察 MoLA 2.5 混合端云调度与跨设备流转边界。",
                category: "OS与中间件",
                priority: "P1",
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
              ${["daily · 周期简讯", "soc · 芯片与舱驾", "ai · 端侧与大模型", "os · OS与中间件", "oem · 整车与OTA", "health · 车载健康"]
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
        desc: "读者可在「快速检索与订阅」中保存选题，再将队列导出为 JSON。下方为示例数据。",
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
              <span class="bi-mono-tag">2. 加入订阅队列</span>
              <span>→</span>
              <span class="bi-mono-tag bi-mono-tag--cobalt">3. 导出 JSON 给 Bot 规划</span>
            </div>
            <div style="font-size:12.5px;color:var(--bi-ink-soft);line-height:1.5;">导出的选题可交给规划员，导出操作本身不会启动调研。</div>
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
  let activeRuntime = "python";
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
      btn.setAttribute("aria-pressed", String(btn.dataset.archView === activeArchView));
    });
    if (fcPanel) fcPanel.hidden = activeArchView !== "flowchart";
    if (layerPanel) layerPanel.hidden = activeArchView !== "layers";
    document.getElementById("bi-arch-files-panel").hidden = activeArchView !== "files";
  }

  function renderFlowchart() {
    const sc = FLOWCHART_SCENARIOS[activeFcScenario] || FLOWCHART_SCENARIOS.all;
    const scDesc = document.getElementById("bi-fc-scenario-desc");
    const inspector = document.getElementById("bi-fc-inspector");

    document.querySelectorAll("[data-fc-scenario]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.fcScenario === activeFcScenario);
      btn.setAttribute("aria-pressed", String(btn.dataset.fcScenario === activeFcScenario));
    });
    if (scDesc) scDesc.textContent = sc.desc;

    // Highlight / dim SVG nodes
    document.querySelectorAll("#bi-fc-svg .bi-fc-node").forEach((el) => {
      const id = el.dataset.fcNode;
      const inScenario = !sc.nodes || sc.nodes.includes(id);
      el.classList.toggle("is-dimmed", !inScenario);
      el.classList.toggle("is-selected", id === activeFcNode);
      el.setAttribute("aria-pressed", String(id === activeFcNode));
      if (id === activeFcNode) {
        const svg = document.getElementById("bi-fc-svg");
        const wrap = svg.parentElement;
        const center = 159 + 294 * FLOWCHART_NODES[id].col;
        wrap.scrollLeft = Math.max(0, center * svg.clientWidth / 1200 - wrap.clientWidth / 2);
      }
      el.classList.toggle("is-traced", isFcTracing && sc.traceOrder[fcTraceIdx] === id);
    });

    // Highlight connections on the selected route.
    document.querySelectorAll("#bi-fc-svg .bi-fc-edge").forEach((el) => {
      const id = el.id;
      const inScenario = sc.edges && sc.edges.includes(id);
      el.setAttribute("marker-end", inScenario ? "url(#fc-arr-active)" : "url(#fc-arr)");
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

    // Render Node Inspector
    const node = scenarioStep(activeFcNode, activeFcScenario);
    if (!inspector || !node) return;
    inspector.innerHTML = `
      <div class="bi-fc-insp-col">
        <div>
          <span class="bi-mono-tag bi-mono-tag--cobalt">${escapeHtml(node.badge)}</span>
          <h3 class="bi-inspector-title" style="margin-top:8px;">${escapeHtml(node.title)}</h3>
        </div>
        <p class="bi-inspector-role">${escapeHtml(node.summary)}</p>
        <button type="button" class="bi-file-link" data-open-files>查看本步文件交接 →</button>
      </div>
      <div class="bi-fc-insp-col">
        <div class="bi-inspector-box">
          <span>输入</span>
          <p>${escapeHtml(node.input)}</p>
          <span>输出</span>
          <p>${escapeHtml(node.output)}</p>
        </div>
        <div class="bi-inspector-box">
          <span>执行者与规则</span>
          <p>${escapeHtml(node.scripts)}<br />${escapeHtml(node.network)}</p>
        </div>
      </div>
      <div class="bi-fc-insp-col">
        <div class="bi-fc-insp-label">可选去向 · 点击查看下一步</div>
        ${
          node.hops.length
            ? `<div class="bi-fc-hops">
                ${node.hops
                  .map(
                    (h) => `
                  <button type="button" class="bi-fc-hop-btn" data-fc-jump="${escapeHtml(h.target)}">
                    <em>${escapeHtml(h.label)}</em>
                    <span>${escapeHtml(FLOWCHART_NODES[h.target]?.badge || "")} →</span>
                  </button>`
                  )
                  .join("")}
              </div>`
            : `<p class="bi-inspector-role" style="margin:0;font-size:13px;">此分支已结束。</p>`
        }
      </div>
    `;

    inspector.querySelectorAll("[data-fc-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopFlowTrace();
        activeFcNode = btn.dataset.fcJump;
        if (!FLOWCHART_SCENARIOS[activeFcScenario].traceOrder.includes(activeFcNode)) activeFcScenario = "all";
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
    const track = document.getElementById("bi-pipeline-track");
    document.querySelectorAll("[data-prio]").forEach(btn => {
      const selected = btn.dataset.prio === activePrio;
      btn.classList.toggle("is-active", selected);
      btn.setAttribute("aria-pressed", String(selected));
    });
    const stages = pipelineStages();
    const prio = PRIO_PROFILES[activePrio];
    const cur = stages[activeStageIdx];
    document.getElementById("bi-pipe-case-badge").textContent = prio.label + " · " + prio.caseName;
    track.innerHTML = stages.map((st, idx) => {
      const cls = idx === activeStageIdx ? "is-active" : idx < activeStageIdx ? "is-visited" : "";
      return `<button type="button" class="bi-pipe-node ${cls}" data-stage-idx="${idx}" aria-pressed="${idx === activeStageIdx}">
        <span class="bi-pipe-top"><span>${String(idx+1).padStart(2,"0")}</span><span>${idx < activeStageIdx ? "✓" : idx === activeStageIdx ? "●" : "○"}</span></span>
        <span class="bi-pipe-title">${escapeHtml(st.title)}</span>
        <span class="bi-pipe-badge">${escapeHtml(st.badge)}</span>
      </button>`;
    }).join("");
    track.querySelectorAll("[data-stage-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopPipePlay();
        activeStageIdx = Number(btn.dataset.stageIdx);
        renderPipeline();
        track.querySelector(".bi-pipe-node.is-active").focus({preventScroll:true});
      });
    });
    const active = track.querySelector(".bi-pipe-node.is-active");
    const rail = track.parentElement;
    rail.scrollLeft = Math.max(0, active.offsetLeft + active.offsetWidth/2 - rail.clientWidth/2);
    document.getElementById("bi-stage-card").innerHTML = `
      <div class="bi-stage-head">
        <div><span class="bi-mono-tag bi-mono-tag--cobalt">${activeStageIdx+1} / ${stages.length} · ${escapeHtml(cur.badge)}</span>
        <h3 class="bi-stage-name" style="margin-top:8px;">${escapeHtml(cur.title)}</h3></div>
      </div>
      <div class="bi-io-list">
        <div class="bi-io-row"><span class="bi-io-key">输入</span><span>${escapeHtml(cur.input)}</span></div>
        <div class="bi-io-row"><span class="bi-io-key">动作</span><span>${escapeHtml(cur.summary)}</span></div>
        <div class="bi-io-row"><span class="bi-io-key">输出</span><span>${escapeHtml(cur.output)}</span></div>
      </div>`;
    document.getElementById("bi-terminal-title").textContent = "处理示例 · " + prio.label;
    document.getElementById("bi-terminal-body").textContent = [
      prio.note, "", "当前步骤   " + cur.title, "执行角色   " + cur.scripts, "处理规则   " + cur.network,
      "", "本步输出   " + cur.output, "最终去向   " + prio.caseName,
    ].join("\n");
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
      activeStageIdx = (activeStageIdx + 1) % pipelineStages().length;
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
    [nodeMain,nodePass,nodeMid,nodeBack,nodeFail].forEach((node,i) => {
      if (node) node.textContent = machine.labels[i];
    });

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

    barsEl.innerHTML = mode.rows.map(([label, file, note]) => `
      <div class="bi-reading-row"><strong>${escapeHtml(label)}</strong><code>${escapeHtml(file)}</code>
      <p>${escapeHtml(note)}</p></div>`).join("");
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
        ? SCRIPT_INDEX
        : SCRIPT_INDEX.filter((s) => s.phase === activeScriptFilter);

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
        <button type="button" class="bi-track-card ${selected ? "is-selected" : ""} " aria-pressed="${selected}" data-radar-track="${t.id}">
          <div class="bi-track-head">
            <span class="bi-track-status">
              <span class="bi-pulse-dot bi-pulse-dot--emerald"></span>
              周期检索
            </span>
            <span class="bi-mono-tag">中 / EN</span>
          </div>
          <div class="bi-track-name">${escapeHtml(t.name)}</div>
          <p class="bi-track-focus">${escapeHtml(t.focus)}</p>
          <div class="bi-track-query">${escapeHtml(t.query)}${selected ? "<br />" + escapeHtml(t.english) : ""}</div>
        </button>
      `;
    }).join("");

    grid.querySelectorAll("[data-radar-track]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTrackId = btn.dataset.radarTrack;
        renderTracksRadar();
        grid.querySelector(".is-selected")?.focus({preventScroll:true});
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

    drawRouteMap();
    bindFiles();
    document.querySelectorAll("[data-svg-layer], [data-fc-node]").forEach(node => {
      node.setAttribute("tabindex","0");
      node.setAttribute("role","button");
      node.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          node.dispatchEvent(new MouseEvent("click", {bubbles:true}));
        }
      });
    });
    document.getElementById("bi-release-route")?.addEventListener("click", () => {
      stopFlowTrace();
      activeArchView = "flowchart";
      activeFcScenario = "all";
      activeFcNode = "fc-master";
      renderArchViewMode();
      renderFlowchart();
      document.getElementById("bi-arch").scrollIntoView({behavior:"smooth",block:"start"});
    });

    // Header anchor smooth scroll
    document.querySelectorAll("[data-bi-nav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.biNav);
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    // Hero schematic opens the matching architecture layer.
    document.querySelectorAll("[data-svg-layer]").forEach((node) => {
      node.addEventListener("click", () => {
        activeLayerId = node.dataset.svgLayer;
        stopFlowTrace();
        activeArchView = "layers";
        renderArchViewMode();
        activeLayerFilter = "all";
        document.querySelectorAll("[data-layer-filter]").forEach((b) => {
          b.classList.toggle("is-active", b.dataset.layerFilter === "all");
        });
        renderArchSection();
        renderFlowchart();
        document.getElementById("bi-arch")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    // Architecture views
    document.querySelectorAll("[data-arch-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeArchView = btn.dataset.archView;
        if (activeArchView === "files") {
          selectedModules = null;
          renderFiles();
        }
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
        if (!FLOWCHART_SCENARIOS[activeFcScenario].traceOrder.includes(activeFcNode)) activeFcScenario = "all";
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

    // Priority demo and playback controls
    document.querySelectorAll("[data-prio]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopPipePlay();
        activeStageIdx = 0;
        activePrio = btn.dataset.prio;
        renderPipeline();
      });
    });
    document.getElementById("bi-pipe-play")?.addEventListener("click", togglePipePlay);
    document.getElementById("bi-pipe-next")?.addEventListener("click", () => {
      stopPipePlay();
      activeStageIdx = (activeStageIdx + 1) % pipelineStages().length;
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

    let botScrollTicking = false;
    window.addEventListener(
      "scroll",
      () => {
        const botView = document.getElementById("bot-view");
        if (!botView || botView.hidden || botScrollTicking) return;
        botScrollTicking = true;
        requestAnimationFrame(() => {
          botScrollTicking = false;
          updateBotScrollUi();
        });
      },
      { passive: true }
    );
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
