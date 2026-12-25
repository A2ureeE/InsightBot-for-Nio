// Offline regression for the exact Markdown renderer used by both reader and editor.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "../../website", file), "utf8");
const ctx = vm.createContext({window:{},URLSearchParams,document:{body:{classList:{contains:key=>key==="adm-body"}},addEventListener(){}}});
vm.runInContext(read("data/reports.js"), ctx);
const reports = ctx.window.__DC_REPORTS__.reports;
const topic = {id:"new-p1", filename:"tech_report.md", priority:"P1", eventId:"selected"};
reports.push(topic);
vm.runInContext(read("app.js"), ctx);
const render = ctx.window.DCMarkdown;
let n = 0;
for (const item of reports) {
  if (item === topic) continue;
  const html = render(item.content,item);
  assert.match(html, /^<blockquote>/,item.filename);
  if (item.filename.endsWith("技术洞察日报.md")) {
    assert.match(html,/今日导语/);
    assert.match(html,/今日一览/);
  }
  n++;
}
const content = "# 技术洞察日报\n\n> **今日导语**　座舱有新变化。\n\n## 今日一览\n\n"+
  "| 等级 | 资讯 | 核心变化 |\n| --- | --- | --- |\n| P1 | [主题](#brief-1) | 核心变化 |\n\n"+
  "## 主题\n\n- 关键细节\n\n![资讯配图｜实拍](https://example.org/p.jpg)\n\n图｜实拍 · [图源](https://example.org/a)\n\n"+
  "## 其他\n\n- 其他资讯";
const sample = {filename:"2026-12-21_技术洞察日报.md", content, eventIds:["selected",""]};
const html = render(content,sample);
assert.equal((html.match(/今日导语/g)||[]).length,1);
assert.equal((html.match(/今日一览/g)||[]).length,1);
assert.match(html,/href="#brief-1"/);
assert.match(html,/id="brief-1"/);
assert.match(html,/class="brief-figure"/);
assert.match(html,/data-internal-report="new-p1"/);
assert.equal((html.match(/阅读全文/g)||[]).length,1);
assert(html.indexOf("阅读全文") < html.indexOf('id="brief-2"'));
assert(!html.includes('loading="lazy"'), "reader images should load eagerly to prevent first-jump offset shift");
assert.equal(sample.content,content);

// Verify daily_metrics routing: all priorities (P0/P1/P2) jump to periodic brief + #brief-N
const resolveTarget = ctx.window.DCResolveMetricTarget;
const parseHash = ctx.window.DCParseReportHash;
const parsedWithAnchor = parseHash("#/report/2026-12-25_%E6%97%A5%E6%8A%A5?anchor=brief-3");
assert.equal(parsedWithAnchor.id, "2026-12-25_日报");
assert.equal(parsedWithAnchor.anchor, "brief-3");
const parsedPlain = parseHash("#/report/foo");
assert.equal(parsedPlain.id, "foo");
assert.equal(parsedPlain.anchor, "");
const inv = [
  { id: "brief-2026", filename: "2026-12-25_技术洞察日报.md", title: "日报", relPath: "2026-12-25/brief.md", track: "daily", eventIds: ["e1", "e2", ""] },
  { id: "topic-p0", filename: "2026-12-25_P0_report.md", title: "P0专题", relPath: "2026-12-25/p0.md", track: "ai", priority: "P0", eventId: "e1" },
];
const tP0Brief = resolveTarget({ priority: "P0", eventId: "e1", reportMatch: "2026-12-25_技术洞察日报", anchor: "brief-6" }, inv);
assert.equal(tP0Brief.pending, false);
assert.equal(tP0Brief.report.id, "brief-2026");
assert.equal(tP0Brief.anchor, "brief-6");
const tP1Fallback = resolveTarget({ priority: "P1", eventId: "e2", reportMatch: "", anchor: "brief-7" }, inv, "reports/2026-12-25/2026-12-25_技术洞察日报.md");
assert.equal(tP1Fallback.pending, false);
assert.equal(tP1Fallback.report.id, "brief-2026");
assert.equal(tP1Fallback.anchor, "brief-7");
const tP2 = resolveTarget({ priority: "P2", reportMatch: "2026-12-25_技术洞察日报", anchor: "brief-3" }, inv);
assert.equal(tP2.pending, false);
assert.equal(tP2.report.id, "brief-2026");
assert.equal(tP2.anchor, "brief-3");

// Verify clean site-label extraction & brief source metadata rendering
const extractSiteLabel = ctx.window.DCExtractSiteLabel;
const siteCases = [
  ["https://www.sohu.com/a/123", "sohu"],
  ["https://zhuanlan.zhihu.com/p/456", "zhihu"],
  ["https://www.ithome.com/1/047/067.htm", "ithome"],
  ["https://mp.weixin.qq.com/s/abc", "weixin"],
  ["https://finance.sina.com.cn/tech/1.shtml", "sina"],
  ["https://www.autohome.com.cn/news/1.html", "autohome"],
  ["https://eetimes.itmedia.co.jp/ee/articles/1", "eetimes"],
  ["https://www.news.cn/auto/1.htm", "news.cn"],
  ["https://blog.google/technology/ai/", "google"],
  ["https://github.com/OpenBMB/MiniCPM-o", "github"],
  ["https://help.openai.com/en/articles/1", "openai"],
  ["https://c.m.163.com/news/a/1.html", "163"],
];
for (const [u, expected] of siteCases) {
  assert.equal(extractSiteLabel(u).siteLabel, expected, u);
}
const dirty = extractSiteLabel("https://deploymentsafety.openai.com/sound（官方 PDF：https://deploymentsafety.openai.com/sound/sound.pdf）");
assert.equal(dirty.siteLabel, "openai");
assert.equal(dirty.cleanUrl, "https://deploymentsafety.openai.com/sound");

const briefSrcMd =
  "# 2026-12-25 技术洞察日报\n\n> **今日导语**　导语测试。\n\n## 今日一览\n\n- [面壁](#brief-1)\n- [IDC](#brief-2)\n\n" +
  "## 面壁\n\n" +
  "**分类与级别**：跨界大模型与语音/OS Agent · `P0`｜**发布日期与来源**：2026 年 12 月 23 日｜" +
  "[公开报道](https://github.com/OpenBMB/MiniCPM-o/blob/minicpm-o-5_5/docs/minicpm_o5dot5_zh.md)、" +
  "[公开报道](https://github.com/OpenBMB/MiniCPM-o)、" +
  "[公开报道](https://github.com/OpenBMB/MiniCPM-o/blob/minicpm-o-5_5/docs/DuFlex.md)、" +
  "[公开报道](https://github.com/OpenBMB/MiniCPM-o/blob/minicpm-o-5_5/docs/api.md)、" +
  "[公开报道](https://www.stdaily.com/web/gdxw/2026-12/24/content_635713.html)、" +
  "[公开报道](https://www.ithome.com/1/046/442.htm)、" +
  "[公开报道](https://deploymentsafety.openai.com/sound（官方 PDF：https://deploymentsafety.openai.com/sound/sound.pdf）)\n\n" +
  "- 正文保留 [IDC 官方博客](https://www.idc.com/x)，泛称 [公开报道](https://www.ithome.com/x) 兜底。\n\n" +
  "## IDC\n\n" +
  "**分类与级别**：其他动态 · `P2`｜**发布日期与来源**：2026 年 12 月 22 日｜" +
  "[座舱AI从听得懂走向办得成：IDC发布超长标题](https://www.idc.com/resource-center/blog/test)、" +
  "[IDC：2026年中国智能座舱初步具备L3能力 - IT之家](https://www.ithome.com/1/045/123.htm)\n";
const briefSrcHtml = render(briefSrcMd, { filename: "2026-12-25_技术洞察日报.md", content: briefSrcMd });
assert(!briefSrcHtml.includes(">公开报道<"), "should never render generic 公开报道 link text");
for (const label of ["github·1", "github·2", "github·3", "github·4", "stdaily", "ithome", "openai", "idc"]) {
  assert(briefSrcHtml.includes(`>${label}</a>`), `missing site label: ${label}`);
}
assert(briefSrcHtml.includes('href="https://deploymentsafety.openai.com/sound"'), "dirty URL must be sanitized");
assert(briefSrcHtml.includes('title="座舱AI从听得懂走向办得成：IDC发布超长标题 (idc.com)"'), "tooltip must preserve original title");
assert(briefSrcHtml.includes(">IDC 官方博客</a>"), "body inline link text must be preserved");
assert(briefSrcHtml.includes('href="https://www.ithome.com/x" target="_blank" rel="noopener noreferrer">ithome</a>'), "generic inline link should fall back to site name");
console.log("PASS", n, "published article openings, daily overview, anchors, illustration, eager images, metric routing, site labels and later article links");
