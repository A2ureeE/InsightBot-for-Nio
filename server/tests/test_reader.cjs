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

// Verify daily_metrics routing: P0/P1 -> standalone topic (or pending), P2 -> brief + #brief-N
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
const tP0Hit = resolveTarget({ priority: "P0", eventId: "e1", reportMatch: "" }, inv);
assert.equal(tP0Hit.pending, false);
assert.equal(tP0Hit.report.id, "topic-p0");
assert.equal(tP0Hit.anchor, "");
const tP1Pending = resolveTarget({ priority: "P1", eventId: "e2", reportMatch: "" }, inv);
assert.equal(tP1Pending.pending, true);
assert.equal(tP1Pending.report, null);
const tP1NoBriefFallback = resolveTarget({ priority: "P1", eventId: "e2", reportMatch: "2026-12-25_技术洞察日报" }, inv);
assert.equal(tP1NoBriefFallback.pending, true);
assert.equal(tP1NoBriefFallback.report, null);
const tP2 = resolveTarget({ priority: "P2", reportMatch: "2026-12-25_技术洞察日报", anchor: "brief-3" }, inv);
assert.equal(tP2.pending, false);
assert.equal(tP2.report.id, "brief-2026");
assert.equal(tP2.anchor, "brief-3");
console.log("PASS", n, "published article openings, daily overview, anchors, illustration, eager images, metric routing and later article links");
