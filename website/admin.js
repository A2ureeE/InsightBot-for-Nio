/* ==========================================================================
   DC INSIGHT — Admin Console 交互与数据可视化层（只调用 window.AdminAPI）
   ========================================================================== */

(function () {
  "use strict";

  const MOTIFS = window.DCMotifs
    ? window.DCMotifs.list
    : ["ring", "grid", "bars", "frame", "radar", "wave", "orbit", "chip", "dial", "nodes", "stack", "steps"];
  const MOTIF_LABELS = (window.DCMotifs && window.DCMotifs.labels) || {};
  const TRACKS = ["daily", "soc", "ai", "os", "oem", "health"];

  const TRACK_META = {
    ai: { label: "端侧与大模型", color: "#00959a" },
    oem: { label: "整车与OTA", color: "#3886ef" },
    soc: { label: "芯片与舱驾", color: "#4f46e5" },
    os: { label: "OS与中间件", color: "#00bebe" },
    daily: { label: "技术洞察日报", color: "#f59e0b" },
    health: { label: "车载健康专题", color: "#10b981" },
  };

  const PRIORITY_META = {
    P0: { label: "P0 深度", color: "#00959a" },
    P1: { label: "P1 追踪", color: "#3886ef" },
    other: { label: "日报 / 其他", color: "#94a3b8" },
  };

  const TAB_TITLES = {
    "adm-overview": "数据看板",
    "adm-articles": "文章管理",
    "adm-metrics": "首页关键数字",
    "adm-featured": "重点深析推送",
    "adm-push": "发布新文章",
    "adm-queue": "订阅队列",
    "adm-feedback": "系统反馈",
  };

  const FEEDBACK_CATS = ["功能建议", "内容质量", "体验优化", "问题反馈"];

  const state = {
    reports: [],
    stats: {
      totals: { up: 0, down: 0, views: null, reports: 0, queue: 0 },
      reports: [],
      analytics: {
        uniqueReaders: null,
        feedbackTotal: 0,
        dailyViews: [],
        dailyVotes: [],
        subscriptionsByType: {},
        feedbackByCategory: {},
      },
    },
    connected: false,
    metrics: null,
    featured: [],
    queue: { exportedAt: "", type: "subscription_queue", items: [] },
    feedback: { exportedAt: "", type: "system_feedback", items: [] },
    activeTab: "adm-overview",
    trendMode: "count",
    donutMode: "track",
    rankMode: "auto",
    tableFilter: {
      q: "",
      track: "",
      priority: "",
      sort: "date_desc",
    },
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

  function fmtInt(num) {
    if (num === null || num === undefined || Number.isNaN(Number(num))) return "—";
    return Number(num).toLocaleString("zh-CN");
  }

  function fmtChars(chars) {
    const n = Number(chars) || 0;
    if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
    return n.toLocaleString("zh-CN");
  }

  function shortDate(iso) {
    const s = String(iso || "");
    const m = s.match(/^\d{4}-(\d{2}-\d{2})$/);
    return m ? m[1] : s;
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

  function trackInfo(track) {
    return TRACK_META[track] || { label: track || "未分类", color: "#94a3b8" };
  }

  function priorityKey(priority) {
    if (priority === "P0" || priority === "P1") return priority;
    return "other";
  }

  function priorityBadgeHtml(priority) {
    if (priority === "P0") return '<span class="adm-pill-tag adm-pill-tag--p0">P0</span>';
    if (priority === "P1") return '<span class="adm-pill-tag adm-pill-tag--p1">P1</span>';
    return '<span class="adm-pill-tag adm-pill-tag--other">日报</span>';
  }

  /* ------------------------------ 全局 Tooltip ------------------------------ */

  function showTooltip(event, title, rows) {
    const tip = $("adm-chart-tooltip");
    if (!tip) return;
    const html = [
      `<div class="adm-tooltip-title">${escapeHtml(title)}</div>`,
      ...(rows || []).map(
        (r) => `
        <div class="adm-tooltip-row">
          <span class="adm-tooltip-key">
            ${r.color ? `<span class="adm-tooltip-dot" style="background:${escapeHtml(r.color)}"></span>` : ""}
            <span>${escapeHtml(r.label)}</span>
          </span>
          <strong>${escapeHtml(r.value)}</strong>
        </div>`
      ),
    ].join("");
    tip.innerHTML = html;
    tip.hidden = false;
    moveTooltip(event);
  }

  function moveTooltip(event) {
    const tip = $("adm-chart-tooltip");
    if (!tip || tip.hidden) return;
    const pad = 14;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = tip.getBoundingClientRect();
    let x = event.clientX + pad;
    let y = event.clientY + pad;
    if (x + rect.width + 12 > vw) x = event.clientX - rect.width - pad;
    if (y + rect.height + 12 > vh) y = event.clientY - rect.height - pad;
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  }

  function hideTooltip() {
    const tip = $("adm-chart-tooltip");
    if (tip) tip.hidden = true;
  }

  /* ------------------------------ 全局反馈（Toast + 横幅 + 校验高亮） ------------------------------ */

  const BANNER_MAP = {
    article: "adm-article-banner",
    metrics: "adm-metrics-banner",
    featured: "adm-featured-banner",
    push: "adm-push-banner",
    queue: "adm-queue-banner",
    feedback: "adm-feedback-banner",
  };

  const FEEDBACK_ICONS = {
    success: "✓",
    warn: "!",
    error: "✕",
    info: "i",
  };

  function toast(type, title, detail, duration) {
    const stack = $("adm-toast-stack");
    if (!stack) return;
    const kind = FEEDBACK_ICONS[type] ? type : "info";
    const el = document.createElement("div");
    el.className = `adm-toast adm-toast--${kind}`;
    el.setAttribute("role", kind === "error" ? "alert" : "status");
    el.innerHTML = `
      <span class="adm-toast-icon" aria-hidden="true">${FEEDBACK_ICONS[kind]}</span>
      <div class="adm-toast-body">
        <strong class="adm-toast-title">${escapeHtml(title)}</strong>
        ${detail ? `<span class="adm-toast-detail">${escapeHtml(detail)}</span>` : ""}
      </div>
      <button type="button" class="adm-toast-close" aria-label="关闭通知">×</button>
    `;
    const remove = () => {
      if (el.parentNode) el.remove();
    };
    el.querySelector(".adm-toast-close")?.addEventListener("click", remove);
    stack.appendChild(el);
    while (stack.children.length > 4) {
      stack.firstElementChild.remove();
    }
    const ms = duration ?? (kind === "error" ? 7000 : kind === "warn" ? 5500 : 3800);
    if (ms > 0) setTimeout(remove, ms);
  }

  function clearFeedback(scope) {
    const id = BANNER_MAP[scope];
    const el = id ? $(id) : null;
    if (!el) return;
    el.hidden = true;
    el.innerHTML = "";
    el.className = "adm-feedback-banner";
  }

  function feedback(scope, type, title, detail, options) {
    const opts = options || {};
    const kind = FEEDBACK_ICONS[type] ? type : "info";
    const id = BANNER_MAP[scope];
    const el = id ? $(id) : null;
    if (el) {
      const spaced = scope !== "article" && scope !== "metrics";
      el.className = `adm-feedback-banner adm-feedback-banner--${kind}${spaced ? " adm-feedback-banner--spaced" : ""}`;
      el.hidden = false;
      el.innerHTML = `
        <span class="adm-banner-icon" aria-hidden="true">${FEEDBACK_ICONS[kind]}</span>
        <div class="adm-banner-body">
          <strong>${escapeHtml(title)}</strong>
          ${detail ? `<span>${escapeHtml(detail)}</span>` : ""}
        </div>
        <button type="button" class="adm-banner-close" aria-label="关闭提示">×</button>
      `;
      el.querySelector(".adm-banner-close")?.addEventListener("click", () => clearFeedback(scope));
      if (kind === "error") {
        // 触发重绘以重放抖动动画
        void el.offsetWidth;
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
    if (!opts.silentToast) {
      toast(kind, title, detail);
    }
  }

  function markInvalid(el, messageScope, title, detail) {
    if (el) {
      el.classList.add("is-invalid");
      el.focus({ preventScroll: false });
      const clear = () => el.classList.remove("is-invalid");
      el.addEventListener("input", clear, { once: true });
      el.addEventListener("change", clear, { once: true });
    }
    feedback(messageScope, "error", title, detail);
  }

  function clearInvalidIn(root) {
    (root || document).querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
  }

  /* ------------------------------ 视图切换与路由 ------------------------------ */

  function switchTab(tabId, updateHash = true) {
    const target = TAB_TITLES[tabId] ? tabId : "adm-overview";
    state.activeTab = target;
    hideTooltip();

    document.querySelectorAll(".adm-section").forEach((sec) => {
      sec.hidden = sec.id !== target;
    });
    document.querySelectorAll(".adm-nav-item").forEach((link) => {
      const active = link.dataset.tab === target;
      link.classList.toggle("is-active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });

    const titleEl = $("adm-topbar-title");
    if (titleEl) titleEl.textContent = TAB_TITLES[target] || "数据看板";

    if (updateHash && window.location.hash !== `#${target}`) {
      window.history.replaceState(null, "", `#${target}`);
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function updateNavBadges() {
    const reportsCount = state.reports.length || state.stats?.totals?.reports || 0;
    const queueCount = state.queue.items?.length ?? state.stats?.totals?.queue ?? 0;
    const fbCount = state.feedback.items?.length ?? state.stats?.analytics?.feedbackTotal ?? 0;

    const a = $("adm-nav-badge-articles");
    const q = $("adm-nav-badge-queue");
    const f = $("adm-nav-badge-feedback");
    if (a) a.textContent = String(reportsCount);
    if (q) q.textContent = String(queueCount);
    if (f) f.textContent = String(fbCount);
  }

  function jumpToArticleEditor(reportId) {
    switchTab("adm-articles");
    if (window.ArticleEditor && typeof window.ArticleEditor.openArticle === "function") {
      window.ArticleEditor.openArticle(reportId);
    }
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
      <circle cx="72" cy="52" r="14" stroke="rgba(56,134,239,0.68)" stroke-width="1.4" stroke-dasharray="6 4"/>
      <circle cx="72" cy="52" r="3" fill="#00959a"/>
      <path d="M14 30 V14 H30" stroke="#00959a" stroke-width="2.2"/>
      <path d="M114 14 H130 V30" stroke="#00959a" stroke-width="2.2"/>
      <path d="M14 74 V90 H30" stroke="#00959a" stroke-width="2.2"/>
      <path d="M114 90 H130 V74" stroke="#00959a" stroke-width="2.2"/>
    </svg>`;
  }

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

  /* ------------------------------ 数据合并 ------------------------------ */

  function mergedReports() {
    const statMap = new Map();
    (state.stats?.reports || []).forEach((r) => {
      if (r && r.id) statMap.set(r.id, r);
    });
    const base = state.reports.length ? state.reports : state.stats?.reports || [];
    return base.map((r) => {
      const s = statMap.get(r.id) || {};
      return {
        id: r.id,
        title: r.title || s.title || r.id,
        category: r.category || s.category || "",
        date: r.date || s.date || "",
        track: r.track || s.track || "",
        priority: r.priority || s.priority || null,
        charCount: Number(r.charCount ?? s.charCount) || 0,
        readMinutes: Number(r.readMinutes ?? s.readMinutes) || 0,
        sourceCount: Number(r.sourceCount ?? s.sourceCount) || 0,
        isUpdated: Boolean(r.isUpdated ?? s.isUpdated),
        up: Number(s.up) || 0,
        down: Number(s.down) || 0,
        views: s.views === null || s.views === undefined ? null : Number(s.views) || 0,
      };
    });
  }

  /* ------------------------------ 1. 数据看板渲染 ------------------------------ */

  function renderKpiCards(merged, stats) {
    const totals = stats.totals || {};
    const analytics = stats.analytics || {};

    const p0Count = merged.filter((r) => r.priority === "P0").length;
    const p1Count = merged.filter((r) => r.priority === "P1").length;
    const updatedCount = merged.filter((r) => r.isUpdated).length;
    const totalChars = merged.reduce((sum, r) => sum + r.charCount, 0);
    const totalSources = merged.reduce((sum, r) => sum + r.sourceCount, 0);
    const avgChars = merged.length ? Math.round(totalChars / merged.length) : 0;

    $("adm-stat-reports").textContent = fmtInt(totals.reports ?? merged.length);
    $("adm-stat-reports-sub").textContent = `P0 ${p0Count} 篇 · P1 ${p1Count} 篇 · 已修订 ${updatedCount} 篇`;

    const hasViews = totals.views !== null && totals.views !== undefined;
    $("adm-stat-views").textContent = hasViews ? fmtInt(totals.views) : "—";
    $("adm-stat-views-sub").textContent = hasViews
      ? analytics.uniqueReaders !== null && analytics.uniqueReaders !== undefined
        ? `独立访客 ${fmtInt(analytics.uniqueReaders)} 人`
        : "后端实时浏览累计"
      : "连接后台令牌查看实时浏览";

    const up = Number(totals.up) || 0;
    const down = Number(totals.down) || 0;
    const voteSum = up + down;
    const approval = voteSum > 0 ? Math.round((up / voteSum) * 100) : null;
    $("adm-stat-up").textContent = fmtInt(up);
    $("adm-stat-down").textContent = fmtInt(down);
    $("adm-stat-approval").textContent = approval === null ? "好评率 —" : `好评率 ${approval}%`;
    const bar = $("adm-stat-approval-bar");
    if (bar) bar.style.width = approval === null ? "0%" : `${approval}%`;

    $("adm-stat-chars").textContent = totalChars > 0 ? `${fmtChars(totalChars)}字` : "—";
    $("adm-stat-chars-sub").textContent = `篇均 ${fmtInt(avgChars)} 字 · 信源 ${fmtInt(totalSources)} 条`;

    const queueCount = state.queue.items?.length ?? totals.queue ?? 0;
    const subTypes = analytics.subscriptionsByType || {};
    const researchCnt = Number(subTypes["专题研究"]) || 0;
    const followCnt = Number(subTypes["专题跟进"]) || 0;
    $("adm-stat-queue").textContent = fmtInt(queueCount);
    $("adm-stat-queue-sub").textContent = `专题研究 ${researchCnt} · 专题跟进 ${followCnt}`;

    const fbCount = state.feedback.items?.length ?? analytics.feedbackTotal ?? 0;
    $("adm-stat-feedback").textContent = fmtInt(fbCount);
    $("adm-stat-feedback-sub").textContent = state.connected ? "来自服务端实时反馈" : "本地浏览器缓存";
  }

  function renderTrendChart(merged, stats) {
    const container = $("adm-chart-trend");
    const subtitle = $("adm-trend-subtitle");
    if (!container) return;

    const mode = state.trendMode;
    document.querySelectorAll("[data-trend-mode]").forEach((btn) => {
      const active = btn.dataset.trendMode === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    if (mode === "views") {
      if (subtitle) subtitle.textContent = "按日期统计浏览量与独立访客人数";
      const rows = (stats.analytics?.dailyViews || []).slice(-14);
      if (!rows.length) {
        container.innerHTML = `
          <div class="adm-chart-empty">
            <strong>${state.connected ? "暂无按日浏览记录" : "未连接后端服务"}</strong>
            <span>${state.connected ? "等待读者访问文章后会自动绘制趋势曲线。" : "在右上角填写管理员令牌并连接后台，即可查看实时访问趋势。"}</span>
          </div>`;
        return;
      }
      renderBarLineSvg(
        container,
        rows.map((r) => ({
          key: r.date,
          label: shortDate(r.date),
          segments: [{ name: "浏览量", value: r.views, color: "#3886ef" }],
          line: r.readers,
          lineLabel: "独立访客",
          total: r.views,
          unit: "次",
        })),
        [
          { label: "浏览量", color: "#3886ef", type: "bar" },
          { label: "独立访客", color: "#00959a", type: "line" },
        ]
      );
      return;
    }

    const byDate = new Map();
    merged.forEach((r) => {
      if (!r.date) return;
      if (!byDate.has(r.date)) {
        byDate.set(r.date, { date: r.date, P0: 0, P1: 0, other: 0, chars: 0, count: 0 });
      }
      const rec = byDate.get(r.date);
      rec[priorityKey(r.priority)] += 1;
      rec.chars += r.charCount;
      rec.count += 1;
    });
    const series = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-14);

    if (!series.length) {
      container.innerHTML = '<div class="adm-chart-empty"><strong>暂无报告产出数据</strong></div>';
      return;
    }

    if (mode === "chars") {
      if (subtitle) subtitle.textContent = "按报告日期统计产出字数规模（万字）";
      renderBarLineSvg(
        container,
        series.map((d) => {
          const w = Number((d.chars / 10000).toFixed(2));
          return {
            key: d.date,
            label: shortDate(d.date),
            segments: [{ name: "总字数", value: w, color: "#00959a" }],
            line: w,
            lineLabel: "字数趋势",
            total: w,
            unit: "万字",
          };
        }),
        [
          { label: "当日产出（万字）", color: "#00959a", type: "bar" },
          { label: "趋势线", color: "#3886ef", type: "line" },
        ]
      );
      return;
    }

    if (subtitle) subtitle.textContent = "按报告日期统计 P0、P1 与日报篇数（堆叠柱 + 总量折线）";
    renderBarLineSvg(
      container,
      series.map((d) => ({
        key: d.date,
        label: shortDate(d.date),
        segments: [
          { name: "P0 深度", value: d.P0, color: "#00959a" },
          { name: "P1 追踪", value: d.P1, color: "#3886ef" },
          { name: "日报/其他", value: d.other, color: "#cbd5e1" },
        ],
        line: d.count,
        lineLabel: "当日总篇数",
        total: d.count,
        unit: "篇",
      })),
      [
        { label: "P0 深度", color: "#00959a", type: "bar" },
        { label: "P1 追踪", color: "#3886ef", type: "bar" },
        { label: "日报/其他", color: "#cbd5e1", type: "bar" },
        { label: "总量趋势", color: "#050b27", type: "line" },
      ]
    );
  }

  function renderBarLineSvg(container, data, legend) {
    const W = 680;
    const H = 264;
    const padL = 44;
    const padR = 16;
    const padT = 20;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxVal = Math.max(
      1,
      ...data.map((d) => Math.max(d.total, d.line || 0))
    );
    const niceMax = maxVal <= 5 ? Math.ceil(maxVal) : Math.ceil((maxVal * 1.15) / (maxVal > 20 ? 5 : 1)) * (maxVal > 20 ? 5 : 1);
    const stepCount = 4;
    const slotW = plotW / Math.max(1, data.length);
    const barW = Math.min(44, Math.max(14, slotW * 0.56));

    const yFor = (val) => padT + plotH - (val / niceMax) * plotH;

    const gridLines = [];
    for (let i = 0; i <= stepCount; i++) {
      const val = (niceMax / stepCount) * i;
      const y = yFor(val);
      const label = Number.isInteger(val) ? val : val.toFixed(1);
      gridLines.push(`
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(5,11,39,0.08)" stroke-dasharray="${i === 0 ? "" : "3 3"}" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#64748b" font-size="12" font-family="var(--font-mono)">${label}</text>
      `);
    }

    const linePts = data.map((d, i) => {
      const cx = padL + slotW * i + slotW / 2;
      const cy = yFor(d.line ?? d.total);
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    });

    const bars = data
      .map((d, i) => {
        const cx = padL + slotW * i + slotW / 2;
        const bx = cx - barW / 2;
        let curY = padT + plotH;
        const rects = d.segments
          .filter((s) => s.value > 0)
          .map((seg, idx, arr) => {
            const h = (seg.value / niceMax) * plotH;
            curY -= h;
            const isTop = idx === arr.length - 1;
            const r = isTop ? Math.min(5, h / 2) : 0;
            return `<rect class="adm-bar-hit" x="${bx.toFixed(1)}" y="${curY.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, h).toFixed(1)}" rx="${r}" fill="${seg.color}" />`;
          })
          .join("");
        const dotY = yFor(d.line ?? d.total);
        const lineColor = legend.find((l) => l.type === "line")?.color || "#050b27";
        return `
        <g class="adm-bar-group" data-idx="${i}">
          <rect class="adm-bar-bg" x="${(padL + slotW * i + 2).toFixed(1)}" y="${padT}" width="${Math.max(4, slotW - 4).toFixed(1)}" height="${plotH}" rx="6" />
          ${rects}
          <circle cx="${cx.toFixed(1)}" cy="${dotY.toFixed(1)}" r="4" fill="#ffffff" stroke="${lineColor}" stroke-width="2" />
          <text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="#475569" font-size="12" font-family="var(--font-mono)">${escapeHtml(d.label)}</text>
        </g>`;
      })
      .join("");

    const lineColor = legend.find((l) => l.type === "line")?.color || "#050b27";
    const legendHtml = legend
      .map((item) =>
        item.type === "line"
          ? `<span class="adm-legend-item"><span class="adm-legend-line" style="background:${item.color}"></span><span>${escapeHtml(item.label)}</span></span>`
          : `<span class="adm-legend-item"><span class="adm-legend-dot" style="background:${item.color}"></span><span>${escapeHtml(item.label)}</span></span>`
      )
      .join("");

    container.innerHTML = `
      <div class="adm-svg-wrap">
        <svg class="adm-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="趋势图表">
          ${gridLines.join("")}
          <polyline points="${linePts.join(" ")}" fill="none" stroke="${lineColor}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" opacity="0.85" />
          ${bars}
        </svg>
      </div>
      <div class="adm-chart-legend">${legendHtml}</div>
    `;

    container.querySelectorAll(".adm-bar-group").forEach((g) => {
      const d = data[Number(g.dataset.idx)];
      if (!d) return;
      const rows = d.segments.map((s) => ({
        label: s.name,
        value: `${s.value} ${d.unit}`,
        color: s.color,
      }));
      if (d.lineLabel && d.segments.length > 1) {
        rows.push({ label: d.lineLabel, value: `${d.line} ${d.unit}`, color: lineColor });
      } else if (d.lineLabel && d.line !== d.total) {
        rows.push({ label: d.lineLabel, value: `${d.line}`, color: lineColor });
      }
      g.addEventListener("mouseenter", (e) => showTooltip(e, d.key, rows));
      g.addEventListener("mousemove", moveTooltip);
      g.addEventListener("mouseleave", hideTooltip);
    });
  }

  function renderDonutChart(merged) {
    const container = $("adm-chart-donut");
    const subtitle = $("adm-donut-subtitle");
    if (!container) return;

    const mode = state.donutMode;
    document.querySelectorAll("[data-donut-mode]").forEach((btn) => {
      const active = btn.dataset.donutMode === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    const counts = new Map();
    if (mode === "priority") {
      if (subtitle) subtitle.textContent = "按报告等级（P0 / P1 / 日报）统计占比";
      ["P0", "P1", "other"].forEach((k) => counts.set(k, 0));
      merged.forEach((r) => {
        const k = priorityKey(r.priority);
        counts.set(k, (counts.get(k) || 0) + 1);
      });
    } else {
      if (subtitle) subtitle.textContent = "按技术赛道汇总内容数量与占比";
      merged.forEach((r) => {
        const k = r.track || "other";
        counts.set(k, (counts.get(k) || 0) + 1);
      });
    }

    const total = merged.length || 1;
    const slices = Array.from(counts.entries())
      .filter(([, count]) => count > 0)
      .map(([key, count]) => {
        const meta = mode === "priority" ? PRIORITY_META[key] : trackInfo(key);
        return {
          key,
          label: meta.label,
          color: meta.color,
          count,
          pct: Math.round((count / total) * 1000) / 10,
        };
      })
      .sort((a, b) => b.count - a.count);

    if (!slices.length) {
      container.innerHTML = '<div class="adm-chart-empty"><strong>暂无分布数据</strong></div>';
      return;
    }

    const size = 204;
    const cx = size / 2;
    const cy = size / 2;
    const radius = 72;
    const strokeW = 24;
    const circum = 2 * Math.PI * radius;

    let offset = 0;
    const arcs = slices
      .map((s, idx) => {
        const len = (s.count / total) * circum;
        const gap = slices.length > 1 ? 2 : 0;
        const dash = Math.max(0, len - gap);
        const arc = `<circle class="adm-donut-arc" data-idx="${idx}" cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${s.color}" stroke-width="${strokeW}" stroke-dasharray="${dash.toFixed(2)} ${circum.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" />`;
        offset += len;
        return arc;
      })
      .join("");

    const legendRows = slices
      .map(
        (s, idx) => `
      <div class="adm-donut-row" data-idx="${idx}">
        <span class="adm-legend-dot" style="background:${s.color}"></span>
        <span class="adm-donut-name">${escapeHtml(s.label)}</span>
        <span class="adm-donut-val">${s.count} · ${s.pct}%</span>
        <div class="adm-donut-track"><div class="adm-donut-fill" style="width:${s.pct}%;background:${s.color}"></div></div>
      </div>`
      )
      .join("");

    container.innerHTML = `
      <div class="adm-donut-layout">
        <div class="adm-donut-svg-wrap">
          <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="分布环形图">
            <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="#eef2f7" stroke-width="${strokeW}" />
            ${arcs}
            <text id="adm-donut-center-num" x="${cx}" y="${cy - 4}" text-anchor="middle" fill="#050b27" font-size="30" font-weight="700" font-family="var(--font-sans)">${merged.length}</text>
            <text id="adm-donut-center-lbl" x="${cx}" y="${cy + 18}" text-anchor="middle" fill="#64748b" font-size="13" font-weight="500">全部报告</text>
          </svg>
        </div>
        <div class="adm-donut-legend">${legendRows}</div>
      </div>
    `;

    const setActive = (idx) => {
      const numEl = container.querySelector("#adm-donut-center-num");
      const lblEl = container.querySelector("#adm-donut-center-lbl");
      container.querySelectorAll(".adm-donut-arc").forEach((el) => {
        const match = Number(el.dataset.idx) === idx;
        el.classList.toggle("is-active", idx !== null && match);
        el.classList.toggle("is-dim", idx !== null && !match);
      });
      container.querySelectorAll(".adm-donut-row").forEach((el) => {
        el.classList.toggle("is-active", idx !== null && Number(el.dataset.idx) === idx);
      });
      if (idx === null) {
        if (numEl) numEl.textContent = String(merged.length);
        if (lblEl) lblEl.textContent = "全部报告";
      } else {
        const s = slices[idx];
        if (numEl) numEl.textContent = `${s.pct}%`;
        if (lblEl) lblEl.textContent = s.label;
      }
    };

    container.querySelectorAll(".adm-donut-arc, .adm-donut-row").forEach((el) => {
      const idx = Number(el.dataset.idx);
      const s = slices[idx];
      el.addEventListener("mouseenter", (e) => {
        setActive(idx);
        showTooltip(e, s.label, [
          { label: "报告篇数", value: `${s.count} 篇`, color: s.color },
          { label: "占总比", value: `${s.pct}%` },
        ]);
      });
      el.addEventListener("mousemove", moveTooltip);
      el.addEventListener("mouseleave", () => {
        setActive(null);
        hideTooltip();
      });
    });
  }

  function renderRankingChart(merged) {
    const container = $("adm-chart-ranking");
    if (!container) return;

    const totalViews = merged.reduce((sum, r) => sum + (r.views || 0), 0);
    if (state.rankMode === "auto") {
      state.rankMode = totalViews > 0 ? "views" : "chars";
    }
    const mode = state.rankMode;

    document.querySelectorAll("[data-rank-mode]").forEach((btn) => {
      const active = btn.dataset.rankMode === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    const getVal = (r) => {
      if (mode === "views") return r.views || 0;
      if (mode === "up") return r.up || 0;
      if (mode === "sources") return r.sourceCount || 0;
      return r.charCount || 0;
    };
    const fmtVal = (v) => {
      if (mode === "views") return `${fmtInt(v)} 次`;
      if (mode === "up") return `${fmtInt(v)} 赞`;
      if (mode === "sources") return `${fmtInt(v)} 源`;
      return `${fmtChars(v)}字`;
    };

    const sorted = merged
      .slice()
      .sort((a, b) => getVal(b) - getVal(a))
      .slice(0, 8);

    const maxVal = Math.max(1, ...sorted.map(getVal));
    if (!sorted.length || ((mode === "views" || mode === "up") && getVal(sorted[0]) === 0)) {
      container.innerHTML = `
        <div class="adm-chart-empty">
          <strong>${mode === "views" ? "暂无访问量排行" : "暂无互动点赞"}</strong>
          <span>${state.connected ? "目前数值均为 0，可切换「字数」或「信源」维度查看。" : "连接后台查看实时排行，或切换至「字数 / 信源」。"}</span>
        </div>`;
      return;
    }

    container.innerHTML = `
      <ul class="adm-rank-list">
        ${sorted
          .map((r, idx) => {
            const val = getVal(r);
            const pct = Math.max(3, Math.round((val / maxVal) * 100));
            return `
          <li>
            <button type="button" class="adm-rank-btn" data-edit-id="${escapeHtml(r.id)}" title="${escapeHtml(r.title)}">
              <span class="adm-rank-no ${idx < 3 ? "adm-rank-no--top" : ""}">${idx + 1}</span>
              <span class="adm-rank-title">${escapeHtml(r.title)}</span>
              <span class="adm-rank-val">${escapeHtml(fmtVal(val))}</span>
              <div class="adm-rank-bar"><div class="adm-rank-bar-fill" style="width:${pct}%"></div></div>
            </button>
          </li>`;
          })
          .join("")}
      </ul>
    `;

    container.querySelectorAll("[data-edit-id]").forEach((btn) => {
      btn.addEventListener("click", () => jumpToArticleEditor(btn.dataset.editId));
    });
  }

  function renderDepthPanel(merged) {
    const container = $("adm-chart-depth");
    if (!container) return;

    const buckets = [
      { label: "15分钟内", count: merged.filter((r) => r.readMinutes > 0 && r.readMinutes < 15).length },
      { label: "15–30分", count: merged.filter((r) => r.readMinutes >= 15 && r.readMinutes < 30).length },
      { label: "30–60分", count: merged.filter((r) => r.readMinutes >= 30 && r.readMinutes < 60).length },
      { label: "60分钟+", count: merged.filter((r) => r.readMinutes >= 60).length },
    ];
    const maxBucket = Math.max(1, ...buckets.map((b) => b.count));

    const p0List = merged.filter((r) => r.priority === "P0");
    const p1List = merged.filter((r) => r.priority === "P1");
    const avgOf = (arr, field) => (arr.length ? Math.round(arr.reduce((s, r) => s + (r[field] || 0), 0) / arr.length) : 0);

    const metricsItems = state.metrics?.items || [];
    const metricsHits = metricsItems.filter((m) => matchReport(m.reportMatch)).length;
    const featuredHits = state.featured.filter((f) => matchReport(f.match)).length;

    container.innerHTML = `
      <div class="adm-depth-stack">
        <div>
          <p class="adm-mini-heading">阅读时长分布（篇）</p>
          <div class="adm-bucket-bars">
            ${buckets
              .map(
                (b) => `
              <div class="adm-bucket-row">
                <span class="adm-bucket-label">${b.label}</span>
                <div class="adm-bucket-track"><div class="adm-bucket-fill" style="width:${Math.round((b.count / maxBucket) * 100)}%"></div></div>
                <span class="adm-bucket-num">${b.count}</span>
              </div>`
              )
              .join("")}
          </div>
        </div>

        <div>
          <p class="adm-mini-heading">P0 vs P1 深度体量均值</p>
          <div class="adm-compare-grid">
            <div class="adm-compare-box">
              <div class="adm-compare-title"><span>P0 深度报告</span><span class="adm-pill-tag adm-pill-tag--p0">${p0List.length}</span></div>
              <div class="adm-compare-metric">篇均 <strong>${fmtChars(avgOf(p0List, "charCount"))}字</strong></div>
              <div class="adm-compare-metric">信源 <strong>${avgOf(p0List, "sourceCount")} 条</strong></div>
            </div>
            <div class="adm-compare-box">
              <div class="adm-compare-title"><span>P1 追踪报告</span><span class="adm-pill-tag adm-pill-tag--p1">${p1List.length}</span></div>
              <div class="adm-compare-metric">篇均 <strong>${fmtChars(avgOf(p1List, "charCount"))}字</strong></div>
              <div class="adm-compare-metric">信源 <strong>${avgOf(p1List, "sourceCount")} 条</strong></div>
            </div>
          </div>
        </div>

        <div>
          <p class="adm-mini-heading">首页配置健康检查</p>
          <ul class="adm-health-list">
            <li class="adm-health-item">
              <span class="adm-health-name"><span class="adm-health-dot ${metricsItems.length === 4 && metricsHits === 4 ? "adm-health-dot--ok" : "adm-health-dot--warn"}"></span>首页 4 个关键数字命中</span>
              <span class="adm-health-val">${metricsHits} / ${metricsItems.length || 4}</span>
            </li>
            <li class="adm-health-item">
              <span class="adm-health-name"><span class="adm-health-dot ${state.featured.length > 0 && featuredHits === state.featured.length ? "adm-health-dot--ok" : "adm-health-dot--warn"}"></span>重点深析报告匹配</span>
              <span class="adm-health-val">${featuredHits} / ${state.featured.length}</span>
            </li>
            <li class="adm-health-item">
              <span class="adm-health-name"><span class="adm-health-dot ${state.connected ? "adm-health-dot--ok" : "adm-health-dot--warn"}"></span>后台 API 连接状态</span>
              <span class="adm-health-val">${state.connected ? "已连接" : "本地模式"}</span>
            </li>
          </ul>
        </div>
      </div>
    `;
  }

  function renderOpsPanel(merged, stats) {
    const container = $("adm-chart-ops");
    if (!container) return;

    const totals = stats.totals || {};
    const analytics = stats.analytics || {};
    const up = Number(totals.up) || 0;
    const down = Number(totals.down) || 0;
    const voteSum = up + down;
    const upPct = voteSum > 0 ? Math.round((up / voteSum) * 100) : 0;
    const downPct = voteSum > 0 ? 100 - upPct : 0;

    const queueItems = state.queue.items || [];
    const subTypes = analytics.subscriptionsByType || {};
    const research = Number(subTypes["专题研究"]) || 0;
    const follow = Number(subTypes["专题跟进"]) || 0;
    const subTotal = research + follow;
    const resPct = subTotal > 0 ? Math.round((research / subTotal) * 100) : 50;

    const fbByCat = Object.assign({}, analytics.feedbackByCategory || {});
    if ((state.feedback.items || []).length && !Object.keys(fbByCat).length) {
      state.feedback.items.forEach((i) => {
        const k = i.category || "功能建议";
        fbByCat[k] = (fbByCat[k] || 0) + 1;
      });
    }

    container.innerHTML = `
      <div class="adm-ops-stack">
        <div class="adm-ops-block">
          <div class="adm-ops-head">
            <span class="adm-ops-title">读者赞踩比例</span>
            <span class="adm-count-chip">${voteSum} 票</span>
          </div>
          <div class="adm-ratio-bar">
            <div class="adm-ratio-seg--up" style="width:${upPct}%"></div>
            <div class="adm-ratio-seg--down" style="width:${downPct}%"></div>
          </div>
          <div class="adm-ratio-meta">
            <span>赞 ${up}（${voteSum ? upPct : 0}%）</span>
            <span>踩 ${down}（${voteSum ? downPct : 0}%）</span>
          </div>
        </div>

        <div class="adm-ops-block">
          <div class="adm-ops-head">
            <span class="adm-ops-title">订阅需求结构</span>
            <button type="button" class="adm-ops-link" data-jump-tab="adm-queue">管理队列 →</button>
          </div>
          <div class="adm-ratio-bar">
            <div class="adm-ratio-seg--a" style="width:${subTotal ? resPct : 0}%"></div>
            <div class="adm-ratio-seg--b" style="width:${subTotal ? 100 - resPct : 0}%"></div>
          </div>
          <div class="adm-ratio-meta">
            <span>专题研究 ${research}</span>
            <span>专题跟进 ${follow}</span>
          </div>
          ${
            queueItems.length
              ? `<ul class="adm-ops-preview">${queueItems
                  .slice(0, 3)
                  .map(
                    (it) =>
                      `<li><span>${escapeHtml(it.topic)}</span><span class="adm-pill-tag adm-pill-tag--other">${escapeHtml(it.type || "订阅")}</span></li>`
                  )
                  .join("")}</ul>`
              : ""
          }
        </div>

        <div class="adm-ops-block">
          <div class="adm-ops-head">
            <span class="adm-ops-title">系统反馈分类</span>
            <button type="button" class="adm-ops-link" data-jump-tab="adm-feedback">查看反馈 →</button>
          </div>
          <div class="adm-ops-fb-grid">
            ${FEEDBACK_CATS.map(
              (cat) => `
              <div class="adm-ops-fb-cell">
                <span>${escapeHtml(cat)}</span>
                <strong>${Number(fbByCat[cat]) || 0}</strong>
              </div>`
            ).join("")}
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll("[data-jump-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.jumpTab));
    });
  }

  function renderOverviewTable(merged) {
    const tbody = $("adm-stats-tbody");
    const countEl = $("adm-table-count");
    if (!tbody) return;

    const q = state.tableFilter.q.trim().toLowerCase();
    const trk = state.tableFilter.track;
    const pri = state.tableFilter.priority;
    const sort = state.tableFilter.sort;

    let rows = merged.filter((r) => {
      if (trk && r.track !== trk) return false;
      if (pri === "other" && (r.priority === "P0" || r.priority === "P1")) return false;
      if ((pri === "P0" || pri === "P1") && r.priority !== pri) return false;
      if (q) {
        const hay = `${r.title} ${r.category} ${r.date} ${r.track}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const maxViews = Math.max(1, ...merged.map((r) => r.views || 0));

    rows.sort((a, b) => {
      if (sort === "views_desc") return (b.views || 0) - (a.views || 0);
      if (sort === "up_desc") return (b.up || 0) - (a.up || 0);
      if (sort === "chars_desc") return b.charCount - a.charCount;
      if (sort === "sources_desc") return b.sourceCount - a.sourceCount;
      return String(b.date || "").localeCompare(String(a.date || ""));
    });

    if (countEl) countEl.textContent = `${rows.length} / ${merged.length}`;

    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="adm-empty">没有符合筛选条件的文章。</td></tr>';
      return;
    }

    tbody.innerHTML = rows
      .map((r) => {
        const t = trackInfo(r.track);
        const viewCell =
          r.views === null || r.views === undefined
            ? '<span class="adm-badge adm-badge--reserved">未连接</span>'
            : `<div class="adm-view-cell"><span>${fmtInt(r.views)}</span><div class="adm-view-bar"><div class="adm-view-bar-fill" style="width:${Math.round((r.views / maxViews) * 100)}%"></div></div></div>`;
        return `
      <tr>
        <td class="col-title">
          <div class="adm-td-title-wrap">
            <span class="adm-td-title" title="${escapeHtml(r.title)}">${escapeHtml(r.title)}</span>
            <span class="adm-td-badges">
              ${priorityBadgeHtml(r.priority)}
              ${r.isUpdated ? '<span class="adm-pill-tag adm-pill-tag--updated">UPDATED</span>' : ""}
            </span>
          </div>
        </td>
        <td>
          <span class="adm-td-track">
            <span class="adm-td-track-dot" style="background:${t.color}"></span>
            <span>${escapeHtml(r.category || t.label)}</span>
          </span>
        </td>
        <td><span class="adm-td-date">${escapeHtml(r.date)}</span></td>
        <td class="num">
          <span>${r.charCount ? fmtChars(r.charCount) + "字" : "—"}</span>
          <span class="adm-td-sub">${r.readMinutes ? r.readMinutes + " 分钟" : ""}${r.sourceCount ? " · " + r.sourceCount + " 源" : ""}</span>
        </td>
        <td class="num">
          <span class="adm-td-votes">
            <span class="adm-vote-up">▲ ${r.up}</span>
            <span class="adm-vote-down">▼ ${r.down}</span>
          </span>
        </td>
        <td class="num">${viewCell}</td>
        <td class="col-act">
          <div class="adm-row-actions">
            <button type="button" class="adm-btn adm-btn--ghost adm-btn--xs" data-row-edit="${escapeHtml(r.id)}">编辑</button>
            <button type="button" class="adm-btn adm-btn--danger adm-btn--xs" data-row-delete="${escapeHtml(r.id)}" ${state.connected ? "" : 'title="连接管理后台后可删除"'}>删除</button>
          </div>
        </td>
      </tr>`;
      })
      .join("");

    tbody.querySelectorAll("[data-row-edit]").forEach((btn) => {
      btn.addEventListener("click", () => jumpToArticleEditor(btn.dataset.rowEdit));
    });
    tbody.querySelectorAll("[data-row-delete]").forEach((btn) => {
      btn.addEventListener("click", () => openDeleteModal(btn.dataset.rowDelete));
    });
  }

  function renderDashboard() {
    const merged = mergedReports();
    renderKpiCards(merged, state.stats);
    renderTrendChart(merged, state.stats);
    renderDonutChart(merged);
    renderRankingChart(merged);
    renderDepthPanel(merged);
    renderOpsPanel(merged, state.stats);
    renderOverviewTable(merged);
    updateNavBadges();
  }

  async function loadOverview() {
    const res = await window.AdminAPI.getStats();
    const data = res.data || { totals: {}, reports: [], analytics: {} };
    state.stats = data;
    state.connected = res.ok && res.mode === "remote";

    const badge = $("adm-mode-badge");
    if (badge) {
      badge.textContent = state.connected ? "已连接后端" : "本地草稿 · 未发布";
      badge.classList.toggle("adm-badge--ok", state.connected);
      badge.classList.toggle("adm-badge--warn", !state.connected);
    }

    renderDashboard();

    setStatus(
      "adm-overview-status",
      res.ok
        ? `${state.connected ? "后端实时数据" : "本机缓存预览"} · ${nowClock()}`
        : `${res.message || "读取失败"} · ${nowClock()}`,
      !res.ok
    );
  }

  /* ------------------------------ 2. 首页四个关键数字 ------------------------------ */

  function metricsPayloadFromForm() {
    const items = Array.from(document.querySelectorAll(".adm-metric-editor")).map((card) => {
      const idx = Number(card.dataset.idx);
      const prev = state.metrics?.items?.[idx] || {};
      const priority = card.querySelector('[data-field="priority"]')?.value || "";
      const anchor = (card.querySelector('[data-field="anchor"]')?.value || "").trim().replace(/^#+/, "");
      const eventId = (card.querySelector('[data-field="eventId"]')?.value || prev.eventId || prev.event_id || "").trim();
      return {
        value: card.querySelector('[data-field="value"]').value.trim(),
        label: card.querySelector('[data-field="label"]').value.trim(),
        sub: card.querySelector('[data-field="sub"]').value.trim(),
        priority,
        eventId,
        reportMatch: card.querySelector('[data-field="reportMatch"]').value.trim(),
        anchor,
        motif: card.querySelector('[data-field="motif"]').value,
      };
    });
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
    // 移除 grain-dark：主站 styles.css 中 .metric-card 已为浅瓷底深字
    preview.innerHTML = payload.items
      .map(
        (m, idx) => `
      <div class="metric-card adm-preview-card">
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
      const m = payload.items[idx];
      const match = m.reportMatch;
      const prio = (m.priority || "").toUpperCase();
      const anchor = (m.anchor || "").trim();
      const hit = match ? matchReport(match) : null;
      const badge = card.querySelector(".adm-match-badge");
      if (!badge) return;
      if (hit) {
        badge.textContent = `命中：${hit.title}${prio === "P2" && anchor ? "#" + anchor : ""}`;
      } else if (!match && (prio === "P0" || prio === "P1" || m.eventId)) {
        badge.textContent = "专题待发布（留空）";
      } else {
        badge.textContent = match ? "未命中任何报告" : "未填写";
      }
      badge.title = badge.textContent;
      badge.classList.toggle("adm-badge--ok", Boolean(hit));
      badge.classList.toggle("adm-badge--warn", !hit);
    });
  }

  function renderMetricsEditors(payload) {
    const wrap = $("adm-metrics-editors");
    if (!wrap) return;
    const items = (payload && Array.isArray(payload.items) ? payload.items : []).slice(0, 4);
    wrap.innerHTML = items
      .map((item, idx) => {
        const prio = String(item.priority || "").trim().toUpperCase();
        const eventId = String(item.eventId || item.event_id || "").trim();
        const anchor = String(item.anchor || "").trim().replace(/^#+/, "");
        return `
      <div class="adm-card adm-metric-editor" data-idx="${idx}">
        <div class="adm-metric-editor-head">
          <span class="adm-label">BOX ${String(idx + 1).padStart(2, "0")}</span>
          <span class="adm-match-badge adm-badge adm-badge--warn"></span>
        </div>
        <div class="adm-grid-2">
          <div class="adm-field">
            <label class="adm-label">主数字 (value)</label>
            <input class="adm-input" data-field="value" type="text" value="${escapeHtml(item.value)}" />
          </div>
          <div class="adm-field">
            <label class="adm-label">几何图形 (motif)</label>
            <select class="adm-input" data-field="motif">
              ${MOTIFS.map(
                (m) => `<option value="${m}" ${item.motif === m ? "selected" : ""}>${escapeHtml(MOTIF_LABELS[m] || m)}</option>`
              ).join("")}
            </select>
          </div>
          <div class="adm-field">
            <label class="adm-label">主标签 (label)</label>
            <input class="adm-input" data-field="label" type="text" value="${escapeHtml(item.label)}" />
          </div>
          <div class="adm-field">
            <label class="adm-label">副说明 (sub)</label>
            <input class="adm-input" data-field="sub" type="text" value="${escapeHtml(item.sub)}" />
          </div>
          <div class="adm-field">
            <label class="adm-label">级别 (priority)</label>
            <select class="adm-input" data-field="priority">
              <option value="" ${!prio ? "selected" : ""}>自动</option>
              <option value="P0" ${prio === "P0" ? "selected" : ""}>P0（直进专题）</option>
              <option value="P1" ${prio === "P1" ? "selected" : ""}>P1（直进专题）</option>
              <option value="P2" ${prio === "P2" ? "selected" : ""}>P2（日报小标题）</option>
            </select>
          </div>
          <div class="adm-field">
            <label class="adm-label">日报小标题锚点 (anchor)</label>
            <input class="adm-input adm-input--mono" data-field="anchor" type="text" placeholder="仅 P2，如 brief-3" value="${escapeHtml(anchor)}" />
          </div>
        </div>
        <div class="adm-field adm-field--mb0">
          <label class="adm-label">关联报告关键词 (reportMatch，P0/P1 未发可留空)</label>
          <input class="adm-input adm-input--mono" data-field="reportMatch" type="text" value="${escapeHtml(item.reportMatch)}" />
          <input type="hidden" data-field="eventId" value="${escapeHtml(eventId)}" />
        </div>
      </div>`;
      })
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
    renderDepthPanel(mergedReports());
    setStatus(
      "adm-metrics-status",
      `${res.mode === "remote" ? "后端数据" : res.message || "本地数据"} · ${nowClock()}`
    );
  }

  function validateMetrics(payload) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.date)) {
      return { msg: "统计日期必须为 YYYY-MM-DD 格式", el: $("adm-metrics-date") };
    }
    if (payload.items.length !== 4) {
      return { msg: "必须恰好包含 4 张关键数字卡片", el: null };
    }
    const editors = document.querySelectorAll(".adm-metric-editor");
    for (const [idx, item] of payload.items.entries()) {
      const card = editors[idx];
      for (const field of ["value", "label", "sub", "motif"]) {
        if (!item[field]) {
          return {
            msg: `BOX ${idx + 1} 缺少必填字段「${field}」`,
            el: card ? card.querySelector(`[data-field="${field}"]`) : null,
          };
        }
      }
      if (!MOTIFS.includes(item.motif)) {
        return { msg: `BOX ${idx + 1} 的几何图形 motif 非法`, el: card?.querySelector('[data-field="motif"]') };
      }
      const prio = (item.priority || "").toUpperCase();
      if (item.anchor && !/^[A-Za-z0-9_-]+$/.test(item.anchor)) {
        return { msg: `BOX ${idx + 1} 的锚点 anchor 格式非法（如 brief-3）`, el: card?.querySelector('[data-field="anchor"]') };
      }
      if (!item.reportMatch) {
        if (prio !== "P0" && prio !== "P1" && !item.eventId) {
          return {
            msg: `BOX ${idx + 1} 缺少关联报告 reportMatch（仅 P0/P1 待发布允许留空）`,
            el: card?.querySelector('[data-field="reportMatch"]'),
          };
        }
      } else if (!matchReport(item.reportMatch)) {
        return {
          msg: `BOX ${idx + 1} 的 reportMatch「${item.reportMatch}」未命中任何报告`,
          el: card?.querySelector('[data-field="reportMatch"]'),
        };
      }
    }
    return null;
  }

  async function saveMetrics() {
    clearInvalidIn($("adm-metrics"));
    const payload = metricsPayloadFromForm();
    const err = validateMetrics(payload);
    if (err) {
      setStatus("adm-metrics-status", err.msg, true);
      markInvalid(err.el, "metrics", "首页关键数字校验未通过", err.msg);
      return;
    }
    const res = await window.AdminAPI.saveDailyMetrics(payload);
    if (!res.ok) {
      setStatus("adm-metrics-status", res.message || "保存失败", true);
      feedback("metrics", "error", "首页关键数字保存失败", res.message || "后端拒绝了本次更新，请检查字段后重试。");
      return;
    }
    state.metrics = payload;
    renderDepthPanel(mergedReports());
    if (res.mode === "remote") {
      setStatus("adm-metrics-status", `已发布到站点 · ${nowClock()}`);
      feedback("metrics", "success", "首页四个关键数字已发布生效", `统计日期 ${payload.date}，已同步写入 JSON 与离线镜像。`);
    } else {
      setStatus("adm-metrics-status", `${res.message} · ${nowClock()}`);
      feedback("metrics", "warn", "已保存到本地草稿（未发布到线上）", "当前未连接后台令牌，点击右上角「连接后台」后再次保存即可生效。");
    }
  }

  async function resetMetrics() {
    const res = await window.AdminAPI.resetDailyMetrics();
    if (res.ok && res.data) {
      state.metrics = res.data;
      $("adm-metrics-date").value = res.data.date || "";
      $("adm-metrics-source").value = res.data.sourceReport || "";
      renderMetricsEditors(res.data);
      renderDepthPanel(mergedReports());
      setStatus("adm-metrics-status", `已重新载入 · ${nowClock()}`);
      feedback("metrics", "info", "已重新载入最新关键数字", `来源：${res.mode === "remote" ? "服务端文件" : res.message || "本地文件"}`);
    } else {
      setStatus("adm-metrics-status", res.message || "载入失败，已保留表单", true);
      feedback("metrics", "error", "重新载入失败", res.message || "已保留你当前表单中的修改内容。");
    }
  }

  /* ------------------------------ 3. 重点深析选择与推送 ------------------------------ */

  function renderPicker() {
    const picker = $("adm-report-picker");
    const countEl = $("adm-picker-count");
    if (countEl) countEl.textContent = `已选 ${state.featured.length} / 4`;
    if (!picker) return;
    const keyword = ($("adm-picker-search").value || "").trim().toLowerCase();
    const picked = new Set(state.featured.map((item) => item.match));
    const rows = state.reports.filter((r) => {
      if (!keyword) return true;
      return [r.title, r.filename, r.category, r.relPath]
        .map((v) => String(v || "").toLowerCase())
        .some((v) => v.includes(keyword));
    });

    picker.innerHTML = rows.length
      ? rows
          .map(
            (r) => `
      <label class="adm-picker-item">
        <input type="checkbox" data-report-id="${escapeHtml(r.id)}" ${picked.has(r.filename) ? "checked" : ""} />
        <span class="adm-picker-title">${escapeHtml(r.title)}</span>
        <span class="adm-picker-meta">${escapeHtml(r.category)} · ${escapeHtml(r.date)}${r.priority ? " · " + escapeHtml(r.priority) : ""}</span>
      </label>`
          )
          .join("")
      : '<p class="adm-empty">未找到匹配报告。</p>';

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
        renderDepthPanel(mergedReports());
      });
    });
  }

  function renderFeaturedList() {
    const list = $("adm-featured-list");
    if (!list) return;
    if (!state.featured.length) {
      list.innerHTML = '<p class="adm-empty">请在左侧勾选报告加入重点深析（最多 4 条）。</p>';
      return;
    }
    list.innerHTML = state.featured
      .map((item, idx) => {
        const hit = matchReport(item.match);
        const badgeText = hit ? `命中：${hit.title}` : "match 未命中";
        return `
      <div class="adm-featured-item" data-idx="${idx}">
        <div class="adm-featured-item-head">
          <span class="adm-featured-num">${String(idx + 1).padStart(2, "0")}</span>
          <span class="adm-match-badge adm-badge ${hit ? "adm-badge--ok" : "adm-badge--warn"}" title="${escapeHtml(badgeText)}">${escapeHtml(badgeText)}</span>
          <div class="adm-featured-actions">
            <button type="button" class="adm-icon-btn" data-move="-1" title="上移" aria-label="上移" ${idx === 0 ? "disabled" : ""}>↑</button>
            <button type="button" class="adm-icon-btn" data-move="1" title="下移" aria-label="下移" ${idx === state.featured.length - 1 ? "disabled" : ""}>↓</button>
            <button type="button" class="adm-icon-btn adm-icon-btn--danger" data-remove="1" title="移除" aria-label="移除">×</button>
          </div>
        </div>
        <div class="adm-grid-2">
          <div class="adm-field">
            <label class="adm-label">展示标题 (brand)</label>
            <input class="adm-input" data-field="brand" type="text" value="${escapeHtml(item.brand)}" />
          </div>
          <div class="adm-field">
            <label class="adm-label">分类标签 (tab)</label>
            <input class="adm-input" data-field="tab" type="text" value="${escapeHtml(item.tab)}" />
          </div>
          <div class="adm-field">
            <label class="adm-label">匹配键 (match)</label>
            <input class="adm-input adm-input--mono" data-field="match" type="text" value="${escapeHtml(item.match)}" />
          </div>
          <div class="adm-field">
            <label class="adm-label">元信息 (meta)</label>
            <input class="adm-input" data-field="meta" type="text" value="${escapeHtml(item.meta)}" />
          </div>
        </div>
        <div class="adm-field">
          <label class="adm-label">核心引文 (quote)</label>
          <textarea class="adm-input adm-textarea" rows="3" data-field="quote">${escapeHtml(item.quote)}</textarea>
        </div>
        <div class="adm-field adm-field--mb0">
          <label class="adm-label">缺口与研判 (gap) <span class="adm-optional-tag">选填</span></label>
          <textarea class="adm-input adm-textarea" rows="2" data-field="gap" placeholder="选填：可留空，或补充客观未公开项与工程边界">${escapeHtml(item.gap || "")}</textarea>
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
        if (el.dataset.field === "match") {
          el.addEventListener("change", () => {
            const hit = matchReport(el.value);
            const badge = card.querySelector(".adm-match-badge");
            badge.textContent = hit ? "命中：" + hit.title : "match 未命中";
            badge.title = badge.textContent;
            badge.classList.toggle("adm-badge--ok", Boolean(hit));
            badge.classList.toggle("adm-badge--warn", !hit);
            renderPicker();
            renderDepthPanel(mergedReports());
          });
        }
      });
      card.querySelector('[data-remove="1"]')?.addEventListener("click", () => {
        state.featured.splice(idx, 1);
        renderFeaturedList();
        renderPicker();
        renderDepthPanel(mergedReports());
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
    renderDepthPanel(mergedReports());
    setStatus(
      "adm-featured-status",
      `${res.mode === "remote" ? "后端数据" : res.message || "本地数据"} · ${nowClock()}`
    );
  }

  async function pushFeatured() {
    clearInvalidIn($("adm-featured"));
    if (!state.featured.length) {
      const msg = "至少从左侧报告库勾选 1 条报告后再推送。";
      setStatus("adm-featured-status", "至少选择 1 条", true);
      feedback("featured", "error", "无法推送重点深析", msg);
      return;
    }
    if (state.featured.length > 4) {
      const msg = "重点深析最多允许 4 条，请先移除多余条目。";
      setStatus("adm-featured-status", "重点深析最多 4 条", true);
      feedback("featured", "error", "超出数量上限", msg);
      return;
    }
    const cards = document.querySelectorAll(".adm-featured-item");
    const requiredLabels = {
      brand: "展示标题 (brand)",
      tab: "分类标签 (tab)",
      match: "匹配键 (match)",
      meta: "元信息 (meta)",
      quote: "核心引文 (quote)",
    };
    for (const [idx, item] of state.featured.entries()) {
      const card = cards[idx];
      for (const [field, label] of Object.entries(requiredLabels)) {
        if (!String(item[field] || "").trim()) {
          const msg = `第 ${idx + 1} 条缺少必填项「${label}」`;
          setStatus("adm-featured-status", msg, true);
          markInvalid(card?.querySelector(`[data-field="${field}"]`), "featured", "重点深析校验未通过", msg);
          return;
        }
      }
      if (!matchReport(item.match)) {
        const msg = `第 ${idx + 1} 条的 match「${item.match}」未命中任何已发布报告`;
        setStatus("adm-featured-status", msg, true);
        markInvalid(card?.querySelector('[data-field="match"]'), "featured", "匹配键未命中", msg);
        return;
      }
    }
    const mode = $("adm-featured-mode").value;
    const items = state.featured.map((item, idx) =>
      Object.assign({}, item, {
        num: String(idx + 1).padStart(2, "0"),
        gap: String(item.gap || "").trim(),
      })
    );
    const btn = $("adm-featured-push");
    const origText = btn ? btn.textContent : "";
    if (btn) {
      btn.textContent = "推送中…";
      btn.setAttribute("aria-busy", "true");
    }
    const res = await window.AdminAPI.pushFeatured(items, mode).finally(() => {
      if (btn) {
        btn.textContent = origText;
        btn.removeAttribute("aria-busy");
      }
    });
    if (!res.ok) {
      setStatus("adm-featured-status", res.message || "推送失败", true);
      feedback("featured", "error", "重点深析推送失败", res.message || "后端拒绝了本次推送，请检查表单或令牌。");
      return;
    }
    if (res.mode === "remote") {
      setStatus("adm-featured-status", `已推送 · ${nowClock()}`);
      feedback("featured", "success", `重点深析已推送（${items.length} 条）`, `模式：${mode === "replace" ? "整批替换" : "追加更新"}，首页轮播已同步刷新。`);
    } else {
      setStatus("adm-featured-status", `${res.message} · ${nowClock()}`);
      feedback("featured", "warn", "已保存到本地草稿（未发布到线上）", "当前未连接后台令牌，连接后台后点击推送才会更新首页。");
    }
    await loadFeatured();
  }

  /* ------------------------------ 4. 发布新文章 ------------------------------ */

  async function submitPush(event) {
    event.preventDefault();
    clearInvalidIn($("adm-push-form"));
    const report = {
      title: ($("adm-push-title").value || "").trim(),
      date: ($("adm-push-date").value || "").trim(),
      category: ($("adm-push-category").value || "").trim() || "技术洞察",
      track: $("adm-push-track").value,
      filename: ($("adm-push-filename").value || "").trim(),
      summary: ($("adm-push-summary").value || "").trim(),
      content: $("adm-push-content").value,
    };

    if (!report.title) {
      setStatus("adm-push-status", "文章标题不能为空", true);
      return markInvalid($("adm-push-title"), "push", "请填写文章标题", "标题为必填项。");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(report.date)) {
      setStatus("adm-push-status", "日期必须为 YYYY-MM-DD", true);
      return markInvalid($("adm-push-date"), "push", "发布日期格式不正确", "请使用 YYYY-MM-DD 格式。");
    }
    if (!TRACKS.includes(report.track)) {
      setStatus("adm-push-status", "赛道参数非法", true);
      return markInvalid($("adm-push-track"), "push", "所属赛道无效", "请从下拉列表中选择合法赛道。");
    }
    if (!report.filename || !report.filename.endsWith(".md") || report.filename.includes("..")) {
      setStatus("adm-push-status", "文件名格式非法", true);
      return markInvalid($("adm-push-filename"), "push", "Markdown 文件名不正确", "文件名需以 .md 结尾且不含 .. 路径穿越符。");
    }
    if (!report.content.trim()) {
      setStatus("adm-push-status", "正文不能为空", true);
      return markInvalid($("adm-push-content"), "push", "请填写 Markdown 正文", "正文内容不能为空。");
    }

    const btn = $("adm-push-submit");
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "发布中…";
    btn.setAttribute("aria-busy", "true");
    const res = await window.AdminAPI.publishReport(report).finally(() => {
      btn.disabled = false;
      btn.textContent = origText;
      btn.removeAttribute("aria-busy");
    });
    if (!res.ok) {
      setStatus("adm-push-status", res.message || "推送失败", true);
      feedback("push", "error", "文章发布失败", res.message || "请检查文件名是否重复或正文格式是否正确。");
      return;
    }
    if (res.mode === "remote") {
      setStatus("adm-push-status", `已落盘并通过构建校验 · ${nowClock()}`);
      feedback("push", "success", `《${report.title}》已发布上线`, `文件 ${report.filename} 已落盘并通过索引构建校验。`);
      await Promise.all([loadOverview(), loadPickerSource()]);
    } else {
      setStatus("adm-push-status", `${res.message} · ${nowClock()}`);
      feedback("push", "warn", "已保存到本地草稿（未发布到线上）", res.message || "连接后台后提交才会真正落盘发布。");
    }
  }

  async function loadPickerSource() {
    const res = await window.AdminAPI.getReports();
    state.reports = Array.isArray(res.data) ? res.data : [];
    renderPicker();
    renderDashboard();
    await window.ArticleEditor.setReports(state.reports, res.mode === "remote");
  }

  /* ------------------------------ 5. 订阅队列 ------------------------------ */

  function renderQueue() {
    const list = $("adm-queue-list");
    const summary = $("adm-queue-summary");
    const items = state.queue.items || [];

    if (summary) {
      const research = items.filter((i) => (i.type || "专题研究") === "专题研究").length;
      const follow = items.filter((i) => i.type === "专题跟进").length;
      summary.innerHTML = `
        <div class="adm-summary-chip"><span>队列总数</span><strong>${items.length}</strong></div>
        <div class="adm-summary-chip"><span>专题研究</span><strong>${research}</strong></div>
        <div class="adm-summary-chip"><span>专题跟进</span><strong>${follow}</strong></div>
      `;
    }

    if (!list) return;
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
      : '<li class="adm-empty">当前订阅队列为空。</li>';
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
    renderDashboard();
    setStatus(
      "adm-queue-status",
      `${res.mode === "remote" ? "服务端队列" : "本机队列"} · ${state.queue.items.length} 条 · ${nowClock()}`
    );
  }

  async function clearQueue() {
    if (!state.queue.items?.length) return;
    if (!window.confirm(`确认清除当前列表中的 ${state.queue.items.length} 条订阅？`)) return;
    const count = state.queue.items.length;
    const res = await window.AdminAPI.clearSubscriptionQueue(state.queue);
    if (!res.ok) {
      await loadQueue();
      setStatus("adm-queue-status", res.message, true);
      feedback("queue", "error", "清空订阅队列失败", res.message || "请刷新列表后核对。");
      return;
    }
    state.queue = { exportedAt: new Date().toISOString(), type: "subscription_queue", items: [] };
    renderQueue();
    feedback("queue", res.mode === "remote" ? "success" : "warn", `已清除 ${count} 条订阅记录`, res.mode === "remote" ? "服务端队列已清空。" : "仅清空本地浏览器缓存。");
    await Promise.all([loadQueue(), loadOverview()]);
  }

  /* ------------------------------ 6. 系统反馈 ------------------------------ */

  function renderSystemFeedback() {
    const list = $("adm-feedback-list");
    const summary = $("adm-feedback-summary");
    const items = state.feedback.items || [];

    if (summary) {
      const counts = {};
      items.forEach((i) => {
        const k = i.category || "功能建议";
        counts[k] = (counts[k] || 0) + 1;
      });
      summary.innerHTML = [
        `<div class="adm-summary-chip"><span>反馈总数</span><strong>${items.length}</strong></div>`,
        ...FEEDBACK_CATS.map(
          (cat) => `<div class="adm-summary-chip"><span>${escapeHtml(cat)}</span><strong>${counts[cat] || 0}</strong></div>`
        ),
      ].join("");
    }

    if (!list) return;
    list.innerHTML = items.length
      ? items
          .map(
            (item) => `
      <li class="adm-queue-item adm-feedback-item">
        <div class="adm-feedback-body">
          <div class="adm-feedback-head">
            <span class="adm-queue-tag">${escapeHtml(item.category || "功能建议")}</span>
            ${item.contact ? `<span class="adm-feedback-contact">${escapeHtml(item.contact)}</span>` : ""}
            <span class="adm-queue-meta">${escapeHtml(item.createdAt || "")}</span>
          </div>
          <p class="adm-feedback-content">${escapeHtml(item.content)}</p>
        </div>
        <button type="button" class="adm-icon-btn adm-icon-btn--danger adm-feedback-remove" data-delete-fb-id="${escapeHtml(item.id)}" aria-label="删除反馈" title="删除">×</button>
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
          feedback("feedback", "error", "删除反馈失败", res.message || "请检查后端连接后重试。");
          return;
        }
        feedback("feedback", res.mode === "remote" ? "success" : "warn", "已删除 1 条系统反馈");
        await Promise.all([loadSystemFeedback(), loadOverview()]);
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
    renderDashboard();
    setStatus(
      "adm-feedback-status",
      `${res.mode === "remote" ? "服务端反馈" : "本机反馈"} · ${state.feedback.items.length} 条 · ${nowClock()}`
    );
  }

  async function clearSystemFeedback() {
    if (!state.feedback.items?.length) return;
    if (!window.confirm(`确认清除当前列表中的 ${state.feedback.items.length} 条系统反馈？`)) return;
    const count = state.feedback.items.length;
    const res = await window.AdminAPI.clearSystemFeedback(state.feedback);
    if (!res.ok) {
      await loadSystemFeedback();
      setStatus("adm-feedback-status", res.message, true);
      feedback("feedback", "error", "清空系统反馈失败", res.message || "请刷新列表后核对。");
      return;
    }
    state.feedback = { exportedAt: new Date().toISOString(), type: "system_feedback", items: [] };
    renderSystemFeedback();
    feedback("feedback", res.mode === "remote" ? "success" : "warn", `已清除 ${count} 条系统反馈`, res.mode === "remote" ? "服务端反馈列表已清空。" : "仅清空本地浏览器缓存。");
    await Promise.all([loadSystemFeedback(), loadOverview()]);
  }

  /* ------------------------------ 7. 索引安全文章删除弹窗 ------------------------------ */

  const deleteModalState = {
    reportId: null,
    impact: null,
    busy: false,
  };

  function closeDeleteModal() {
    if (deleteModalState.busy) return;
    const modal = $("adm-delete-modal");
    if (modal) modal.hidden = true;
    deleteModalState.reportId = null;
    deleteModalState.impact = null;
  }

  function updateDeleteConfirmState() {
    const confirmBtn = $("adm-del-confirm");
    const impact = deleteModalState.impact;
    if (!confirmBtn) return;
    if (!impact || !impact.canDelete || deleteModalState.busy) {
      confirmBtn.disabled = true;
      return;
    }
    if (impact.featuredRefs && impact.featuredRefs.length > 0) {
      const check = $("adm-del-cleanup-featured");
      confirmBtn.disabled = !(check && check.checked);
      return;
    }
    confirmBtn.disabled = false;
  }

  function renderDeleteImpactModal(impact) {
    const body = $("adm-del-body");
    if (!body) return;
    const blocks = [];

    blocks.push(`
      <div class="adm-del-target">
        <strong>${escapeHtml(impact.title)}</strong>
        <small>${escapeHtml(impact.filename)} · ${escapeHtml(impact.date)}${impact.priority ? " · " + escapeHtml(impact.priority) : ""}</small>
      </div>
    `);

    if (impact.blockers && impact.blockers.length > 0) {
      const hasMetrics = impact.blockers.some((b) => b.code === "referenced_by_daily_metrics");
      const hasFeaturedLast = impact.blockers.some((b) => b.code === "referenced_by_featured_last");
      blocks.push(`
        <div class="adm-impact-box adm-impact-blocker">
          <strong>无法直接删除（存在必须先解除的索引引用）</strong>
          <ul>
            ${impact.blockers.map((b) => `<li>${escapeHtml(b.message)}</li>`).join("")}
          </ul>
          <div class="adm-impact-jump">
            ${hasMetrics ? '<button type="button" class="adm-btn adm-btn--ghost adm-btn--xs" data-del-jump="adm-metrics">前往首页关键数字 →</button>' : ""}
            ${hasFeaturedLast ? '<button type="button" class="adm-btn adm-btn--ghost adm-btn--xs" data-del-jump="adm-featured">前往重点深析推送 →</button>' : ""}
          </div>
        </div>
      `);
    }

    if (impact.canCleanupFeatured && impact.featuredRefs?.length) {
      blocks.push(`
        <div class="adm-impact-box adm-impact-warn">
          <strong>首页「重点深析」正在引用此文章（${impact.featuredRefs.length} 条）</strong>
          <ul>
            ${impact.featuredRefs.map((f) => `<li>#${escapeHtml(f.num)} ${escapeHtml(f.brand)}（match: ${escapeHtml(f.match)}）</li>`).join("")}
          </ul>
          <label class="adm-impact-check">
            <input type="checkbox" id="adm-del-cleanup-featured" />
            <span>我确认同步从「重点深析」移除上述条目，并自动将剩余 ${impact.featuredRemainingCount} 条重新编号。</span>
          </label>
        </div>
      `);
    }

    if (impact.bulletinEventRefs?.length) {
      blocks.push(`
        <div class="adm-impact-box adm-impact-info">
          <strong>周期日报/周报事件联动（${impact.bulletinEventRefs.length} 篇）</strong>
          <span>删除后，对应简报中的「阅读全文」按钮会自动隐藏，不会出现死链：</span>
          <ul>
            ${impact.bulletinEventRefs.map((r) => `<li>${escapeHtml(r.title)}（${escapeHtml(r.date)}）</li>`).join("")}
          </ul>
        </div>
      `);
    }

    if (impact.markdownLinkRefs?.length) {
      blocks.push(`
        <div class="adm-impact-box adm-impact-warn">
          <strong>其他文章正文可能直接引用了该文件名或链接（${impact.markdownLinkRefs.length} 篇）</strong>
          <ul>
            ${impact.markdownLinkRefs.slice(0, 6).map((r) => `<li>${escapeHtml(r.title)}（${escapeHtml(r.date)}）</li>`).join("")}
          </ul>
        </div>
      `);
    }

    const db = impact.dbStats || { views: 0, up: 0, down: 0 };
    const figNote = impact.orphanFigures?.length ? `，以及 ${impact.orphanFigures.length} 个仅本文使用的 SVG 图表` : "";
    blocks.push(`
      <div class="adm-impact-box ${impact.canDelete ? "adm-impact-ok" : "adm-impact-info"}">
        <strong>将同步清理的索引与数据</strong>
        <ul>
          <li>移除 Markdown 原稿与对应的 <code>.meta.json</code>${escapeHtml(figNote)}（保留同目录其他文件）。</li>
          <li>同步更新 <code>reports.json</code>、<code>reports.js</code>、<code>reports_index.json</code>、删除分片正文 JSON。</li>
          <li>清理 <code>reports_manifest.json</code> 中的 <code>publishedDates</code> 与 <code>overrides</code> 登记。</li>
          <li>清除统计数据库记录：访问量 <strong>${fmtInt(db.views)}</strong> 条、赞 <strong>${fmtInt(db.up)}</strong> 条、踩 <strong>${fmtInt(db.down)}</strong> 条。</li>
        </ul>
      </div>
    `);

    body.innerHTML = blocks.join("");

    body.querySelectorAll("[data-del-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetTab = btn.dataset.delJump;
        closeDeleteModal();
        switchTab(targetTab);
      });
    });

    const check = $("adm-del-cleanup-featured");
    if (check) {
      check.addEventListener("change", updateDeleteConfirmState);
    }
    updateDeleteConfirmState();
  }

  async function openDeleteModal(reportId) {
    if (!reportId) return;
    if (!state.connected) {
      toast("warn", "请先连接管理后台", "在右上角输入管理员令牌并点击「连接后台」后才能删除文章。");
      return;
    }
    const modal = $("adm-delete-modal");
    const body = $("adm-del-body");
    const confirmBtn = $("adm-del-confirm");
    if (!modal || !body || !confirmBtn) return;

    deleteModalState.reportId = reportId;
    deleteModalState.impact = null;
    deleteModalState.busy = false;
    confirmBtn.disabled = true;
    confirmBtn.textContent = "确认永久删除";
    body.innerHTML = '<p class="adm-empty">正在扫描索引、首页配置与跨文章引用关系…</p>';
    modal.hidden = false;

    const res = await window.AdminAPI.getDeleteImpact(reportId);
    if (!res.ok || !res.data) {
      body.innerHTML = `<div class="adm-impact-box adm-impact-blocker"><strong>影响评估失败</strong><span>${escapeHtml(res.message || "无法获取文章依赖关系，已禁止删除。")}</span></div>`;
      toast("error", "无法评估删除影响", res.message || "请检查后端服务状态。");
      return;
    }
    deleteModalState.impact = res.data;
    renderDeleteImpactModal(res.data);
  }

  async function confirmDeleteArticle() {
    const impact = deleteModalState.impact;
    if (!impact || !impact.canDelete || deleteModalState.busy) return;
    const cleanupChecked = Boolean($("adm-del-cleanup-featured")?.checked);
    if (impact.featuredRefs?.length && !cleanupChecked) {
      toast("warn", "请先勾选同步移除重点深析", "勾选确认框后即可继续删除。");
      return;
    }

    const confirmBtn = $("adm-del-confirm");
    deleteModalState.busy = true;
    confirmBtn.disabled = true;
    confirmBtn.textContent = "删除中…";
    confirmBtn.setAttribute("aria-busy", "true");

    try {
      const res = await window.AdminAPI.deleteArticle(impact.id, impact.revision, cleanupChecked);
      if (!res.ok) {
        toast("error", "删除文章失败", res.message || "已保留原稿与所有索引。");
        if (res.data && res.data.blockers) {
          deleteModalState.impact = res.data;
          renderDeleteImpactModal(res.data);
        }
        return;
      }
      const d = res.data || {};
      deleteModalState.busy = false;
      closeDeleteModal();
      const extra = d.cleanedFeatured ? `，并同步移除 ${d.cleanedFeatured} 条重点深析` : "";
      toast("success", `已永久删除《${d.title || impact.title}》`, `剩余 ${d.totalReports} 篇报告${extra}，全部索引已同步。`);
      if (state.activeTab === "adm-articles") {
        feedback("article", "success", `已删除《${d.title || impact.title}》`, `全部索引已更新（剩余 ${d.totalReports} 篇）。`, { silentToast: true });
      }
      await Promise.all([loadPickerSource(), loadOverview(), loadFeatured(), loadMetrics()]);
    } finally {
      deleteModalState.busy = false;
      confirmBtn.textContent = "确认永久删除";
      confirmBtn.removeAttribute("aria-busy");
      updateDeleteConfirmState();
    }
  }

  window.AdminUI = {
    toast,
    feedback,
    clearFeedback,
    openDeleteModal,
  };

  /* ------------------------------ 初始化与事件绑定 ------------------------------ */

  async function refreshAll() {
    await loadPickerSource();
    await Promise.all([loadOverview(), loadMetrics(), loadFeatured(), loadQueue(), loadSystemFeedback()]);
  }

  function bindAction(button, action, busyText) {
    if (!button) return;
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      const origText = button.textContent;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      if (busyText) button.textContent = busyText;
      try {
        await action();
      } finally {
        button.disabled = false;
        button.removeAttribute("aria-busy");
        if (busyText) button.textContent = origText;
      }
    });
  }

  function initNavigation() {
    document.querySelectorAll(".adm-nav-item").forEach((link) => {
      link.addEventListener("click", (e) => {
        const tab = link.dataset.tab;
        if (!tab) return;
        e.preventDefault();
        switchTab(tab);
      });
    });

    document.querySelectorAll(".adm-kpi-card[data-jump-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.jumpTab));
    });

    window.addEventListener("hashchange", () => {
      const hashTab = (window.location.hash || "").replace(/^#/, "");
      if (TAB_TITLES[hashTab]) switchTab(hashTab, false);
    });

    const initialTab = (window.location.hash || "").replace(/^#/, "");
    switchTab(TAB_TITLES[initialTab] ? initialTab : "adm-overview", false);
  }

  function initDashboardControls() {
    document.querySelectorAll("[data-trend-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.trendMode = btn.dataset.trendMode;
        renderTrendChart(mergedReports(), state.stats);
      });
    });

    document.querySelectorAll("[data-donut-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.donutMode = btn.dataset.donutMode;
        renderDonutChart(mergedReports());
      });
    });

    document.querySelectorAll("[data-rank-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.rankMode = btn.dataset.rankMode;
        renderRankingChart(mergedReports());
      });
    });

    $("adm-table-search")?.addEventListener("input", (e) => {
      state.tableFilter.q = e.target.value;
      renderOverviewTable(mergedReports());
    });
    $("adm-table-track")?.addEventListener("change", (e) => {
      state.tableFilter.track = e.target.value;
      renderOverviewTable(mergedReports());
    });
    $("adm-table-priority")?.addEventListener("change", (e) => {
      state.tableFilter.priority = e.target.value;
      renderOverviewTable(mergedReports());
    });
    $("adm-table-sort")?.addEventListener("change", (e) => {
      state.tableFilter.sort = e.target.value;
      renderOverviewTable(mergedReports());
    });
  }

  function initToken() {
    const input = $("adm-token-input");
    const save = $("adm-token-save");
    if (!input || !save) return;
    input.value = window.AdminAPI.config.token;
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") save.click();
    });
    bindAction(save, async () => {
      window.AdminAPI.config.token = input.value.trim();
      const res = await window.AdminAPI.getStats();
      if (res.ok && res.mode === "remote") {
        setStatus("adm-token-status", `已连接 · ${nowClock()}`);
        toast("success", "已连接管理后台", "现在可实时查看浏览数据、发布修改或安全删除文章。");
      } else if (!res.ok && res.error) {
        setStatus("adm-token-status", res.message || "连接失败", true);
        toast("error", "管理员令牌验证失败", res.message || "请检查令牌是否正确。");
      } else if (window.AdminAPI.config.token) {
        setStatus("adm-token-status", "后端未启动或不可达", true);
        toast("error", "连接后端失败", "后端服务未启动或网络不可达。");
      } else {
        setStatus("adm-token-status", "未配置令牌，本地预览");
        toast("info", "已切换为本地预览模式", "未填写管理员令牌。");
      }
      await refreshAll();
    }, "连接中…");
  }

  function init() {
    initNavigation();
    initDashboardControls();
    initToken();
    $("adm-del-close")?.addEventListener("click", closeDeleteModal);
    $("adm-del-cancel")?.addEventListener("click", closeDeleteModal);
    $("adm-del-confirm")?.addEventListener("click", confirmDeleteArticle);
    $("adm-delete-modal")?.addEventListener("click", (e) => {
      if (e.target === $("adm-delete-modal")) closeDeleteModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && $("adm-delete-modal") && !$("adm-delete-modal").hidden) {
        closeDeleteModal();
      }
    });
    bindAction($("adm-refresh-all"), async () => {
      await refreshAll();
      toast("info", "数据已刷新", nowClock());
    }, "刷新中…");
    window.ArticleEditor.init(async () => {
      await Promise.all([loadPickerSource(), loadOverview()]);
    });
    bindAction($("adm-metrics-save"), saveMetrics, "保存中…");
    bindAction($("adm-metrics-reset"), resetMetrics, "载入中…");
    $("adm-metrics-export")?.addEventListener("click", () => {
      window.AdminAPI.exportJSON("daily_metrics.json", metricsPayloadFromForm());
      toast("info", "已导出 daily_metrics.json");
    });
    $("adm-featured-push")?.addEventListener("click", pushFeatured);
    $("adm-featured-export")?.addEventListener("click", () => {
      window.AdminAPI.exportJSON("featured_deep_dives.json", {
        updatedAt: new Date().toISOString().slice(0, 10),
        items: state.featured,
      });
      toast("info", "已导出 featured_deep_dives.json");
    });
    $("adm-picker-search")?.addEventListener("input", renderPicker);
    $("adm-push-form")?.addEventListener("submit", submitPush);
    $("adm-queue-export")?.addEventListener("click", () => {
      window.AdminAPI.exportJSON("subscription_queue.json", {
        exportedAt: state.queue.exportedAt || new Date().toISOString(),
        type: "subscription_queue",
        items: state.queue.items || [],
      });
      toast("info", "已导出 subscription_queue.json");
    });
    bindAction($("adm-queue-clear"), clearQueue, "清空中…");
    $("adm-feedback-export")?.addEventListener("click", () => {
      window.AdminAPI.exportJSON("system_feedback.json", {
        exportedAt: state.feedback.exportedAt || new Date().toISOString(),
        type: "system_feedback",
        items: state.feedback.items || [],
      });
      toast("info", "已导出 system_feedback.json");
    });
    bindAction($("adm-feedback-clear"), clearSystemFeedback, "清空中…");
    refreshAll();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
