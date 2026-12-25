/* ==========================================================================
   DC INSIGHT — Digital Cockpit Bot Knowledge Base & Poetic Motion Engine
   ========================================================================== */

(function () {
  "use strict";

  let DATA = window.__DC_REPORTS__ || { reports: [], dates: [], totalReports: 0, generatedAt: "" };
  let REPORTS = hydrateReports(DATA.reports || []);
  let indexLoaded = REPORTS.length > 0;
  let fullCorpusPromise = null;
  let fullCorpusLoaded = REPORTS.some((r) => typeof r.content === "string");
  const articleContentCache = new Map();
  const articleFetchInFlight = new Map();
  const prefetchTimers = new Map();
  let readerLoadToken = 0;
  let botInfoLoadPromise = null;
  const QUEUE_STORAGE_KEY = "dc_subscription_queue_v1";
  const SYSTEM_FEEDBACK_STORAGE_KEY = "dc_system_feedback_v1";
  const MAX_FEEDBACK_LENGTH = 500;
  const ARCHIVE_PAGE_SIZE = 8;

  // Seed content cache if inline reports.js was preloaded (e.g., offline test_reader.cjs)
  REPORTS.forEach((r) => {
    if (typeof r.content === "string" && r.id) {
      articleContentCache.set(r.id, { contentHash: r.contentHash || "", content: r.content });
    }
  });

  function hydrateReports(list) {
    const sorted = sortReportsByLatest(list);
    sorted.forEach((r) => {
      if (!r) return;
      r._searchMeta = `${r.title || ""}\n${r.summary || ""}\n${r.category || ""}\n${r.filename || ""}`.toLowerCase();
    });
    return sorted;
  }

  function getCachedContent(report) {
    if (!report || !report.id) return null;
    const cached = articleContentCache.get(report.id);
    if (cached && (!report.contentHash || !cached.contentHash || cached.contentHash === report.contentHash)) {
      return cached.content;
    }
    if (typeof report.content === "string") {
      articleContentCache.set(report.id, { contentHash: report.contentHash || "", content: report.content });
      return report.content;
    }
    return null;
  }

  function ensureFullCorpus() {
    if (fullCorpusLoaded) return Promise.resolve(true);
    if (window.location.protocol === "file:") return Promise.resolve(false);
    if (fullCorpusPromise) return fullCorpusPromise;
    fullCorpusPromise = fetch("data/reports.json", { cache: "no-cache" })
      .then((res) => (res.ok ? res.json() : null))
      .then((fresh) => {
        if (!fresh || !Array.isArray(fresh.reports)) return false;
        fresh.reports.forEach((r) => {
          if (r && r.id && typeof r.content === "string") {
            articleContentCache.set(r.id, { contentHash: r.contentHash || "", content: r.content });
          }
        });
        REPORTS.forEach((r) => {
          const hit = articleContentCache.get(r.id);
          if (hit && typeof r.content !== "string") r.content = hit.content;
        });
        fullCorpusLoaded = true;
        return true;
      })
      .catch(() => false)
      .finally(() => {
        fullCorpusPromise = null;
      });
    return fullCorpusPromise;
  }

  function ensureReportContent(report) {
    if (!report) return Promise.reject(new Error("missing_report"));
    const cached = getCachedContent(report);
    if (typeof cached === "string") {
      if (typeof report.content !== "string") report.content = cached;
      return Promise.resolve(cached);
    }
    const existing = articleFetchInFlight.get(report.id);
    if (existing) return existing;

    const load = (async () => {
      if (report.contentFile && window.location.protocol !== "file:") {
        const v = report.contentHash ? `?v=${encodeURIComponent(report.contentHash)}` : "";
        try {
          const res = await fetch(report.contentFile + v);
          if (res.ok) {
            const payload = await res.json();
            if (payload && typeof payload.content === "string") {
              articleContentCache.set(report.id, {
                contentHash: payload.contentHash || report.contentHash || "",
                content: payload.content,
              });
              report.content = payload.content;
              return payload.content;
            }
          }
        } catch (_) {
          // Fall through to full reports.json fallback
        }
      }
      const ok = await ensureFullCorpus();
      if (ok) {
        const fallback = articleContentCache.get(report.id);
        if (fallback && typeof fallback.content === "string") {
          report.content = fallback.content;
          return fallback.content;
        }
      }
      throw new Error("article_load_failed");
    })();

    articleFetchInFlight.set(report.id, load);
    load.finally(() => articleFetchInFlight.delete(report.id));
    return load;
  }

  function prefetchReportContent(id, delayMs = 0) {
    if (!id || window.location.protocol === "file:") return;
    const report = REPORTS.find((r) => r.id === id);
    if (!report || typeof getCachedContent(report) === "string" || articleFetchInFlight.has(id)) return;
    const run = () => {
      prefetchTimers.delete(id);
      ensureReportContent(report).catch(() => {});
    };
    if (delayMs <= 0) {
      run();
      return;
    }
    if (prefetchTimers.has(id)) return;
    prefetchTimers.set(id, setTimeout(run, delayMs));
  }

  function cancelPrefetch(id) {
    const timer = prefetchTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      prefetchTimers.delete(id);
    }
  }

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === "true") return resolve();
        existing.addEventListener("load", () => resolve(), { once: true });
        existing.addEventListener("error", () => reject(new Error(`failed ${src}`)), { once: true });
        return;
      }
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => {
        s.dataset.loaded = "true";
        resolve();
      };
      s.onerror = () => reject(new Error(`failed ${src}`));
      document.head.appendChild(s);
    });
  }

  function loadStyleOnce(href) {
    return new Promise((resolve) => {
      if (document.querySelector(`link[href="${href}"]`)) return resolve();
      const l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = href;
      l.onload = () => resolve();
      l.onerror = () => resolve();
      document.head.appendChild(l);
    });
  }

  function ensureBotInfoLoaded() {
    if (window.__DC_BOT_INFO__) return Promise.resolve(true);
    if (botInfoLoadPromise) return botInfoLoadPromise;
    botInfoLoadPromise = Promise.all([
      loadStyleOnce("bot-info.css?v=20261224a"),
      loadScriptOnce("bot-info.js?v=20261224a"),
    ])
      .then(() => Boolean(window.__DC_BOT_INFO__))
      .catch(() => false)
      .finally(() => {
        if (!window.__DC_BOT_INFO__) botInfoLoadPromise = null;
      });
    return botInfoLoadPromise;
  }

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
  let promptMode = "search";
  let activeFeedbackCategory = "功能建议";
  let currentReportId = null;
  let lastPortalScrollY = 0;
  let hasRoutedOnce = false;
  const BRIEF_ORIGIN_KEY = "dc_brief_origin_v1";

  function loadBriefOrigin() {
    try {
      const raw = sessionStorage.getItem(BRIEF_ORIGIN_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.briefId && parsed.targetId ? parsed : null;
    } catch {
      return null;
    }
  }

  function saveBriefOrigin(origin) {
    try {
      if (origin && origin.briefId && origin.targetId) {
        sessionStorage.setItem(BRIEF_ORIGIN_KEY, JSON.stringify(origin));
      } else {
        sessionStorage.removeItem(BRIEF_ORIGIN_KEY);
      }
    } catch {
      /* ignore storage errors */
    }
  }

  function getBriefReturnLabel(report) {
    const text = `${report?.category || ""} ${report?.title || ""}`;
    if (text.includes("周报")) return "← 返回周报";
    if (text.includes("月报")) return "← 返回月报";
    if (text.includes("日报")) return "← 返回日报";
    return "← 返回简讯";
  }

  function updateBackToBriefButton(activeReport) {
    const btn = document.getElementById("reader-back-brief");
    if (!btn) return;
    const origin = loadBriefOrigin();
    if (origin && activeReport && origin.targetId === activeReport.id && origin.briefId !== activeReport.id) {
      const briefExists = REPORTS.some((r) => r.id === origin.briefId);
      if (briefExists) {
        btn.textContent = origin.briefLabel || "← 返回日报";
        btn.title = origin.briefTitle ? `返回：${origin.briefTitle}` : "返回来源日报";
        btn.hidden = false;
        btn.onclick = () => openReport(origin.briefId);
        return;
      }
    }
    if (origin && activeReport && origin.targetId !== activeReport.id) {
      saveBriefOrigin(null);
    }
    btn.hidden = true;
    btn.onclick = null;
  }

  // Helpers
  function findReportExactInList(keyword, inventory = REPORTS) {
    if (!keyword || !Array.isArray(inventory) || inventory.length === 0) return null;
    return (
      inventory.find(
        (r) =>
          r.id === keyword ||
          (r.filename || "").includes(keyword) ||
          (r.title || "").includes(keyword) ||
          (r.relPath || "").includes(keyword)
      ) || null
    );
  }

  function findReportByMatch(keyword) {
    if (!keyword) return REPORTS[0];
    return findReportExactInList(keyword, REPORTS) || REPORTS[0];
  }

  function isPeriodicReportItem(r) {
    return Boolean(r && (r.track === "daily" || Array.isArray(r.eventIds)));
  }

  function normalizeAnchorId(raw) {
    return String(raw || "").trim().replace(/^#+/, "");
  }

  function resolveMetricTarget(m, inventory = REPORTS, sourceReport = "") {
    const item = m && typeof m === "object" ? m : {};
    const match = String(item.reportMatch || item.reportId || item.match || "").trim();
    const anchor = normalizeAnchorId(item.anchor);
    const list = Array.isArray(inventory) ? inventory : [];

    // All priorities (P0/P1/P2) jump directly to the periodic brief's matching heading anchor
    const srcFallback = String(sourceReport || DAILY_METRICS?.sourceReport || "")
      .split("/")
      .pop()
      .replace(/\.md$/i, "");
    const key = match || srcFallback;
    const hit = key ? findReportExactInList(key, list) : null;
    if (hit) {
      return {
        report: hit,
        anchor: isPeriodicReportItem(hit) ? anchor : "",
        pending: false,
      };
    }
    return { report: null, anchor: "", pending: true };
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getFirstPublishedDate(r) {
    return (r && (r.publishedDate || r.date)) || "";
  }

  function getLatestDate(r) {
    return r && r.isUpdated && r.updatedDate ? r.updatedDate : getFirstPublishedDate(r);
  }

  function sortReportsByLatest(list) {
    return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
      const dateA = String(getLatestDate(a));
      const dateB = String(getLatestDate(b));
      if (dateA !== dateB) return dateB > dateA ? 1 : -1;
      const dailyA = a && a.track === "daily" ? 1 : 0;
      const dailyB = b && b.track === "daily" ? 1 : 0;
      if (dailyA !== dailyB) return dailyB - dailyA;
      const repA = String((a && a.reportDate) || "");
      const repB = String((b && b.reportDate) || "");
      if (repA !== repB) return repB > repA ? 1 : -1;
      const srcDiff = Number((b && b.sourceCount) || 0) - Number((a && a.sourceCount) || 0);
      if (srcDiff !== 0) return srcDiff;
      const fileA = String((a && a.filename) || "");
      const fileB = String((b && b.filename) || "");
      if (fileA === fileB) return 0;
      return fileB > fileA ? 1 : -1;
    });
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

  function stopSweep() {
    sweepTimers.forEach((id) => clearTimeout(id));
    sweepTimers = [];
    const el = document.getElementById("intro-preloader");
    if (!el?.classList.contains("is-active")) return;
    el.classList.remove("is-active", "is-assembling", "is-revealing", "is-quick", "is-reader-tone");
    document.body.style.overflow = "";
  }

  function reducedMotion() {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  }

  function playBlueSweep(options = false) {
    if (window.location.hash.startsWith("#/report/")) return;
    const opts =
      typeof options === "boolean"
        ? { withLogo: options, quick: false, readerTone: false, blackHoldMs: options ? 1200 : 220 }
        : { withLogo: false, quick: false, readerTone: false, blackHoldMs: 220, ...options };
    const el = document.getElementById("intro-preloader");
    const logoWrap = document.getElementById("wipe-logo-wrap");
    if (!el) return;

    stopSweep();
    if (reducedMotion()) return;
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
      sweepTimers.push(setTimeout(stopSweep, 1000));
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
  const MOTIFS = [
    "ring",
    "grid",
    "bars",
    "frame",
    "radar",
    "wave",
    "orbit",
    "chip",
    "dial",
    "nodes",
    "stack",
    "steps",
  ];

  const MOTIF_LABELS = {
    ring: "ring · 同心环",
    grid: "grid · 点阵网格",
    bars: "bars · 频谱柱状",
    frame: "frame · 聚焦框",
    radar: "radar · 雷达扫描",
    wave: "wave · 脉冲波形",
    orbit: "orbit · 轨道节点",
    chip: "chip · 芯片封装",
    dial: "dial · 仪表刻度",
    nodes: "nodes · 拓扑网络",
    stack: "stack · 架构叠层",
    steps: "steps · 阶梯跃迁",
  };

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
    if (type === "radar") {
      return `<svg class="motif-svg motif-radar" viewBox="0 0 120 120" fill="none" aria-hidden="true">
        <circle cx="60" cy="60" r="50" stroke="rgba(5,11,39,0.14)" stroke-width="1.2"/>
        <circle cx="60" cy="60" r="34" stroke="rgba(0,149,154,0.34)" stroke-width="1.2" stroke-dasharray="3 3"/>
        <circle cx="60" cy="60" r="18" stroke="rgba(5,11,39,0.18)" stroke-width="1.2"/>
        <line x1="60" y1="8" x2="60" y2="112" stroke="rgba(5,11,39,0.12)" stroke-width="1" stroke-dasharray="2 3"/>
        <line x1="8" y1="60" x2="112" y2="60" stroke="rgba(5,11,39,0.12)" stroke-width="1" stroke-dasharray="2 3"/>
        <g class="radar-sweep">
          <path d="M60 60 L60 10 A50 50 0 0 1 103.3 35 Z" fill="rgba(0,149,154,0.12)"/>
          <line x1="60" y1="60" x2="103.3" y2="35" stroke="rgba(0,149,154,0.72)" stroke-width="1.8" stroke-linecap="round"/>
        </g>
        <circle class="radar-ping" cx="82" cy="36" r="8" fill="rgba(0,149,154,0.14)"/>
        <circle cx="82" cy="36" r="4" fill="#00959a"/>
        <circle class="radar-blip radar-blip--1" cx="38" cy="44" r="2.8" fill="rgba(56,134,239,0.75)"/>
        <circle class="radar-blip radar-blip--2" cx="71" cy="84" r="2.5" fill="rgba(5,11,39,0.38)"/>
        <circle cx="60" cy="60" r="2.8" fill="rgba(5,11,39,0.5)"/>
      </svg>`;
    }
    if (type === "wave") {
      return `<svg class="motif-svg motif-wave" viewBox="0 0 160 88" fill="none" aria-hidden="true">
        <line x1="8" y1="44" x2="152" y2="44" stroke="rgba(5,11,39,0.16)" stroke-width="1" stroke-dasharray="3 3"/>
        <line x1="8" y1="22" x2="152" y2="22" stroke="rgba(5,11,39,0.07)" stroke-width="1"/>
        <line x1="8" y1="66" x2="152" y2="66" stroke="rgba(5,11,39,0.07)" stroke-width="1"/>
        <line x1="82" y1="10" x2="82" y2="78" stroke="rgba(0,149,154,0.38)" stroke-width="1" stroke-dasharray="2 3"/>
        <path class="wave-secondary" d="M8 44 C20 44, 24 30, 34 30 C44 30, 48 60, 58 60 C68 60, 72 16, 82 16 C92 16, 98 68, 108 68 C118 68, 124 32, 134 32 C142 32, 146 44, 152 44" stroke="rgba(56,134,239,0.36)" stroke-width="1.4" stroke-linecap="round"/>
        <path d="M8 44 C18 44, 22 36, 30 36 C38 36, 44 54, 52 54 C60 54, 68 18, 82 18 C96 18, 100 58, 112 58 C122 58, 128 38, 138 38 C144 38, 148 44, 152 44" stroke="rgba(0,149,154,0.78)" stroke-width="2" stroke-linecap="round"/>
        <path class="wave-pulse" pathLength="100" d="M8 44 C18 44, 22 36, 30 36 C38 36, 44 54, 52 54 C60 54, 68 18, 82 18 C96 18, 100 58, 112 58 C122 58, 128 38, 138 38 C144 38, 148 44, 152 44" stroke="#3886ef" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="18 82"/>
        <circle class="wave-peak-halo" cx="82" cy="18" r="8" fill="rgba(0,149,154,0.14)"/>
        <circle cx="82" cy="18" r="3.6" fill="#00959a"/>
        <circle cx="30" cy="36" r="2.2" fill="rgba(5,11,39,0.35)"/>
        <circle cx="112" cy="58" r="2.2" fill="rgba(56,134,239,0.75)"/>
      </svg>`;
    }
    if (type === "orbit") {
      return `<svg class="motif-svg motif-orbit" viewBox="0 0 132 108" fill="none" aria-hidden="true">
        <g class="orbit-plane-a">
          <ellipse cx="66" cy="54" rx="54" ry="22" transform="rotate(-24 66 54)" stroke="rgba(0,149,154,0.52)" stroke-width="1.5"/>
          <circle class="orbit-sat orbit-sat--1" cx="112" cy="33" r="4.2" fill="#00959a"/>
        </g>
        <g class="orbit-plane-b">
          <ellipse class="orbit-dash" cx="66" cy="54" rx="48" ry="20" transform="rotate(32 66 54)" stroke="rgba(5,11,39,0.22)" stroke-width="1.2" stroke-dasharray="4 3"/>
          <circle class="orbit-sat orbit-sat--2" cx="29" cy="31" r="3.6" fill="rgba(56,134,239,0.82)"/>
          <circle class="orbit-sat orbit-sat--3" cx="91" cy="83" r="3" fill="rgba(5,11,39,0.42)"/>
        </g>
        <circle class="orbit-core-halo" cx="66" cy="54" r="14" fill="rgba(0,149,154,0.1)"/>
        <circle cx="66" cy="54" r="7" fill="rgba(5,11,39,0.16)" stroke="rgba(5,11,39,0.45)" stroke-width="1.4"/>
        <circle cx="66" cy="54" r="2.5" fill="#00959a"/>
      </svg>`;
    }
    if (type === "chip") {
      return `<svg class="motif-svg motif-chip" viewBox="0 0 116 116" fill="none" aria-hidden="true">
        <g stroke="rgba(5,11,39,0.24)" stroke-width="1.8" stroke-linecap="round">
          <line x1="34" y1="8" x2="34" y2="20"/><line x1="50" y1="8" x2="50" y2="20"/><line x1="66" y1="8" x2="66" y2="20"/><line x1="82" y1="8" x2="82" y2="20"/>
          <line x1="34" y1="96" x2="34" y2="108"/><line x1="50" y1="96" x2="50" y2="108"/><line x1="66" y1="96" x2="66" y2="108"/><line x1="82" y1="96" x2="82" y2="108"/>
          <line x1="8" y1="34" x2="20" y2="34"/><line x1="8" y1="50" x2="20" y2="50"/><line x1="8" y1="66" x2="20" y2="66"/><line x1="8" y1="82" x2="20" y2="82"/>
          <line x1="96" y1="34" x2="108" y2="34"/><line x1="96" y1="50" x2="108" y2="50"/><line x1="96" y1="66" x2="108" y2="66"/><line x1="96" y1="82" x2="108" y2="82"/>
        </g>
        <g class="chip-pins-active" stroke="#00959a" stroke-width="2" stroke-linecap="round">
          <line x1="50" y1="8" x2="50" y2="20"/><line x1="66" y1="96" x2="66" y2="108"/>
          <line x1="8" y1="66" x2="20" y2="66"/><line x1="96" y1="50" x2="108" y2="50"/>
        </g>
        <rect x="20" y="20" width="76" height="76" rx="4" fill="rgba(5,11,39,0.05)" stroke="rgba(5,11,39,0.28)" stroke-width="1.5"/>
        <rect class="chip-die" x="33" y="33" width="50" height="50" rx="2" fill="rgba(0,149,154,0.08)" stroke="rgba(0,149,154,0.58)" stroke-width="1.5"/>
        <rect class="chip-core chip-core-1" x="40" y="40" width="16" height="16" fill="rgba(0,149,154,0.22)"/>
        <rect class="chip-core chip-core-2" x="60" y="40" width="16" height="16" fill="rgba(56,134,239,0.22)"/>
        <rect class="chip-core chip-core-3" x="40" y="60" width="16" height="16" fill="rgba(5,11,39,0.12)"/>
        <rect class="chip-core chip-core-4" x="60" y="60" width="16" height="16" fill="rgba(0,149,154,0.14)"/>
        <circle cx="27" cy="27" r="2.2" fill="#00959a"/>
      </svg>`;
    }
    if (type === "dial") {
      return `<svg class="motif-svg motif-dial" viewBox="0 0 132 104" fill="none" aria-hidden="true">
        <path d="M23.5 85 A49 49 0 1 1 108.5 85" stroke="rgba(5,11,39,0.14)" stroke-width="5" stroke-linecap="round"/>
        <path class="dial-arc" pathLength="100" d="M23.5 85 A49 49 0 1 1 108.5 85" stroke="rgba(0,149,154,0.68)" stroke-width="5" stroke-linecap="round" stroke-dasharray="72 100"/>
        <g stroke="rgba(5,11,39,0.3)" stroke-width="1.4" stroke-linecap="round">
          <line x1="30.5" y1="80.5" x2="35.6" y2="77.5"/>
          <line x1="25" y1="60.5" x2="31" y2="60.5"/>
          <line x1="30.5" y1="40.5" x2="35.6" y2="43.5"/>
          <line x1="66" y1="19" x2="66" y2="25"/>
          <line x1="101.5" y1="40.5" x2="96.4" y2="43.5"/>
          <line x1="107" y1="60.5" x2="101" y2="60.5"/>
          <line x1="101.5" y1="80.5" x2="96.4" y2="77.5"/>
        </g>
        <line class="dial-needle" x1="66" y1="60.5" x2="96" y2="41.5" stroke="#050b27" stroke-width="2" stroke-linecap="round"/>
        <circle class="dial-pivot-halo" cx="66" cy="60.5" r="8" fill="rgba(56,134,239,0.15)"/>
        <circle cx="66" cy="60.5" r="3.8" fill="#3886ef"/>
      </svg>`;
    }
    if (type === "nodes") {
      return `<svg class="motif-svg motif-nodes" viewBox="0 0 144 96" fill="none" aria-hidden="true">
        <g stroke="rgba(5,11,39,0.18)" stroke-width="1.2">
          <line x1="22" y1="26" x2="54" y2="18"/>
          <line x1="22" y1="26" x2="30" y2="70"/>
          <line x1="30" y1="70" x2="72" y2="48"/>
          <line x1="30" y1="70" x2="88" y2="78"/>
          <line x1="88" y1="78" x2="120" y2="54"/>
          <line x1="112" y1="20" x2="120" y2="54"/>
          <line x1="54" y1="18" x2="112" y2="20"/>
        </g>
        <g stroke="rgba(0,149,154,0.62)" stroke-width="1.8">
          <line x1="72" y1="48" x2="54" y2="18"/>
          <line x1="72" y1="48" x2="112" y2="20"/>
          <line x1="72" y1="48" x2="120" y2="54"/>
        </g>
        <g class="nodes-packets" stroke="#3886ef" stroke-width="2.2" stroke-linecap="round">
          <line class="nodes-packet nodes-packet--1" pathLength="100" x1="72" y1="48" x2="54" y2="18" stroke-dasharray="16 84"/>
          <line class="nodes-packet nodes-packet--2" pathLength="100" x1="72" y1="48" x2="112" y2="20" stroke-dasharray="16 84"/>
          <line class="nodes-packet nodes-packet--3" pathLength="100" x1="72" y1="48" x2="120" y2="54" stroke-dasharray="16 84"/>
        </g>
        <circle class="nodes-hub-halo" cx="72" cy="48" r="11" fill="rgba(0,149,154,0.13)"/>
        <circle cx="72" cy="48" r="5" fill="#00959a"/>
        <circle class="nodes-sat nodes-sat--1" cx="54" cy="18" r="3.6" fill="rgba(56,134,239,0.8)"/>
        <circle class="nodes-sat nodes-sat--2" cx="120" cy="54" r="3.6" fill="rgba(56,134,239,0.8)"/>
        <circle cx="22" cy="26" r="3" fill="rgba(5,11,39,0.36)"/>
        <circle cx="30" cy="70" r="3" fill="rgba(5,11,39,0.36)"/>
        <circle cx="88" cy="78" r="3" fill="rgba(5,11,39,0.36)"/>
        <circle cx="112" cy="20" r="3.2" fill="rgba(5,11,39,0.45)"/>
      </svg>`;
    }
    if (type === "stack") {
      return `<svg class="motif-svg motif-stack" viewBox="0 0 132 104" fill="none" aria-hidden="true">
        <g class="stack-guides" stroke="rgba(5,11,39,0.12)" stroke-width="1" stroke-dasharray="2 3">
          <line x1="66" y1="14" x2="66" y2="92"/>
          <line x1="18" y1="34" x2="18" y2="70"/>
          <line x1="114" y1="34" x2="114" y2="70"/>
        </g>
        <g class="stack-layer-bot">
          <polygon points="66,50 114,70 66,90 18,70" fill="rgba(5,11,39,0.08)" stroke="rgba(5,11,39,0.32)" stroke-width="1.4" stroke-linejoin="round"/>
        </g>
        <g class="stack-layer-mid">
          <polygon points="66,32 114,52 66,72 18,52" fill="rgba(56,134,239,0.12)" stroke="rgba(56,134,239,0.58)" stroke-width="1.4" stroke-linejoin="round"/>
        </g>
        <g class="stack-layer-top">
          <polygon points="66,14 114,34 66,54 18,34" fill="rgba(0,149,154,0.14)" stroke="rgba(0,149,154,0.75)" stroke-width="1.6" stroke-linejoin="round"/>
          <circle class="stack-dot" cx="66" cy="34" r="3" fill="#00959a"/>
        </g>
      </svg>`;
    }
    if (type === "steps") {
      return `<svg class="motif-svg motif-steps" viewBox="0 0 144 92" fill="none" aria-hidden="true">
        <line x1="10" y1="78" x2="134" y2="78" stroke="rgba(5,11,39,0.18)" stroke-width="1.2" stroke-dasharray="3 3"/>
        <line x1="10" y1="48" x2="134" y2="48" stroke="rgba(5,11,39,0.08)" stroke-width="1"/>
        <polygon points="14,78 14,68 42,68 42,54 70,54 70,38 98,38 98,20 128,20 128,78" fill="rgba(0,149,154,0.11)"/>
        <polyline points="14,68 42,68 42,54 70,54 70,38 98,38 98,20 128,20" stroke="rgba(0,149,154,0.78)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        <polyline class="steps-trace" pathLength="100" points="14,68 42,68 42,54 70,54 70,38 98,38 98,20 128,20" stroke="#3886ef" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="22 78"/>
        <circle class="steps-dot steps-dot--1" cx="42" cy="54" r="2.6" fill="rgba(5,11,39,0.38)"/>
        <circle class="steps-dot steps-dot--2" cx="70" cy="38" r="2.6" fill="rgba(5,11,39,0.38)"/>
        <circle class="steps-dot steps-dot--3" cx="98" cy="20" r="2.8" fill="#00959a"/>
        <g class="steps-peak">
          <circle class="steps-peak-halo" cx="128" cy="20" r="8" fill="rgba(56,134,239,0.15)"/>
          <circle cx="128" cy="20" r="3.6" fill="#3886ef"/>
        </g>
      </svg>`;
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

  window.DCMotifs = {
    list: MOTIFS.slice(),
    labels: MOTIF_LABELS,
    render: renderMotif,
  };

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

    const targets = items.map((m) => resolveMetricTarget(m, REPORTS, metricsPayload?.sourceReport));

    grid.innerHTML = items
      .map((m, idx) => {
        const target = targets[idx];
        const pending = Boolean(target?.pending || !target?.report);
        const cls = pending ? "metric-card is-pending" : "metric-card";
        const attrs = pending
          ? ' disabled aria-disabled="true" title="专题报告整理中，上线后自动开放阅读"'
          : "";
        return `
      <button type="button" class="${cls}" data-metric-idx="${idx}"${attrs}>
        <span class="corner-pixel corner-pixel--bottom" aria-hidden="true"></span>
        <div class="metric-numeral scroll-reveal-text" data-reveal-text data-reveal-mode="light" data-reveal-split="char">${escapeHtml(m.value || "-")}</div>
        <div class="metric-visual">${renderMotif(m.motif || defaultMotifs[idx % 4])}</div>
        <div class="metric-footer">
          <div class="metric-label">${escapeHtml(m.label || "")}</div>
          <div class="metric-sub">${escapeHtml(m.sub || "")}</div>
        </div>
      </button>
    `;
      })
      .join("");

    // Register newly rendered metric numerals into the scroll-scrubbed blue-wave reveal
    grid.querySelectorAll(".metric-numeral").forEach((numEl) => {
      rebuildScrollRevealGroup(numEl);
    });

    grid.querySelectorAll(".metric-card").forEach((card) => {
      const target = targets[Number(card.dataset.metricIdx)];
      if (!target || target.pending || !target.report) return;
      const prefetch = () => {
        prefetchReportContent(target.report.id, 60);
      };
      card.addEventListener("pointerenter", prefetch);
      card.addEventListener("focus", prefetch);
      card.addEventListener("click", () => {
        openReport(target.report.id, target.anchor);
      });
    });
  }

  function initMetricsVisibilityObserver() {
    const section = document.querySelector(".metrics-section");
    if (!section || typeof IntersectionObserver !== "function") return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          section.classList.toggle("is-offscreen", !entry.isIntersecting);
        });
      },
      { rootMargin: "120px 0px" }
    );
    io.observe(section);
  }

  async function loadDailyMetrics() {
    renderMetrics(DAILY_METRICS);
    if (window.location.protocol === "file:") return;
    try {
      const res = await fetch("data/daily_metrics.json", { cache: "no-cache" });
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
  let revealTicking = false;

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
    const words = Array.from(el.querySelectorAll(".reveal-word"));
    return {
      el,
      mode,
      words,
      states: new Int8Array(words.length).fill(-1),
    };
  }

  function updateScrollReveal() {
    if (document.body.classList.contains("is-reader")) return;
    const vh = window.innerHeight || 800;
    const scrollBottomGap = Math.max(0, document.documentElement.scrollHeight - (window.scrollY + vh));
    revealGroups.forEach(({ el, mode, words, states }) => {
      if (!el || !words.length) return;
      const rect = el.getBoundingClientRect();
      // Skip elements far outside the viewport once initialized
      if (states[0] !== -1 && (rect.bottom < -160 || rect.top > vh + 160)) return;
      const start = vh * 0.98;
      const end = vh * 0.48;
      let raw = (start - rect.top) / Math.max(140, start - end);
      if (el.classList.contains("metric-numeral") && rect.top < vh * 0.88) {
        raw = 1;
      }
      if (scrollBottomGap < 80 && rect.top < vh * 0.85) {
        raw = Math.max(raw, 1 - scrollBottomGap / 80);
      }
      const progress = Math.max(0, Math.min(1, raw));
      const total = Math.max(1, words.length);

      words.forEach((w, i) => {
        const wordStart = (i / total) * 0.72;
        const local = (progress - wordStart) / 0.28;
        const nextState = local <= 0 ? 0 : local < 0.62 ? 1 : 2;
        if (states[i] === nextState) return;
        states[i] = nextState;

        if (nextState === 0) {
          w.style.opacity = mode === "dark" ? "0.24" : "0.36";
          w.style.color = mode === "dark" ? "#ffffff" : "#050b27";
        } else if (nextState === 1) {
          w.style.opacity = "1";
          w.style.color = mode === "dark" ? "#00d2d2" : "#00959a";
        } else {
          w.style.opacity = "1";
          w.style.color = mode === "dark" ? "#ffffff" : "#050b27";
        }
      });
    });
  }

  function scheduleScrollReveal() {
    if (revealTicking) return;
    revealTicking = true;
    requestAnimationFrame(() => {
      revealTicking = false;
      updateScrollReveal();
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

    window.addEventListener("scroll", scheduleScrollReveal, { passive: true });
    window.addEventListener("resize", scheduleScrollReveal, { passive: true });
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
      const meta = r._searchMeta || `${r.title} ${r.summary} ${r.category} ${r.filename}`.toLowerCase();
      return meta.includes(q);
    });
  }

  function buildPageNumbers(current, total) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const pages = new Set([1, total, current, current - 1, current + 1]);
    if (current <= 3) {
      pages.add(2);
      pages.add(3);
      pages.add(4);
    }
    if (current >= total - 2) {
      pages.add(total - 1);
      pages.add(total - 2);
      pages.add(total - 3);
    }
    const sorted = Array.from(pages)
      .filter((p) => p >= 1 && p <= total)
      .sort((a, b) => a - b);
    const out = [];
    sorted.forEach((p, idx) => {
      if (idx > 0 && p - sorted[idx - 1] > 1) out.push("…");
      out.push(p);
    });
    return out;
  }

  function renderArchiveSkeleton(list) {
    list.innerHTML = Array.from({ length: 5 }, () =>
      `<div class="archive-skeleton" aria-hidden="true">
        <span class="sk-line sk-line--title"></span>
        <span class="sk-line sk-line--cat"></span>
        <span class="sk-line sk-line--date"></span>
      </div>`
    ).join("");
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

    if (!indexLoaded && REPORTS.length === 0) {
      empty.hidden = true;
      if (pager) pager.innerHTML = "";
      renderArchiveSkeleton(list);
      return;
    }

    const filtered = getFilteredReports();
    empty.hidden = filtered.length > 0;

    const totalPages = Math.max(1, Math.ceil(filtered.length / ARCHIVE_PAGE_SIZE));
    if (archivePage > totalPages) archivePage = totalPages;
    if (archivePage < 1) archivePage = 1;

    const startIdx = (archivePage - 1) * ARCHIVE_PAGE_SIZE;
    const pageItems = filtered.slice(startIdx, startIdx + ARCHIVE_PAGE_SIZE);

    list.innerHTML = pageItems
      .map((r, idx) => {
        const firstDate = getFirstPublishedDate(r);
        const latestDate = getLatestDate(r);
        const dateTitle =
          r.isUpdated && r.updatedDate && r.updatedDate !== firstDate
            ? ` title="更新于 ${escapeHtml(r.updatedDate)} · 首次发布 ${escapeHtml(firstDate)}"`
            : "";
        return `
      <button type="button" class="archive-row ${idx === 0 ? "is-active" : ""}" data-report-id="${escapeHtml(r.id)}" data-row-idx="${idx}">
        <div class="archive-row-main">
          <div class="archive-row-title">${archiveIcon(r)}<span class="archive-row-title-text">${escapeHtml(r.title)}</span>${r.isUpdated ? renderUpdatedBadge(latestDate, true) : ""}</div>
          <div class="archive-row-cat">${escapeHtml(r.category)}</div>
          <div class="archive-row-date"${dateTitle}>${escapeHtml(latestDate)}</div>
          <div class="archive-row-srcs">${r.sourceCount > 0 ? `[${r.sourceCount} 源]` : "专题"}</div>
        </div>
        <div class="archive-row-summary-wrap">
          <div class="archive-row-summary-clip">
            <p class="archive-row-summary">${escapeHtml(r.summary)}</p>
          </div>
        </div>
      </button>
    `;
      })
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
      const rid = row.dataset.reportId;
      row.addEventListener("pointerenter", () => prefetchReportContent(rid, 80));
      row.addEventListener("pointerleave", () => cancelPrefetch(rid));
      row.addEventListener("focus", () => {
        activateRow(row);
        prefetchReportContent(rid, 80);
      });
      row.addEventListener("click", () => openReport(rid));
    });

    if (pager) {
      if (filtered.length <= ARCHIVE_PAGE_SIZE) {
        pager.innerHTML =
          filtered.length > 0
            ? `<div class="pagination-meta">共 ${filtered.length} 条（单页最多 ${ARCHIVE_PAGE_SIZE} 条）</div>`
            : "";
      } else {
        const endNum = Math.min(startIdx + ARCHIVE_PAGE_SIZE, filtered.length);
        const pageButtons = buildPageNumbers(archivePage, totalPages)
          .map((p) => {
            if (p === "…") return `<span class="page-ellipsis" aria-hidden="true">…</span>`;
            return `<button type="button" class="page-btn ${p === archivePage ? "is-active" : ""}" data-page="${p}">${p}</button>`;
          })
          .join("");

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
    if (!searchInput) return;
    let debounceTimer = null;
    let composing = false;
    const applySearch = () => {
      clearTimeout(debounceTimer);
      searchQuery = searchInput.value;
      archivePage = 1;
      renderArchive();
    };
    searchInput.addEventListener("compositionstart", () => {
      composing = true;
    });
    searchInput.addEventListener("compositionend", () => {
      composing = false;
      applySearch();
    });
    searchInput.addEventListener("input", () => {
      if (composing) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(applySearch, 120);
    });
  }

  /* ========================================================================
     6. FEATURED DEEP-DIVE CAROUSEL
     ======================================================================== */
  function renderFeatured(animate = false) {
    const slide = FEATURED[activeFeatured];
    if (!slide) return;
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
      const gapText = String(slide.gap || "").trim();
      gapEl.textContent = gapText;
      gapEl.hidden = !gapText;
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
    const featReadBtn = document.getElementById("featured-read-btn");
    const prefetchFeatured = () => {
      const slide = FEATURED[activeFeatured];
      if (!slide) return;
      const report = findReportByMatch(slide.match);
      if (report) prefetchReportContent(report.id, 60);
    };
    featReadBtn?.addEventListener("pointerenter", prefetchFeatured);
    featReadBtn?.addEventListener("focus", prefetchFeatured);
    featReadBtn?.addEventListener("click", () => {
      const slide = FEATURED[activeFeatured];
      if (!slide) return;
      const report = findReportByMatch(slide.match);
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

  function loadSystemFeedback() {
    try {
      const raw = localStorage.getItem(SYSTEM_FEEDBACK_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveSystemFeedback(list) {
    localStorage.setItem(SYSTEM_FEEDBACK_STORAGE_KEY, JSON.stringify(list));
  }

  function formatNowBjt() {
    const now = new Date();
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
    const bjt = new Date(utcMs + 8 * 3600000);
    const pad = (n) => String(n).padStart(2, "0");
    return `${bjt.getFullYear()}-${pad(bjt.getMonth() + 1)}-${pad(bjt.getDate())} ${pad(
      bjt.getHours()
    )}:${pad(bjt.getMinutes())}`;
  }

  function renderSystemFeedback() {
    const list = loadSystemFeedback();
    const countEl = document.getElementById("feedback-count");
    const ul = document.getElementById("feedback-list");
    const empty = document.getElementById("feedback-empty");
    if (!ul || !countEl || !empty) return;

    countEl.textContent = String(list.length);
    empty.hidden = list.length > 0;

    ul.innerHTML = list
      .map(
        (item, idx) => `
      <li class="queue-item">
        <div class="queue-item-body">
          <div class="queue-item-content">${escapeHtml(item.content)}</div>
          <div class="queue-item-subrow">
            <span class="queue-item-tag">${escapeHtml(item.category || "功能建议")}</span>
            ${
              item.contact
                ? `<span class="queue-item-contact">${escapeHtml(item.contact)}</span>`
                : ""
            }
            <span class="queue-item-meta">${escapeHtml(item.createdAt || "")}</span>
          </div>
        </div>
        <button type="button" class="queue-remove feedback-remove" data-remove-fb-idx="${idx}" aria-label="移除反馈">×</button>
      </li>
    `
      )
      .join("");

    ul.querySelectorAll(".feedback-remove").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = loadSystemFeedback();
        const removed = next.splice(Number(btn.dataset.removeFbIdx), 1)[0];
        saveSystemFeedback(next);
        renderSystemFeedback();
        if (removed && typeof removed.id === "number" && window.DCApi) {
          window.DCApi.removeSystemFeedback(removed.id).then((res) => {
            if (res.ok && Array.isArray(res.data)) {
              saveSystemFeedback(res.data);
              renderSystemFeedback();
            }
          });
        }
      });
    });
  }

  async function syncSystemFeedbackFromServer() {
    const api = window.DCApi;
    if (!api) return;
    const res = await api.listSystemFeedback();
    if (res.ok && Array.isArray(res.data)) {
      saveSystemFeedback(res.data);
      renderSystemFeedback();
    }
  }

  function initSearchAndSubscribe() {
    const card = document.querySelector(".prompt-mockup");
    const input = document.getElementById("prompt-search-input");
    const tw = document.getElementById("prompt-typewriter");
    const submit = document.getElementById("prompt-search-submit");
    const outcome = document.getElementById("search-outcome");
    const dbStatus = document.getElementById("prompt-db-status");
    const searchChips = document.getElementById("prompt-search-chips");
    const feedbackChips = document.getElementById("prompt-feedback-chips");
    const feedbackMeta = document.getElementById("prompt-feedback-meta");
    const contactInput = document.getElementById("prompt-feedback-contact");
    const queueDrawer = document.getElementById("queue-drawer");
    const feedbackDrawer = document.getElementById("feedback-drawer");
    const modeButtons = document.querySelectorAll(".prompt-mode-btn");
    if (!input || !tw || !outcome) return;

    const SEARCH_PHRASES = [
      "输入 8797 / S-CORE / 星火 检索现有报告…",
      "输入未收录课题，例如：车载卫星通信…",
      "检索不到将自动提示加入专题研究订阅队列…",
    ];
    const FEEDBACK_PHRASES = [
      "欢迎吐槽或提建议：报告内容、检索体验、界面交互…",
      "例如：希望能按车型对比座舱芯片方案…",
      "例如：某篇报告里的引用链接打不开或有误…",
    ];
    let pIdx = 0;
    let cIdx = 0;
    let deleting = false;
    let twTimer = null;
    let promptInView = true;

    const updatePromptFooterStatus = () => {
      if (!dbStatus) return;
      if (promptMode === "feedback") {
        dbStatus.textContent = `${input.value.trim().length} / ${MAX_FEEDBACK_LENGTH} chars`;
      } else {
        dbStatus.textContent = indexLoaded ? `KB Index · ${REPORTS.length} docs` : "KB Index · 加载中…";
      }
    };

    const setPromptMode = (mode) => {
      promptMode = mode === "feedback" ? "feedback" : "search";
      const isFeedback = promptMode === "feedback";
      card?.classList.toggle("is-feedback-mode", isFeedback);
      modeButtons.forEach((btn) => {
        const active = btn.dataset.promptMode === promptMode;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", active ? "true" : "false");
      });
      if (searchChips) searchChips.hidden = isFeedback;
      if (feedbackChips) feedbackChips.hidden = !isFeedback;
      if (feedbackMeta) feedbackMeta.hidden = !isFeedback;
      if (queueDrawer) queueDrawer.hidden = isFeedback;
      if (feedbackDrawer) feedbackDrawer.hidden = !isFeedback;
      input.setAttribute(
        "aria-label",
        isFeedback ? "输入你对本系统的反馈或建议" : "输入关键词检索知识库或提交专题订阅"
      );
      if (submit) {
        const label = isFeedback ? "提交反馈" : "检索或订阅";
        submit.setAttribute("aria-label", label);
        submit.setAttribute("title", label);
      }
      outcome.hidden = true;
      pIdx = 0;
      cIdx = 0;
      deleting = false;
      tw.textContent = "";
      updatePromptFooterStatus();
    };

    updatePromptFooterStatus();

    const scheduleTick = (ms) => {
      clearTimeout(twTimer);
      twTimer = setTimeout(tick, ms);
    };

    const canAnimateTypewriter = () =>
      promptInView && !document.hidden && !document.body.classList.contains("is-reader");

    const tick = () => {
      if (!canAnimateTypewriter()) {
        twTimer = null;
        return;
      }
      if (document.activeElement === input || input.value.length > 0) {
        tw.classList.add("is-hidden");
        scheduleTick(400);
        return;
      }
      tw.classList.remove("is-hidden");
      const phrases = promptMode === "feedback" ? FEEDBACK_PHRASES : SEARCH_PHRASES;
      const current = phrases[pIdx % phrases.length];
      if (!deleting) {
        cIdx++;
        tw.textContent = current.slice(0, cIdx);
        if (cIdx >= current.length) {
          deleting = true;
          scheduleTick(1800);
          return;
        }
        scheduleTick(68);
      } else {
        cIdx--;
        tw.textContent = current.slice(0, cIdx);
        if (cIdx <= 0) {
          deleting = false;
          pIdx = (pIdx + 1) % phrases.length;
          scheduleTick(320);
          return;
        }
        scheduleTick(34);
      }
    };

    const resumeTypewriter = () => {
      if (canAnimateTypewriter() && !twTimer) tick();
    };
    if (card && typeof IntersectionObserver === "function") {
      const twIo = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            promptInView = entry.isIntersecting;
            if (promptInView) resumeTypewriter();
            else {
              clearTimeout(twTimer);
              twTimer = null;
            }
          });
        },
        { rootMargin: "40px 0px" }
      );
      twIo.observe(card);
    }
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) resumeTypewriter();
    });
    window.addEventListener("hashchange", () => setTimeout(resumeTypewriter, 50));
    tick();

    const showFeedbackOutcome = (message, isError = false) => {
      outcome.hidden = false;
      outcome.innerHTML = `<div class="outcome-header ${
        isError ? "outcome-header--error" : "outcome-header--feedback"
      }"><span>${escapeHtml(message)}</span></div>`;
    };

    const submitSystemFeedback = async () => {
      const content = input.value.trim();
      const contact = (contactInput ? contactInput.value : "").trim();
      if (!content) {
        showFeedbackOutcome("请先输入你的反馈内容后再提交。", true);
        input.focus();
        return;
      }
      if (content.length > MAX_FEEDBACK_LENGTH) {
        showFeedbackOutcome(`反馈内容不能超过 ${MAX_FEEDBACK_LENGTH} 字。`, true);
        return;
      }
      const category = activeFeedbackCategory || "功能建议";
      if (submit) submit.disabled = true;
      try {
        if (window.DCApi && typeof window.DCApi.addSystemFeedback === "function") {
          const res = await window.DCApi.addSystemFeedback(content, category, contact);
          if (res.ok && Array.isArray(res.data)) {
            saveSystemFeedback(res.data);
            renderSystemFeedback();
            input.value = "";
            updatePromptFooterStatus();
            showFeedbackOutcome(`✓ 感谢你的反馈！已记录「${category}」，管理员可在后台查看。`);
            return;
          }
          if (
            !res.ok &&
            ["rate_limited", "invalid_feedback", "invalid_contact"].includes(res.error)
          ) {
            showFeedbackOutcome(res.message || "提交失败，请检查内容后重试。", true);
            return;
          }
        }
        const localList = loadSystemFeedback();
        localList.unshift({
          id: "local-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
          category,
          content,
          contact,
          status: "new",
          createdAt: formatNowBjt(),
        });
        saveSystemFeedback(localList);
        renderSystemFeedback();
        input.value = "";
        updatePromptFooterStatus();
        outcome.hidden = true;
      } finally {
        if (submit) submit.disabled = false;
      }
    };

    let searchSeq = 0;

    const renderSearchMatches = (q, matches, note = "") => {
      const ql = q.toLowerCase();
      outcome.hidden = false;

      if (matches.length > 0) {
        const hitExists = loadQueue().some((it) => it.topic.toLowerCase() === ql);
        outcome.innerHTML = `
          <div class="outcome-header">
            <span>检索「<strong>${escapeHtml(q)}</strong>」命中 <strong>${matches.length}</strong> 篇知识库文章${note ? ` <small style="opacity:.65">(${escapeHtml(note)})</small>` : ""}：</span>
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
                <span class="outcome-item-title">${escapeHtml(r.title)}${r.isUpdated ? " " + renderUpdatedBadge(getLatestDate(r), true) : ""}</span>
                ${r.snippet ? `<span class="outcome-item-snippet">${escapeHtml(r.snippet)}</span>` : ""}
                <span class="outcome-item-meta">${escapeHtml(r.category)} · ${escapeHtml(getLatestDate(r))}</span>
              </button>
            `
              )
              .join("")}
          </div>
        `;
        outcome.querySelectorAll("[data-open-report]").forEach((btn) => {
          const rid = btn.dataset.openReport;
          btn.addEventListener("pointerenter", () => prefetchReportContent(rid, 60));
          btn.addEventListener("click", () => openReport(rid));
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
            <span>知识库暂未收录「<strong>${escapeHtml(q)}</strong>」${note ? ` <small style="opacity:.65">(${escapeHtml(note)})</small>` : ""}，是否加入订阅队列进行专题研究？</span>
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

    const filterLocalMatches = (ql) =>
      REPORTS.filter((r) => {
        const meta = r._searchMeta || `${r.title} ${r.summary} ${r.category} ${r.filename}`.toLowerCase();
        if (meta.includes(ql)) return true;
        const body = getCachedContent(r);
        return typeof body === "string" && body.toLowerCase().includes(ql);
      });

    const executeSearch = async (val) => {
      const q = (val !== undefined ? val : input.value).trim();
      if (!q) {
        outcome.hidden = true;
        return;
      }
      const seq = ++searchSeq;
      const ql = q.toLowerCase();

      // 1. Prefer instant server-side full-text search when backend is available
      if (window.DCApi && typeof window.DCApi.searchReports === "function" && window.location.protocol !== "file:") {
        const res = await window.DCApi.searchReports(q, 50);
        if (seq !== searchSeq) return;
        if (res.ok && res.data && Array.isArray(res.data.matches)) {
          renderSearchMatches(q, res.data.matches);
          return;
        }
      }

      // 2. Fallback: metadata + cached articles immediately, then lazily load full corpus once on HTTP
      const initialMatches = filterLocalMatches(ql);
      if (fullCorpusLoaded || window.location.protocol === "file:") {
        renderSearchMatches(q, initialMatches);
        return;
      }
      renderSearchMatches(q, initialMatches, "正在检索全文…");
      const ok = await ensureFullCorpus();
      if (seq !== searchSeq) return;
      renderSearchMatches(q, filterLocalMatches(ql), ok ? "" : "仅标题与摘要");
    };

    const triggerSubmit = () => {
      if (promptMode === "feedback") {
        submitSystemFeedback();
      } else {
        executeSearch();
      }
    };

    submit?.addEventListener("click", triggerSubmit);
    input.addEventListener("input", () => {
      if (input.value.length > 0) tw.classList.add("is-hidden");
      if (promptMode === "feedback") updatePromptFooterStatus();
    });
    input.addEventListener("focus", () => tw.classList.add("is-hidden"));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") triggerSubmit();
    });
    contactInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submitSystemFeedback();
    });
    modeButtons.forEach((btn) => {
      btn.addEventListener("click", () => setPromptMode(btn.dataset.promptMode));
    });
    document.querySelectorAll("#prompt-search-chips .prompt-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const q = chip.dataset.quickQuery || "";
        input.value = q;
        tw.classList.add("is-hidden");
        executeSearch(q);
      });
    });
    document.querySelectorAll("#prompt-feedback-chips .prompt-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        activeFeedbackCategory = chip.dataset.feedbackCategory || "功能建议";
        document.querySelectorAll("#prompt-feedback-chips .prompt-chip").forEach((c) => {
          c.classList.toggle("is-active", c === chip);
        });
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

    document.getElementById("btn-export-feedback")?.addEventListener("click", () => {
      const data = {
        exportedAt: new Date().toISOString(),
        type: "system_feedback",
        items: loadSystemFeedback(),
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "system_feedback.json";
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById("btn-clear-feedback")?.addEventListener("click", () => {
      const current = loadSystemFeedback();
      saveSystemFeedback([]);
      renderSystemFeedback();
      if (window.DCApi && typeof window.DCApi.removeSystemFeedback === "function") {
        current
          .filter((item) => typeof item.id === "number")
          .forEach((item) => window.DCApi.removeSystemFeedback(item.id));
      }
    });

    renderQueue();
    syncQueueFromServer();
    renderSystemFeedback();
    syncSystemFeedbackFromServer();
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
  const REF_GROUP_RE = /(?:\[|【)((?:Doc-\d+|T\d+-D\d+|R\d+)(?:(?:\s*[,，、;；/]\s*|\s+)(?:Doc-\d+|T\d+-D\d+|R\d+))*)(?:\]|】)/gi;
  const REF_SINGLE_RE = /(Doc-\d+|T\d+-D\d+|R\d+)/gi;
  const REF_LI_RE = /^(?:\*\*)?(?:\[|【)(Doc-\d+|T\d+-D\d+|R\d+)(?:\]|】)(?:\*\*)?([\s\S]*)$/i;
  const REF_TD_RE = /^(?:\*\*)?(?:\[|【)?(Doc-\d+|T\d+-D\d+|R\d+)(?:\]|】)?(?:\*\*)?$/i;
  const BRIEF_PRIORITY_LI_RE = /^(?:\*\*)?\[(P[012])\](?:\*\*)?\s+([\s\S]+)$/;
  const BRIEF_PRIORITY_TD_RE = /^(?:\*\*)?\[?(P[012])\]?(?:\*\*)?$/;
  const BRIEF_PRIORITY_META = {
    P0: { icon: "depth", title: "P0 深度技术剖析" },
    P1: { icon: "explore", title: "P1 前沿技术探索" },
    P2: { icon: "brief", title: "P2 行业简讯" },
  };
  function renderBriefPriorityBadge(level) {
    const meta = BRIEF_PRIORITY_META[level];
    if (!meta) return escapeHtml(`[${level}]`);
    return `<span class="priority-badge priority-badge--brief" data-priority="${level}" title="${meta.title}" aria-label="${meta.title}"><svg width="15" height="15" aria-hidden="true" focusable="false"><use href="#icon-${meta.icon}"/></svg><strong>${level}</strong></span>`;
  }
  const CITE_ICON_SVG =
    '<svg class="doc-cite-icon" viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 1.5h4.1L9.5 3.9v6.1a.75.75 0 0 1-.75.75H3.25a.75.75 0 0 1-.75-.75V2.25A.75.75 0 0 1 3 1.5Z"/><path d="M7 1.5V4h2.5"/></svg>';

  function renderCiteGroup(rawMatch, inner, ctx) {
    if (!ctx || !ctx.definedRefs || ctx.definedRefs.size === 0) return rawMatch;
    const tags = inner.match(REF_SINGLE_RE);
    if (!tags || !tags.length) return rawMatch;
    let renderedAny = false;
    const chips = tags.map((tag) => {
      const key = tag.toLowerCase();
      if (!ctx.definedRefs.has(key)) return `[${escapeHtml(tag)}]`;
      renderedAny = true;
      ctx.citeSeq[key] = (ctx.citeSeq[key] || 0) + 1;
      const citeId = `cite-${key}-${ctx.citeSeq[key]}`;
      const shortLabel = formatCiteLabel(tag);
      const preview = ctx.refTitles.get(key);
      const tooltip = preview ? `[${tag}] ${preview}` : `查看参考文献 [${tag}]`;
      return `<a href="#ref-${key}" class="doc-cite-link" data-ref-key="${key}" id="${citeId}" aria-label="参考文献 ${escapeHtml(tag)}" title="${escapeHtml(tooltip)}">${CITE_ICON_SVG}<span class="doc-cite-num">${escapeHtml(shortLabel)}</span></a>`;
    });
    return renderedAny ? chips.join("") : rawMatch;
  }

  function formatCiteLabel(tag) {
    const docMatch = /^Doc-0*(\d+)$/i.exec(tag);
    if (docMatch) return docMatch[1];
    const trackMatch = /^(T\d+)-D0*(\d+)$/i.exec(tag);
    if (trackMatch) return `${trackMatch[1].toUpperCase()}·${trackMatch[2]}`;
    return tag.toUpperCase();
  }

  function extractRefPreview(rawLine) {
    const cleaned = rawLine
      .replace(/^[-*]\s*/, "")
      .replace(/^\|\s*/, "")
      .replace(/^(?:\*\*)?\[?(?:Doc-\d+|T\d+-D\d+|R\d+)\]?(?:\*\*)?[\s｜|·：:]*/i, "")
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[*_`]+/g, "")
      .split(/[｜|·；;]/)[0]
      .trim();
    if (!cleaned) return "";
    return cleaned.length > 68 ? cleaned.slice(0, 68) + "…" : cleaned;
  }

  function findReportByFilename(url) {
    if (!url || !url.endsWith(".md")) return null;
    const base = url.split("/").pop();
    return REPORTS.find((r) => r.filename === base) || null;
  }

  function trimBareUrl(rawUrl) {
    let url = rawUrl;
    let trailing = "";
    while (url.length > 0) {
      const last = url[url.length - 1];
      if (/[.,;:!?]/.test(last)) {
        trailing = last + trailing;
        url = url.slice(0, -1);
      } else if (last === ")" && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) {
        trailing = last + trailing;
        url = url.slice(0, -1);
      } else if (last === "]" && (url.match(/\[/g) || []).length < (url.match(/\]/g) || []).length) {
        trailing = last + trailing;
        url = url.slice(0, -1);
      } else {
        break;
      }
    }
    return { url, trailing };
  }

  const MULTI_PART_TLDS = new Set([
    "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn",
    "co.jp", "ne.jp", "or.jp", "go.jp", "ac.jp",
    "co.kr", "or.kr", "go.kr", "ne.kr",
    "co.uk", "org.uk", "gov.uk", "ac.uk",
    "com.tw", "org.tw", "gov.tw", "edu.tw", "net.tw",
    "com.hk", "org.hk", "gov.hk", "edu.hk",
    "com.sg", "com.au", "com.br", "co.in",
  ]);
  const SITE_HOST_OVERRIDES = {
    "mp.weixin.qq.com": "weixin",
    "eetimes.itmedia.co.jp": "eetimes",
    "news.cn": "news.cn",
    "blog.google": "google",
  };
  const BRIEF_META_SOURCE_RE =
    /^(\*\*分类与级别\*\*.*?\*\*发布日期与来源\*\*\s*[：:][^｜|]*[｜|]|\*\*发布日期与来源\*\*\s*[：:][^｜|]*[｜|])(.*)$/;

  function sanitizePublicUrl(rawUrl) {
    const str = String(rawUrl || "").trim();
    const m = /^(https?:\/\/[^\s<>"'\\（）()【】《》，。；、]+)/i.exec(str);
    if (!m) return "";
    return m[1].replace(/[.,;:!?。；，、]+$/, "");
  }

  function extractSiteLabel(rawUrl) {
    const cleanUrl = sanitizePublicUrl(rawUrl);
    if (!cleanUrl) return { siteLabel: "", cleanUrl: "", hostname: "" };
    const hm = /^https?:\/\/([^/?#:]+)/i.exec(cleanUrl);
    if (!hm) return { siteLabel: "", cleanUrl, hostname: "" };
    const hostname = hm[1].toLowerCase().replace(/^www\./, "");
    let siteLabel = SITE_HOST_OVERRIDES[hostname] || "";
    if (!siteLabel) {
      const parts = hostname.split(".").filter(Boolean);
      if (parts.length <= 1) {
        siteLabel = hostname;
      } else if (parts[parts.length - 1] === "google") {
        siteLabel = "google";
      } else if (parts.length >= 3 && MULTI_PART_TLDS.has(`${parts[parts.length - 2]}.${parts[parts.length - 1]}`)) {
        siteLabel = parts[parts.length - 3];
      } else {
        siteLabel = parts[parts.length - 2];
      }
    }
    return { siteLabel, cleanUrl, hostname };
  }

  function renderBriefSourceMetaParagraph(lineText, ctx) {
    const m = BRIEF_META_SOURCE_RE.exec(lineText);
    if (!m) return null;
    const prefix = m[1];
    const suffix = m[2];
    const entries = [];
    const seenUrls = new Set();
    const mdLinkRe = /\[([^\]]*)\]\(([^)]+)\)/g;
    let lm;
    while ((lm = mdLinkRe.exec(suffix)) !== null) {
      const info = extractSiteLabel(lm[2]);
      if (!info.cleanUrl || seenUrls.has(info.cleanUrl)) continue;
      seenUrls.add(info.cleanUrl);
      entries.push({ ...info, rawLabel: lm[1].trim() });
    }
    if (!entries.length) {
      const bareRe = /https?:\/\/[^\s<>"'\\（）()【】《》，。；、｜|]+/gi;
      let bm;
      while ((bm = bareRe.exec(suffix)) !== null) {
        const info = extractSiteLabel(bm[0]);
        if (!info.cleanUrl || seenUrls.has(info.cleanUrl)) continue;
        seenUrls.add(info.cleanUrl);
        entries.push({ ...info, rawLabel: "" });
      }
    }
    if (!entries.length) {
      return `${renderInline(prefix, ctx)}${renderInline(suffix, ctx)}`;
    }
    const totals = Object.create(null);
    for (const ent of entries) {
      totals[ent.siteLabel] = (totals[ent.siteLabel] || 0) + 1;
    }
    const seq = Object.create(null);
    const linksHtml = entries.map((ent) => {
      seq[ent.siteLabel] = (seq[ent.siteLabel] || 0) + 1;
      const displayLabel = totals[ent.siteLabel] > 1 ? `${ent.siteLabel}·${seq[ent.siteLabel]}` : ent.siteLabel;
      const hasUsefulTitle = ent.rawLabel && ent.rawLabel !== "公开报道" && ent.rawLabel !== ent.siteLabel;
      const tooltip = hasUsefulTitle ? `${ent.rawLabel} (${ent.hostname})` : ent.cleanUrl;
      return `<a href="${escapeHtml(ent.cleanUrl)}" class="brief-source-link" target="_blank" rel="noopener noreferrer" title="${escapeHtml(tooltip)}">${escapeHtml(displayLabel)}</a>`;
    });
    return `${renderInline(prefix, ctx)}${linksHtml.join("、")}`;
  }

  function renderInline(raw, ctx = null) {
    // Parse markup once. URLs and generated HTML must never be reparsed as Markdown.
    const parts = [];
    const text = raw.replace(
      /<sup>(.*?)<\/sup>|\[UPDATED(?:\s+(\d{4}-\d{2}-\d{2}))?\]|`([^`]+)`|(!?)\[([^\]]*)\]\(([^)]+)\)|(https?:\/\/[^\s<>"'｜|，。；、：！？（）【】《》「」『』“”‘’]+)|(?:\[|【)((?:Doc-\d+|T\d+-D\d+|R\d+)(?:(?:\s*[,，、;；/]\s*|\s+)(?:Doc-\d+|T\d+-D\d+|R\d+))*)(?:\]|】)/gi,
      (match, sup, date, code, image, label, url, bareUrl, bareCiteInner) => {
        let html;
        if (sup !== undefined) {
          const renderedSup = escapeHtml(sup).replace(REF_GROUP_RE, (m, inner) => renderCiteGroup(m, inner, ctx));
          html = `<sup>${renderedSup}</sup>`;
        } else if (bareCiteInner !== undefined) {
          const rendered = renderCiteGroup(escapeHtml(match), bareCiteInner, ctx);
          html = rendered !== escapeHtml(match) ? `<sup>${rendered}</sup>` : rendered;
        } else if (code !== undefined) {
          html = `<code>${escapeHtml(code)}</code>`;
        } else if (bareUrl !== undefined) {
          const { url: cleanUrl, trailing } = trimBareUrl(bareUrl);
          if (/^https?:\/\/[^\s<>"\\]+$/i.test(cleanUrl)) {
            const safeUrl = escapeHtml(cleanUrl);
            html = `<a href="${safeUrl}" class="ref-ext-link" target="_blank" rel="noopener noreferrer">${safeUrl}</a>${escapeHtml(trailing)}`;
          } else {
            html = escapeHtml(bareUrl);
          }
        } else if (url === undefined) {
          html = renderUpdatedBadge(date || "", false);
        } else {
          const desc = escapeHtml(label);
          const src = escapeHtml(url);
          const found = !image && findReportByFilename(url);
          const cleanWebUrl = !image ? sanitizePublicUrl(url) : "";
          const web = /^https?:\/\/[^\s<>"\\]+$/i.test(url);
          const local =
            /^(?:\.\/)?(?:[\w\u4e00-\u9fff.-]+\/)*[\w\u4e00-\u9fff.-]+\.(?:svg|jpe?g|png|gif|webp|avif|md)$/i.test(
              url
            ) && !url.includes("..");
          if (found) html = `<a href="#/report/${encodeURIComponent(found.id)}" data-internal-report="${escapeHtml(found.id)}">${desc}</a>`;
          else if (image && (web || local)) html = `<img src="${src}" alt="${desc}" decoding="async" referrerpolicy="no-referrer" />`;
          else if (!image && cleanWebUrl) {
            const safeUrl = escapeHtml(cleanWebUrl);
            const info = extractSiteLabel(cleanWebUrl);
            const linkText = label.trim() === "公开报道" && info.siteLabel ? escapeHtml(info.siteLabel) : desc;
            html = `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${linkText}</a>`;
          } else if (!image && (local || url.startsWith("#") || /^mailto:/i.test(url))) html = `<a href="${src}" target="_blank" rel="noopener noreferrer">${desc}</a>`;
          else html = desc;
        }
        return "\u0000" + (parts.push(html) - 1) + "\u0000";
      }
    );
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
      const plain = s => s.replace(/<sup>.*?<\/sup>|\*\*/g, "").replace(REF_GROUP_RE, "").trim();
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
    let secIndex = 0;
    const hasOutline = lines.some((line) => /\]\(#brief-\d+\)/.test(line));
    const isPeriodicDigest = /([日周月])报(?:_report)?\.md$/.test(report?.filename || "");

    // Pre-scan reference anchors, titles, cited tags, and per-section full-text report links
    const definedRefs = new Set();
    const refTitles = new Map();
    const citedRefs = new Set();
    const sectionFullReport = new Map();
    const suppressedLines = new Set();
    let currentH2Line = -1;

    for (let idx = 0; idx < lines.length; idx++) {
      const t = lines[idx].trim();
      if (!t) continue;
      if (/^##\s+/.test(t)) {
        currentH2Line = idx;
      }
      // Hoist standalone "- [阅读全文](target.md)" (and older "全文：[...](target.md)") onto the section's H2
      if (currentH2Line >= 0) {
        const readMoreBullet = t.match(/^[-*]\s+\[阅读全文\]\(([^)]+\.md)\)$/);
        if (readMoreBullet) {
          const target = findReportByFilename(readMoreBullet[1]);
          if (target) {
            sectionFullReport.set(currentH2Line, target);
            suppressedLines.add(idx);
            continue;
          }
        }
        if (isPeriodicDigest && !sectionFullReport.has(currentH2Line)) {
          const legacyFull = t.match(/^全文[：:]\s*\[[^\]]+\]\(([^)]+\.md)\)/);
          if (legacyFull) {
            const target = findReportByFilename(legacyFull[1]);
            if (target) sectionFullReport.set(currentH2Line, target);
          }
        }
      }
      // Detect cited refs inside <sup>...</sup> or standalone [Doc-XX, Doc-YY] / 【Doc-XX，Doc-YY】
      const isRefDefLine = REF_LI_RE.test(t.replace(/^[-*]\s+/, "")) || /^\|\s*(?:\*\*)?(?:\[|【)?(?:Doc-\d+|T\d+-D\d+|R\d+)(?:\]|】)?(?:\*\*)?\s*\|/i.test(t);
      if (!isRefDefLine) {
        let grpMatch;
        const grpRe = new RegExp(REF_GROUP_RE.source, "gi");
        while ((grpMatch = grpRe.exec(t)) !== null) {
          const innerTags = grpMatch[1].match(REF_SINGLE_RE) || [];
          for (const tag of innerTags) citedRefs.add(tag.toLowerCase());
        }
      }
      // Detect reference list definitions in bullet items or tables
      const liRef = t.match(/^[-*]\s+(?:\*\*)?(?:\[|【)(Doc-\d+|T\d+-D\d+|R\d+)(?:\]|】)(?:\*\*)?/i);
      if (liRef) {
        const key = liRef[1].toLowerCase();
        definedRefs.add(key);
        if (!refTitles.has(key)) {
          const preview = extractRefPreview(t);
          if (preview) refTitles.set(key, preview);
        }
      }
      const tdRef = t.match(/^\|\s*(?:\*\*)?\[?(Doc-\d+|T\d+-D\d+|R\d+)\]?(?:\*\*)?\s*\|/i);
      if (tdRef) {
        const key = tdRef[1].toLowerCase();
        definedRefs.add(key);
        if (!refTitles.has(key)) {
          const cols = t.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
          const preview = extractRefPreview(cols[1] || "");
          if (preview) refTitles.set(key, preview);
        }
      }
    }

    const ctx = {
      definedRefs,
      refTitles,
      citedRefs,
      anchoredRefs: new Set(),
      citeSeq: Object.create(null),
    };

    const isExplicitCaptionLine = (lineText, isSingleLine) => {
      const plain = lineText.replace(/^[*_]+|[*_]+$/g, "").trim();
      return (
        /^(图|表|Figure|Fig\.?)\s*\d*\s*[:：｜|—–\-·.\s]/i.test(plain) ||
        (/^\*[^*].*[^*]\*$/.test(lineText) && lineText.length <= 220) ||
        (isSingleLine && plain.length <= 120 && /（来源[:：][^）]*）$/.test(lineText))
      );
    };

    const out = [];
    let i = 0;

    while (i < lines.length && lines[i].trim() === "") i++;
    if (i < lines.length && lines[i].trim().startsWith("# ")) {
      i++;
    }

    while (i < lines.length) {
      if (suppressedLines.has(i)) {
        i++;
        continue;
      }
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
        if (level === 2) {
          const isBriefHeading = hasOutline && !/^(今日|本周|本月)一览$/.test(hm[2]);
          const headingId = isBriefHeading ? `brief-${++briefIndex}` : `sec-${++secIndex}`;
          const fullTarget = sectionFullReport.get(i);
          const clsList = ["reader-h2"];
          if (isBriefHeading) clsList.push("brief-section");
          if (fullTarget) clsList.push("has-full-report");
          const btnHtml = fullTarget
            ? `<a href="#/report/${encodeURIComponent(fullTarget.id)}" class="brief-read-more-btn" data-internal-report="${escapeHtml(fullTarget.id)}" title="阅读专题全文：${escapeHtml(fullTarget.title)}"><span>阅读全文</span><span class="brief-read-more-arrow" aria-hidden="true">→</span></a>`
            : "";
          out.push(
            `<h2 id="${headingId}" class="${clsList.join(" ")}" tabindex="-1"><span class="reader-h2-text">${renderInline(hm[2], ctx)}</span>${btnHtml}</h2>`
          );
        } else {
          out.push(`<h${level}>${renderInline(hm[2], ctx)}</h${level}>`);
        }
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
        out.push(`<blockquote><p>${buf.map((line) => renderInline(line, ctx)).join("<br />")}</p></blockquote>`);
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
        const hasPriorityCol = Boolean(headers[0] && /^(?:等级|优先级|级别)$/.test(headers[0]));
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
          rows.push(parseRow(lines[i]));
          i++;
        }
        const renderedRows = rows
          .map((row) => {
            const refMatch = row[0] && row[0].match(REF_TD_RE);
            const key = refMatch ? refMatch[1].toLowerCase() : null;
            const isRefRow = Boolean(key && !ctx.anchoredRefs.has(key));
            if (isRefRow) ctx.anchoredRefs.add(key);
            const cellsHtml = row
              .map((c, cIdx) => {
                if (isRefRow && cIdx === 0) {
                  return `<td class="ref-cell-key"><span class="ref-key-badge">${CITE_ICON_SVG}<span>${escapeHtml(refMatch[1])}</span></span></td>`;
                }
                if (!isRefRow && hasPriorityCol && cIdx === 0) {
                  const pm = c.match(BRIEF_PRIORITY_TD_RE);
                  if (pm) {
                    return `<td class="brief-priority-cell">${renderBriefPriorityBadge(pm[1])}</td>`;
                  }
                }
                if (isRefRow) {
                  const linkedReport = findReportByFilename(c);
                  if (linkedReport) {
                    return `<td><a href="#/report/${encodeURIComponent(linkedReport.id)}" data-internal-report="${escapeHtml(linkedReport.id)}">${escapeHtml(c)}</a></td>`;
                  }
                }
                return `<td>${renderInline(c, ctx)}</td>`;
              })
              .join("");
            if (isRefRow) {
              return `<tr id="ref-${key}" class="ref-item" data-ref-key="${key}" tabindex="-1">${cellsHtml}</tr>`;
            }
            return `<tr>${cellsHtml}</tr>`;
          })
          .join("");
        out.push(
          `<div class="reader-table-wrap"><table><thead><tr>${headers
            .map((h) => `<th>${renderInline(h, ctx)}</th>`)
            .join("")}</tr></thead><tbody>${renderedRows}</tbody></table></div>`
        );
        continue;
      }

      if (/^[-*]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && (suppressedLines.has(i) || /^[-*]\s+/.test(lines[i].trim()))) {
          if (!suppressedLines.has(i)) {
            items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
          }
          i++;
        }
        if (items.length > 0) {
          let hasRefItems = false;
          let priorityCount = 0;
          const liHtml = items
            .map((it) => {
              const refMatch = it.match(REF_LI_RE);
              if (refMatch) {
                const tag = refMatch[1];
                const key = tag.toLowerCase();
                if (!ctx.anchoredRefs.has(key)) {
                  ctx.anchoredRefs.add(key);
                  hasRefItems = true;
                  return `<li id="ref-${key}" class="ref-item" data-ref-key="${key}" tabindex="-1"><span class="ref-key-badge">${CITE_ICON_SVG}<span>${escapeHtml(tag)}</span></span>${renderInline(refMatch[2], ctx)}</li>`;
                }
              }
              const pm = it.match(BRIEF_PRIORITY_LI_RE);
              if (pm) {
                priorityCount++;
                return `<li class="brief-priority-item">${renderBriefPriorityBadge(pm[1])}<span class="brief-priority-body">${renderInline(pm[2], ctx)}</span></li>`;
              }
              return `<li>${renderInline(it, ctx)}</li>`;
            })
            .join("");
          const ulCls = hasRefItems ? ' class="ref-list"' : priorityCount === items.length ? ' class="brief-priority-list"' : "";
          out.push(`<ul${ulCls}>${liHtml}</ul>`);
        }
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
          i++;
        }
        out.push(`<ol>${items.map((it) => `<li>${renderInline(it, ctx)}</li>`).join("")}</ol>`);
        continue;
      }

      if (/^!\[.*\]\(.*\)$/.test(trimmed)) {
        if (trimmed.startsWith("![资讯配图｜") && lines[i + 2]?.startsWith("图｜")) {
          const img = renderInline(trimmed.replace("资讯配图｜", ""), ctx);
          out.push(`<figure class="brief-figure">${img}<figcaption class="reader-caption">${renderInline(lines[i + 2], ctx)}</figcaption></figure>`);
          i += 3;
          continue;
        }
        out.push(renderInline(trimmed, ctx));
        const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
        if (imgMatch) {
          let nextIdx = i + 1;
          while (nextIdx < lines.length && (suppressedLines.has(nextIdx) || lines[nextIdx].trim() === "")) {
            nextIdx++;
          }
          const nextTrimmed = nextIdx < lines.length ? lines[nextIdx].trim() : "";
          const nextIsBlockSpecial = !nextTrimmed || /^(#{1,4}\s|>|```|[-*]\s|\d+\.\s|!\[)/.test(nextTrimmed);
          const nextIsSinglePara =
            !nextIsBlockSpecial &&
            (nextIdx + 1 >= lines.length ||
              lines[nextIdx + 1].trim() === "" ||
              /^(#{1,4}\s|>|```|[-*]\s|\d+\.\s|!\[)/.test(lines[nextIdx + 1].trim()));
          const hasExplicitCaption = !nextIsBlockSpecial && isExplicitCaptionLine(nextTrimmed, nextIsSinglePara);
          if (!hasExplicitCaption) {
            const rawAlt = (imgMatch[1] || "").replace(/^资讯配图｜/, "").trim();
            const isPlaceholderAlt = /^(?:image|img|pic|picture|photo|figure|fig|图片|配图|插图|资讯配图|示意图)$/i.test(rawAlt);
            if (rawAlt && !isPlaceholderAlt) {
              const capText = /^(图|表|Figure|Fig\.?)\s*\d*\s*[:：｜|—–\-·.\s]/i.test(rawAlt) ? rawAlt : `图｜${rawAlt}`;
              out.push(`<p class="reader-caption">${renderInline(capText, ctx)}</p>`);
            }
          }
        }
        i++;
        continue;
      }

      const pBuf = [trimmed];
      i++;
      while (
        i < lines.length &&
        !suppressedLines.has(i) &&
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
      const isCaption = followsImage && isExplicitCaptionLine(trimmed, pBuf.length === 1);
      const isUpdatedPara = !isCaption && /^\[UPDATED(?:\s+\d{4}-\d{2}-\d{2})?\]/.test(trimmed);
      const pCls = isCaption ? ' class="reader-caption"' : isUpdatedPara ? ' class="reader-updated-p"' : "";
      const joinedPara = pBuf.join(" ");
      const briefMetaHtml = !isCaption && !isUpdatedPara ? renderBriefSourceMetaParagraph(joinedPara, ctx) : null;
      out.push(`<p${pCls}>${briefMetaHtml !== null ? briefMetaHtml : renderInline(joinedPara, ctx)}</p>`);
    }

    return out.join("\n");
  }

  /* ========================================================================
     9.5 READER TOC (H2 OUTLINE, LEFT SIDEBAR / NARROW DRAWER) & REF JUMPING
     ======================================================================== */
  let readerTocItems = [];
  let activeTocId = null;
  let tocDrawerOpen = false;
  let lastCiteByKey = new Map();
  let activeReturnCite = null;
  let refHighlightTimer = null;
  let citeHighlightTimer = null;
  let activeJumpCleanup = null;
  let pendingReaderAnchor = "";
  let pendingPortalScrollSelector = "";

  function cancelActiveJump() {
    if (typeof activeJumpCleanup === "function") {
      const cleanup = activeJumpCleanup;
      activeJumpCleanup = null;
      cleanup();
    }
  }

  function computeTargetScrollY(targetEl, block = "start") {
    const rect = targetEl.getBoundingClientRect();
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    let rawTop;
    if (block === "center") {
      const offset = Math.max(72, (window.innerHeight - rect.height) / 2);
      rawTop = window.scrollY + rect.top - offset;
    } else {
      const marginTop = parseFloat(window.getComputedStyle(targetEl).scrollMarginTop) || 96;
      rawTop = window.scrollY + rect.top - marginTop;
    }
    return Math.min(maxScroll, Math.max(0, Math.round(rawTop)));
  }

  // Keep target aligned while intervening images settle their layout height.
  function scrollToReaderTarget(targetEl, { block = "start", instant = false, scopeEl = null } = {}) {
    if (!targetEl || !document.contains(targetEl)) return;
    cancelActiveJump();

    const useInstant = Boolean(instant || reducedMotion());
    const startTime = performance.now();
    const root = scopeEl || targetEl.closest(".reader-prose") || document.getElementById("reader-content");
    let rafId = null;
    let settleTimer = null;
    let hardStopTimer = null;
    let resizeObs = null;
    let stopped = false;

    const precedingImgs = root
      ? Array.from(root.querySelectorAll("img")).filter(
          (img) => !img.complete && Boolean(img.compareDocumentPosition(targetEl) & Node.DOCUMENT_POSITION_FOLLOWING)
        )
      : [];
    let pendingImgCount = precedingImgs.length;

    const onUserInterrupt = (e) => {
      if (e.type === "keydown") {
        if (!["ArrowUp", "ArrowDown", "PageUp", "PageDown", " ", "Home", "End"].includes(e.key)) return;
      }
      cancelActiveJump();
    };

    const imgListeners = [];
    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (settleTimer !== null) clearTimeout(settleTimer);
      if (hardStopTimer !== null) clearTimeout(hardStopTimer);
      if (resizeObs) resizeObs.disconnect();
      imgListeners.forEach(({ img, fn }) => {
        img.removeEventListener("load", fn);
        img.removeEventListener("error", fn);
      });
      window.removeEventListener("wheel", onUserInterrupt);
      window.removeEventListener("touchstart", onUserInterrupt);
      window.removeEventListener("pointerdown", onUserInterrupt);
      window.removeEventListener("keydown", onUserInterrupt);
      if (activeJumpCleanup === cleanup) activeJumpCleanup = null;
    };

    const align = (preferInstant) => {
      if (stopped || !document.contains(targetEl)) return;
      const desiredY = computeTargetScrollY(targetEl, block);
      if (Math.abs(window.scrollY - desiredY) <= 4) return;
      window.scrollTo({
        top: desiredY,
        behavior: preferInstant ? "instant" : "smooth",
      });
    };

    const scheduleAlign = () => {
      if (stopped || rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const elapsed = performance.now() - startTime;
        align(useInstant || elapsed >= 420);
      });
    };

    const scheduleSettle = (delay) => {
      if (settleTimer !== null) clearTimeout(settleTimer);
      settleTimer = setTimeout(cleanup, delay);
    };

    activeJumpCleanup = cleanup;

    // Initial jump (skip if body scroll is still locked; stopArticleTransition will re-align)
    if (document.body.style.overflow !== "hidden") {
      align(useInstant);
    }

    if (typeof ResizeObserver === "function" && root) {
      resizeObs = new ResizeObserver(() => {
        scheduleAlign();
        if (pendingImgCount === 0) scheduleSettle(400);
      });
      resizeObs.observe(root);
    }

    precedingImgs.forEach((img) => {
      try {
        img.loading = "eager";
      } catch (_) {
        // ignore readonly engines
      }
      const fn = () => {
        pendingImgCount = Math.max(0, pendingImgCount - 1);
        scheduleAlign();
        if (pendingImgCount === 0) scheduleSettle(400);
      };
      img.addEventListener("load", fn, { once: true });
      img.addEventListener("error", fn, { once: true });
      imgListeners.push({ img, fn });
    });

    window.addEventListener("wheel", onUserInterrupt, { passive: true });
    window.addEventListener("touchstart", onUserInterrupt, { passive: true });
    window.addEventListener("pointerdown", onUserInterrupt, { passive: true });
    window.addEventListener("keydown", onUserInterrupt, { passive: true });

    if (pendingImgCount === 0) scheduleSettle(useInstant ? 450 : 650);
    hardStopTimer = setTimeout(cleanup, 3500);
  }

  function isCompactTocViewport() {
    return (
      window.matchMedia("(max-width: 1180px)").matches ||
      (window.matchMedia("(max-width: 1360px)").matches &&
        window.matchMedia("(max-aspect-ratio: 1 / 1)").matches)
    );
  }

  function setTocDrawerOpen(open) {
    const tocEl = document.getElementById("reader-toc");
    const backdrop = document.getElementById("reader-toc-backdrop");
    const toggleBtn = document.getElementById("reader-toc-toggle");
    tocDrawerOpen = Boolean(open && isCompactTocViewport() && readerTocItems.length > 0);
    if (tocEl) tocEl.classList.toggle("is-open", tocDrawerOpen);
    if (backdrop) backdrop.hidden = !tocDrawerOpen;
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", String(tocDrawerOpen));
  }

  function extractCleanHeadingText(h2El) {
    const textNode = h2El.querySelector(".reader-h2-text") || h2El;
    const clone = textNode.cloneNode(true);
    clone.querySelectorAll(".updated-badge, .brief-read-more-btn").forEach((el) => el.remove());
    return clone.textContent.replace(/\s+/g, " ").trim();
  }

  function setActiveTocItem(id) {
    if (!id || id === activeTocId) return;
    activeTocId = id;
    const listEl = document.getElementById("reader-toc-list");
    readerTocItems.forEach((item) => {
      const isActive = item.id === id;
      item.linkEl.classList.toggle("is-active", isActive);
      if (isActive) {
        item.linkEl.setAttribute("aria-current", "location");
        if (listEl && listEl.scrollHeight > listEl.clientHeight) {
          const itemTop = item.linkEl.offsetTop;
          const itemBottom = itemTop + item.linkEl.offsetHeight;
          if (itemTop < listEl.scrollTop + 24) {
            listEl.scrollTop = Math.max(0, itemTop - 24);
          } else if (itemBottom > listEl.scrollTop + listEl.clientHeight - 24) {
            listEl.scrollTop = itemBottom - listEl.clientHeight + 24;
          }
        }
      } else {
        item.linkEl.removeAttribute("aria-current");
      }
    });
  }

  function updateActiveToc() {
    if (!currentReportId || readerTocItems.length === 0) return;
    const h = document.documentElement;
    const atBottom = window.scrollY + window.innerHeight >= h.scrollHeight - 24;
    if (atBottom) {
      setActiveTocItem(readerTocItems[readerTocItems.length - 1].id);
      return;
    }
    let current = readerTocItems[0].id;
    for (const item of readerTocItems) {
      if (item.headingEl.getBoundingClientRect().top <= 128) {
        current = item.id;
      } else {
        break;
      }
    }
    setActiveTocItem(current);
  }

  function buildReaderToc(contentEl) {
    const shellEl = document.getElementById("reader-shell");
    const tocEl = document.getElementById("reader-toc");
    const listEl = document.getElementById("reader-toc-list");
    const countEl = document.getElementById("reader-toc-count");
    const toggleBtn = document.getElementById("reader-toc-toggle");
    if (!shellEl || !tocEl || !listEl) return;

    const headings = Array.from(contentEl.querySelectorAll("h2[id]"));
    readerTocItems = [];
    activeTocId = null;
    listEl.replaceChildren();
    setTocDrawerOpen(false);

    if (headings.length === 0) {
      tocEl.hidden = true;
      if (toggleBtn) toggleBtn.hidden = true;
      shellEl.classList.add("no-toc");
      return;
    }

    shellEl.classList.remove("no-toc");
    tocEl.hidden = false;
    if (toggleBtn) toggleBtn.hidden = false;
    if (countEl) countEl.textContent = `${headings.length}`;

    const frag = document.createDocumentFragment();
    headings.forEach((h2, idx) => {
      const label = extractCleanHeadingText(h2);
      const a = document.createElement("a");
      a.href = `#${h2.id}`;
      a.className = "reader-toc-link";
      a.dataset.tocTarget = h2.id;
      a.title = label;
      const numSpan = document.createElement("span");
      numSpan.className = "reader-toc-num";
      numSpan.textContent = String(idx + 1).padStart(2, "0");
      const textSpan = document.createElement("span");
      textSpan.className = "reader-toc-text";
      textSpan.textContent = label;
      a.append(numSpan, textSpan);
      a.addEventListener("click", (e) => {
        e.preventDefault();
        setActiveTocItem(h2.id);
        setTocDrawerOpen(false);
        h2.focus({ preventScroll: true });
        scrollToReaderTarget(h2, { block: "start" });
      });
      frag.appendChild(a);
      readerTocItems.push({ id: h2.id, headingEl: h2, linkEl: a });
    });
    listEl.appendChild(frag);
    updateActiveToc();
  }

  function hideRefReturn() {
    activeReturnCite = null;
    const pill = document.getElementById("reader-ref-return");
    if (pill) pill.hidden = true;
  }

  function showRefReturn(key, citeId) {
    activeReturnCite = { key, citeId };
    const pill = document.getElementById("reader-ref-return");
    const labelEl = document.getElementById("reader-ref-return-label");
    if (labelEl) labelEl.textContent = "返回原文";
    if (pill) pill.hidden = false;
  }

  function flashHighlight(el, cls, timerKind) {
    if (!el) return;
    if (timerKind === "ref" && refHighlightTimer) clearTimeout(refHighlightTimer);
    if (timerKind === "cite" && citeHighlightTimer) clearTimeout(citeHighlightTimer);
    document.querySelectorAll(`.${cls}`).forEach((node) => node.classList.remove(cls));
    void el.offsetWidth;
    el.classList.add(cls);
    const id = setTimeout(() => el.classList.remove(cls), 2200);
    if (timerKind === "ref") refHighlightTimer = id;
    else citeHighlightTimer = id;
  }

  function jumpToReference(linkEl, proseEl) {
    const key = linkEl.dataset.refKey;
    if (!key) return;
    const refEl = proseEl?.querySelector(`#ref-${CSS.escape(key)}`) || document.getElementById(`ref-${key}`);
    if (!refEl) return;

    if (linkEl.id) lastCiteByKey.set(key, linkEl.id);

    if (proseEl?.id === "reader-content") {
      showRefReturn(key, linkEl.id);
    }
    refEl.focus({ preventScroll: true });
    scrollToReaderTarget(refEl, { block: "center", scopeEl: proseEl });
    flashHighlight(refEl, "is-ref-highlight", "ref");
  }

  function returnFromReference(key, proseEl) {
    const targetKey = key || activeReturnCite?.key;
    if (!targetKey) return;
    const citeId =
      (activeReturnCite && activeReturnCite.key === targetKey && activeReturnCite.citeId) ||
      lastCiteByKey.get(targetKey) ||
      `cite-${targetKey}-1`;
    const scope = proseEl || document.getElementById("reader-content");
    const citeEl =
      (citeId && (scope?.querySelector(`#${CSS.escape(citeId)}`) || document.getElementById(citeId))) ||
      scope?.querySelector(`.doc-cite-link[data-ref-key="${CSS.escape(targetKey)}"]`);
    if (!citeEl) return;

    hideRefReturn();
    scrollToReaderTarget(citeEl, { block: "center", scopeEl: scope });
    flashHighlight(citeEl.closest("sup") || citeEl, "is-cite-highlight", "cite");
  }

  function initReaderTocAndRefControls() {
    document.getElementById("reader-toc-toggle")?.addEventListener("click", () => {
      setTocDrawerOpen(!tocDrawerOpen);
    });
    document.getElementById("reader-toc-close")?.addEventListener("click", () => {
      setTocDrawerOpen(false);
    });
    document.getElementById("reader-toc-backdrop")?.addEventListener("click", () => {
      setTocDrawerOpen(false);
    });
    document.getElementById("reader-ref-return-btn")?.addEventListener("click", () => {
      returnFromReference(activeReturnCite?.key, document.getElementById("reader-content"));
    });
    document.getElementById("reader-ref-return-close")?.addEventListener("click", () => {
      hideRefReturn();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !lightboxOpen && tocDrawerOpen) setTocDrawerOpen(false);
    });
    window.addEventListener(
      "resize",
      () => {
        if (tocDrawerOpen && !isCompactTocViewport()) setTocDrawerOpen(false);
      },
      { passive: true }
    );
  }

  /* ========================================================================
     9.6 READER IMAGE LIGHTBOX (click-to-focus, zoom, pan & gallery)
     ======================================================================== */
  let lightboxOpen = false;
  let lightboxItems = [];
  let lightboxIndex = 0;
  let lightboxScale = 1;
  let lightboxTx = 0;
  let lightboxTy = 0;
  let lightboxLastTrigger = null;
  let lightboxCloseTimer = null;
  let lightboxDrag = null;
  let lightboxSuppressClick = false;
  const LIGHTBOX_MIN_SCALE = 1;
  const LIGHTBOX_DEFAULT_MAX_SCALE = 4;
  const LIGHTBOX_ABS_MAX_SCALE = 6;
  const LIGHTBOX_PLACEHOLDER_ALT_RE = /^(?:image|img|pic|picture|photo|figure|fig|图片|配图|插图|资讯配图|示意图)$/i;
  const LIGHTBOX_DIAGRAM_SVG_RE = /(?:^|\/)figures\/dc-[^/]+\.svg(?:$|\?)/i;

  function extractImageCaption(img) {
    const figure = img.closest("figure");
    const figcap = figure?.querySelector("figcaption");
    if (figcap) {
      const text = figcap.textContent.replace(/\s+/g, " ").trim();
      if (text) return text;
    }

    const hostBlock = img.parentElement && img.parentElement.tagName === "P" ? img.parentElement : img;
    const next = hostBlock.nextElementSibling;
    if (
      next &&
      (next.classList.contains("reader-caption") ||
        (next.tagName === "P" && next.children.length === 1 && next.children[0].tagName === "EM"))
    ) {
      const text = next.textContent.replace(/\s+/g, " ").trim();
      if (text) return text;
    }

    const rawAlt = (img.getAttribute("alt") || "").replace(/^资讯配图｜/, "").trim();
    if (rawAlt && !LIGHTBOX_PLACEHOLDER_ALT_RE.test(rawAlt)) return rawAlt;
    return "";
  }

  function collectReaderImages() {
    const contentEl = document.getElementById("reader-content");
    if (!contentEl) return [];
    const items = [];
    contentEl.querySelectorAll("img").forEach((img) => {
      if (img.closest("a")) return;
      if (img.complete && img.naturalWidth === 0) return;
      const src = img.currentSrc || img.getAttribute("src") || "";
      if (!src) return;
      items.push({
        el: img,
        src,
        alt: img.getAttribute("alt") || "",
        caption: extractImageCaption(img),
        naturalWidth: img.naturalWidth || 0,
        naturalHeight: img.naturalHeight || 0,
      });
    });
    return items;
  }

  function getLightboxBaseSize() {
    const stage = document.getElementById("reader-lightbox-stage");
    const imgEl = document.getElementById("reader-lightbox-img");
    if (!stage || !imgEl) return null;

    const item = lightboxItems[lightboxIndex];
    const natW = imgEl.naturalWidth || item?.naturalWidth || 0;
    const natH = imgEl.naturalHeight || item?.naturalHeight || 0;

    const cs = window.getComputedStyle ? window.getComputedStyle(stage) : null;
    const padX = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) : 0;
    const padY = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0;
    const stageW = stage.clientWidth > 0 ? Math.max(0, stage.clientWidth - padX) : window.innerWidth;
    const stageH = stage.clientHeight > 0 ? Math.max(0, stage.clientHeight - padY) : window.innerHeight;

    const availW = Math.max(120, Math.min(stageW, window.innerWidth * 0.92, 1440));
    const availH = Math.max(120, Math.min(stageH, window.innerHeight - 156));

    if (natW > 0 && natH > 0) {
      const fit = Math.min(1, availW / natW, availH / natH);
      return {
        width: Math.max(1, natW * fit),
        height: Math.max(1, natH * fit),
        natW,
        natH,
      };
    }

    if (lightboxScale <= 1.01) {
      const fallbackW = imgEl.clientWidth || imgEl.offsetWidth || 0;
      const fallbackH = imgEl.clientHeight || imgEl.offsetHeight || 0;
      if (fallbackW > 0 && fallbackH > 0) {
        return { width: fallbackW, height: fallbackH, natW: 0, natH: 0 };
      }
    }

    return null;
  }

  function getLightboxMaxScale(base) {
    if (base && base.natW > 0 && base.width > 0) {
      const nativeRatio = base.natW / base.width;
      return Math.min(LIGHTBOX_ABS_MAX_SCALE, Math.max(LIGHTBOX_DEFAULT_MAX_SCALE, Math.ceil(nativeRatio)));
    }
    return LIGHTBOX_DEFAULT_MAX_SCALE;
  }

  function clampLightboxPan(renderedW, renderedH) {
    if (lightboxScale <= 1.01) {
      lightboxTx = 0;
      lightboxTy = 0;
      return;
    }
    const stage = document.getElementById("reader-lightbox-stage");
    const imgEl = document.getElementById("reader-lightbox-img");
    if (!stage || !imgEl) return;
    const curW = renderedW || imgEl.offsetWidth || imgEl.clientWidth || 0;
    const curH = renderedH || imgEl.offsetHeight || imgEl.clientHeight || 0;
    const maxX = Math.max(0, (curW - stage.clientWidth) / 2 + 48);
    const maxY = Math.max(0, (curH - stage.clientHeight) / 2 + 48);
    lightboxTx = Math.min(maxX, Math.max(-maxX, lightboxTx));
    lightboxTy = Math.min(maxY, Math.max(-maxY, lightboxTy));
  }

  function applyLightboxTransform() {
    const imgEl = document.getElementById("reader-lightbox-img");
    const zoomResetBtn = document.getElementById("reader-lightbox-zoom-reset");
    const zoomOutBtn = document.getElementById("reader-lightbox-zoom-out");
    const zoomInBtn = document.getElementById("reader-lightbox-zoom-in");
    const base = getLightboxBaseSize();
    const maxScale = getLightboxMaxScale(base);
    lightboxScale = Math.min(maxScale, Math.max(LIGHTBOX_MIN_SCALE, lightboxScale));
    const isZoomed = lightboxScale > 1.01;
    let renderedW = 0;
    let renderedH = 0;

    if (imgEl) {
      if (isZoomed && base) {
        renderedW = Math.round(base.width * lightboxScale);
        renderedH = Math.round(base.height * lightboxScale);
        imgEl.style.maxWidth = "none";
        imgEl.style.maxHeight = "none";
        imgEl.style.width = `${renderedW}px`;
        imgEl.style.height = `${renderedH}px`;
      } else {
        imgEl.style.maxWidth = "";
        imgEl.style.maxHeight = "";
        imgEl.style.width = "";
        imgEl.style.height = "";
      }
      clampLightboxPan(renderedW, renderedH);
      const tx = Math.round(lightboxTx);
      const ty = Math.round(lightboxTy);
      if (isZoomed && base && (tx || ty)) {
        imgEl.style.transform = `translate(${tx}px, ${ty}px)`;
      } else {
        imgEl.style.transform = "";
      }
      imgEl.classList.toggle("is-zoomed", isZoomed);
    } else {
      clampLightboxPan(renderedW, renderedH);
    }

    if (zoomResetBtn) {
      zoomResetBtn.textContent = `${Math.round(lightboxScale * 100)}%`;
    }
    if (zoomOutBtn) zoomOutBtn.disabled = lightboxScale <= LIGHTBOX_MIN_SCALE + 0.01;
    if (zoomInBtn) zoomInBtn.disabled = lightboxScale >= maxScale - 0.01;
  }

  function setLightboxScale(nextScale) {
    const prevScale = lightboxScale;
    const maxScale = getLightboxMaxScale(getLightboxBaseSize());
    lightboxScale = Math.min(maxScale, Math.max(LIGHTBOX_MIN_SCALE, nextScale));
    if (lightboxScale <= 1.01) {
      lightboxTx = 0;
      lightboxTy = 0;
    } else if (prevScale > 0 && prevScale !== lightboxScale) {
      const ratio = lightboxScale / prevScale;
      lightboxTx *= ratio;
      lightboxTy *= ratio;
    }
    applyLightboxTransform();
  }

  function renderLightboxItem(index) {
    const imgEl = document.getElementById("reader-lightbox-img");
    const counterEl = document.getElementById("reader-lightbox-counter");
    const prevBtn = document.getElementById("reader-lightbox-prev");
    const nextBtn = document.getElementById("reader-lightbox-next");
    const openLink = document.getElementById("reader-lightbox-open");
    const captionEl = document.getElementById("reader-lightbox-caption");
    if (!imgEl || !lightboxItems.length) return;

    const total = lightboxItems.length;
    lightboxIndex = (index + total) % total;
    const item = lightboxItems[lightboxIndex];

    lightboxDrag = null;
    imgEl.classList.remove("is-dragging");
    imgEl.classList.toggle("is-diagram-svg", LIGHTBOX_DIAGRAM_SVG_RE.test(item.src));
    imgEl.src = item.src;
    imgEl.alt = item.alt || item.caption || "文章配图";

    if (openLink) openLink.href = item.src;
    if (counterEl) {
      counterEl.hidden = total <= 1;
      counterEl.textContent = `${lightboxIndex + 1} / ${total}`;
    }
    if (prevBtn) prevBtn.hidden = total <= 1;
    if (nextBtn) nextBtn.hidden = total <= 1;
    if (captionEl) {
      captionEl.textContent = item.caption || "";
      captionEl.hidden = !item.caption;
    }

    lightboxScale = 1;
    lightboxTx = 0;
    lightboxTy = 0;
    applyLightboxTransform();
  }

  function openImageLightbox(targetImg) {
    const modal = document.getElementById("reader-lightbox");
    if (!modal || !targetImg) return;
    if (targetImg.complete && targetImg.naturalWidth === 0) return;

    const items = collectReaderImages();
    const idx = items.findIndex((it) => it.el === targetImg);
    if (idx < 0) return;

    clearTimeout(lightboxCloseTimer);
    lightboxCloseTimer = null;
    lightboxItems = items;
    lightboxLastTrigger = targetImg;
    lightboxOpen = true;

    modal.hidden = false;
    document.body.classList.add("is-lightbox-open");
    renderLightboxItem(idx);

    const activate = () => {
      if (!lightboxOpen) return;
      modal.classList.add("is-open");
      document.getElementById("reader-lightbox-close")?.focus({ preventScroll: true });
    };
    if (reducedMotion()) {
      activate();
    } else {
      requestAnimationFrame(activate);
    }
  }

  function closeImageLightbox(immediate = false) {
    const modal = document.getElementById("reader-lightbox");
    const imgEl = document.getElementById("reader-lightbox-img");
    if (!modal) return;
    if (!lightboxOpen && modal.hidden) return;

    clearTimeout(lightboxCloseTimer);
    lightboxCloseTimer = null;
    lightboxOpen = false;
    lightboxDrag = null;
    lightboxSuppressClick = false;
    imgEl?.classList.remove("is-dragging");
    modal.classList.remove("is-open");
    document.body.classList.remove("is-lightbox-open");

    const finish = () => {
      modal.hidden = true;
      if (imgEl) {
        imgEl.removeAttribute("src");
        imgEl.style.transform = "";
        imgEl.style.width = "";
        imgEl.style.height = "";
        imgEl.style.maxWidth = "";
        imgEl.style.maxHeight = "";
        imgEl.classList.remove("is-zoomed", "is-diagram-svg");
      }
      lightboxItems = [];
      const trigger = lightboxLastTrigger;
      lightboxLastTrigger = null;
      if (!immediate && trigger && document.body.contains(trigger)) {
        trigger.focus({ preventScroll: true });
      }
    };

    if (immediate || reducedMotion()) {
      finish();
    } else {
      lightboxCloseTimer = setTimeout(finish, 220);
    }
  }

  function initReaderImageLightbox() {
    const contentEl = document.getElementById("reader-content");
    const modal = document.getElementById("reader-lightbox");
    const stage = document.getElementById("reader-lightbox-stage");
    const imgEl = document.getElementById("reader-lightbox-img");
    if (!contentEl || !modal || !stage || !imgEl) return;

    contentEl.addEventListener("click", (e) => {
      const img = e.target.closest?.("img");
      if (!img || !contentEl.contains(img) || img.closest("a")) return;
      openImageLightbox(img);
    });

    contentEl.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const img = e.target.closest?.("img");
      if (!img || !contentEl.contains(img) || img.closest("a")) return;
      e.preventDefault();
      openImageLightbox(img);
    });

    modal.querySelectorAll("[data-lightbox-close]").forEach((el) => {
      el.addEventListener("click", () => closeImageLightbox());
    });

    stage.addEventListener("click", (e) => {
      if (e.target === stage) closeImageLightbox();
    });

    document.getElementById("reader-lightbox-prev")?.addEventListener("click", (e) => {
      e.stopPropagation();
      renderLightboxItem(lightboxIndex - 1);
    });
    document.getElementById("reader-lightbox-next")?.addEventListener("click", (e) => {
      e.stopPropagation();
      renderLightboxItem(lightboxIndex + 1);
    });
    document.getElementById("reader-lightbox-zoom-out")?.addEventListener("click", () => {
      setLightboxScale(lightboxScale - 0.35);
    });
    document.getElementById("reader-lightbox-zoom-in")?.addEventListener("click", () => {
      setLightboxScale(lightboxScale + 0.35);
    });
    document.getElementById("reader-lightbox-zoom-reset")?.addEventListener("click", () => {
      setLightboxScale(1);
    });

    imgEl.addEventListener("load", () => {
      if (!lightboxOpen) return;
      const item = lightboxItems[lightboxIndex];
      if (item && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
        item.naturalWidth = imgEl.naturalWidth;
        item.naturalHeight = imgEl.naturalHeight;
      }
      applyLightboxTransform();
    });

    imgEl.addEventListener("click", (e) => {
      e.stopPropagation();
      if (lightboxSuppressClick) {
        lightboxSuppressClick = false;
        return;
      }
      closeImageLightbox();
    });

    imgEl.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || lightboxScale <= 1.01) return;
      lightboxDrag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originTx: lightboxTx,
        originTy: lightboxTy,
        moved: false,
      };
      imgEl.setPointerCapture?.(e.pointerId);
      imgEl.classList.add("is-dragging");
    });

    imgEl.addEventListener("pointermove", (e) => {
      if (!lightboxDrag || e.pointerId !== lightboxDrag.pointerId) return;
      const dx = e.clientX - lightboxDrag.startX;
      const dy = e.clientY - lightboxDrag.startY;
      if (Math.hypot(dx, dy) > 4) lightboxDrag.moved = true;
      lightboxTx = lightboxDrag.originTx + dx;
      lightboxTy = lightboxDrag.originTy + dy;
      applyLightboxTransform();
    });

    const endDrag = (e) => {
      if (!lightboxDrag || e.pointerId !== lightboxDrag.pointerId) return;
      if (lightboxDrag.moved) lightboxSuppressClick = true;
      imgEl.releasePointerCapture?.(e.pointerId);
      imgEl.classList.remove("is-dragging");
      lightboxDrag = null;
    };
    imgEl.addEventListener("pointerup", endDrag);
    imgEl.addEventListener("pointercancel", endDrag);

    stage.addEventListener(
      "wheel",
      (e) => {
        if (!lightboxOpen) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.2 : -0.2;
        setLightboxScale(lightboxScale + delta);
      },
      { passive: false }
    );

    document.addEventListener("keydown", (e) => {
      if (!lightboxOpen) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeImageLightbox();
      } else if (e.key === "ArrowLeft" && lightboxItems.length > 1) {
        e.preventDefault();
        renderLightboxItem(lightboxIndex - 1);
      } else if (e.key === "ArrowRight" && lightboxItems.length > 1) {
        e.preventDefault();
        renderLightboxItem(lightboxIndex + 1);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setLightboxScale(lightboxScale + 0.35);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        setLightboxScale(lightboxScale - 0.35);
      } else if (e.key === "0") {
        e.preventDefault();
        setLightboxScale(1);
      }
    });

    window.addEventListener(
      "resize",
      () => {
        if (lightboxOpen) applyLightboxTransform();
      },
      { passive: true }
    );
  }

  /* ========================================================================
     10. ROUTING: PORTAL (#/), READER (#/report/<id>), BOT INFO (#/bot)
     ======================================================================== */
  function openReport(id, anchor = "") {
    const cleanAnchor = normalizeAnchorId(anchor);
    const suffix = cleanAnchor ? `?anchor=${encodeURIComponent(cleanAnchor)}` : "";
    window.location.hash = `#/report/${encodeURIComponent(id)}${suffix}`;
  }

  function parseReportHash(hash) {
    const raw = String(hash || "");
    if (!raw.startsWith("#/report/")) return { id: "", anchor: "" };
    const rest = raw.slice("#/report/".length);
    const qIdx = rest.indexOf("?");
    const idPart = qIdx >= 0 ? rest.slice(0, qIdx) : rest;
    let anchor = "";
    if (qIdx >= 0) {
      const params = new URLSearchParams(rest.slice(qIdx + 1));
      anchor = normalizeAnchorId(params.get("anchor") || "");
    }
    return {
      id: decodeURIComponent(idPart),
      anchor,
    };
  }

  let articleFrame = null;

  function flushPendingNavigationScroll() {
    if (currentReportId && pendingReaderAnchor) {
      const targetAnchor = pendingReaderAnchor;
      pendingReaderAnchor = "";
      const scope = document.getElementById("reader-content");
      const targetEl = scope?.querySelector(`#${CSS.escape(targetAnchor)}`) || document.getElementById(targetAnchor);
      if (targetEl) {
        targetEl.focus({ preventScroll: true });
        scrollToReaderTarget(targetEl, { block: "start", instant: true, scopeEl: scope });
        if (targetEl.tagName === "H2") setActiveTocItem(targetEl.id);
        flashHighlight(targetEl, "is-ref-highlight", "ref");
      }
      return;
    }
    if (!currentReportId && pendingPortalScrollSelector) {
      const sel = pendingPortalScrollSelector;
      pendingPortalScrollSelector = "";
      requestAnimationFrame(() => {
        const el = document.querySelector(sel);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  function stopArticleTransition() {
    if (articleFrame === null) return;
    cancelAnimationFrame(articleFrame);
    articleFrame = null;
    document.getElementById("article-transition").hidden = true;
    document.body.style.overflow = "";
    flushPendingNavigationScroll();
  }

  // Swap views behind the opaque surface. Only forward navigation shows the mark.
  function transitionArticle(render, { returning = false } = {}) {
    const el = document.getElementById("article-transition");
    if (!el || reducedMotion()) return render();

    const direct = !hasRoutedOnce;
    const duration = returning ? 440 : 1200;
    const swapAt = returning ? 160 / duration : 0.15;
    el.classList.toggle("is-back", returning);
    const mark = el.querySelector(".article-mark");
    const fill = el.querySelector(".article-square > span");
    const name = el.querySelector(".article-name");
    const clamp = (x) => Math.min(1, Math.max(0, x));
    const smooth = (x) => x * x * (3 - 2 * x);
    let elapsed = 0;
    let last = null;
    let rendered = direct;

    function paint(t) {
      const ramp = (start, end) => smooth(clamp((t - start) / (end - start)));
      if (returning) {
        el.style.opacity = ramp(0, swapAt) * (1 - ramp(swapAt, 1));
        return;
      }
      el.style.opacity = (direct ? 1 : ramp(0, 0.135)) * (1 - ramp(0.86, 1));
      mark.style.opacity = ramp(0.08, 0.185) * (1 - ramp(0.76, 0.89));
      fill.style.transform = `scaleX(${ramp(0.125, 0.375)})`;
      name.style.opacity = ramp(0.165, 0.305);
      const stroke = clamp((t - 0.212) / 0.305);
      name.style.backgroundPosition = `${100 * (1 - 0.4 * stroke - 0.6 * smooth(stroke))}% 50%`;
    }

    function tick(now) {
      // Start at the first visible frame. A suspended tab or a slow markdown
      // render must not consume the whole wordmark animation.
      if (last !== null) elapsed += Math.min(64, now - last);
      last = now;
      const t = clamp(elapsed / duration);
      paint(t);
      if (t === 1) return stopArticleTransition();
      articleFrame = requestAnimationFrame(tick);
      if (!rendered && t >= swapAt) {
        rendered = true;
        render();
      }
    }

    paint(0);
    el.hidden = false;
    document.body.style.overflow = "hidden";
    articleFrame = requestAnimationFrame(tick);
    if (direct) render();
  }

  function enterReader(id, anchor = "") {
    const cleanAnchor = normalizeAnchorId(anchor);
    document.getElementById("portal-main").classList.remove("is-returning");
    document.getElementById("site-header").classList.remove("is-returning");
    if (!REPORTS.length) {
      pendingReaderAnchor = cleanAnchor;
      return showReader(id, 0, cleanAnchor);
    }
    if (currentReportId === id) {
      if (cleanAnchor) {
        pendingReaderAnchor = cleanAnchor;
        flushPendingNavigationScroll();
        return;
      }
      return showReader(id, 0, "");
    }

    // Browser Back to the originating bulletin should match its return button.
    const origin = loadBriefOrigin();
    const returning = !cleanAnchor && origin?.targetId === currentReportId && origin?.briefId === id;
    const scrollY = returning && Number.isFinite(origin.scrollY) ? origin.scrollY : 0;
    pendingReaderAnchor = cleanAnchor;
    transitionArticle(() => showReader(id, scrollY, cleanAnchor), { returning });
  }

  function showPortal() {
    const wasSubView = document.body.classList.contains("is-reader");
    const fromReport = currentReportId !== null;
    cancelActiveJump();
    pendingReaderAnchor = "";
    window.__DC_BOT_INFO__?.onLeave?.();
    closeImageLightbox(true);
    setTocDrawerOpen(false);
    hideRefReturn();
    saveBriefOrigin(null);
    updateBackToBriefButton(null);
    currentReportId = null;
    document.body.classList.remove("is-reader");
    document.getElementById("portal-wrapper").hidden = false;
    document.getElementById("reader-view").hidden = true;
    document.getElementById("bot-view").hidden = true;
    document.title = "DC INSIGHT — Digital Cockpit Bot 知识库";

    if (pendingPortalScrollSelector) {
      if (document.body.style.overflow !== "hidden") {
        flushPendingNavigationScroll();
      }
    } else if (wasSubView) {
      window.scrollTo({ top: lastPortalScrollY, behavior: "instant" });
    }
    if (wasSubView && !fromReport) {
      playBlueSweep({ withLogo: true, quick: true, readerTone: true, blackHoldMs: 440 });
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

  async function showBotInfo() {
    if (!document.body.classList.contains("is-reader")) {
      lastPortalScrollY = window.scrollY;
    }
    if (hasRoutedOnce && document.getElementById("bot-view").hidden) {
      playBlueSweep({ withLogo: true, quick: true, readerTone: false, blackHoldMs: 360 });
    }
    currentReportId = null;
    closeImageLightbox(true);
    setTocDrawerOpen(false);
    hideRefReturn();
    saveBriefOrigin(null);
    updateBackToBriefButton(null);
    document.body.classList.add("is-reader");
    document.getElementById("portal-wrapper").hidden = true;
    document.getElementById("reader-view").hidden = true;
    document.getElementById("bot-view").hidden = false;
    document.title = "Digital Cockpit Bot Info — DC INSIGHT";
    window.scrollTo({ top: 0, behavior: "instant" });
    await ensureBotInfoLoaded();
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

  function renderReaderLoadingSkeleton(titleHint = "正在加载报告正文…") {
    const contentEl = document.getElementById("reader-content");
    if (!contentEl) return;
    contentEl.innerHTML = `<div class="reader-skeleton" role="status" aria-live="polite" aria-label="${escapeHtml(titleHint)}">
      <div class="sk-line sk-line--lead"></div>
      <div class="sk-line sk-line--lead-short"></div>
      <div class="sk-line sk-line--p"></div>
      <div class="sk-line sk-line--p"></div>
      <div class="sk-line sk-line--p-short"></div>
      <div class="sk-line sk-line--h2"></div>
      <div class="sk-line sk-line--p"></div>
      <div class="sk-line sk-line--p"></div>
    </div>`;
  }

  function renderReaderLoadError(report, scrollY) {
    const contentEl = document.getElementById("reader-content");
    if (!contentEl) return;
    contentEl.innerHTML = `<div class="reader-error-box" role="alert">
      <p>正文加载失败，请检查网络连接后重试。</p>
      <button type="button" class="pill pill--solid" id="reader-retry-btn">重新加载</button>
    </div>`;
    document.getElementById("reader-retry-btn")?.addEventListener("click", () => {
      showReader(report.id, scrollY);
    });
  }

  function renderReaderBody(report, contentText, scrollY, anchor = "") {
    const contentEl = document.getElementById("reader-content");
    if (!contentEl) return;
    cancelActiveJump();
    closeImageLightbox(true);
    lastCiteByKey.clear();
    hideRefReturn();
    const withContent = Object.assign({}, report, { content: contentText });
    contentEl.innerHTML = renderMarkdown(readerMarkdown(withContent, REPORTS), withContent);
    buildReaderToc(contentEl);
    contentEl.querySelectorAll("img").forEach((img) => {
      if (!img.closest("a")) {
        const cleanAlt = (img.getAttribute("alt") || "").replace(/^资讯配图｜/, "").trim();
        img.tabIndex = 0;
        img.setAttribute("role", "button");
        img.title = "点击放大查看";
        img.setAttribute("aria-label", cleanAlt ? `点击放大查看：${cleanAlt}` : "点击放大查看图片");
      }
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
      const targetId = a.dataset.internalReport;
      a.addEventListener("pointerenter", () => prefetchReportContent(targetId, 80));
      a.addEventListener("focus", () => prefetchReportContent(targetId, 80));
      a.addEventListener("click", (e) => {
        e.preventDefault();
        const isPeriodic = report.track === "daily" || Array.isArray(report.eventIds);
        if (isPeriodic && targetId && targetId !== report.id) {
          saveBriefOrigin({
            briefId: report.id,
            briefTitle: report.title,
            briefLabel: getBriefReturnLabel(report),
            targetId,
            scrollY: window.scrollY,
          });
        } else {
          saveBriefOrigin(null);
        }
        openReport(targetId);
      });
    });
    const cleanAnchor = normalizeAnchorId(anchor || pendingReaderAnchor);
    if (cleanAnchor) {
      const targetEl = contentEl.querySelector(`#${CSS.escape(cleanAnchor)}`) || document.getElementById(cleanAnchor);
      if (targetEl) {
        pendingReaderAnchor = articleFrame !== null ? cleanAnchor : "";
        targetEl.focus({ preventScroll: true });
        if (document.body.style.overflow !== "hidden") {
          scrollToReaderTarget(targetEl, { block: "start", instant: true, scopeEl: contentEl });
          if (targetEl.tagName === "H2") setActiveTocItem(targetEl.id);
          flashHighlight(targetEl, "is-ref-highlight", "ref");
        }
      } else {
        pendingReaderAnchor = "";
        window.scrollTo({ top: scrollY, behavior: "instant" });
      }
    } else {
      window.scrollTo({ top: scrollY, behavior: "instant" });
    }
    updateReaderProgress();
  }

  function showReader(id, scrollY = 0, anchor = "") {
    const cleanAnchor = normalizeAnchorId(anchor);
    if (cleanAnchor) pendingReaderAnchor = cleanAnchor;
    if (!REPORTS.length && !indexLoaded) {
      currentReportId = id;
      window.__DC_BOT_INFO__?.onLeave?.();
      document.body.classList.add("is-reader");
      document.getElementById("portal-wrapper").hidden = true;
      document.getElementById("bot-view").hidden = true;
      document.getElementById("reader-view").hidden = false;
      document.getElementById("reader-title").textContent = "正在加载报告…";
      renderReaderLoadingSkeleton();
      return;
    }

    const idx = REPORTS.findIndex((r) => r.id === id);
    const report = idx >= 0 ? REPORTS[idx] : REPORTS[0];
    if (!report) return showPortal();

    const loadToken = ++readerLoadToken;
    window.__DC_BOT_INFO__?.onLeave?.();
    if (!document.body.classList.contains("is-reader")) {
      lastPortalScrollY = window.scrollY;
    }
    currentReportId = report.id;
    document.body.classList.add("is-reader");
    document.getElementById("portal-wrapper").hidden = true;
    document.getElementById("bot-view").hidden = true;
    document.getElementById("reader-view").hidden = false;

    showPriority(report.priority);
    document.getElementById("reader-category").textContent = report.category;
    const firstDate = getFirstPublishedDate(report);
    const readerUpdatedEl = document.getElementById("reader-updated");
    if (report.isUpdated) {
      document.getElementById("reader-date").textContent = firstDate ? `首次发布 ${firstDate}` : "";
      if (readerUpdatedEl) {
        readerUpdatedEl.innerHTML = renderUpdatedBadge(report.updatedDate || firstDate, false);
        readerUpdatedEl.hidden = false;
      }
    } else {
      document.getElementById("reader-date").textContent = firstDate;
      if (readerUpdatedEl) {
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

    updateBackToBriefButton(report);

    const prevBtn = document.getElementById("reader-prev");
    const nextBtn = document.getElementById("reader-next");
    const prevTitle = document.getElementById("reader-prev-title");
    const nextTitle = document.getElementById("reader-next-title");

    if (idx > 0) {
      prevBtn.disabled = false;
      prevTitle.textContent = REPORTS[idx - 1].title;
      prevBtn.onpointerenter = () => prefetchReportContent(REPORTS[idx - 1].id, 60);
      prevBtn.onclick = () => openReport(REPORTS[idx - 1].id);
    } else {
      prevBtn.disabled = true;
      prevTitle.textContent = "已是最新一篇";
      prevBtn.onpointerenter = null;
      prevBtn.onclick = null;
    }

    if (idx < REPORTS.length - 1) {
      nextBtn.disabled = false;
      nextTitle.textContent = REPORTS[idx + 1].title;
      nextBtn.onpointerenter = () => prefetchReportContent(REPORTS[idx + 1].id, 60);
      nextBtn.onclick = () => openReport(REPORTS[idx + 1].id);
    } else {
      nextBtn.disabled = true;
      nextTitle.textContent = "已是最后一篇";
      nextBtn.onpointerenter = null;
      nextBtn.onclick = null;
    }

    document.title = `${report.title} — DC INSIGHT`;
    renderReaderFeedback(report.id);
    syncReaderFeedback(report.id);
    if (window.DCApi) window.DCApi.trackView(report.id);

    const cached = getCachedContent(report);
    if (typeof cached === "string") {
      renderReaderBody(report, cached, scrollY, cleanAnchor);
      return;
    }

    closeImageLightbox(true);
    lastCiteByKey.clear();
    hideRefReturn();
    document.getElementById("reader-toc").hidden = true;
    document.getElementById("reader-toc-toggle").hidden = true;
    document.getElementById("reader-shell")?.classList.add("no-toc");
    renderReaderLoadingSkeleton(report.title);
    window.scrollTo({ top: 0, behavior: "instant" });
    updateReaderProgress();

    ensureReportContent(report)
      .then((contentText) => {
        if (loadToken !== readerLoadToken || currentReportId !== report.id) return;
        renderReaderBody(report, contentText, scrollY, cleanAnchor);
      })
      .catch(() => {
        if (loadToken !== readerLoadToken || currentReportId !== report.id) return;
        renderReaderLoadError(report, scrollY);
      });
  }

  function updateReaderProgress() {
    const bar = document.getElementById("reader-progress");
    if (!bar || !currentReportId) return;
    const h = document.documentElement;
    const scrollable = h.scrollHeight - h.clientHeight;
    const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
    bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }

  function handleRoute() {
    // A new route supersedes any pending article swap or entrance animation.
    stopArticleTransition();
    if (hasRoutedOnce) stopSweep();
    const hash = window.location.hash || "#/";
    if (hash.startsWith("#/report/")) {
      const { id, anchor } = parseReportHash(hash);
      enterReader(id, anchor);
    } else if (hash === "#/bot" || hash.startsWith("#/bot/")) {
      showBotInfo();
    } else if (currentReportId !== null) {
      transitionArticle(showPortal, { returning: true });
    } else {
      showPortal();
    }
    hasRoutedOnce = true;
  }

  function scrollToSelector(sel) {
    if (window.location.hash.startsWith("#/report/") || window.location.hash === "#/bot") {
      pendingPortalScrollSelector = sel;
      window.location.hash = "#/";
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

    let readerScrollTicking = false;
    window.addEventListener(
      "scroll",
      () => {
        if (readerScrollTicking || !currentReportId) return;
        readerScrollTicking = true;
        requestAnimationFrame(() => {
          readerScrollTicking = false;
          updateReaderProgress();
          updateActiveToc();
        });
      },
      { passive: true }
    );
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
  function applyReportsPayload(payload) {
    if (!payload || !Array.isArray(payload.reports)) return;
    const previous = REPORTS.find((r) => r.id === currentReportId);
    const prevHash = previous?.contentHash;
    DATA = payload;
    REPORTS = hydrateReports(payload.reports);
    indexLoaded = true;
    REPORTS.forEach((r) => {
      if (typeof r.content === "string" && r.id) {
        articleContentCache.set(r.id, { contentHash: r.contentHash || "", content: r.content });
      }
    });
    if (REPORTS.length > 0 && REPORTS.every((r) => typeof r.content === "string")) {
      fullCorpusLoaded = true;
    }

    const active = REPORTS.find((r) => r.id === currentReportId);
    const inReader = document.body.classList.contains("is-reader") && !document.getElementById("reader-view").hidden;
    if (inReader && currentReportId !== null) {
      if (!previous || !active) {
        showReader(active ? active.id : currentReportId);
      } else if (
        (active.contentHash && prevHash !== active.contentHash) ||
        (typeof active.content === "string" && previous.content !== active.content) ||
        previous.priority !== active.priority ||
        previous.updatedDate !== active.updatedDate ||
        active.eventIds
      ) {
        showReader(active.id);
      }
    }

    updateGlobalStats();
    renderMetrics(DAILY_METRICS);
    renderFilters();
    renderArchive();
    const dbStatus = document.getElementById("prompt-db-status");
    if (dbStatus && promptMode === "search") dbStatus.textContent = `KB Index · ${REPORTS.length} docs`;
  }

  async function loadInitialData() {
    if (window.location.protocol === "file:") {
      const scripts = [];
      if (!window.__DC_REPORTS__) scripts.push(loadScriptOnce("data/reports.js"));
      if (!window.__DC_DAILY_METRICS__) scripts.push(loadScriptOnce("data/daily_metrics.js"));
      if (!window.__DC_FEATURED__) scripts.push(loadScriptOnce("data/featured_deep_dives.js"));
      await Promise.allSettled(scripts);
      if (window.__DC_REPORTS__) applyReportsPayload(window.__DC_REPORTS__);
      if (window.__DC_DAILY_METRICS__ && Array.isArray(window.__DC_DAILY_METRICS__.items)) {
        DAILY_METRICS = window.__DC_DAILY_METRICS__;
        renderMetrics(DAILY_METRICS);
      }
      if (window.__DC_FEATURED__ && Array.isArray(window.__DC_FEATURED__.items) && window.__DC_FEATURED__.items.length > 0) {
        FEATURED = window.__DC_FEATURED__.items;
        renderFeatured(false);
      }
      return;
    }

    try {
      const [indexRes, metricsRes, featuredRes] = await Promise.all([
        fetch("data/reports_index.json", { cache: "no-cache" }),
        fetch("data/daily_metrics.json", { cache: "no-cache" }),
        fetch("data/featured_deep_dives.json", { cache: "no-cache" }),
      ]);

      let freshReports = null;
      if (indexRes.ok) {
        freshReports = await indexRes.json();
      } else {
        const fallbackRes = await fetch("data/reports.json", { cache: "no-cache" });
        if (fallbackRes.ok) freshReports = await fallbackRes.json();
      }
      if (freshReports && Array.isArray(freshReports.reports)) {
        applyReportsPayload(freshReports);
      }

      if (metricsRes.ok) {
        const freshMetrics = await metricsRes.json();
        if (freshMetrics && Array.isArray(freshMetrics.items) && freshMetrics.items.length === 4) {
          DAILY_METRICS = freshMetrics;
          renderMetrics(DAILY_METRICS);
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
      // Fallback silently to any preloaded window.__DC_* globals
      if (window.__DC_REPORTS__) applyReportsPayload(window.__DC_REPORTS__);
    }
  }

  function updateGlobalStats() {
    if (!indexLoaded && REPORTS.length === 0) return;
    const latestDaily = REPORTS.find((r) => r.track === "daily") || REPORTS[0];
    document.getElementById("hero-date").textContent = (DATA.generatedAt || "—").replace(/-/g, ".");
    document.getElementById("hero-count").textContent = `${DATA.totalReports} 篇已核验报告`;
    document.getElementById("footer-total-reports").textContent = String(DATA.totalReports);
    document.getElementById("footer-total-dates").textContent = String((DATA.dates || []).length);
    document.getElementById("footer-updated-date").textContent = DATA.generatedAt || "—";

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
    const prefetchLatestDaily = () => {
      const latestDaily = REPORTS.find((r) => r.track === "daily") || REPORTS[0];
      if (latestDaily) prefetchReportContent(latestDaily.id, 60);
    };
    ["btn-latest-daily", "cta-open-latest", "bot-header-latest", "bot-open-latest-daily"].forEach((btnId) => {
      const btn = document.getElementById(btnId);
      if (!btn) return;
      btn.addEventListener("pointerenter", prefetchLatestDaily);
      btn.addEventListener("focus", prefetchLatestDaily);
      btn.addEventListener("click", openLatestDaily);
    });
    const harmonyBtn = document.getElementById("cta-open-harmony");
    const prefetchHarmony = () => {
      const hs = findReportByMatch("HarmonySpace");
      if (hs) prefetchReportContent(hs.id, 60);
    };
    harmonyBtn?.addEventListener("pointerenter", prefetchHarmony);
    harmonyBtn?.addEventListener("focus", prefetchHarmony);
    harmonyBtn?.addEventListener("click", () => {
      const hs = findReportByMatch("HarmonySpace");
      if (hs) openReport(hs.id);
    });
  }

  // Section & citation navigation stays inside the current reader route.
  document.addEventListener("click", (event) => {
    const briefLink = event.target.closest?.('a[href^="#brief-"]');
    const briefProse = briefLink?.closest(".reader-prose");
    if (briefLink && briefProse) {
      event.preventDefault();
      const targetId = briefLink.getAttribute("href").slice(1);
      const target = briefProse.querySelector(`#${CSS.escape(targetId)}`) || document.getElementById(targetId);
      if (target) {
        target.focus({ preventScroll: true });
        scrollToReaderTarget(target, { block: "start", scopeEl: briefProse });
        if (target.tagName === "H2") setActiveTocItem(target.id);
      }
      return;
    }

    const citeLink = event.target.closest?.("a.doc-cite-link");
    if (citeLink) {
      const prose = citeLink.closest(".reader-prose");
      if (prose) {
        event.preventDefault();
        jumpToReference(citeLink, prose);
      }
    }
  });

  // The editor uses the reader renderer without initializing the public portal.
  if (document.body.classList.contains("adm-body")) {
    window.DCSetReportsIndex = (list) => {
      REPORTS = hydrateReports(list || []);
    };
    window.DCResolveMetricTarget = resolveMetricTarget;
    window.DCParseReportHash = parseReportHash;
    window.DCExtractSiteLabel = extractSiteLabel;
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
  renderMetrics(DAILY_METRICS);
  initMetricsVisibilityObserver();
  initSmartHeader();
  initArchive();
  initFeatured();
  initSearchAndSubscribe();
  initPixelTrail();
  initReaderTheme();
  initReaderTocAndRefControls();
  initReaderImageLightbox();
  initReaderFeedback();
  initScrollReveal();
  loadInitialData();

  window.addEventListener("hashchange", handleRoute);
  handleRoute();
})();
