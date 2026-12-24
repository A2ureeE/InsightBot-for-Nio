/* ==========================================================================
   DC INSIGHT — Admin Console 交互层（只调用 window.AdminAPI）
   ========================================================================== */

(function () {
  "use strict";

  const MOTIFS = window.DCMotifs
    ? window.DCMotifs.list
    : ["ring", "grid", "bars", "frame", "radar", "wave", "orbit", "chip", "dial", "nodes", "stack", "steps"];
  const MOTIF_LABELS = (window.DCMotifs && window.DCMotifs.labels) || {};
  const TRACKS = ["daily", "soc", "ai", "os", "oem", "health"];

  const state = {
    reports: [],
    metrics: null,
    featured: [],
    queue: { exportedAt: "", type: "subscription_queue", items: [] },
    feedback: { exportedAt: "", type: "system_feedback", items: [] },
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str === undefined || str === null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setStatus(id, text, isError) {
    const el = $(id);
    if (!el) return;
    el.textContent = text || "";
    el.classList.toggle("adm-status--error", Boolean(isError));
  }

  function nowClock() {
    const d = new Date();
    return [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
  }

  function renderMotif(type) {
    if (window.DCMotifs && typeof window.DCMotifs.render === "function") {
      return window.DCMotifs.render(type);
    }
    if (type === "ring") return '<div class="motif-ring"></div>';
    if (type === "grid") {
      const cells = Array.from({ length: 30 }, (_, i) => {
        const cls = i % 7 === 0 ? "hi" : i % 3 === 0 || i === 13 || i === 14 ? "on" : "";
        return `<i class="${cls}"></i>`;
      }).join("");
      return `<div class="motif-grid">${cells}</div>`;
    }
    if (type === "bars") {
      const heights = [24, 38, 52, 46, 94, 64, 35, 72];
      return `<div class="motif-bars">${heights
        .map((h, i) => `<span style="height:${h}%" class="${i === 4 ? "accent" : ""}"></span>`)
        .join("")}</div>`;
    }
    return `<svg class="motif-svg motif-frame" viewBox="0 0 144 104" fill="none" aria-hidden="true">
      <rect class="frame-inner" x="26" y="24" width="92" height="56" fill="rgba(0,149,154,0.05)" stroke="rgba(5,11,39,0.2)" stroke-width="1.2" stroke-dasharray="4 3"/>
      <g stroke="rgba(5,11,39,0.28)" stroke-width="1.2" stroke-linecap="round">
        <line x1="72" y1="20" x2="72" y2="28"/>
        <line x1="72" y1="76" x2="72" y2="84"/>
        <line x1="22" y1="52" x2="30" y2="52"/>
        <line x1="114" y1="52" x2="122" y2="52"/>
      </g>
      <g class="frame-reticle-ring">
        <circle cx="72" cy="52" r="14" stroke="rgba(56,134,239,0.68)" stroke-width="1.4" stroke-dasharray="6 4"/>
        <line x1="72" y1="34" x2="72" y2="40" stroke="rgba(56,134,239,0.72)" stroke-width="1.3" stroke-linecap="round"/>
        <line x1="72" y1="64" x2="72" y2="70" stroke="rgba(56,134,239,0.72)" stroke-width="1.3" stroke-linecap="round"/>
        <line x1="54" y1="52" x2="60" y2="52" stroke="rgba(56,134,239,0.72)" stroke-width="1.3" stroke-linecap="round"/>
        <line x1="84" y1="52" x2="90" y2="52" stroke="rgba(56,134,239,0.72)" stroke-width="1.3" stroke-linecap="round"/>
      </g>
      <circle class="frame-lock-halo" cx="72" cy="52" r="7" fill="rgba(0,149,154,0.16)"/>
      <circle cx="72" cy="52" r="3" fill="#00959a"/>
      <rect class="frame-pixel" x="113" y="24" width="5" height="5" fill="#3886ef"/>
      <path class="frame-corner frame-corner--tl" d="M14 30 V14 H30" stroke="#00959a" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter"/>
      <path class="frame-corner frame-corner--tr" d="M114 14 H130 V30" stroke="#00959a" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter"/>
      <path class="frame-corner frame-corner--bl" d="M14 74 V90 H30" stroke="#00959a" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter"/>
      <path class="frame-corner frame-corner--br" d="M114 90 H130 V74" stroke="#00959a" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter"/>
    </svg>`;
  }

  // 与 app.js findReportByMatch 同规则，但不做静默回退
  function matchReport(keyword) {
    if (!keyword) return null;
    return (
      state.reports.find(
        (r) =>
          r.id === keyword ||
          String(r.filename || "").includes(keyword) ||
          String(r.title || "").includes(keyword) ||
          String(r.relPath || "").includes(keyword)
      ) || null
    );
  }

  /* ------------------------------ 1. 数据总览 ------------------------------ */

  async function loadOverview() {
    const res = await window.AdminAPI.getStats();
    const data = res.data || { totals: {}, reports: [] };
    const totals = data.totals || {};
    const connected = res.ok && res.mode === "remote";

    const badge = $("adm-mode-badge");
    if (badge) {
      badge.textContent = connected ? "已连接后端" : "本地草稿 · 未发布";
      badge.classList.toggle("adm-badge--ok", connected);
      badge.classList.toggle("adm-badge--warn", !connected);
    }

    const setStat = (id, value) => {
      const el = $(id);
      if (el) el.textContent = value === null || value === undefined ? "—" : String(value);
    };
    setStat("adm-stat-up", totals.up);
    setStat("adm-stat-down", totals.down);
    setStat("adm-stat-reports", totals.reports);
    setStat("adm-stat-queue", totals.queue);

    const tbody = $("adm-stats-tbody");
    if (tbody) {
      tbody.innerHTML = (data.reports || [])
        .map(
          (r) => `
        <tr>
          <td>${escapeHtml(r.title)}</td>
          <td>${escapeHtml(r.category)}</td>
          <td>${escapeHtml(r.date)}</td>
          <td>${escapeHtml(r.up)}</td>
          <td>${escapeHtml(r.down)}</td>
          <td>${
            r.views === null || r.views === undefined
              ? '<span class="adm-badge adm-badge--reserved">接口预留</span>'
              : escapeHtml(r.views)
          }</td>
        </tr>`
        )
        .join("");
    }

    setStatus(
      "adm-overview-status",
      res.ok
        ? `${connected ? "后端实时数据" : "本机缓存"} · ${nowClock()}`
        : `${res.message || "读取失败"} · ${nowClock()}`,
      !res.ok
    );
  }

  /* ------------------------------ 2. 四个数据 Box ------------------------------ */

  function metricsPayloadFromForm() {
    const items = Array.from(document.querySelectorAll(".adm-metric-editor")).map((card) => ({
      value: card.querySelector('[data-field="value"]').value.trim(),
      label: card.querySelector('[data-field="label"]').value.trim(),
      sub: card.querySelector('[data-field="sub"]').value.trim(),
      reportMatch: card.querySelector('[data-field="reportMatch"]').value.trim(),
      motif: card.querySelector('[data-field="motif"]').value,
    }));
    return {
      date: ($("adm-metrics-date").value || "").trim(),
      sourceReport: ($("adm-metrics-source").value || "").trim(),
      items,
    };
  }

  function renderMetricsPreview() {
    const preview = $("adm-metrics-preview");
    if (!preview) return;
    const payload = metricsPayloadFromForm();
    preview.innerHTML = payload.items
      .map(
        (m, idx) => `
      <div class="metric-card grain-dark adm-preview-card">
        <span class="corner-pixel corner-pixel--bottom" aria-hidden="true"></span>
        <div class="metric-numeral">${escapeHtml(m.value || "-")}</div>
        <div class="metric-visual">${renderMotif(m.motif || MOTIFS[idx % 4])}</div>
        <div class="metric-footer">
          <div class="metric-label">${escapeHtml(m.label)}</div>
          <div class="metric-sub">${escapeHtml(m.sub)}</div>
        </div>
      </div>`
      )
      .join("");

    document.querySelectorAll(".adm-metric-editor").forEach((card, idx) => {
      const match = payload.items[idx].reportMatch;
      const hit = matchReport(match);
      const badge = card.querySelector(".adm-match-badge");
      if (!badge) return;
      badge.textContent = hit ? `命中：${hit.title}` : match ? "未命中任何报告" : "未填写";
      badge.classList.toggle("adm-badge--ok", Boolean(hit));
      badge.classList.toggle("adm-badge--warn", !hit);
    });
  }

  function renderMetricsEditors(payload) {
    const wrap = $("adm-metrics-editors");
    if (!wrap) return;
    const items = (payload && Array.isArray(payload.items) ? payload.items : []).slice(0, 4);
    wrap.innerHTML = items
      .map(
        (item, idx) => `
      <div class="adm-metric-editor" data-idx="${idx}">
        <div class="adm-metric-editor-head">
          <span class="adm-label">BOX ${String(idx + 1).padStart(2, "0")}</span>
          <span class="adm-match-badge adm-badge adm-badge--warn"></span>
        </div>
        <div class="adm-grid-2">
          <div class="adm-field">
            <label class="adm-label">value</label>
            <input class="adm-input" data-field="value" type="text" value="${escapeHtml(item.value)}" />
          </div>
          <div class="adm-field">
            <label class="adm-label">motif</label>
            <select class="adm-input" data-field="motif">
              ${MOTIFS.map(
                (m) => `<option value="${m}" ${item.motif === m ? "selected" : ""}>${escapeHtml(MOTIF_LABELS[m] || m)}</option>`
              ).join("")}
            </select>
          </div>
          <div class="adm-field">
            <label class="adm-label">label</label>
            <input class="adm-input" data-field="label" type="text" value="${escapeHtml(item.label)}" />
          </div>
          <div class="adm-field">
            <label class="adm-label">sub</label>
            <input class="adm-input" data-field="sub" type="text" value="${escapeHtml(item.sub)}" />
          </div>
        </div>
        <div class="adm-field">
          <label class="adm-label">reportMatch</label>
          <input class="adm-input" data-field="reportMatch" type="text" value="${escapeHtml(item.reportMatch)}" />
        </div>
      </div>`
      )
      .join("");

    wrap.querySelectorAll("input, select").forEach((el) => {
      el.addEventListener("input", renderMetricsPreview);
      el.addEventListener("change", renderMetricsPreview);
    });
    renderMetricsPreview();
  }

  async function loadMetrics() {
    const res = await window.AdminAPI.getDailyMetrics();
    if (!res.ok || !res.data) {
      setStatus("adm-metrics-status", res.message || "读取失败", true);
      return;
    }
    state.metrics = res.data;
    $("adm-metrics-date").value = res.data.date || "";
    $("adm-metrics-source").value = res.data.sourceReport || "";
    renderMetricsEditors(res.data);
    setStatus(
      "adm-metrics-status",
      `${res.mode === "remote" ? "后端数据" : res.message || "本地数据"} · ${nowClock()}`
    );
  }

  function validateMetrics(payload) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.date)) return "date 必须为 YYYY-MM-DD";
    if (payload.items.length !== 4) return "items 必须恰好 4 项";
    for (const [idx, item] of payload.items.entries()) {
      for (const field of ["value", "label", "sub", "reportMatch", "motif"]) {
        if (!item[field]) return `BOX ${idx + 1} 缺少 ${field}`;
      }
      if (!MOTIFS.includes(item.motif)) return `BOX ${idx + 1} 的 motif 非法`;
      if (!matchReport(item.reportMatch)) return `BOX ${idx + 1} 的 reportMatch 未命中任何报告`;
    }
    return "";
  }

  async function saveMetrics() {
    const payload = metricsPayloadFromForm();
    const error = validateMetrics(payload);
    if (error) {
      setStatus("adm-metrics-status", error, true);
      return;
    }
    const res = await window.AdminAPI.saveDailyMetrics(payload);
    if (!res.ok) {
      setStatus("adm-metrics-status", res.message || "保存失败", true);
      return;
    }
    state.metrics = payload;
    setStatus(
      "adm-metrics-status",
      `${res.mode === "remote" ? "已发布到站点" : res.message} · ${nowClock()}`
    );
  }

  async function resetMetrics() {
    const res = await window.AdminAPI.resetDailyMetrics();
    if (res.ok && res.data) {
      state.metrics = res.data;
      $("adm-metrics-date").value = res.data.date || "";
      $("adm-metrics-source").value = res.data.sourceReport || "";
      renderMetricsEditors(res.data);
      setStatus("adm-metrics-status", `已重新载入 · ${nowClock()}`);
    } else {
      setStatus("adm-metrics-status", res.message || "载入失败，已保留表单", true);
    }
  }

  /* ------------------------------ 3. 精华选择与推送 ------------------------------ */

  function renderPicker() {
    const picker = $("adm-report-picker");
    if (!picker) return;
    const keyword = ($("adm-picker-search").value || "").trim().toLowerCase();
    const picked = new Set(state.featured.map((item) => item.match));
    const rows = state.reports.filter((r) => {
      if (!keyword) return true;
      return [r.title, r.filename, r.category, r.relPath]
        .map((v) => String(v || "").toLowerCase())
        .some((v) => v.includes(keyword));
    });

    picker.innerHTML = rows
      .map(
        (r) => `
      <label class="adm-picker-item">
        <input type="checkbox" data-report-id="${escapeHtml(r.id)}" ${picked.has(r.filename) ? "checked" : ""} />
        <span class="adm-picker-title">${escapeHtml(r.title)}</span>
        <span class="adm-picker-meta">${escapeHtml(r.category)} · ${escapeHtml(r.date)}</span>
      </label>`
      )
      .join("");

    picker.querySelectorAll('input[type="checkbox"]').forEach((box) => {
      box.addEventListener("change", () => {
        const report = state.reports.find((r) => r.id === box.dataset.reportId);
        if (!report) return;
        if (box.checked) {
          if (state.featured.length >= 4) {
            box.checked = false;
            setStatus("adm-featured-status", "已选满 4 条，请先移除一条", true);
            return;
          }
          state.featured.push({
            num: String(state.featured.length + 1).padStart(2, "0"),
            brand: report.title,
            tab: report.category || "",
            match: report.filename,
            meta: `${report.category || ""} · ${report.date || ""}`,
            quote: report.summary || "",
            gap: "",
          });
        } else {
          state.featured = state.featured.filter((item) => item.match !== report.filename);
        }
        renderFeaturedList();
        renderPicker();
      });
    });
  }

  function renderFeaturedList() {
    const list = $("adm-featured-list");
    if (!list) return;
    if (!state.featured.length) {
      list.innerHTML = '<p class="adm-empty">左侧勾选报告加入重点深析（最多 4 条）。</p>';
      return;
    }
    list.innerHTML = state.featured
      .map((item, idx) => {
        const hit = matchReport(item.match);
        return `
      <div class="adm-featured-item" data-idx="${idx}">
        <div class="adm-featured-item-head">
          <span class="adm-label">${String(idx + 1).padStart(2, "0")}</span>
          <span class="adm-match-badge adm-badge ${hit ? "adm-badge--ok" : "adm-badge--warn"}">${
          hit ? `命中：${escapeHtml(hit.title)}` : "match 未命中"
        }</span>
          <button type="button" class="adm-icon-btn" data-move="-1" ${idx === 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="adm-icon-btn" data-move="1" ${
            idx === state.featured.length - 1 ? "disabled" : ""
          }>↓</button>
          <button type="button" class="adm-icon-btn" data-remove="1">×</button>
        </div>
        <div class="adm-grid-2">
          <div class="adm-field">
            <label class="adm-label">brand</label>
            <input class="adm-input" data-field="brand" type="text" value="${escapeHtml(item.brand)}" />
          </div>
          <div class="adm-field">
            <label class="adm-label">tab</label>
            <input class="adm-input" data-field="tab" type="text" value="${escapeHtml(item.tab)}" />
          </div>
        </div>
        <div class="adm-grid-2">
          <div class="adm-field">
            <label class="adm-label">match</label>
            <input class="adm-input" data-field="match" type="text" value="${escapeHtml(item.match)}" />
          </div>
          <div class="adm-field">
            <label class="adm-label">meta</label>
            <input class="adm-input" data-field="meta" type="text" value="${escapeHtml(item.meta)}" />
          </div>
        </div>
        <div class="adm-field">
          <label class="adm-label">quote</label>
          <textarea class="adm-input adm-textarea" rows="3" data-field="quote">${escapeHtml(item.quote)}</textarea>
        </div>
        <div class="adm-field">
          <label class="adm-label">gap</label>
          <textarea class="adm-input adm-textarea" rows="2" data-field="gap">${escapeHtml(item.gap)}</textarea>
        </div>
      </div>`;
      })
      .join("");

    list.querySelectorAll(".adm-featured-item").forEach((card) => {
      const idx = Number(card.dataset.idx);
      card.querySelectorAll("[data-field]").forEach((el) => {
        el.addEventListener("input", () => {
          state.featured[idx][el.dataset.field] = el.value;
        });
        if (el.dataset.field === "match") el.addEventListener("change", () => {
          const hit = matchReport(el.value);
          const badge = card.querySelector(".adm-match-badge");
          badge.textContent = hit ? "命中 " + hit.title : "未匹配文章";
          badge.classList.toggle("adm-badge--ok", !!hit);
          badge.classList.toggle("adm-badge--warn", !hit);
          renderPicker();
        });
      });
      card.querySelector('[data-remove="1"]')?.addEventListener("click", () => {
        state.featured.splice(idx, 1);
        renderFeaturedList();
        renderPicker();
      });
      card.querySelectorAll("[data-move]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const target = idx + Number(btn.dataset.move);
          if (target < 0 || target >= state.featured.length) return;
          const [moved] = state.featured.splice(idx, 1);
          state.featured.splice(target, 0, moved);
          renderFeaturedList();
        });
      });
    });
  }

  async function loadFeatured() {
    const res = await window.AdminAPI.getFeatured();
    if (!res.ok || !res.data) {
      setStatus("adm-featured-status", res.message || "读取失败", true);
      return;
    }
    state.featured = Array.isArray(res.data.items) ? res.data.items.map((item) => Object.assign({}, item)) : [];
    renderFeaturedList();
    renderPicker();
    setStatus(
      "adm-featured-status",
      `${res.mode === "remote" ? "后端数据" : res.message || "本地数据"} · ${nowClock()}`
    );
  }

  async function pushFeatured() {
    if (!state.featured.length) {
      setStatus("adm-featured-status", "至少选择 1 条", true);
      return;
    }
    if (state.featured.length > 4) {
      setStatus("adm-featured-status", "重点深析最多 4 条", true);
      return;
    }
    const missing = state.featured.filter((item) => !matchReport(item.match));
    if (missing.length) {
      setStatus("adm-featured-status", `match 未命中：${missing.map((i) => i.match).join("、")}`, true);
      return;
    }
    const mode = $("adm-featured-mode").value;
    const items = state.featured.map((item, idx) =>
      Object.assign({}, item, { num: String(idx + 1).padStart(2, "0") })
    );
    const res = await window.AdminAPI.pushFeatured(items, mode);
    if (!res.ok) {
      setStatus("adm-featured-status", res.message || "推送失败", true);
      return;
    }
    setStatus(
      "adm-featured-status",
      `${res.mode === "remote" ? "已推送" : res.message} · ${nowClock()}`
    );
    await loadFeatured();
  }

  /* ------------------------------ 4. 手动推送文章 ------------------------------ */

  async function submitPush(event) {
    event.preventDefault();
    const report = {
      title: ($("adm-push-title").value || "").trim(),
      date: ($("adm-push-date").value || "").trim(),
      category: ($("adm-push-category").value || "").trim() || "技术洞察",
      track: $("adm-push-track").value,
      filename: ($("adm-push-filename").value || "").trim(),
      summary: ($("adm-push-summary").value || "").trim(),
      content: $("adm-push-content").value,
    };

    if (!report.title) return setStatus("adm-push-status", "title 不能为空", true);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(report.date)) {
      return setStatus("adm-push-status", "date 必须为 YYYY-MM-DD", true);
    }
    if (!TRACKS.includes(report.track)) return setStatus("adm-push-status", "track 非法", true);
    if (!report.filename || !report.filename.endsWith(".md") || report.filename.includes("..")) {
      return setStatus("adm-push-status", "filename 需以 .md 结尾且不含路径穿越", true);
    }
    if (!report.content.trim()) return setStatus("adm-push-status", "content 不能为空", true);

    $("adm-push-submit").disabled = true;
    const res = await window.AdminAPI.publishReport(report).finally(() => { $("adm-push-submit").disabled = false; });
    if (!res.ok) {
      setStatus("adm-push-status", res.message || "推送失败", true);
      return;
    }
    setStatus(
      "adm-push-status",
      `${res.mode === "remote" ? "已落盘并通过构建校验" : res.message} · ${nowClock()}`
    );
    if (res.mode === "remote") {
      await Promise.all([loadOverview(), loadPickerSource()]);
    }
  }

  async function loadPickerSource() {
    const res = await window.AdminAPI.getReports();
    state.reports = Array.isArray(res.data) ? res.data : [];
    renderPicker();
    await window.ArticleEditor.setReports(state.reports, res.mode === "remote");
  }

  /* ------------------------------ 5. 订阅队列 ------------------------------ */

  function renderQueue() {
    const list = $("adm-queue-list");
    if (!list) return;
    const items = state.queue.items || [];
    list.innerHTML = items.length
      ? items
          .map(
            (item) => `
      <li class="adm-queue-item">
        <span class="adm-queue-tag">${escapeHtml(item.type || "专题研究")}</span>
        <span class="adm-queue-topic">${escapeHtml(item.topic)}</span>
        <span class="adm-queue-meta">${escapeHtml(item.status || "queued")} · ${escapeHtml(item.createdAt || "")}</span>
      </li>`
          )
          .join("")
      : '<li class="adm-empty">队列为空。</li>';
  }

  async function loadQueue() {
    const res = await window.AdminAPI.getSubscriptionQueue();
    if (!res.ok) {
      setStatus("adm-queue-status", res.message || "队列读取失败", true);
      $("adm-queue-clear").disabled = true;
      return;
    }
    $("adm-queue-clear").disabled = false;
    state.queue = res.data || { exportedAt: new Date().toISOString(), type: "subscription_queue", items: [] };
    renderQueue();
    setStatus(
      "adm-queue-status",
      `${res.mode === "remote" ? "服务端队列" : "本机队列"} · ${state.queue.items.length} 条 · ${nowClock()}`
    );
  }

  async function clearQueue() {
    if (!state.queue.items?.length) return;
    if (!window.confirm(`确认清除当前列表中的 ${state.queue.items.length} 条订阅？`)) return;
    const res = await window.AdminAPI.clearSubscriptionQueue(state.queue);
    if (!res.ok) {
      await loadQueue();
      setStatus("adm-queue-status", res.message, true);
      return;
    }
    state.queue = { exportedAt: new Date().toISOString(), type: "subscription_queue", items: [] };
    renderQueue();
    await Promise.all([loadQueue(), loadOverview()]);
  }

  /* ------------------------------ 6. 系统反馈 ------------------------------ */

  function renderSystemFeedback() {
    const list = $("adm-feedback-list");
    if (!list) return;
    const items = state.feedback.items || [];
    list.innerHTML = items.length
      ? items
          .map(
            (item) => `
      <li class="adm-queue-item adm-feedback-item">
        <div class="adm-feedback-body">
          <div class="adm-feedback-head">
            <span class="adm-queue-tag">${escapeHtml(item.category || "功能建议")}</span>
            ${
              item.contact
                ? `<span class="adm-feedback-contact">${escapeHtml(item.contact)}</span>`
                : ""
            }
            <span class="adm-queue-meta">${escapeHtml(item.createdAt || "")}</span>
          </div>
          <p class="adm-feedback-content">${escapeHtml(item.content)}</p>
        </div>
        <button type="button" class="adm-icon-btn adm-feedback-remove" data-delete-fb-id="${escapeHtml(
          item.id
        )}" aria-label="删除反馈">×</button>
      </li>`
          )
          .join("")
      : '<li class="adm-empty">暂无系统反馈。</li>';

    list.querySelectorAll(".adm-feedback-remove").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const rawId = btn.dataset.deleteFbId;
        const target = (state.feedback.items || []).find((item) => String(item.id) === String(rawId));
        const id = target ? target.id : rawId;
        if (!window.confirm("确认删除这条系统反馈？")) return;
        btn.disabled = true;
        const res = await window.AdminAPI.deleteSystemFeedback(id);
        if (!res.ok) {
          btn.disabled = false;
          setStatus("adm-feedback-status", res.message || "删除失败", true);
          return;
        }
        await loadSystemFeedback();
      });
    });
  }

  async function loadSystemFeedback() {
    const res = await window.AdminAPI.getSystemFeedback();
    if (!res.ok) {
      setStatus("adm-feedback-status", res.message || "反馈读取失败", true);
      $("adm-feedback-clear").disabled = true;
      return;
    }
    $("adm-feedback-clear").disabled = false;
    state.feedback = res.data || { exportedAt: new Date().toISOString(), type: "system_feedback", items: [] };
    renderSystemFeedback();
    setStatus(
      "adm-feedback-status",
      `${res.mode === "remote" ? "服务端反馈" : "本机反馈"} · ${state.feedback.items.length} 条 · ${nowClock()}`
    );
  }

  async function clearSystemFeedback() {
    if (!state.feedback.items?.length) return;
    if (!window.confirm(`确认清除当前列表中的 ${state.feedback.items.length} 条系统反馈？`)) return;
    const res = await window.AdminAPI.clearSystemFeedback(state.feedback);
    if (!res.ok) {
      await loadSystemFeedback();
      setStatus("adm-feedback-status", res.message, true);
      return;
    }
    state.feedback = { exportedAt: new Date().toISOString(), type: "system_feedback", items: [] };
    renderSystemFeedback();
    await loadSystemFeedback();
  }

  /* ------------------------------ 初始化 ------------------------------ */

  async function refreshAll() {
    await loadPickerSource();
    await Promise.all([loadOverview(), loadMetrics(), loadFeatured(), loadQueue(), loadSystemFeedback()]);
  }

  function bindAction(button, action) {
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      try {
        await action();
      } finally {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    });
  }

  function initToken() {
    const input = $("adm-token-input");
    const save = $("adm-token-save");
    if (!input || !save) return;
    input.value = window.AdminAPI.config.token;
    input.addEventListener("keydown", e => { if (e.key === "Enter") save.click(); });
    bindAction(save, async () => {
      window.AdminAPI.config.token = input.value.trim();
      const res = await window.AdminAPI.getStats();
      if (res.ok && res.mode === "remote") {
        setStatus("adm-token-status", `已连接 · ${nowClock()}`);
      } else if (!res.ok && res.error) {
        setStatus("adm-token-status", res.message || "连接失败", true);
      } else if (window.AdminAPI.config.token) {
        setStatus("adm-token-status", "连接失败：后端未启动或不可达", true);
      } else {
        setStatus("adm-token-status", "未配置 token，使用本地草稿");
      }
      await refreshAll();
    });
  }

  function init() {
    initToken();
    window.ArticleEditor.init(async () => {
      await Promise.all([loadPickerSource(), loadOverview()]);
    });
    bindAction($("adm-metrics-save"), saveMetrics);
    bindAction($("adm-metrics-reset"), resetMetrics);
    $("adm-metrics-export")?.addEventListener("click", () =>
      window.AdminAPI.exportJSON("daily_metrics.json", metricsPayloadFromForm())
    );
    bindAction($("adm-featured-push"), pushFeatured);
    $("adm-featured-export")?.addEventListener("click", () =>
      window.AdminAPI.exportJSON("featured_deep_dives.json", {
        updatedAt: new Date().toISOString().slice(0, 10),
        items: state.featured,
      })
    );
    $("adm-picker-search")?.addEventListener("input", renderPicker);
    $("adm-push-form")?.addEventListener("submit", submitPush);
    $("adm-queue-export")?.addEventListener("click", () =>
      window.AdminAPI.exportJSON("subscription_queue.json", {
        exportedAt: state.queue.exportedAt || new Date().toISOString(),
        type: "subscription_queue",
        items: state.queue.items || [],
      })
    );
    bindAction($("adm-queue-clear"), clearQueue);
    $("adm-feedback-export")?.addEventListener("click", () =>
      window.AdminAPI.exportJSON("system_feedback.json", {
        exportedAt: state.feedback.exportedAt || new Date().toISOString(),
        type: "system_feedback",
        items: state.feedback.items || [],
      })
    );
    bindAction($("adm-feedback-clear"), clearSystemFeedback);
    refreshAll();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
