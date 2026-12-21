// Offline regression for the exact Markdown renderer used by both reader and editor.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "../../website", file), "utf8");
const ctx = vm.createContext({window:{},document:{body:{classList:{contains:key=>key==="adm-body"}},addEventListener(){}}});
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
assert.equal(sample.content,content);
console.log("PASS", n, "published article openings, daily overview, anchors, illustration and later article links");
