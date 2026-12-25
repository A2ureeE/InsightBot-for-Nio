/* Single-document editing. The server, never the uploaded filename, selects the target. */
(function () {
  "use strict";
  const $ = id => document.getElementById("edit-" + id);
  const api = window.AdminAPI;
  let catalog = [], current = null, connected = false, busy = false, preview = false;
  let onPublished;
  const dirty = () => current && $("content").value !== current.content.replace(/\r\n/g, "\n");

  function notify(text, error = false, level = "", detail = "") {
    const status = document.getElementById("adm-article-status");
    status.textContent = text;
    status.classList.toggle("adm-status--error", error);
    if (level && window.AdminUI) {
      window.AdminUI.feedback("article", level, text, detail);
    }
  }

  function refreshControls() {
    const source = $("content").value;
    const valid = /^#\s+\S[^\n]*\n\s*\S/.test(source.trim());
    $("length").textContent = source.length.toLocaleString("zh-CN") + " 字符" + (dirty() ? " · 未发布" : "");
    $("save").disabled = busy || !connected || !current?.revision || !dirty() || !valid;
    const delBtn = $("delete");
    if (delBtn) {
      delBtn.disabled = busy || !connected || !current?.revision;
      delBtn.title = !connected || !current?.revision ? "连接管理后台后可删除文章" : "检查索引关系并删除该文章";
    }
    $("content").readOnly = busy;
    for (const id of ["upload", "download", "export", "reload"]) $(id).disabled = busy || !current;
    $("hint").textContent = !connected || !current?.revision
      ? "未连接后台，可预览和下载。连接后才能发布或删除。"
      : !valid ? "请保留首行 # 标题和正文。"
      : dirty() ? "将更新原文章，保留原链接、等级和发布日期。"
      : "上传只会载入草稿。确认发布后，原链接会显示 UPDATED。";
  }

  function showPreview(value) {
    preview = value;
    $("write").setAttribute("aria-pressed", String(!value));
    $("preview").setAttribute("aria-pressed", String(value));
    $("content").hidden = value;
    const pane = $("rendered");
    pane.hidden = !value;
    if (!value || !current) return;
    const text = $("content").value;
    const heading = document.createElement("h1");
    const firstLine = value => value.trimStart().split("\n")[0].trim();
    heading.textContent = firstLine(text) === firstLine(current.content)
      ? current.title : firstLine(text).replace(/^#\s+/, "");
    pane.innerHTML = window.DCMarkdown(text, current);
    pane.prepend(heading);
    pane.scrollTop = 0;
    pane.querySelectorAll("img").forEach(img => {
      img.addEventListener("error", () => img.replaceWith(document.createTextNode("图片未加载 · " + img.alt)), {once:true});
    });
    pane.querySelectorAll("a").forEach(a => {
      const href = a.getAttribute("href") || "";
      if (href.startsWith("#brief-") || href.startsWith("#ref-")) return;
      if (href.startsWith("#/report/")) a.href = "./index.html" + href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    });
  }

  function list() {
    const key = $("search").value.trim().toLowerCase();
    const records = catalog.filter(r =>
      [r.title, r.filename, r.category, r.priority, r.date].some(v => v && v.toLowerCase().includes(key)));
    $("count").textContent = records.length + " / " + catalog.length;
    const box = $("list");
    const scroll = box.scrollTop;
    box.textContent = records.length ? "" : "没有匹配的文章";
    for (const report of records) {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-pressed", String(report.id === current?.id));
      const title = document.createElement("strong");
      title.textContent = button.title = report.title;
      const metaRow = document.createElement("div");
      metaRow.className = "edit-item-meta";
      if (report.priority) {
        const pBadge = document.createElement("span");
        pBadge.className = "adm-pill-tag " + (report.priority === "P0" ? "adm-pill-tag--p0" : "adm-pill-tag--p1");
        pBadge.textContent = report.priority;
        metaRow.appendChild(pBadge);
      }
      if (report.isUpdated) {
        const uBadge = document.createElement("span");
        uBadge.className = "adm-pill-tag adm-pill-tag--updated";
        uBadge.textContent = "UPDATED";
        metaRow.appendChild(uBadge);
      }
      const meta = document.createElement("small");
      meta.textContent = [report.date, report.category].filter(Boolean).join(" · ");
      metaRow.appendChild(meta);
      button.append(title, metaRow);
      button.addEventListener("click", () => { if (report.id !== current?.id) select(report.id); });
      box.appendChild(button);
    }
    box.scrollTop = scroll;
  }

  function load(item) {
    current = item;
    $("placeholder").hidden = true;
    $("current").hidden = false;
    $("content").value = item.content;
    $("content").scrollTop = 0;
    $("title").textContent = item.title;
    $("open").href = "./index.html#/report/" + encodeURIComponent(item.id);
    $("file").textContent = [item.filename, item.priority, item.isUpdated && "UPDATED " + item.updatedDate].filter(Boolean).join(" · ");
    showPreview(false);
    list();
  }

  async function select(id, keepDraft = false) {
    if (busy || !id) return;
    if (!keepDraft && dirty() && !window.confirm("当前修改尚未发布。放弃这些修改并载入原稿？")) return;
    busy = true;
    refreshControls();
    notify("正在读取原稿…");
    try {
      const result = await api.getArticle(id);
      if (!result.ok) return notify(result.message, true, "error", "请检查网络连接或管理员令牌。");
      if (keepDraft && dirty()) {
        if (result.data.content !== current.content) {
          current.revision = null;
          return notify("服务端原稿有变化。请先导出草稿，再重新载入原稿。", true, "warn");
        }
        current = result.data;
      } else {
        load(result.data);
        window.AdminUI?.clearFeedback?.("article");
      }
      notify(result.mode === "remote" ? "已读取原稿" : "本地预览 · 尚未发布");
    } catch (_) {
      notify("读取失败，已保留原有内容", true, "error");
    } finally {
      busy = false;
      refreshControls();
    }
  }

  function download(draft) {
    if (!current) return;
    const text = draft ? $("content").value : current.content;
    const obj = URL.createObjectURL(new Blob([text], {type:"text/markdown;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = obj;
    link.download = draft ? current.filename.replace(/\.md$/i, "_草稿.md") : current.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(obj), 1000);
    window.AdminUI?.toast?.("info", draft ? "草稿已导出" : "原稿已开始下载", link.download);
  }

  async function upload() {
    const file = $("upload-file").files[0];
    $("upload-file").value = "";
    if (!file || !current || busy) return;
    if (!/\.(md|markdown)$/i.test(file.name) || file.size > 256 * 1024)
      return notify("请选择不超过 256 KB 的 Markdown 文件", true, "error");
    if (dirty() && !window.confirm("用上传文件替换尚未发布的草稿？")) return;
    if (file.name !== current.filename && !window.confirm("文件名和原稿不同。确认将内容载入《" + current.title + "》？")) return;
    busy = true;
    refreshControls();
    try {
      const text = new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer()).replace(/\r\n?/g, "\n");
      if (!/^#\s+\S[^\n]*\n\s*\S/.test(text.trim()) || text.includes("\0"))
        return notify("文件应包含首行 # 标题和正文，原草稿已保留", true, "error");
      $("content").value = text;
      showPreview(true);
      notify(
        dirty() ? "已载入修改稿，请预览后点击「发布更新」" : "上传内容与原稿相同",
        false,
        dirty() ? "info" : "warn"
      );
    } catch (_) {
      notify("文件读取失败，请使用 UTF-8 编码的 Markdown 文件", true, "error");
    } finally {
      busy = false;
      refreshControls();
    }
  }

  async function publish() {
    if ($("save").disabled || !current || busy) return;
    const content = $("content").value;
    if (new Blob([JSON.stringify({revision:current.revision, content})]).size > 256 * 1024)
      return notify("提交内容超过 256 KB，草稿已保留", true, "error");
    if (!preview) showPreview(true);
    if (!window.confirm("确认更新《" + current.title + "》并在原阅读页显示 UPDATED？")) return;
    busy = true;
    const saveBtn = $("save");
    const origText = saveBtn.textContent;
    saveBtn.textContent = "发布中…";
    saveBtn.setAttribute("aria-busy", "true");
    refreshControls();
    notify("正在构建并校验文章…");
    try {
      const res = await api.updateArticle(current.id, current.revision, content);
      if (!res.ok) {
        if (res.error === "version_conflict") current.revision = null;
        return notify("更新失败，已保留草稿", true, "error", res.message || "后端拒绝了本次更新");
      }
      load(res.data);
      showPreview(true);
      if (res.data.changed) {
        notify("已发布更新 · UPDATED " + res.data.updatedDate, false, "success", `《${res.data.title}》已同步更新索引与阅读页。`);
      } else {
        notify("内容没有变化", false, "info", "提交内容与线上原稿完全一致。");
      }
      await onPublished();
    } catch (_) {
      notify("发布状态未确认，当前草稿已保留", true, "error", "请检查网络并刷新阅读页核对结果。");
    } finally {
      busy = false;
      saveBtn.textContent = origText;
      saveBtn.removeAttribute("aria-busy");
      refreshControls();
    }
  }

  window.ArticleEditor = {
    init(callback) {
      onPublished = callback;
      $("search").addEventListener("input", () => { list(); $("list").scrollTop = 0; });
      $("content").addEventListener("input", () => { refreshControls(); notify(dirty() ? "编辑中 · 修改尚未发布" : "与原稿相同"); });
      $("write").addEventListener("click", () => showPreview(false));
      $("preview").addEventListener("click", () => showPreview(true));
      $("download").addEventListener("click", () => download(false));
      $("export").addEventListener("click", () => download(true));
      $("upload").addEventListener("click", () => $("upload-file").click());
      $("upload-file").addEventListener("change", upload);
      $("reload").addEventListener("click", () => select(current?.id));
      $("delete")?.addEventListener("click", () => {
        if (current?.id) window.AdminUI?.openDeleteModal?.(current.id);
      });
      $("save").addEventListener("click", publish);
      window.addEventListener("beforeunload", event => {
        if (dirty()) { event.preventDefault(); event.returnValue = ""; }
      });
    },
    async setReports(reports, remote) {
      const switched = remote !== connected;
      catalog = reports;
      connected = remote;
      window.DCSetReportsIndex?.(reports);
      if (current && !catalog.some(r => r.id === current.id)) {
        current = null;
        $("current").hidden = true;
        $("placeholder").hidden = false;
      }
      list();
      refreshControls();
      if (!catalog.length) return notify("暂无可编辑的文章");
      if (!current || switched) await select(current?.id || catalog[0].id, true);
    },
    async openArticle(id) {
      if (!id) return;
      if (current?.id === id) {
        list();
        return;
      }
      await select(id);
    }
  };
})();
