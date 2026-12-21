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
    { id: "presentation", name: "知识库与阅读", tag: "PORTAL", category: "bus",
      short: "展示周期简讯与获批专题，支持检索和订阅。",
      role: "读者可以从首页数字进入对应简讯或专题，也可以从重点深析轮播打开指定文章。标题旁的显微镜代表 P0 深度技术剖析，星环行星代表 P1 前沿技术探索。",
      components: ["index.html", "app.js", "reports.json", "reports.js"],
      contract: "在线读取网站数据，离线阅读使用同批构建的 JS 镜像。",
      rule: "周期发布只在数字齐备时更新四卡。重点深析只接受专门的置顶请求。" },
    { id: "orchestration", name: "事件调度", tag: "ORCHESTRATION", category: "bus",
      short: "分别记录简讯、技术研究和发布状态。",
      role: "编排器在事件核验后启动对应研究。当期简讯可以独立成刊，单项技术研究超时不影响其他已核实事件。跨期复用已有资料，实质进展决定入刊时间。",
      components: ["tech_insight_pipeline.py", "bot_v21.py", "bot_v22.py", "dispatch_v21.py", "local_qwen_runner.py"],
      contract: "周期模式按北京时间确定窗口，指定专题从三个视角搜集资料，最终只交付一篇整稿。",
      rule: "每个事件最多定向补搜一次，写前检查与终审共用这次机会。" },
    { id: "skills", name: "技术研究与写作", tag: "RESEARCH", category: "llm",
      short: "研究按技术原理分工，主笔按全文逻辑分章。",
      role: "研究员和写手分别负责一项技术。技术稿齐备后，P0 沿用户体验回溯实现链路，P1 推演可迁移的座舱场景。总主笔据此规划并完成一篇专题。",
      components: ["qus.json", "branches.json", "tech_report.md", "tech_index.json", "experience.json", "scenarios.json", "pre_write.json"],
      contract: "技术稿目标 1500–3000 字，事实索引目标 300–500 字。每个原理有独立证据和边界。",
      rule: "总主笔自行组织和创作正文。正式标题、导读、综合研判与 NIO 价值建议留到成文后。" },
    { id: "scripts", name: "脚本与质量检查", tag: "VALIDATION", category: "zero",
      short: "管理来源编号、格式、图表、引用与发布校验。",
      role: "脚本按原文核查证据片段，生成引用编号，检查图表和正文。两位审稿人分别审查同一份稿件，脚本合并审稿意见并核对文件是否变化。",
      components: ["synthesize.py", "polish.py", "verify_lint.py", "dual_review.py", "release_v21.py"],
      contract: "轻量润色只接受有原文定位的修改，单轮正文改动预算为 8%。",
      rule: "静态检查和双审通过才能归档长文。发布前在隔离副本检查页面。" },
    { id: "acquisition", name: "原文采集与核验", tag: "SOURCES", category: "zero",
      short: "先核验事件，再补足不同技术所需的原始证据。",
      role: "核查实际进展日期、来源和数字口径。研究按问题分配官方工程与代码、独立实测与竞品、海外英文与论文等检索任务。",
      components: ["fetch_to_md.py", "sources/", "evidence.json"],
      contract: "逐条记录原句、来源链接、适用范围与证据属性，区分厂商确认、独立验证、正式文本及同类参照。",
      rule: "只有同类参照时，不能据此确认目标产品已采用某项实现。" },
    { id: "databus", name: "事件与证据存储", tag: "EVENT STORE", category: "bus",
      short: "跨期复用核实结果，按分支保留研究进度。",
      role: "工作目录按事件与实质进展隔离。同一事件内共享来源编号，分支文章与索引按技术分别保存。重试时核对任务、证据和文章内容，复用未发生变化的成果。",
      components: ["state.json", "bulletin.json", "facts.json", "queue.json", "performance.jsonl"],
      contract: "事件目录保存事实和状态，批次目录保存入刊清单、运行结果与耗时记录。",
      rule: "内部材料与对外报告分开。Drop 只保留规范化网址的指纹。" },
  ].map((layer, i) => ({ ...layer, idx: String(i + 1).padStart(2, "0") }));

  // Coordinates are grid cells. Each route and the simulator use the same stage definitions.
  function step(col, row, tone, badge, title, summary, input, output, scripts, network) {
    return { col, row, tone, badge, title, summary, input, output, scripts, network,
      io: input + " → " + output, hops: [] };
  }
  const FLOWCHART_NODES = {
    "fc-master": step(0, 0, "teal", "入口", "确定调研范围",
      "周期任务按北京时间选取日报、周报或月报的入刊窗口。指定专题围绕一个问题研究，必引链接随任务传递。",
      "时间范围或指定主题", "周期任务 / 单篇专题", "tech_insight_pipeline.py", "本地读取参数"),
    "fc-planner": step(1, 0, "teal", "发现", "中英文检索",
      "周期任务扫描六个赛道。专题从官方发布、生态落地、竞品与英文论文三个视角发现线索，最后只写一篇专题。",
      "检索范围和关键词", "事件、来源与实质进展日期", "Planner", "中英文公开检索"),
    "fc-queue": step(2, 0, "teal", "分流", "去重与定级",
      "合并同一事件的多篇报道，按交付实质和蔚来相关性定级。已有核验结果可跨期复用。指定专题统一走深研路径。",
      "事件和历史记录", "P0、P1、P2 或 Drop", "bot_v21.py · merge / rank", "本地规则与事件池"),
    "fc-drop": step(3, 0, "amber", "Drop", "仅留网址指纹",
      "无交付的签约、促销或无技术增量的消息到此结束。网址指纹用于后续识别重复线索。",
      "已过滤的线索", "dropped.json", "URL 规范化与指纹记录", "不进入内容库或简讯"),
    "fc-researcher": step(2, 1, "teal", "共同事实", "核验事件背景",
      "回到原文核对时间、事实、单位与预测口径，必要时修正等级。待核验事件留在队列，已核实事件可以进入当期简讯。",
      "原始消息与来源链接", "bg.md · bulletin.json", "Researcher", "查阅原文，保存来源和摘录"),
    "fc-brief": step(3, 1, "green", "周期产物", "简讯先行",
      "总主笔通读当期核实材料后写导语。一览列出等级、标题与核心变化，点击即可跳到原条目。日报尽量每条配一张原文图，专题发布后自动关联全文。",
      "当期核实条目", "日报、周报或月报", "bot_v21.py · issue", "独立发布校验，不等待深研"),
    "fc-questions": step(1, 1, "blue", "P0 / P1", "六问与技术拆分",
      "围绕变化、机制、基线、车端价值、限制和验证方式提出六问，合并同义技术点。P1 选一至两项，P0 按实际原理数分工。",
      "事件背景", "qus.json · branches.json", "Researcher / DeepResearcher", "先划研究范围，章节留给主笔"),
    "fc-deep": step(0, 1, "blue", "分支研究", "逐项核实机制",
      "每项核心技术有独立研究员。将工程资料、论文和实测对照到原文，检查每个技术分支是否有直接依据。",
      "技术问题和检索分工", "sources/ · evidence.json", "DeepResearcher", "原文去重、编号，记录证据边界"),
    "fc-writer": step(0, 2, "blue", "分支写作", "各写一篇技术稿",
      "每个技术写手依据本分支证据独立成文，另附核心判断、机制、数字、限制、跨技术依赖和引用。其他分支失败时可保留已完成的文章。",
      "背景与本项证据包", "tech_report.md · tech_index.json", "技术 Writer", "离线写作，校验引用范围"),
    "fc-scenarios": step(1, 2, "green", "P1 · 前沿探索", "推演座舱新场景",
      "从一到两项关键技术出发，区分已知用途与应用假设。明确谁在什么条件下受益，列出失效情形、验证基线和可观察指标。",
      "技术索引和证据包", "scenarios.json", "场景分析", "逐项注明依据与限制"),
    "fc-prewrite": step(0, 3, "blue", "P0 / P1", "主笔规划全篇",
      "P0 先将操作与反馈追溯到模块决策、延迟、降级与工程取舍，P1 带入场景分析。主笔在全部技术稿就绪后规划主线、章节、精读清单与篇幅。",
      "背景与技术索引、experience.json 或 scenarios.json", "pre_write.json", "总 Writer · Pre-write", "检查章节预算与技术映射"),
    "fc-author": step(1, 3, "blue", "主笔创作", "独立写出整稿",
      "P0 深入解释关键模块如何决定实际体验。P1 用几句话交代事件，讲清技术增量和适用场景。单项技术在原稿上编辑，多项技术按共同问题重写。",
      "写作计划与选定研究文章", "_review/report.md", "总 Writer", "离线创作，脚本不拼接正文"),
    "fc-polish": step(2, 3, "blue", "成文之后", "统稿与轻润色",
      "通读全文后拟定标题、导读、DC 洞察 BOT 研判与 NIO 座舱建议。再做轻量润色，保护数字、图注和引用。",
      "完整专题正文", "统稿与润色后的待审稿", "synthesize.py · polish.py", "单轮正文改动上限 8%"),
    "fc-verifier": step(3, 3, "teal", "双审", "静态检查与双审",
      "通用审稿人与领域专家独立审查。事实、原理、工程、体验、场景和 NIO 价值六项权重依次为 P0 的 15 / 25 / 20 / 20 / 5 / 15 和 P1 的 15 / 25 / 10 / 5 / 25 / 20。事实与必查项必须通过。",
      "待审稿与原始证据", "双审结论及问题位置", "verify_lint.py · dual_review.py", "独立审稿，不直接改正文"),
    "fc-repair": step(2, 2, "amber", "未通过", "定点返修或补搜",
      "主笔按原句定位修改。若证据不足，只补对应技术分支。每个事件最多定向补搜一次，无新增或仍未通过时保留待审稿。",
      "审稿意见与证据缺口", "局部修订后重新统稿、双审", "总 Writer / 分支研究员", "仅补搜环节查阅外部资料"),
    "fc-publisher": step(3, 2, "green", "P0 / P1", "单篇归档与发布",
      "双审通过后，每个事件交付一篇带等级的专题。简讯可在专题发布后链接到全文。开启发布时在隔离目录构建并检查两种屏宽，校验失败则保留旧站。常规单篇不改四卡或轮播。",
      "双审通过的专题", "一篇正式报告", "release_v21.py", "可关闭网站发布，仅本地归档"),
  };

  // Keep edges explicit so selection, next-hop buttons and path playback stay consistent.
  const ROUTE_EDGES = [
    ["master","planner","M284 74H326","开始检索"],
    ["planner","queue","M578 74H620","合并线索"],
    ["queue","drop","M872 74H914","无实质交付"],
    ["queue","researcher","M747 116V179","保留事件或指定专题"],
    ["researcher","brief","M872 223H914","周期任务 · P0 至 P2"],
    ["researcher","questions","M622 223H580","P0、P1 或指定专题"],
    ["questions","deep","M328 223H286","按技术原理分工"],
    ["deep","writer","M159 265V328","证据通过检查"],
    ["writer","scenarios","M284 372H326","P1 · 技术向场景迁移"],
    ["scenarios","prewrite","M453 414V447H224V477","P1 · 规划探索文章"],
    ["writer","prewrite","M159 414V477","P0 或指定专题 · 深入追溯体验"],
    ["prewrite","author","M284 521H326","精读后独立成文"],
    ["author","polish","M578 521H620","通读全文"],
    ["polish","verifier","M872 521H914","送交双审"],
    ["verifier","publisher","M1041 479V416","双审通过"],
    ["verifier","repair","M970 479V447H822V416","退回处理"],
    ["repair","polish","M690 414V477","返修后复核"],
  ];
  const edgeId = (a,b) => "e-" + a + "-" + b;
  ROUTE_EDGES.forEach(([from,to,,label]) => {
    FLOWCHART_NODES["fc-"+from].hops.push({target:"fc-"+to, label});
  });

  const discovery = ["master","planner","queue"];
  const background = [...discovery,"researcher"];
  const technical = [...background,"questions","deep","writer"];
  const editorial = ["prewrite","author","polish","verifier","publisher"];
  const longForm = [...technical,...editorial];
  function route(desc, steps, tone = "cobalt") {
    const traceOrder = steps.map(k => "fc-" + k);
    return { desc, traceOrder, nodes: traceOrder, tone,
      edges: steps.slice(1).map((k,i) => edgeId(steps[i],k)) };
  }
  const FLOWCHART_SCENARIOS = {
    all: { desc:"全景展示各条分支，播放时沿 P0 专题路径演示。", traceOrder:longForm.map(k=>"fc-"+k) },
    brief: route("P0、P1、P2 核实后都可入刊，深研独立进行。",[...background,"brief"],"green"),
    P0: route("从用户感受到的变化，追溯技术原理、模块协作与工程代价。",longForm),
    P1: route("简述事件，解释技术增量，探索座舱应用并提出 NIO 验证方案。",[...technical,"scenarios",...editorial],"green"),
    P2: route("核实背景后进入简讯，研究到此结束。",[...background,"brief"],"green"),
    Drop: route("不入内容库，仅记录网址指纹。",[...discovery,"drop"],"amber"),
    single: route("指定专题经三个视角检索，按 P0 深研，只交付一篇专题。",longForm),
    review: route("示例演示返修通过的路径。仍未通过时保留待审稿。",["verifier","repair","polish","verifier","publisher"],"amber"),
  };

  function drawRouteMap() {
    const map = document.getElementById("bi-route-map");
    if (!map) return;
    const palette = {teal:["#00777b","#edfbfa"], blue:["#205caa","#f1f6ff"],
                     green:["#137343","#eefbf2"], amber:["#a34f12","#fff6e9"]};
    const lines = ROUTE_EDGES.map(([a,b,d]) =>
      `<path id="${edgeId(a,b)}" d="${d}" class="bi-fc-edge${b==="repair"||a==="repair"?" bi-fc-edge--dashed":""}" marker-end="url(#fc-arr)"/>`);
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

  const PRIO_PROFILES = {
    P0: {label:"P0",caseName:"简讯与深度技术剖析", note:"从座舱响应变化追溯架构、时序与故障恢复。"},
    P1: {label:"P1",caseName:"简讯与前沿技术探索", note:"标准有新要求，解释测量原理及 NIO 可验证的座舱场景。"},
    P2: {label:"P2",caseName:"仅周期简讯", note:"确认装机量、统计时段与来源，区分实际值和预测。"},
    Drop: {label:"Drop",caseName:"仅网址指纹", note:"只有合作意向，未提供可检查的技术交付物。"},
  };
  const pipelineStages = () => FLOWCHART_SCENARIOS[activePrio].traceOrder.map(id => FLOWCHART_NODES[id]);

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
     4. LAB B: BOUNDED STATE MACHINES (VERIFIER & PRE-WRITER GATE)
     ------------------------------------------------------------------------ */
  function state(id, label, path, tone, badge, desc, payload) {
    return { id, label, pathId: "sm-path-"+path, tone, badge, desc, payload };
  }
  const STATE_MACHINES = {
    verifier: {
      title: "专题终审 · 同一稿件独立双审",
      guards: ["静态校验", "通用审稿", "领域专家", "最多一次定向补搜"],
      states: [
        state("PASS","通过","pass","green","获批","静态检查通过，两位审稿人均认可文章。核对文件指纹后进入归档与发布。","PASS"),
        state("PASS_WITH_GAPS","带说明通过","pass","green","明确边界","未披露的内容已经注明，现有证据足以支撑核心判断。把限制保留在文中。","PASS_WITH_GAPS"),
        state("REWRITE_ONLY","定点返修","rewrite","amber","定位原句","证据充足但表述、图示或逻辑有误。总主笔按问题位置修订，重新统稿、润色并送双审。","REWRITE_ONLY"),
        state("NEED_MORE_RESEARCH","补充证据","research","amber","限定一个分支","只向有证据缺口的技术分支补搜。有新增时更新相关技术稿、修订整稿并复核。若预算耗尽或没有新证据，保留待审稿。","NEED_MORE_RESEARCH"),
      ],
    },
    pre_gate: {
      title: "技术分支 · 证据检查示例",
      guards: ["核对原文", "检查适用范围", "同类参照不能单独作证"],
      states: [
        state("direct","有直接证据","pass","green","进入写作","原句和来源吻合，证据包里有适用于该技术的直接依据。写手据此独立成文。","evidence.json → tech_report.md"),
        state("reuse","已有成果","rewrite","amber","复用文章","任务、证据包和文章内容都与上次的记录一致，直接复用该技术稿及事实索引。","tech_index.json · signature"),
        state("gap","只有同类参照","research","amber","定向补搜","同类论文可以解释可能的机制，无法证明目标产品的实际实现。只追查缺少的依据。","followup.json"),
        state("pending","证据仍不足","reject","red","暂停深稿","原文不符、补搜没有新证据或仍缺直接依据时，将研究标为待处理。已核实的事件可照常进入简讯。","research = pending"),
      ],
    },
  };

  const CONTEXT_MODES = {
    filebus: {badge:"按技术分支", rows:[
      ["读背景","bg.md","确认本次交付和产品范围。"],
      ["读证据","evidence.json","核对机制、原文、适用范围和未知项。"],
      ["交付文章与索引","tech_report.md · tech_index.json","说明工程取舍，把关键结论和依赖关系交给总主笔。"],
    ],summary:"每项技术独立写作，写手不需要把其他分支的原文全部读入同一会话。"},
    chief: {badge:"按全文主线", rows:[
      ["先看全局","bg.md · facts.json","对照技术判断和证据，P0 梳理体验链路，P1 推演应用场景。"],
      ["规划章节","pre_write.json","给每章分配字数，决定哪些文章需要精读。"],
      ["独立创作","_review/report.md","取舍、重写并通读全文，再完成标题、导读、研判和建议。"],
    ],summary:"一项技术可以服务多章，多项技术也可以放在同一章。主笔按读者需要决定详略。"},
  };

  const RUNTIMES = {
    local_llm: {entry:"local_qwen_runner.py", badge:"本地模型",
      desc:"通过兼容 OpenAI 的接口调用模型。工具输出按需分页，优先保留任务要求和最近一轮完整的工具结果。",
      specs:[
        {k:"模型并发",v:"默认 4 路，上限 4 路"},{k:"上下文计量",v:"本地分词器或字节估算"},
        {k:"用量记录",v:"优先使用接口返回的 usage"},{k:"独立技术写手",v:"只读资料，限定输出文件"},
      ]},
    antigravity: {entry:"tech_insight_pipeline.py",badge:"宿主调度",
      desc:"有原生工作流能力的宿主直接执行入口。其他宿主通过文件收发任务与回执。两种方式共用分级、调度、双审和发布规则。",
      specs:[
        {k:"分级策略",v:"bot_v22.py"},{k:"文件调度",v:"dispatch_v21.py"},
        {k:"事件状态",v:"state.json"},{k:"阶段记录",v:"performance.jsonl"},
      ]},
  };

  const SCRIPT_INDEX = [
    ["tech_insight_pipeline.py","plan","入口","解析任务，选择工作流版本，保留手动深析入口。"],
    ["dispatch_v21.py","plan","调度","向独立代理派发任务并校验返回的结构化结果。"],
    ["bot_v22.py","queue","分级","按 P0 与 P1 分配研究问题、文章结构和终审权重。"],
    ["bot_v21.py","queue","事件池","合并事件、核实背景、分支调研，分开记录简讯、深研与发布进度。"],
    ["local_qwen_runner.py","queue","本地模型","限制模型并发，记录用量并控制上下文。"],
    ["fetch_to_md.py","fetch","原文","抓取、去噪并保存原文，供研究员核对证据。"],
    ["render_diagram.py","write","图表","按结构化规格生成可复查的 SVG 技术图。"],
    ["synthesize.py","write","统稿","将通读后拟定的标题、导读和研判放入成稿。"],
    ["polish.py","write","润色","检查修改范围，保护引用、数字和导读。"],
    ["verify_lint.py","write","静态检查","检查引用、图表、层级与格式问题。"],
    ["dual_review.py","write","双审","核对专家引用、稿件指纹，合并两份审稿结论。"],
    ["release_v21.py","publish","发布","隔离构建，仅提交获准变动的文件，写入异常时回滚。"],
    ["publish_website.py","publish","校验","校验数据接口、跳转目标和离线镜像。"],
    ["preview_v21.cjs","publish","页面","检查桌面与窄屏的阅读页面。"],
    ["build.py","publish","索引","生成网站报告索引和离线 JS 文件。"],
  ].map(([name,phase,tag,desc]) => ({name,phase,tag,desc}));

  const TRACKS_RADAR = [
    {
        "id": "auto_show",
        "name": "车展与大型峰会",
        "query": "{ym} 汽车 车展 智能座舱 盘点",
        "english": "{ym} auto show digital cockpit infotainment announcements",
        "focus": "A级车展、CES/MWC及生态大会中的座舱新发布"
    },
    {
        "id": "oem_launch",
        "name": "友商新车与科技日发布",
        "query": "{ym} 车企 发布会 AI座舱 新车",
        "english": "{ym} automaker new vehicle in-car AI assistant infotainment launch",
        "focus": "主流车企新车发布、科技日及座舱OS重大迭代"
    },
    {
        "id": "cockpit_tech",
        "name": "座舱芯片与端侧大模型",
        "query": "{ym} 座舱芯片 端侧大模型 AI Agent",
        "english": "{ym} automotive cockpit SoC on-device AI technical report",
        "focus": "8397/8797/天玑等座舱SoC、车载Agent、主动感知及创新硬件"
    },
    {
        "id": "frontier_ai",
        "name": "跨界大模型与OS Agent",
        "query": "{ym} 大模型 发布 多模态 端侧 Agent",
        "english": "{ym} on-device multimodal agent model release research paper",
        "focus": "可迁移至智能座舱的端侧MoE、多模态语音及系统级Agent"
    },
    {
        "id": "policy_standard",
        "name": "汽车AI法规与行业标准",
        "query": "{ym} 智能网联汽车 标准 法规 座舱",
        "english": "{ym} automotive in-vehicle AI regulations standards",
        "focus": "隐私合规、测评体系与准入标准动态"
    },
    {
        "id": "supply_chain",
        "name": "Tier1与生态合作动态",
        "query": "{ym} 智能座舱 Tier1 生态 合作 定点",
        "english": "{ym} automotive Tier 1 digital cockpit partnership design win",
        "focus": "芯片/座舱OS/服务生态定点与战略合作"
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
      btn.setAttribute("aria-pressed", String(btn.dataset.archView === activeArchView));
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
    const node = FLOWCHART_NODES[activeFcNode] || FLOWCHART_NODES["fc-master"];
    if (!inspector || !node) return;
    inspector.innerHTML = `
      <div class="bi-fc-insp-col">
        <div>
          <span class="bi-mono-tag bi-mono-tag--cobalt">${escapeHtml(node.badge)}</span>
          <h3 class="bi-inspector-title" style="margin-top:8px;">${escapeHtml(node.title)}</h3>
        </div>
        <p class="bi-inspector-role">${escapeHtml(node.summary)}</p>
      </div>
      <div class="bi-fc-insp-col">
        <div class="bi-inspector-box">
          <span>输入与输出</span>
          <p>${escapeHtml(node.io)}</p>
        </div>
        <div class="bi-inspector-box">
          <span>执行方式与联网边界</span>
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
    if (activeSmMode === "verifier") {
      if (nodeMain) nodeMain.textContent = "独立双审";
      if (nodePass) nodePass.textContent = "PASS / GAPS";
      if (nodeMid) nodeMid.textContent = "Writer 修订";
      if (nodeBack) nodeBack.textContent = "增量补搜";
      if (nodeFail) nodeFail.textContent = "留待复核";
    } else {
      if (nodeMain) nodeMain.textContent = "分支证据检查";
      if (nodePass) nodePass.textContent = "交给技术写手";
      if (nodeMid) nodeMid.textContent = "复用已有稿件";
      if (nodeBack) nodeBack.textContent = "定向补搜";
      if (nodeFail) nodeFail.textContent = "保留进度";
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
