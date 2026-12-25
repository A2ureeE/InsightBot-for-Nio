/* ==========================================================================
   DC INSIGHT — Admin Console API 层（window.AdminAPI）
   数据优先级：remote（FastAPI /api/admin/*）→ local 草稿 → data/*.json
   4xx 视为业务错误直接返回；网络异常 / 5xx / 未配置 token 自动降级本地草稿
   ========================================================================== */

(function () {
  "use strict";

  const OVERRIDES_KEY = "dc_admin_overrides_v1";
  const TOKEN_KEY = "dc_admin_token";
  const QUEUE_KEY = "dc_subscription_queue_v1";
  const SYSTEM_FEEDBACK_KEY = "dc_system_feedback_v1";
  const FEEDBACK_KEY = "dc_report_feedback_v1";
  const isFileProtocol = window.location.protocol === "file:";

  const config = {
    baseUrl: "",
    get token() {
      try {
        return sessionStorage.getItem(TOKEN_KEY) || "";
      } catch (_) {
        return "";
      }
    },
    set token(value) {
      try {
        if (value) sessionStorage.setItem(TOKEN_KEY, value);
        else sessionStorage.removeItem(TOKEN_KEY);
      } catch (_) {}
    },
  };

  function ok(mode, data, message) {
    return { ok: true, mode, data, message: message || "", error: null };
  }

  function fail(mode, error, message, data) {
    return { ok: false, mode, data: data === undefined ? null : data, message: message || "", error: error || null };
  }

  function loadOverrides() {
    try {
      const parsed = JSON.parse(localStorage.getItem(OVERRIDES_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveOverrides(overrides) {
    overrides.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(OVERRIDES_KEY, JSON.stringify(overrides));
    } catch (_) {}
  }

  async function remote(path, options) {
    if (isFileProtocol || !config.token) return null;
    try {
      const res = await fetch(
        config.baseUrl + path,
        Object.assign(
          {
            cache: "no-store",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              "X-Admin-Token": config.token,
            },
          },
          options || {}
        )
      );
      let payload = null;
      try {
        payload = await res.json();
      } catch (_) {
        payload = null;
      }
      if (res.status === 401 || res.status === 403) {
        return fail(
          "remote",
          "unauthorized",
          (payload && payload.message) || "X-Admin-Token 无效或未配置",
          payload ? payload.data : null
        );
      }
      if (res.status === 404 && !payload) {
        // 静态服务器返回的 404（非 JSON）：后端未启动，降级本地草稿
        return null;
      }
      if (res.status >= 400 && res.status < 500) {
        return fail(
          "remote",
          (payload && payload.error) || `http_${res.status}`,
          (payload && payload.message) || `请求被后端拒绝（HTTP ${res.status}）`,
          payload ? payload.data : null
        );
      }
      if (!res.ok || !payload || payload.ok === false) {
        if (payload?.message) return fail("remote", payload.error || "server_error", payload.message);
        return null;
      }
      return ok("remote", payload.data, payload.message);
    } catch (_) {
      return null;
    }
  }

  async function readDataJSON(path) {
    if (isFileProtocol) return null;
    try {
      const res = await fetch(path, { cache: "no-store" });
      return res.ok ? await res.json() : null;
    } catch (_) {
      return null;
    }
  }

  const scriptLoadCache = new Map();
  function loadLocalScriptOnce(src) {
    if (scriptLoadCache.has(src)) return scriptLoadCache.get(src);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`failed to load ${src}`));
      document.head.appendChild(s);
    });
    scriptLoadCache.set(src, p);
    return p;
  }

  async function ensureOfflineMirrors() {
    if (!isFileProtocol) return;
    const pending = [];
    if (!window.__DC_REPORTS__) pending.push(loadLocalScriptOnce("data/reports.js"));
    if (!window.__DC_DAILY_METRICS__) pending.push(loadLocalScriptOnce("data/daily_metrics.js"));
    if (!window.__DC_FEATURED__) pending.push(loadLocalScriptOnce("data/featured_deep_dives.js"));
    await Promise.allSettled(pending);
  }

  async function loadReportsSource() {
    await ensureOfflineMirrors();
    const idx = await readDataJSON("data/reports_index.json");
    if (idx && Array.isArray(idx.reports)) return idx;
    const json = await readDataJSON("data/reports.json");
    if (json && Array.isArray(json.reports)) return json;
    if (window.__DC_REPORTS__ && Array.isArray(window.__DC_REPORTS__.reports)) {
      return window.__DC_REPORTS__;
    }
    return { reports: [] };
  }

  function localStats(reportsData) {
    let feedback = {};
    try {
      feedback = JSON.parse(localStorage.getItem(FEEDBACK_KEY) || "{}") || {};
    } catch (_) {
      feedback = {};
    }
    let queue = [];
    try {
      queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]") || [];
    } catch (_) {
      queue = [];
    }
    let sysFeedback = [];
    try {
      sysFeedback = JSON.parse(localStorage.getItem(SYSTEM_FEEDBACK_KEY) || "[]") || [];
    } catch (_) {
      sysFeedback = [];
    }
    const queueItems = Array.isArray(queue) ? queue : [];
    const sysFbItems = Array.isArray(sysFeedback) ? sysFeedback : [];

    const subscriptionsByType = {};
    queueItems.forEach((item) => {
      const key = (item && item.type) || "专题研究";
      subscriptionsByType[key] = (subscriptionsByType[key] || 0) + 1;
    });
    const feedbackByCategory = {};
    sysFbItems.forEach((item) => {
      const key = (item && item.category) || "功能建议";
      feedbackByCategory[key] = (feedbackByCategory[key] || 0) + 1;
    });

    const reports = (reportsData.reports || []).map((r) => {
      const rec = feedback[r.id] || {};
      return {
        id: r.id,
        title: r.title,
        category: r.category,
        date: r.date,
        track: r.track || "",
        priority: r.priority || null,
        charCount: Number(r.charCount) || 0,
        readMinutes: Number(r.readMinutes) || 0,
        sourceCount: Number(r.sourceCount) || 0,
        isUpdated: Boolean(r.isUpdated),
        up: Number(rec.up) || 0,
        down: Number(rec.down) || 0,
        views: null,
      };
    });
    const totals = reports.reduce(
      (acc, r) => {
        acc.up += r.up;
        acc.down += r.down;
        return acc;
      },
      { up: 0, down: 0, views: null, reports: reports.length, queue: queueItems.length }
    );
    return {
      totals,
      reports,
      analytics: {
        uniqueReaders: null,
        feedbackTotal: sysFbItems.length,
        dailyViews: [],
        dailyVotes: [],
        subscriptionsByType,
        feedbackByCategory,
      },
    };
  }

  async function getStats() {
    const res = await remote("/api/admin/stats");
    if (res) return res;
    return ok("local", localStats(await loadReportsSource()), "后端未接入，展示本机缓存");
  }

  async function getReports() {
    const res = await remote("/api/admin/reports");
    if (res && res.ok && Array.isArray(res.data)) return ok("remote", res.data);
    const data = await loadReportsSource();
    return ok("local", data.reports || [], "后端未接入，读取 data/reports_index.json");
  }

  async function getArticle(id) {
    if (config.token && !isFileProtocol) {
      return (await remote("/api/admin/reports/" + encodeURIComponent(id))) ||
        fail("remote", "offline", "无法读取后台原稿，请检查连接后重试");
    }
    const source = await loadReportsSource();
    const item = (source.reports || []).find((r) => r.id === id);
    if (!item) return fail("local", "missing", "本地索引中找不到文章");
    if (typeof item.content === "string") return ok("local", item);
    if (item.contentFile && !isFileProtocol) {
      const qs = item.contentHash ? `?v=${encodeURIComponent(item.contentHash)}` : "";
      try {
        const res = await fetch(item.contentFile + qs);
        if (res.ok) {
          const payload = await res.json();
          if (payload && typeof payload.content === "string") {
            return ok("local", Object.assign({}, item, { content: payload.content }));
          }
        }
      } catch (_) {}
    }
    const full = await readDataJSON("data/reports.json");
    const fullItem = full && Array.isArray(full.reports) ? full.reports.find((r) => r.id === id) : null;
    return fullItem ? ok("local", fullItem) : fail("local", "missing", "无法加载文章正文");
  }

  async function updateArticle(id, revision, content) {
    if (!revision || isFileProtocol || !config.token) return fail("local", "offline", "请先连接管理后台");
    return (await remote("/api/admin/reports/" + encodeURIComponent(id), {
      method:"PUT", body:JSON.stringify({revision, content})
    })) || fail("remote", "offline", "未能确认保存结果，草稿已保留。请检查网络并核对原文");
  }

  async function getDeleteImpact(id) {
    if (isFileProtocol || !config.token) {
      return fail("local", "offline", "请先连接管理后台后再删除文章");
    }
    return (await remote("/api/admin/reports/" + encodeURIComponent(id) + "/delete-impact")) ||
      fail("remote", "offline", "无法获取删除影响评估，请检查后端连接");
  }

  async function deleteArticle(id, revision, cleanupFeatured) {
    if (isFileProtocol || !config.token) {
      return fail("local", "offline", "请先连接管理后台后再删除文章");
    }
    const qs = new URLSearchParams();
    if (revision) qs.set("revision", revision);
    if (cleanupFeatured) qs.set("cleanup_featured", "true");
    const url = "/api/admin/reports/" + encodeURIComponent(id) + (qs.toString() ? `?${qs.toString()}` : "");
    return (await remote(url, { method: "DELETE" })) ||
      fail("remote", "offline", "未能确认删除结果，请刷新列表核对");
  }

  async function getDailyMetrics() {
    const res = await remote("/api/admin/daily-metrics");
    if (res) return res;
    const draft = loadOverrides().dailyMetrics;
    if (draft) return ok("local", draft, "本地草稿");
    await ensureOfflineMirrors();
    const json = (await readDataJSON("data/daily_metrics.json")) || window.__DC_DAILY_METRICS__ || null;
    return json ? ok("local", json, "data/daily_metrics.json") : fail("local", "not_found", "未找到 daily_metrics");
  }

  async function saveDailyMetrics(payload) {
    const res = await remote("/api/admin/daily-metrics", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    if (res) return res;
    const overrides = loadOverrides();
    overrides.dailyMetrics = payload;
    saveOverrides(overrides);
    return ok("local", payload, "后端未接入，已存本地草稿");
  }

  async function resetDailyMetrics() {
    const overrides = loadOverrides();
    delete overrides.dailyMetrics;
    saveOverrides(overrides);
    return getDailyMetrics();
  }

  async function getFeatured() {
    const res = await remote("/api/admin/featured");
    if (res) return res;
    const draft = loadOverrides().featured;
    if (draft) return ok("local", draft, "本地草稿");
    await ensureOfflineMirrors();
    const json = (await readDataJSON("data/featured_deep_dives.json")) || window.__DC_FEATURED__ || null;
    return json ? ok("local", json, "data/featured_deep_dives.json") : fail("local", "not_found", "未找到 featured_deep_dives");
  }

  async function pushFeatured(items, mode) {
    const payload = { mode: mode || "replace", items };
    const res = await remote("/api/admin/featured", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    if (res) return res;
    const overrides = loadOverrides();
    overrides.featured = { updatedAt: new Date().toISOString().slice(0, 10), items };
    saveOverrides(overrides);
    return ok("local", overrides.featured, "后端未接入，已存本地草稿");
  }

  async function publishReport(report) {
    const res = await remote("/api/admin/reports", {
      method: "POST",
      body: JSON.stringify(report),
    });
    if (res) return res;
    const overrides = loadOverrides();
    const list = Array.isArray(overrides.publishedReports) ? overrides.publishedReports : [];
    list.unshift(Object.assign({ pushedAt: new Date().toISOString() }, report));
    overrides.publishedReports = list;
    saveOverrides(overrides);
    return ok("local", report, "后端未接入，已存本地草稿（导出 JSON 后放入 reports/ 并跑 build.py）");
  }

  async function getSubscriptionQueue() {
    const res = await remote("/api/admin/subscriptions?limit=500");
    if (config.token && !isFileProtocol && !res?.ok) {
      return res || fail("remote", "offline", "无法读取服务端队列，请重新连接");
    }
    if (res && res.ok && res.data && Array.isArray(res.data.items)) {
      return ok(
        "remote",
        {
          exportedAt: new Date().toISOString(),
          type: "subscription_queue",
          items: res.data.items,
          ids: res.data.items.map((item) => item.id),
        },
        ""
      );
    }
    let queue = [];
    try {
      queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]") || [];
    } catch (_) {
      queue = [];
    }
    return ok("local", { exportedAt: new Date().toISOString(), type: "subscription_queue", items: queue }, "本机队列");
  }

  async function clearSubscriptionQueue(queueData) {
    const ids = (queueData && queueData.ids) || [];
    if (config.token && !isFileProtocol && !ids.length)
      return fail("remote", "missing_ids", "请先刷新服务端订阅列表");
    if (ids.length && (!config.token || isFileProtocol))
      return fail("remote", "offline", "清除服务端订阅前请重新连接后台");
    if (ids.length && config.token && !isFileProtocol) {
      const results = await Promise.all(
        ids.map((id) => remote(`/api/admin/subscriptions/${id}`, { method: "DELETE" }))
      );
      if (results.some(r => !r?.ok)) return fail("remote", "partial", "部分订阅未清除，请刷新后核对");
      return ok("remote", { items: [] }, "已清除本页订阅");
    }
    try {
      localStorage.setItem(QUEUE_KEY, "[]");
    } catch (_) {}
    return ok(config.token && ids.length ? "remote" : "local", { items: [] }, "队列已清空");
  }

  async function getSystemFeedback() {
    const res = await remote("/api/admin/system-feedback?limit=500");
    if (config.token && !isFileProtocol && !res?.ok) {
      return res || fail("remote", "offline", "无法读取服务端反馈，请重新连接");
    }
    if (res && res.ok && res.data && Array.isArray(res.data.items)) {
      return ok(
        "remote",
        {
          exportedAt: new Date().toISOString(),
          type: "system_feedback",
          items: res.data.items,
          ids: res.data.items.map((item) => item.id),
        },
        ""
      );
    }
    let items = [];
    try {
      items = JSON.parse(localStorage.getItem(SYSTEM_FEEDBACK_KEY) || "[]") || [];
    } catch (_) {
      items = [];
    }
    return ok(
      "local",
      { exportedAt: new Date().toISOString(), type: "system_feedback", items: Array.isArray(items) ? items : [] },
      "本机反馈"
    );
  }

  async function deleteSystemFeedback(id) {
    if (typeof id === "number" && config.token && !isFileProtocol) {
      return (
        (await remote(`/api/admin/system-feedback/${id}`, { method: "DELETE" })) ||
        fail("remote", "offline", "无法删除服务端反馈，请检查连接后重试")
      );
    }
    try {
      const items = JSON.parse(localStorage.getItem(SYSTEM_FEEDBACK_KEY) || "[]") || [];
      const next = (Array.isArray(items) ? items : []).filter((item) => String(item.id) !== String(id));
      localStorage.setItem(SYSTEM_FEEDBACK_KEY, JSON.stringify(next));
      return ok("local", { items: next }, "已删除本机反馈");
    } catch (_) {
      return fail("local", "storage_error", "删除本机反馈失败");
    }
  }

  async function clearSystemFeedback(feedbackData) {
    const ids = (feedbackData && feedbackData.ids) || [];
    if (config.token && !isFileProtocol && !ids.length)
      return fail("remote", "missing_ids", "请先刷新服务端反馈列表");
    if (ids.length && (!config.token || isFileProtocol))
      return fail("remote", "offline", "清除服务端反馈前请重新连接后台");
    if (ids.length && config.token && !isFileProtocol) {
      const results = await Promise.all(
        ids.map((id) => remote(`/api/admin/system-feedback/${id}`, { method: "DELETE" }))
      );
      if (results.some((r) => !r?.ok)) return fail("remote", "partial", "部分反馈未清除，请刷新后核对");
      return ok("remote", { items: [] }, "已清除本页反馈");
    }
    try {
      localStorage.setItem(SYSTEM_FEEDBACK_KEY, "[]");
    } catch (_) {}
    return ok("local", { items: [] }, "反馈列表已清空");
  }

  function exportJSON(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  window.AdminAPI = {
    config,
    getStats,
    getReports,
    getArticle,
    updateArticle,
    getDeleteImpact,
    deleteArticle,
    getDailyMetrics,
    saveDailyMetrics,
    resetDailyMetrics,
    getFeatured,
    pushFeatured,
    publishReport,
    getSubscriptionQueue,
    clearSubscriptionQueue,
    getSystemFeedback,
    deleteSystemFeedback,
    clearSystemFeedback,
    exportJSON,
  };
})();
