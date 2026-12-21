/* ==========================================================================
   DC INSIGHT — Digital Cockpit Bot Knowledge Base & Poetic Motion Engine
   ========================================================================== */

(function () {
  "use strict";

  let DATA = window.__DC_REPORTS__ || { reports: [], dates: [], totalReports: 0, generatedAt: "2026-12-15" };
  let REPORTS = DATA.reports || [];
  const QUEUE_STORAGE_KEY = "dc_subscription_queue_v1";
  const ARCHIVE_PAGE_SIZE = 8;

  // Fallback metrics & featured deep-dives (overridden by live fetch of JSON interfaces on HTTP)
  let DAILY_METRICS = window.__DC_DAILY_METRICS__ || {
    date: DATA.generatedAt || "2026-12-15",
    items: [],
  };

  let FEATURED =
    (window.__DC_FEATURED__ && Array.isArray(window.__DC_FEATURED__.items) && window.__DC_FEATURED__.items) || [];

  // Track labels
  const TRACKS = [
    { id: "all", label: "全部" },
    { id: "daily", label: "周期简讯" },
    { id: "soc", label: "芯片与舱驾" },
    { id: "ai", label: "端侧与大模型" },
    { id: "os", label: "OS与中间件" },
    { id: "oem", label: "整车与OTA" },
    { id: "health", label: "车载健康" },
  ];

  let activeTrack = "all";
  let searchQuery = "";
  let archivePage = 1;
  let activeFeatured = 0;
  let currentReportId = null;
  let lastPortalScrollY = 0;
  let hasRoutedOnce = false;

  // Helpers
  function findReportByMatch(keyword) {
    if (!keyword) return REPORTS[0];
    return (
      REPORTS.find(
        (r) =>
          r.id === keyword ||
          r.filename.includes(keyword) ||
          r.title.includes(keyword) ||
          r.relPath.includes(keyword)
      ) || REPORTS[0]
    );
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderUpdatedBadge(dateStr = "", compact = false) {
    const cleanDate = String(dateStr || "").trim();
    const label = !compact && /^\d{4}-\d{2}-\d{2}$/.test(cleanDate)
      ? `UPDATED ${cleanDate.slice(5)}`
      : "UPDATED";
    const titleText = cleanDate ? `已按最新资料更新 · ${cleanDate}` : "已按最新资料更新";
    return `<span class="updated-badge${compact ? " updated-badge--compact" : ""}" title="${escapeHtml(titleText)}"><svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72" /><path d="M13.5 2.75v2.75h-2.75" /></svg><span class="updated-badge-text">${escapeHtml(label)}</span></span>`;
  }

  /* ========================================================================
     1. EXACT 1:1 POETIC 4-LAYER STACKED WIPE (Black -> #221fc3 -> #4744e6 -> #6c69ff)
     ======================================================================== */
  let sweepTimers = [];

  function clearSweepTimers() {
    sweepTimers.forEach((id) => clearTimeout(id));
    sweepTimers = [];
  }

  function playBlueSweep(options = false) {
    const opts =
      typeof options === "boolean"
        ? { withLogo: options, quick: false, readerTone: false, blackHoldMs: options ? 1200 : 220 }
        : { withLogo: false, quick: false, readerTone: false, blackHoldMs: 220, ...options };
    const el = document.getElementById("intro-preloader");
    const logoWrap = document.getElementById("wipe-logo-wrap");
    if (!el) return;

    clearSweepTimers();
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.classList.remove("is-active", "is-assembling", "is-revealing", "is-quick", "is-reader-tone");
      document.body.style.overflow = "";
      return;
    }

    el.classList.remove("is-active", "is-assembling", "is-revealing", "is-quick", "is-reader-tone");
    void el.offsetWidth;

    if (logoWrap) logoWrap.classList.toggle("is-hidden", !opts.withLogo);
    if (opts.quick) el.classList.add("is-quick");
    if (opts.readerTone) el.classList.add("is-reader-tone");
    el.classList.add("is-active");
    document.body.style.overflow = "hidden";

    const startReveal = () => {
      el.classList.remove("is-assembling");
      el.classList.add("is-revealing");
      // Last layer (#6c69ff): 240ms delay + 720ms duration = 960ms
      sweepTimers.push(
        setTimeout(() => {
          el.classList.remove("is-active", "is-revealing", "is-quick", "is-reader-tone");
          document.body.style.overflow = "";
        }, 1000)
      );
    };

    if (opts.withLogo) {
      el.classList.add("is-assembling");
      sweepTimers.push(setTimeout(startReveal, opts.blackHoldMs));
    } else if (opts.blackHoldMs > 0) {
      sweepTimers.push(setTimeout(startReveal, opts.blackHoldMs));
    } else {
      startReveal();
    }
  }

  function initPreloader() {
    // Report view triggers its own short-black blue sweep inside showReader()
    if (window.location.hash.startsWith("#/report/")) return;
    const isPortal = window.location.hash !== "#/bot";
    playBlueSweep({ withLogo: isPortal, blackHoldMs: isPortal ? 1200 : 220 });
  }

  /* ========================================================================
     2. SMART STICKY HEADER (hide on scroll down, reveal on scroll up)
     ======================================================================== */
  function initSmartHeader() {
    const header = document.getElementById("site-header");
    let lastY = window.scrollY;
    let ticking = false;

    const update = () => {
      const y = window.scrollY;
      header.classList.toggle("is-scrolled", y > 16);
      if (y > 140 && y > lastY + 4) {
        header.classList.add("is-hidden");
      } else if (y < lastY - 4 || y <= 80) {
        header.classList.remove("is-hidden");
      }
      lastY = y;
      ticking = false;
    };

    window.addEventListener(
      "scroll",
      () => {
        if (!ticking) {
          requestAnimationFrame(update);
          ticking = true;
        }
      },
      { passive: true }
    );

    const drawer = document.getElementById("mobile-drawer");
    const openBtn = document.getElementById("btn-mobile-menu");
    const closeBtn = document.getElementById("btn-mobile-close");
    if (openBtn && drawer) {
      openBtn.addEventListener("click", () => (drawer.hidden = false));
      closeBtn?.addEventListener("click", () => (drawer.hidden = true));
      drawer.querySelector(".mobile-drawer-backdrop")?.addEventListener("click", () => (drawer.hidden = true));
      drawer.querySelectorAll("[data-mobile-nav]").forEach((a) =>
        a.addEventListener("click", () => (drawer.hidden = true))
      );
    }
  }

  /* ========================================================================
     3. SELF-UPDATING 4 KEY METRIC CARDS (data/daily_metrics.json)
     ======================================================================== */
  function renderMotif(type) {
    if (type === "ring") {
      return `<div class="motif-ring"></div>`;
    }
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
    return `<div class="motif-frame">DC BOT</div>`;
  }

  function renderMetrics(metricsPayload) {
    const grid = document.getElementById("metrics-grid");
    if (!grid) return;

    const items = (metricsPayload && Array.isArray(metricsPayload.items) ? metricsPayload.items : []).slice(0, 4);
    const defaultMotifs = ["ring", "grid", "bars", "frame"];

    const complete = items.length === 4;
    grid.closest(".metrics-section").hidden = !complete;
    const sync = document.getElementById("metrics-sync-badge");
    if (sync) {
      sync.hidden = !complete;
      if (sync.previousElementSibling) sync.previousElementSibling.hidden = !complete;
    }
    if (!complete) {
      grid.replaceChildren();
      return;
    }
    if (metricsPayload?.date) {
      const badge = document.getElementById("metrics-sync-badge");
      if (badge) badge.textContent = `daily_metrics.json · ${metricsPayload.date}`;
    }

    grid.innerHTML = items
      .map(
        (m, idx) => `
      <button type="button" class="metric-card" data-metric-idx="${idx}">
        <span class="corner-pixel corner-pixel--bottom" aria-hidden="true"></span>
        <div class="metric-numeral scroll-reveal-text" data-reveal-text data-reveal-mode="light" data-reveal-split="char">${escapeHtml(m.value || "-")}</div>
        <div class="metric-visual">${renderMotif(m.motif || defaultMotifs[idx % 4])}</div>
        <div class="metric-footer">
          <div class="metric-label">${escapeHtml(m.label || "")}</div>
          <div class="metric-sub">${escapeHtml(m.sub || "")}</div>
        </div>
      </button>
    `
      )
      .join("");

    // Register newly rendered metric numerals into the scroll-scrubbed blue-wave reveal
    grid.querySelectorAll(".metric-numeral").forEach((numEl) => {
      rebuildScrollRevealGroup(numEl);
    });

    grid.querySelectorAll(".metric-card").forEach((card) => {
      card.addEventListener("click", () => {
        const m = items[Number(card.dataset.metricIdx)];
        const report = findReportByMatch(m.reportMatch || m.reportId || m.match || "");
        if (report) openReport(report.id);
      });
    });
  }

  async function loadDailyMetrics() {
    renderMetrics(DAILY_METRICS);
    if (window.location.protocol === "file:") return;
    try {
      const res = await fetch("data/daily_metrics.json", { cache: "no-store" });
      if (!res.ok) return;
      const fresh = await res.json();
      if (fresh && Array.isArray(fresh.items) && fresh.items.length === 4) {
        DAILY_METRICS = fresh;
        renderMetrics(DAILY_METRICS);
      }
    } catch (_) {
      // Fallback silently to window.__DC_DAILY_METRICS__
    }
  }

  /* ========================================================================
     4. WORD-BY-WORD BLUE-WAVE SCROLL-SCRUBBED REVEAL (Poetic signature)
        Unrevealed: muted ink -> Active wave: #221fc3 / #6c69ff -> Settled: solid ink
     ======================================================================== */
  let revealGroups = [];

  function tokenizeRevealElement(el) {
    const mode = el.dataset.revealMode === "dark" ? "dark" : "light";
    const text = el.textContent.trim().replace(/\s+/g, " ");
    const tokens =
      el.dataset.revealSplit === "char"
        ? Array.from(text)
        : text.match(/[A-Za-z0-9.\-+%]+|\s+|.{1}/g) || [text];
    el.innerHTML = tokens
      .map((t) => {
        if (/^\s+$/.test(t)) return " ";
        return `<span class="reveal-word">${escapeHtml(t)}</span>`;
      })
      .join("");
    return {
      el,
      mode,
      words: Array.from(el.querySelectorAll(".reveal-word")),
    };
  }

  function updateScrollReveal() {
    const vh = window.innerHeight || 800;
    const scrollBottomGap = Math.max(0, document.documentElement.scrollHeight - (window.scrollY + vh));
    revealGroups.forEach(({ el, mode, words }) => {
      const rect = el.getBoundingClientRect();
      const start = vh * 0.98;
      const end = vh * 0.48;
      let raw = (start - rect.top) / Math.max(140, start - end);
      if (el.classList.contains("metric-numeral") && rect.top < vh * 0.88) {
        raw = 1;
      }
      // Ensure bottom-most elements still finish cleanly when scrolled to page bottom
      if (scrollBottomGap < 80 && rect.top < vh * 0.85) {
        raw = Math.max(raw, 1 - scrollBottomGap / 80);
      }
      const progress = Math.max(0, Math.min(1, raw));
      const total = Math.max(1, words.length);

      words.forEach((w, i) => {
        const wordStart = (i / total) * 0.72;
        const local = (progress - wordStart) / 0.28;

        if (local <= 0) {
          w.style.opacity = mode === "dark" ? "0.24" : "0.36";
          w.style.color = mode === "dark" ? "#ffffff" : "#050b27";
        } else if (local < 0.62) {
          // Active rolling NIO cyan wave
          w.style.opacity = "1";
          w.style.color = mode === "dark" ? "#00d2d2" : "#00959a";
        } else {
          // Settled crisp ink
          w.style.opacity = "1";
          w.style.color = mode === "dark" ? "#ffffff" : "#050b27";
        }
      });
    });
  }

  function rebuildScrollRevealGroup(el) {
    if (!el) return;
    const idx = revealGroups.findIndex((g) => g.el === el);
    const group = tokenizeRevealElement(el);
    if (idx >= 0) {
      revealGroups[idx] = group;
    } else {
      revealGroups.push(group);
    }
    updateScrollReveal();
  }

  function initScrollReveal() {
    const targets = Array.from(document.querySelectorAll("[data-reveal-text]"));
    revealGroups = targets.map(tokenizeRevealElement);

    window.addEventListener("scroll", () => requestAnimationFrame(updateScrollReveal), { passive: true });
    window.addEventListener("resize", () => requestAnimationFrame(updateScrollReveal), { passive: true });
    updateScrollReveal();
  }

  /* ========================================================================
     5. ARCHIVE LIST (Roles-style hover-reveal)
     ======================================================================== */
  function renderFilters() {
    const container = document.getElementById("archive-filters");
    if (!container) return;

    container.innerHTML = TRACKS.map((t) => {
      const count = t.id === "all" ? REPORTS.length : REPORTS.filter((r) => r.track === t.id).length;
      return `<button type="button" class="filter-pill ${activeTrack === t.id ? "is-active" : ""}" data-track="${t.id}">
        ${escapeHtml(t.label)} <span style="opacity:.5;font-family:var(--font-mono);font-size:11px;">${count}</span>
      </button>`;
    }).join("");

    container.querySelectorAll(".filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTrack = btn.dataset.track;
        archivePage = 1;
        renderFilters();
        renderArchive();
      });
    });
  }

  function getFilteredReports() {
    const q = searchQuery.trim().toLowerCase();
    return REPORTS.filter((r) => {
      if (activeTrack !== "all" && r.track !== activeTrack) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.summary.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.filename.toLowerCase().includes(q)
      );
    });
  }

  function archiveIcon(report) {
    const period = /([日周月])报(?:_report)?\.md$/.exec(report.filename || "");
    const types = {
      日: ["daily", "日报"], 周: ["weekly", "周报"], 月: ["monthly", "月报"],
      P0: ["depth", "P0 深度技术剖析"], P1: ["explore", "P1 前沿技术探索"],
    };
    const kind = period?.[1] || report.priority;
    if (!Object.hasOwn(types, kind)) return "";
    const [icon, label] = types[kind];
    return `<span class="archive-icon archive-icon--${icon}" role="img" title="${label}" aria-label="${label}"><svg width="21" height="21" aria-hidden="true" focusable="false"><use href="#icon-${icon}"/></svg></span>`;
  }

  function renderArchive() {
    const list = document.getElementById("archive-list");
    const empty = document.getElementById("archive-empty");
    const pager = document.getElementById("archive-pagination");
    if (!list || !empty) return;

    const filtered = getFilteredReports();
    empty.hidden = filtered.length > 0;

    const totalPages = Math.max(1, Math.ceil(filtered.length / ARCHIVE_PAGE_SIZE));
    if (archivePage > totalPages) archivePage = totalPages;
    if (archivePage < 1) archivePage = 1;

    const startIdx = (archivePage - 1) * ARCHIVE_PAGE_SIZE;
    const pageItems = filtered.slice(startIdx, startIdx + ARCHIVE_PAGE_SIZE);

    list.innerHTML = pageItems
      .map(
        (r, idx) => `
      <button type="button" class="archive-row ${idx === 0 ? "is-active" : ""}" data-report-id="${escapeHtml(r.id)}" data-row-idx="${idx}">
        <div class="archive-row-main">
          <div class="archive-row-title">${archiveIcon(r)}<span class="archive-row-title-text">${escapeHtml(r.title)}</span>${r.isUpdated ? renderUpdatedBadge(r.updatedDate || r.date, true) : ""}</div>
          <div class="archive-row-cat">${escapeHtml(r.category)}</div>
          <div class="archive-row-date">${escapeHtml(r.date)}</div>
          <div class="archive-row-srcs">${r.sourceCount > 0 ? `[${r.sourceCount} 源]` : "专题"}</div>
        </div>
        <div class="archive-row-summary-wrap">
          <div class="archive-row-summary-clip">
            <p class="archive-row-summary">${escapeHtml(r.summary)}</p>
          </div>
        </div>
      </button>
    `
      )
      .join("");

    const rows = Array.from(list.querySelectorAll(".archive-row"));
    let activeRow = rows[0] || null;
    let lastPointerX = null;
    let lastPointerY = null;

    const activateRow = (row) => {
      if (!row || row === activeRow) return;
      if (activeRow) activeRow.classList.remove("is-active");
      row.classList.add("is-active");
      activeRow = row;
    };

    // Only switch expanded row when the pointer actually moves (ignores synthetic hover from layout shifts)
    list.onpointermove = (e) => {
      if (lastPointerX !== null && Math.hypot(e.clientX - lastPointerX, e.clientY - lastPointerY) < 2) {
        return;
      }
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      const targetRow = e.target.closest(".archive-row");
      if (targetRow) activateRow(targetRow);
    };
    list.onpointerleave = () => {
      lastPointerX = null;
      lastPointerY = null;
    };

    rows.forEach((row) => {
      row.addEventListener("focus", () => activateRow(row));
      row.addEventListener("click", () => openReport(row.dataset.reportId));
    });

    if (pager) {
      if (filtered.length <= ARCHIVE_PAGE_SIZE) {
        pager.innerHTML =
          filtered.length > 0
            ? `<div class="pagination-meta">共 ${filtered.length} 条（单页最多 ${ARCHIVE_PAGE_SIZE} 条）</div>`
            : "";
      } else {
        const endNum = Math.min(startIdx + ARCHIVE_PAGE_SIZE, filtered.length);
        const pageButtons = Array.from({ length: totalPages }, (_, i) => {
          const p = i + 1;
          return `<button type="button" class="page-btn ${p === archivePage ? "is-active" : ""}" data-page="${p}">${p}</button>`;
        }).join("");

        pager.innerHTML = `
          <div class="pagination-meta">第 ${startIdx + 1}–${endNum} 条 / 共 ${filtered.length} 条（第 ${archivePage}/${totalPages} 页）</div>
          <div class="pagination-controls">
            <button type="button" class="page-btn" data-page-nav="prev" ${archivePage <= 1 ? "disabled" : ""}>← 上一页</button>
            ${pageButtons}
            <button type="button" class="page-btn" data-page-nav="next" ${archivePage >= totalPages ? "disabled" : ""}>下一页 →</button>
          </div>
        `;

        const goToPage = (p) => {
          archivePage = p;
          renderArchive();
          document.getElementById("archive")?.scrollIntoView({ behavior: "smooth", block: "start" });
        };

        pager.querySelectorAll("[data-page]").forEach((btn) => {
          btn.addEventListener("click", () => goToPage(Number(btn.dataset.page)));
        });
        pager.querySelector('[data-page-nav="prev"]')?.addEventListener("click", () => {
          if (archivePage > 1) goToPage(archivePage - 1);
        });
        pager.querySelector('[data-page-nav="next"]')?.addEventListener("click", () => {
          if (archivePage < totalPages) goToPage(archivePage + 1);
        });
      }
    }
  }

  function initArchive() {
    renderFilters();
    renderArchive();
    const searchInput = document.getElementById("archive-search");
    searchInput?.addEventListener("input", () => {
      searchQuery = searchInput.value;
      archivePage = 1;
      renderArchive();
    });
  }

  /* ========================================================================
     6. FEATURED DEEP-DIVE CAROUSEL
     ======================================================================== */
  function renderFeatured(animate = false) {
    const slide = FEATURED[activeFeatured];
    const numEl = document.getElementById("featured-numeral");
    const metaEl = document.getElementById("featured-meta");
    const quoteEl = document.getElementById("featured-quote");
    const gapEl = document.getElementById("featured-gap");
    const brandEl = document.getElementById("featured-brand");
    const tabsEl = document.getElementById("featured-tabs");

    const apply = () => {
      numEl.textContent = slide.num;
      metaEl.textContent = slide.meta;
      quoteEl.textContent = slide.quote;
      rebuildScrollRevealGroup(quoteEl);
      gapEl.textContent = slide.gap;
      brandEl.textContent = slide.brand;
      brandEl.classList.remove("is-flashing");
      void brandEl.offsetWidth;
      brandEl.classList.add("is-flashing");
      tabsEl.innerHTML = FEATURED.map(
        (s, i) =>
          `<button type="button" class="featured-tab ${i === activeFeatured ? "is-active" : ""}" data-tab="${i}">${escapeHtml(
            s.tab
          )}</button>`
      ).join("");
      tabsEl.querySelectorAll(".featured-tab").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeFeatured = Number(btn.dataset.tab);
          renderFeatured(true);
        });
      });
      quoteEl.classList.remove("is-switching");
    };

    if (animate) {
      quoteEl.classList.add("is-switching");
      setTimeout(apply, 180);
    } else {
      apply();
    }
  }

  function initFeatured() {
    renderFeatured(false);
    document.getElementById("featured-prev")?.addEventListener("click", () => {
      activeFeatured = (activeFeatured - 1 + FEATURED.length) % FEATURED.length;
      renderFeatured(true);
    });
    document.getElementById("featured-next")?.addEventListener("click", () => {
      activeFeatured = (activeFeatured + 1) % FEATURED.length;
      renderFeatured(true);
    });
    document.getElementById("featured-read-btn")?.addEventListener("click", () => {
      const report = findReportByMatch(FEATURED[activeFeatured].match);
      if (report) openReport(report.id);
    });
  }

  /* ========================================================================
     7. 快速检索与订阅 (Search DB -> Matches OR Add to Subscription Queue)
     ======================================================================== */
  function loadQueue() {
    try {
      const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveQueue(list) {
    localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(list));
  }

  function renderQueue() {
    const list = loadQueue();
    const countEl = document.getElementById("queue-count");
    const ul = document.getElementById("queue-list");
    const empty = document.getElementById("queue-empty");
    if (!ul || !countEl || !empty) return;

    countEl.textContent = String(list.length);
    empty.hidden = list.length > 0;

    ul.innerHTML = list
      .map(
        (item, idx) => `
      <li class="queue-item">
        <div>
          <span class="queue-item-tag">${escapeHtml(item.type || "专题研究")}</span>
          <span>${escapeHtml(item.topic)}</span>
          <span class="queue-item-meta">${escapeHtml(item.createdAt)}</span>
        </div>
        <button type="button" class="queue-remove" data-remove-idx="${idx}" aria-label="移除订阅">×</button>
      </li>
    `
      )
      .join("");

    ul.querySelectorAll(".queue-remove").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = loadQueue();
        const removed = next.splice(Number(btn.dataset.removeIdx), 1)[0];
        saveQueue(next);
        renderQueue();
        if (removed && window.DCApi) window.DCApi.removeSubscription(removed.topic);
      });
    });
  }

  // 同源后端可用时，以服务端订阅列表为准覆盖本机缓存
  async function syncQueueFromServer() {
    const api = window.DCApi;
    if (!api) return;
    const res = await api.listSubscriptions();
    if (res.ok && Array.isArray(res.data)) {
      saveQueue(res.data);
      renderQueue();
    }
  }

  function addToQueue(topic, type = "专题研究") {
    const cleaned = topic.trim();
    if (!cleaned) return false;
    const queue = loadQueue();
    if (queue.some((it) => it.topic.toLowerCase() === cleaned.toLowerCase())) {
      return false;
    }
    const now = new Date();
    const createdAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
      now.getDate()
    ).padStart(2, "0")}`;
    queue.unshift({
      topic: cleaned,
      type,
      status: "queued",
      createdAt,
    });
    saveQueue(queue);
    renderQueue();
    if (window.DCApi) {
      window.DCApi.addSubscription(cleaned, type).then((res) => {
        if (res.ok && Array.isArray(res.data)) {
          saveQueue(res.data);
          renderQueue();
        }
      });
    }
    return true;
  }

  function initSearchAndSubscribe() {
    const input = document.getElementById("prompt-search-input");
    const tw = document.getElementById("prompt-typewriter");
    const submit = document.getElementById("prompt-search-submit");
    const outcome = document.getElementById("search-outcome");
    const dbStatus = document.getElementById("prompt-db-status");
    if (!input || !tw || !outcome) return;

    if (dbStatus) dbStatus.textContent = `KB Index · ${REPORTS.length} docs`;

    const phrases = [
      "输入 8797 / S-CORE / 星火 检索现有报告…",
      "输入未收录课题，例如：车载卫星通信…",
      "检索不到将自动提示加入专题研究订阅队列…",
    ];
    let pIdx = 0;
    let cIdx = 0;
    let deleting = false;

    const tick = () => {
      if (document.activeElement === input || input.value.length > 0) {
        tw.classList.add("is-hidden");
        setTimeout(tick, 400);
        return;
      }
      tw.classList.remove("is-hidden");
      const current = phrases[pIdx];
      if (!deleting) {
        cIdx++;
        tw.textContent = current.slice(0, cIdx);
        if (cIdx >= current.length) {
          deleting = true;
          setTimeout(tick, 1800);
          return;
        }
        setTimeout(tick, 68);
      } else {
        cIdx--;
        tw.textContent = current.slice(0, cIdx);
        if (cIdx <= 0) {
          deleting = false;
          pIdx = (pIdx + 1) % phrases.length;
          setTimeout(tick, 320);
          return;
        }
        setTimeout(tick, 34);
      }
    };
    tick();

    const executeSearch = (val) => {
      const q = (val !== undefined ? val : input.value).trim();
      if (!q) {
        outcome.hidden = true;
        return;
      }
      const ql = q.toLowerCase();
      const matches = REPORTS.filter(
        (r) =>
          r.title.toLowerCase().includes(ql) ||
          r.summary.toLowerCase().includes(ql) ||
          r.category.toLowerCase().includes(ql) ||
          r.filename.toLowerCase().includes(ql) ||
          r.content.toLowerCase().includes(ql)
      );

      outcome.hidden = false;

      if (matches.length > 0) {
        const hitExists = loadQueue().some((it) => it.topic.toLowerCase() === ql);
        outcome.innerHTML = `
          <div class="outcome-header">
            <span>检索「<strong>${escapeHtml(q)}</strong>」命中 <strong>${matches.length}</strong> 篇知识库文章：</span>
            <div class="outcome-actions">
              <button type="button" class="queue-link-btn" id="btn-sync-archive">同步到上方归档</button>
              <button type="button" class="queue-link-btn" id="btn-subscribe-hit" ${hitExists ? "disabled" : ""}>
                ${hitExists ? "已在订阅队列" : "+ 订阅 Bot 推送"}
              </button>
            </div>
          </div>
          <div class="outcome-list">
            ${matches
              .slice(0, 6)
              .map(
                (r) => `
              <button type="button" class="outcome-item" data-open-report="${escapeHtml(r.id)}">
                <span class="outcome-item-title">${escapeHtml(r.title)}${r.isUpdated ? " " + renderUpdatedBadge(r.updatedDate || r.date, true) : ""}</span>
                <span class="outcome-item-meta">${escapeHtml(r.category)} · ${escapeHtml(r.date)}</span>
              </button>
            `
              )
              .join("")}
          </div>
        `;
        outcome.querySelectorAll("[data-open-report]").forEach((btn) => {
          btn.addEventListener("click", () => openReport(btn.dataset.openReport));
        });
        outcome.querySelector("#btn-sync-archive")?.addEventListener("click", () => {
          searchQuery = q;
          activeTrack = "all";
          archivePage = 1;
          const archiveInput = document.getElementById("archive-search");
          if (archiveInput) archiveInput.value = q;
          renderFilters();
          renderArchive();
          scrollToSelector("#archive");
        });
        outcome.querySelector("#btn-subscribe-hit")?.addEventListener("click", (e) => {
          const added = addToQueue(q, "专题跟进");
          e.currentTarget.textContent = added ? "已订阅，等待 Bot 推送 ✓" : "已在订阅队列";
          e.currentTarget.disabled = true;
        });
      } else {
        const exists = loadQueue().some((it) => it.topic.toLowerCase() === ql);
        outcome.innerHTML = `
          <div class="outcome-header outcome-header--miss">
            <span>知识库暂未收录「<strong>${escapeHtml(q)}</strong>」，是否加入订阅队列进行专题研究？</span>
            <button type="button" class="pill pill--light" id="btn-add-subscription" ${exists ? "disabled" : ""}>
              ${exists ? "已在订阅队列中" : "+ 加入订阅队列（专题研究）"}
            </button>
          </div>
        `;
        outcome.querySelector("#btn-add-subscription")?.addEventListener("click", (e) => {
          const added = addToQueue(q);
          e.currentTarget.textContent = added ? "已加入订阅队列 ✓" : "已在订阅队列中";
          e.currentTarget.disabled = true;
        });
      }
    };

    submit?.addEventListener("click", () => executeSearch());
    input.addEventListener("input", () => {
      if (input.value.length > 0) tw.classList.add("is-hidden");
    });
    input.addEventListener("focus", () => tw.classList.add("is-hidden"));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") executeSearch();
    });
    document.querySelectorAll(".prompt-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const q = chip.dataset.quickQuery || "";
        input.value = q;
        tw.classList.add("is-hidden");
        executeSearch(q);
      });
    });

    document.getElementById("btn-export-queue")?.addEventListener("click", () => {
      const data = {
        exportedAt: new Date().toISOString(),
        type: "subscription_queue",
        items: loadQueue(),
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "subscription_queue.json";
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById("btn-clear-queue")?.addEventListener("click", () => {
      const current = loadQueue();
      saveQueue([]);
      renderQueue();
      if (window.DCApi) current.forEach((item) => window.DCApi.removeSubscription(item.topic));
    });

    renderQueue();
    syncQueueFromServer();
  }

  /* ========================================================================
     8. #221FC3 CURSOR PIXEL TRAIL ON DIGITAL COCKPIT BOT INFO BAND
     ======================================================================== */
  function initPixelTrail() {
    const band = document.getElementById("bot-entry");
    const layer = document.getElementById("pixel-trail-layer");
    if (!band || !layer) return;

    let lastSpawn = 0;
    let lastX = -999;
    let lastY = -999;

    band.addEventListener("pointermove", (e) => {
      const now = performance.now();
      const rect = band.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const dist = Math.hypot(x - lastX, y - lastY);

      if (now - lastSpawn < 28 || dist < 18) return;
      lastSpawn = now;
      lastX = x;
      lastY = y;

      const dot = document.createElement("span");
      dot.className = "trail-pixel";
      dot.style.left = `${Math.round(x / 20) * 20}px`;
      dot.style.top = `${Math.round(y / 20) * 20}px`;
      layer.appendChild(dot);

      setTimeout(() => dot.remove(), 1150);
    });
  }

  /* ========================================================================
     9. CLEAN MARKDOWN RENDERER FOR /WRITING SERIF READER
     ======================================================================== */
  function renderInline(raw) {
    // Parse markup once. URLs and generated HTML must never be reparsed as Markdown.
    const parts = [];
    const text = raw.replace(/<sup>(.*?)<\/sup>|\[UPDATED(?:\s+(\d{4}-\d{2}-\d{2}))?\]|`([^`]+)`|(!?)\[([^\]]*)\]\(([^)]+)\)/gi,
      (match, sup, date, code, image, label, url) => {
        let html;
        if (sup !== undefined) html = `<sup>${escapeHtml(sup)}</sup>`;
        else if (code !== undefined) html = `<code>${escapeHtml(code)}</code>`;
        else if (url === undefined) html = renderUpdatedBadge(date || "", false);
        else {
          const desc = escapeHtml(label);
          const src = escapeHtml(url);
          const found = !image && url.endsWith(".md") && REPORTS.find(r => r.filename === url.split("/").pop());
          const web = /^https?:\/\/[^\s<>"\\]+$/i.test(url);
          const local = /^(?:\.\/)?(?:[\w\u4e00-\u9fff.-]+\/)*[\w\u4e00-\u9fff.-]+\.(?:svg|jpe?g|png|gif|webp|avif|md)$/i.test(url) && !url.includes("..");
          if (found) html = `<a href="#/report/${encodeURIComponent(found.id)}" data-internal-report="${escapeHtml(found.id)}">${desc}</a>`;
          else if (image && (web || local)) html = `<img src="${src}" alt="${desc}" loading="lazy" referrerpolicy="no-referrer" />`;
          else if (!image && (web || local || url.startsWith("#") || /^mailto:/i.test(url))) html = `<a href="${src}" target="_blank" rel="noopener noreferrer">${desc}</a>`;
          else html = desc;
        }
        return "\u0000" + (parts.push(html)-1) + "\u0000";
      });
    return escapeHtml(text)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/\u0000(\d+)\u0000/g, (_, i) => parts[i] || "");
  }

  // Complete older reading pages using their indexed summaries, leaving the original files intact.
  function readingOpening(md, report) {
    if (!report) return md;
    const head = md.match(/^\s*# [^\n]+\n/);
    if (!head) return md;
    let body = md.slice(head[0].length).trimStart();
    const period = /([日周月])报(?:_report)?\.md$/.exec(report.filename || "")?.[1];
    const prefix = {日:"今日", 周:"本周", 月:"本月"}[period];
    let lead = body.match(/^>\s*(?:\*\*)?(?:今日导语|今日速览|本周导语|本月导语|导语摘要|导读|导语|核心要闻)[^\n]*/)?.[0];
    if (lead) {
      body = body.slice(lead.length).trimStart();
      if (period === "日") lead = lead.replace("今日速览", "今日导语");
    } else {
      const first = body.split(/\n\s*\n/)[0];
      const plain = s => s.replace(/<sup>.*?<\/sup>|\[Doc-\d+\]|\*\*/g, "").trim();
      let summary = report.summary?.trim() || "";
      if (!summary || summary === "数字座舱技术洞察与工程边界分析。") {
        summary = plain(body.split("\n").find(x=>x.trim() && !/^[#>*|!\-]/.test(x)) || "");
      }
      if (!summary) return md;
      if (summary.length > 135) {
        const sentence = summary.slice(0,135).match(/^.{18,}[。！？]/);
        summary = sentence ? sentence[0] : summary.slice(0,130) + "…";
      }
      const normalized = plain(summary).replace(/…$/, "");
      if (normalized && plain(first).startsWith(normalized) && !/^[#>*|!\-]/.test(first) && first.length <= 180) {
        summary = first.replace(/\s*\n\s*/g," ");
        body = body.slice(first.length).trimStart();
      }
      lead = `> **${prefix ? prefix + "导语" : "导读"}**　${summary}`;
    }
    if (period === "日" && !/^## 今日一览\s*$/m.test(body)) {
      const links = Array.from(body.matchAll(/^## (.+)$/gm), (m, i) =>
        `- [${m[1].replace(/[\[\]*]/g,"")}](#brief-${i+1})`);
      if (links.length) body = "## 今日一览\n\n" + links.join("\n") + "\n\n" + body;
    }
    return head[0] + "\n" + lead + "\n\n" + body;
  }

  function renderMarkdown(md, report) {
    const lines = readingOpening(md.replace(/\r\n/g, "\n"), report).split("\n");
    let briefIndex = 0;
    const hasOutline = lines.some(line => /\]\(#brief-\d+\)/.test(line));
    const out = [];
    let i = 0;

    while (i < lines.length && lines[i].trim() === "") i++;
    if (i < lines.length && lines[i].trim().startsWith("# ")) {
      i++;
    }

    while (i < lines.length) {
      const trimmed = lines[i].trim();
      if (!trimmed) {
        i++;
        continue;
      }

      if (trimmed.startsWith("```")) {
        const buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          buf.push(escapeHtml(lines[i]));
          i++;
        }
        i++;
        out.push(`<pre><code>${buf.join("\n")}</code></pre>`);
        continue;
      }

      const hm = trimmed.match(/^(#{2,4})\s+(.*)$/);
      if (hm) {
        const level = hm[1].length;
        const target = hasOutline && level === 2 && !/^(今日|本周|本月)一览$/.test(hm[2])
          ? ` id="brief-${++briefIndex}" class="brief-section" tabindex="-1"` : "";
        out.push(`<h${level}${target}>${renderInline(hm[2])}</h${level}>`);
        i++;
        continue;
      }

      if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
        out.push(`<hr style="border:0;border-top:1px solid var(--r-line);margin:2em 0;" />`);
        i++;
        continue;
      }

      if (trimmed.startsWith(">")) {
        const buf = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          buf.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        out.push(`<blockquote><p>${buf.map(renderInline).join("<br />")}</p></blockquote>`);
        continue;
      }

      if (trimmed.includes("|") && i + 1 < lines.length && /^\|?[\s:|-]+\|/.test(lines[i + 1].trim())) {
        const parseRow = (r) =>
          r
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => c.trim());

        const headers = parseRow(trimmed);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
          rows.push(parseRow(lines[i]));
          i++;
        }
        out.push(
          `<div class="reader-table-wrap"><table><thead><tr>${headers
            .map((h) => `<th>${renderInline(h)}</th>`)
            .join("")}</tr></thead><tbody>${rows
            .map((row) => `<tr>${row.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table></div>`
        );
        continue;
      }

      if (/^[-*]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
          i++;
        }
        out.push(`<ul>${items.map((it) => `<li>${renderInline(it)}</li>`).join("")}</ul>`);
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
          i++;
        }
        out.push(`<ol>${items.map((it) => `<li>${renderInline(it)}</li>`).join("")}</ol>`);
        continue;
      }

      if (/^!\[.*\]\(.*\)$/.test(trimmed)) {
        if (trimmed.startsWith("![资讯配图｜") && lines[i+2]?.startsWith("图｜")) {
          const img = renderInline(trimmed.replace("资讯配图｜", ""));
          out.push(`<figure class="brief-figure">${img}<figcaption class="reader-caption">${renderInline(lines[i+2])}</figcaption></figure>`);
          i += 3;
          continue;
        }
        out.push(renderInline(trimmed));
        i++;
        continue;
      }

      const pBuf = [trimmed];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !/^(#{1,4}\s|>|\|```|[-*]\s|\d+\.\s|!\[)/.test(lines[i].trim())
      ) {
        if (lines[i].trim().includes("|") && i + 1 < lines.length && /^\|?[\s:|-]+\|/.test(lines[i + 1].trim())) {
          break;
        }
        pBuf.push(lines[i].trim());
        i++;
      }
      const prevOut = out[out.length - 1] || "";
      const followsImage = /^<img\b/.test(prevOut) || /^<p><img\b/.test(prevOut);
      const plainCaption = trimmed.replace(/^[*_]+|[*_]+$/g, "").trim();
      const isCaption =
        followsImage &&
        (
          /^(图|表|Figure|Fig\.?)\s*\d*\s*[:：｜|—–\-·.\s]/i.test(plainCaption) ||
          (/^\*[^*].*[^*]\*$/.test(trimmed) && trimmed.length <= 220) ||
          (pBuf.length === 1 && plainCaption.length <= 120 && /（来源[:：][^）]*）$/.test(trimmed))
        );
      const isUpdatedPara = !isCaption && /^\[UPDATED(?:\s+\d{4}-\d{2}-\d{2})?\]/.test(trimmed);
      const pCls = isCaption ? ' class="reader-caption"' : isUpdatedPara ? ' class="reader-updated-p"' : "";
      out.push(`<p${pCls}>${renderInline(pBuf.join(" "))}</p>`);
    }

    return out.join("\n");
  }

  /* ========================================================================
     10. ROUTING: PORTAL (#/), READER (#/report/<id>), BOT INFO (#/bot)
     ======================================================================== */
  function openReport(id) {
    window.location.hash = `#/report/${encodeURIComponent(id)}`;
  }

  function showPortal() {
    const wasSubView = document.body.classList.contains("is-reader");
    window.__DC_BOT_INFO__?.onLeave?.();
    currentReportId = null;
    document.body.classList.remove("is-reader");
    document.getElementById("portal-wrapper").hidden = false;
    document.getElementById("reader-view").hidden = true;
    document.getElementById("bot-view").hidden = true;
    document.title = "DC INSIGHT — Digital Cockpit Bot 知识库";

    if (wasSubView) {
      playBlueSweep({ withLogo: true, quick: true, readerTone: true, blackHoldMs: 440 });
      window.scrollTo({ top: lastPortalScrollY, behavior: "instant" });
      const mainEl = document.getElementById("portal-main");
      const headerEl = document.getElementById("site-header");
      if (mainEl) mainEl.classList.remove("is-returning");
      if (headerEl) headerEl.classList.remove("is-returning");
      sweepTimers.push(
        setTimeout(() => {
          if (mainEl) {
            void mainEl.offsetWidth;
            mainEl.classList.add("is-returning");
          }
          if (headerEl) {
            void headerEl.offsetWidth;
            headerEl.classList.add("is-returning");
          }
        }, 640)
      );
    }

    requestAnimationFrame(() => window.dispatchEvent(new Event("scroll")));
  }

  function showBotInfo() {
    if (!document.body.classList.contains("is-reader")) {
      lastPortalScrollY = window.scrollY;
    }
    if (hasRoutedOnce && document.getElementById("bot-view").hidden) {
      playBlueSweep({ withLogo: true, quick: true, readerTone: false, blackHoldMs: 360 });
    }
    currentReportId = null;
    document.body.classList.add("is-reader");
    document.getElementById("portal-wrapper").hidden = true;
    document.getElementById("reader-view").hidden = true;
    document.getElementById("bot-view").hidden = false;
    document.title = "Digital Cockpit Bot Info — DC INSIGHT";
    window.scrollTo({ top: 0, behavior: "instant" });
    window.__DC_BOT_INFO__?.onEnter?.();
  }

  function showPriority(priority) {
    document.querySelectorAll(".reader-priority").forEach((badge) => {
      badge.hidden = badge.getAttribute("data-priority") !== priority;
    });
  }

  // A bulletin can precede its articles. Resolve only published event IDs in the current index.
  function readerMarkdown(report, inventory) {
    if (!Array.isArray(report.eventIds)) return report.content;
    const sections = report.content.split("\n\n## ");
    const offset = /^(今日|本周|本月)一览\s*\n/.test(sections[1] || "") ? 2 : 1;
    if (sections.length !== report.eventIds.length + offset) return report.content;
    report.eventIds.forEach((id, i) => {
      if (!id) return;
      const target = inventory.find((r) => r.eventId === id && ["P0", "P1"].includes(r.priority));
      if (!target || sections[i+offset].includes("[阅读全文](")) return;
      sections[i+offset] = sections[i+offset].trimEnd() + "\n- [阅读全文](" + target.filename + ")";
    });
    return sections.join("\n\n## ");
  }

  function showReader(id) {
    const idx = REPORTS.findIndex((r) => r.id === id);
    const report = idx >= 0 ? REPORTS[idx] : REPORTS[0];
    if (!report) return showPortal();

    window.__DC_BOT_INFO__?.onLeave?.();
    if (!document.body.classList.contains("is-reader")) {
      lastPortalScrollY = window.scrollY;
    }
    // Play quick DC INSIGHT flash on reader-matched surface (480ms) -> 4-layer Blue wipe
    playBlueSweep({ withLogo: true, quick: true, readerTone: true, blackHoldMs: 480 });

    currentReportId = report.id;
    document.body.classList.add("is-reader");
    document.getElementById("portal-wrapper").hidden = true;
    document.getElementById("bot-view").hidden = true;
    document.getElementById("reader-view").hidden = false;

    showPriority(report.priority);
    document.getElementById("reader-category").textContent = report.category;
    document.getElementById("reader-date").textContent = report.date;
    const readerUpdatedEl = document.getElementById("reader-updated");
    if (readerUpdatedEl) {
      if (report.isUpdated) {
        readerUpdatedEl.innerHTML = renderUpdatedBadge(report.updatedDate || report.date, false);
        readerUpdatedEl.hidden = false;
      } else {
        readerUpdatedEl.innerHTML = "";
        readerUpdatedEl.hidden = true;
      }
    }
    document.getElementById("reader-readtime").textContent = `约 ${report.readMinutes} 分钟阅读`;
    document.getElementById("reader-sources").textContent =
      report.sourceCount > 0 ? `${report.sourceCount} 篇文献溯源` : "专题综述";
    document.getElementById("reader-title").innerHTML = escapeHtml(report.title).replace(
      /\d{4}-\d{2}-\d{2}/g,
      (d) => `<span style="white-space:nowrap">${d}</span>`
    );
    document.getElementById("reader-filepath").textContent = `reports/${report.relPath}`;

    const contentEl = document.getElementById("reader-content");
    contentEl.innerHTML = renderMarkdown(readerMarkdown(report, REPORTS), report);
    contentEl.querySelectorAll("img").forEach((img) => {
      img.addEventListener(
        "error",
        () => {
          const optional = img.closest(".brief-figure");
          if (optional) { optional.remove(); return; }
          const box = document.createElement("div");
          box.className = "reader-img-fallback";
          const altText = img.getAttribute("alt") || "外部配图暂不可达";
          const srcUrl = img.getAttribute("src") || "";
          const label = document.createElement("span");
          label.textContent = `图源受限或暂不可达：${altText}`;
          box.appendChild(label);
          if (srcUrl) {
            const link = document.createElement("a");
            link.href = srcUrl;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "查看原图 ↗";
            box.appendChild(link);
          }
          img.replaceWith(box);
        },
        { once: true }
      );
    });
    contentEl.querySelectorAll("[data-internal-report]").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        openReport(a.dataset.internalReport);
      });
    });

    const prevBtn = document.getElementById("reader-prev");
    const nextBtn = document.getElementById("reader-next");
    const prevTitle = document.getElementById("reader-prev-title");
    const nextTitle = document.getElementById("reader-next-title");

    if (idx > 0) {
      prevBtn.disabled = false;
      prevTitle.textContent = REPORTS[idx - 1].title;
      prevBtn.onclick = () => openReport(REPORTS[idx - 1].id);
    } else {
      prevBtn.disabled = true;
      prevTitle.textContent = "已是最新一篇";
      prevBtn.onclick = null;
    }

    if (idx < REPORTS.length - 1) {
      nextBtn.disabled = false;
      nextTitle.textContent = REPORTS[idx + 1].title;
      nextBtn.onclick = () => openReport(REPORTS[idx + 1].id);
    } else {
      nextBtn.disabled = true;
      nextTitle.textContent = "已是最后一篇";
      nextBtn.onclick = null;
    }

    document.title = `${report.title} — DC INSIGHT`;
    renderReaderFeedback(report.id);
    syncReaderFeedback(report.id);
    if (window.DCApi) window.DCApi.trackView(report.id);
    window.scrollTo({ top: 0, behavior: "instant" });
    updateReaderProgress();

    // Sync staggered editorial paper-lift entrance with the departing blue wave
    const articleEl = document.querySelector(".reader-article");
    if (articleEl) {
      articleEl.classList.remove("is-entering");
      sweepTimers.push(
        setTimeout(() => {
          void articleEl.offsetWidth;
          articleEl.classList.add("is-entering");
        }, 720)
      );
    }
  }

  function updateReaderProgress() {
    const bar = document.getElementById("reader-progress");
    if (!bar || !currentReportId) return;
    const h = document.documentElement;
    const scrollable = h.scrollHeight - h.clientHeight;
    const pct = scrollable > 0 ? Math.min(100, Math.max(0, (window.scrollY / scrollable) * 100)) : 0;
    bar.style.width = `${pct.toFixed(1)}%`;
  }

  function handleRoute() {
    const hash = window.location.hash || "#/";
    if (hash.startsWith("#/report/")) {
      showReader(decodeURIComponent(hash.slice("#/report/".length)));
    } else if (hash === "#/bot" || hash.startsWith("#/bot/")) {
      showBotInfo();
    } else {
      showPortal();
    }
    hasRoutedOnce = true;
  }

  function scrollToSelector(sel) {
    if (window.location.hash.startsWith("#/report/") || window.location.hash === "#/bot") {
      window.location.hash = "#/";
      setTimeout(() => {
        document.querySelector(sel)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } else {
      document.querySelector(sel)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function initReaderTheme() {
    const btn = document.getElementById("reader-theme-toggle");
    if (!btn) return;
    const saved = localStorage.getItem("dc_reader_theme") || "light";
    document.documentElement.setAttribute("data-reader-theme", saved);
    btn.textContent = saved === "dark" ? "Light" : "Dark";

    btn.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-reader-theme") || "light";
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-reader-theme", next);
      localStorage.setItem("dc_reader_theme", next);
      btn.textContent = next === "dark" ? "Light" : "Dark";
    });

    window.addEventListener("scroll", () => requestAnimationFrame(updateReaderProgress), { passive: true });
  }

  /* ========================================================================
     10.5 ARTICLE FEEDBACK (赞 / 踩) — per-report votes persisted in localStorage
     ======================================================================== */
  const FEEDBACK_STORAGE_KEY = "dc_report_feedback_v1";

  function loadFeedbackStore() {
    try {
      const parsed = JSON.parse(localStorage.getItem(FEEDBACK_STORAGE_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveFeedbackStore(store) {
    try {
      localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(store));
    } catch (_) {
      // Ignore storage quota / privacy mode errors
    }
  }

  function renderReaderFeedback(id) {
    const root = document.getElementById("reader-feedback");
    if (!root) return;
    const rec = loadFeedbackStore()[id] || {};
    root.querySelectorAll("[data-feedback]").forEach((btn) => {
      const type = btn.dataset.feedback;
      const active = rec.vote === type;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
      const countEl = btn.querySelector("[data-feedback-count]");
      if (countEl) countEl.textContent = String(rec[type] || 0);
    });
  }

  // 用服务端聚合值覆盖本机缓存（跨用户计数）
  function applyServerFeedback(id, data) {
    if (!data || currentReportId !== id) return;
    const store = loadFeedbackStore();
    store[id] = {
      vote: data.myVote || null,
      up: Number(data.up) || 0,
      down: Number(data.down) || 0,
    };
    saveFeedbackStore(store);
    renderReaderFeedback(id);
  }

  async function syncReaderFeedback(id) {
    const api = window.DCApi;
    if (!api) return;
    const res = await api.getFeedback(id);
    if (res.ok) applyServerFeedback(id, res.data);
  }

  function voteReaderFeedback(type) {
    if (!currentReportId) return;
    const id = currentReportId;
    const store = loadFeedbackStore();
    const rec = store[id] || { vote: null, up: 0, down: 0 };
    if (rec.vote === type) {
      rec[type] = Math.max(0, (rec[type] || 0) - 1);
      rec.vote = null;
    } else {
      if (rec.vote) rec[rec.vote] = Math.max(0, (rec[rec.vote] || 0) - 1);
      rec[type] = (rec[type] || 0) + 1;
      rec.vote = type;
    }
    store[id] = rec;
    saveFeedbackStore(store);
    renderReaderFeedback(id);

    // 本地乐观更新后同步服务端，成功则用服务端返回值校正
    const api = window.DCApi;
    if (api) {
      api.vote(id, rec.vote).then((res) => {
        if (res.ok) applyServerFeedback(id, res.data);
      });
    }
  }

  function initReaderFeedback() {
    document.querySelectorAll("#reader-feedback [data-feedback]").forEach((btn) => {
      btn.addEventListener("click", () => voteReaderFeedback(btn.dataset.feedback));
    });
  }

  /* ========================================================================
     11. GLOBAL ACTIONS & STATS
     ======================================================================== */
  async function loadDynamicInterfaces() {
    if (window.location.protocol === "file:") return;
    try {
      const [reportsRes, featuredRes] = await Promise.all([
        fetch("data/reports.json", { cache: "no-store" }),
        fetch("data/featured_deep_dives.json", { cache: "no-store" }),
      ]);
      if (reportsRes.ok) {
        const freshReports = await reportsRes.json();
        if (freshReports && Array.isArray(freshReports.reports)) {
          const previous = REPORTS.find(r => r.id === currentReportId);
          DATA = freshReports;
          REPORTS = freshReports.reports;
          const active = REPORTS.find(r => r.id === currentReportId);
          if (document.body.classList.contains("is-reader") && active &&
              (previous?.content !== active.content || previous?.priority !== active.priority ||
               previous?.updatedDate !== active.updatedDate || active.eventIds)) {
            showReader(active.id);
          }
          updateGlobalStats();
          renderFilters();
          renderArchive();
          const dbStatus = document.getElementById("prompt-db-status");
          if (dbStatus) dbStatus.textContent = `KB Index · ${REPORTS.length} docs`;
        }
      }
      if (featuredRes.ok) {
        const freshFeat = await featuredRes.json();
        if (freshFeat && Array.isArray(freshFeat.items) && freshFeat.items.length > 0) {
          FEATURED = freshFeat.items;
          if (activeFeatured >= FEATURED.length) activeFeatured = 0;
          renderFeatured(false);
        }
      }
    } catch (_) {
      // Fallback silently to mirrored window.__DC_* globals
    }
  }

  function updateGlobalStats() {
    const latestDaily = REPORTS.find((r) => r.track === "daily") || REPORTS[0];
    document.getElementById("hero-date").textContent = (DATA.generatedAt || "2026-12-15").replace(/-/g, ".");
    document.getElementById("hero-count").textContent = `${DATA.totalReports} 篇已核验报告`;
    document.getElementById("footer-total-reports").textContent = String(DATA.totalReports);
    document.getElementById("footer-total-dates").textContent = String((DATA.dates || []).length);
    document.getElementById("footer-updated-date").textContent = DATA.generatedAt || "2026-12-15";

    if (latestDaily) {
      const summaryEl = document.getElementById("daily-cta-summary");
      if (summaryEl) summaryEl.textContent = latestDaily.summary;
    }
  }

  function initGlobalActions() {
    updateGlobalStats();

    document.querySelectorAll("[data-scroll]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        scrollToSelector(el.dataset.scroll);
      });
    });

    document.querySelectorAll("[data-track-jump]").forEach((el) => {
      el.addEventListener("click", () => {
        activeTrack = el.dataset.trackJump;
        searchQuery = "";
        archivePage = 1;
        const archiveInput = document.getElementById("archive-search");
        if (archiveInput) archiveInput.value = "";
        renderFilters();
        renderArchive();
        scrollToSelector("#archive");
      });
    });

    const openLatestDaily = () => {
      const latestDaily = REPORTS.find((r) => r.track === "daily") || REPORTS[0];
      if (latestDaily) openReport(latestDaily.id);
    };
    document.getElementById("btn-latest-daily")?.addEventListener("click", openLatestDaily);
    document.getElementById("cta-open-latest")?.addEventListener("click", openLatestDaily);
    document.getElementById("bot-header-latest")?.addEventListener("click", openLatestDaily);
    document.getElementById("bot-open-latest-daily")?.addEventListener("click", openLatestDaily);
    document.getElementById("cta-open-harmony")?.addEventListener("click", () => {
      const hs = findReportByMatch("HarmonySpace");
      if (hs) openReport(hs.id);
    });
  }

  // Section navigation stays inside the current reader route.
  document.addEventListener("click", event => {
    const link = event.target.closest?.('a[href^="#brief-"]');
    if (!link || !link.closest(".reader-prose")) return;
    event.preventDefault();
    const target = document.getElementById(link.getAttribute("href").slice(1));
    if (target) {
      target.focus({preventScroll:true});
      target.scrollIntoView({block:"start"});
    }
  });

  // The editor uses the reader renderer without initializing the public portal.
  if (document.body.classList.contains("adm-body")) {
    window.DCMarkdown = (content, report = {}) => {
      const edited = report.content !== content;
      const draft = edited ? {...report, content, summary:""} : report;
      return renderMarkdown(readerMarkdown(draft, REPORTS), draft);
    };
    return;
  }

  // Boot
  initPreloader();
  initGlobalActions();
  loadDailyMetrics();
  initSmartHeader();
  initArchive();
  initFeatured();
  initSearchAndSubscribe();
  initPixelTrail();
  initReaderTheme();
  initReaderFeedback();
  initScrollReveal();
  loadDynamicInterfaces();

  window.addEventListener("hashchange", handleRoute);
  handleRoute();
})();
