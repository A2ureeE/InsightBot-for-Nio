/* ==========================================================================
   DC INSIGHT — 读者侧 API 客户端（window.DCApi）
   后端不可达或 file:// 离线时返回 mode:"local"，由调用方回落 localStorage
   ========================================================================== */

(function () {
  "use strict";

  const config = { baseUrl: "" };
  const isFileProtocol = window.location.protocol === "file:";

  function localResult(error, message) {
    return {
      ok: false,
      mode: "local",
      data: null,
      message: message || "后端未接入，使用本地数据",
      error: error || null,
    };
  }

  async function request(path, options) {
    if (isFileProtocol) return localResult("file-protocol", "离线模式，使用本地数据");
    try {
      const res = await fetch(
        config.baseUrl + path,
        Object.assign(
          {
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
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
      if (!res.ok || !payload || payload.ok === false) {
        return {
          ok: false,
          mode: "local",
          data: payload ? payload.data : null,
          message: (payload && payload.message) || `HTTP ${res.status}`,
          error: (payload && payload.error) || `http_${res.status}`,
        };
      }
      return {
        ok: true,
        mode: "remote",
        data: payload.data,
        message: payload.message || "",
        error: null,
      };
    } catch (err) {
      return localResult(String((err && err.message) || err));
    }
  }

  window.DCApi = {
    config,
    searchReports(query, limit) {
      const q = encodeURIComponent(String(query || ""));
      const l = Number.isFinite(limit) ? `&limit=${encodeURIComponent(limit)}` : "";
      return request(`/api/reports/search?q=${q}${l}`);
    },
    getFeedback(id) {
      return request(`/api/reports/${encodeURIComponent(id)}/feedback`);
    },
    vote(id, vote) {
      return request(`/api/reports/${encodeURIComponent(id)}/feedback`, {
        method: "POST",
        body: JSON.stringify({ vote: vote || null }),
      });
    },
    trackView(id) {
      return request(`/api/reports/${encodeURIComponent(id)}/view`, { method: "POST" });
    },
    listSubscriptions() {
      return request("/api/subscriptions");
    },
    addSubscription(topic, type) {
      return request("/api/subscriptions", {
        method: "POST",
        body: JSON.stringify({ topic, type: type || "专题研究" }),
      });
    },
    removeSubscription(topic) {
      return request(`/api/subscriptions/${encodeURIComponent(topic)}`, { method: "DELETE" });
    },
    listSystemFeedback() {
      return request("/api/system-feedback");
    },
    addSystemFeedback(content, category, contact) {
      return request("/api/system-feedback", {
        method: "POST",
        body: JSON.stringify({
          content,
          category: category || "功能建议",
          contact: contact || "",
        }),
      });
    },
    removeSystemFeedback(id) {
      return request(`/api/system-feedback/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
  };
})();
