const loginPanel = document.querySelector("[data-admin-login]");
const adminApp = document.querySelector("[data-admin-app]");
const loginForm = document.querySelector("[data-admin-login-form]");
const loginFeedback = document.querySelector("[data-login-feedback]");

// Local preview uses the separate local API port; deployed pages share their origin with the API.
const apiOrigin = ["127.0.0.1", "localhost"].includes(window.location.hostname)
  ? "http://127.0.0.1:8787"
  : window.location.origin;

const form = document.querySelector("[data-news-form]");
const adminList = document.querySelector("[data-admin-list]");
const filterButtons = document.querySelectorAll("[data-admin-filter]");
const editorHeading = document.querySelector("[data-editor-heading]");
const editorStatus = document.querySelector("[data-editor-status]");
const draftCount = document.querySelector("[data-admin-draft-count]");
const reviewCount = document.querySelector("[data-admin-review-count]");
const publishedCount = document.querySelector("[data-admin-published-count]");
const adminFeedback = document.querySelector("[data-admin-feedback]");
const auditList = document.querySelector("[data-audit-list]");
const agentFeedback = document.querySelector("[data-agent-feedback]");
const agentRunState = document.querySelector("[data-agent-run-state]");
const agentLastRun = document.querySelector("[data-agent-last-run]");
const agentNextRun = document.querySelector("[data-agent-next-run]");
const agentLastResult = document.querySelector("[data-agent-last-result]");
const agentRunNowButton = document.querySelector("[data-agent-run-now]");
const agentReview = document.querySelector("[data-agent-review]");
const agentSourceTitle = document.querySelector("[data-agent-source-title]");
const agentSourceMeta = document.querySelector("[data-agent-source-meta]");
const agentConfidence = document.querySelector("[data-agent-confidence]");
const agentWarnings = document.querySelector("[data-agent-warnings]");
const agentChecks = document.querySelector("[data-agent-checks]");
const reviewFeedbackRecord = document.querySelector("[data-review-feedback-record]");
const feedbackTotal = document.querySelector("[data-feedback-total]");
const feedbackHelpful = document.querySelector("[data-feedback-helpful]");
const feedbackNeutral = document.querySelector("[data-feedback-neutral]");
const feedbackNegative = document.querySelector("[data-feedback-negative]");
const feedbackInsight = document.querySelector("[data-feedback-insight]");
const feedbackRecentList = document.querySelector("[data-feedback-recent-list]");

let activeFilter = "all";
let activeId = "";
let agentStatusTimer = null;

const statusText = {
  draft: "草稿",
  review: "待审核",
  published: "已发布",
};

const confidenceText = {
  high: "来源较完整",
  medium: "需要复核",
  low: "信息不足",
};

const checkStatusText = {
  confirmed: "已确认",
  missing: "缺失",
  uncertain: "待确认",
};

function escapeHtml(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderLocalFeedbackSummary() {
  const feedbackStore = window.DPReportFeedbackStore;
  if (!feedbackStore?.getSummary) return;
  const summary = feedbackStore.getSummary();
  if (feedbackTotal) feedbackTotal.textContent = `${summary.total} 条`;
  if (feedbackHelpful) feedbackHelpful.textContent = String(summary.helpful["很有帮助"] || 0);
  if (feedbackNeutral) feedbackNeutral.textContent = String(summary.helpful["一般"] || 0);
  if (feedbackNegative) feedbackNegative.textContent = String(summary.helpful["不太对"] || 0);
  if (feedbackInsight) {
    feedbackInsight.textContent = summary.total
      ? summary.topIssue === "暂无"
        ? "目前没有标记具体问题，继续收集真实体验。"
        : `当前最常见的问题：${summary.topIssue}`
      : "等待第一条测试反馈。";
  }
  if (feedbackRecentList) {
    const records = summary.recent.filter((record) => record.note || record.issue);
    feedbackRecentList.innerHTML = records.length
      ? records
          .map((record) => `<article><span>${escapeHtml(record.helpful)}${record.issue ? ` · ${escapeHtml(record.issue)}` : ""}</span><strong>${escapeHtml(record.note || record.context?.title || "已记录一条反馈")}</strong></article>`)
          .join("")
      : "";
  }
}

async function loadAuditLog() {
  try {
    const response = await fetch(`${apiOrigin}/api/admin/audit?limit=12`, { credentials: "include" });
    const payload = await response.json();
    const records = payload?.data?.records || [];
    auditList.innerHTML = records.length
      ? records
          .map((record) => `<article><strong>${escapeHtml(record.action)}</strong><span>${escapeHtml(record.result)} · ${escapeHtml(new Date(record.createdAt).toLocaleString("zh-CN"))}</span></article>`)
          .join("")
      : "暂无操作记录。";
  } catch {
    auditList.textContent = "操作日志暂时无法读取。";
  }
}

function formDataToItem(status) {
  const data = new FormData(form);
  const existing = window.DPNewsStore.readAll().find((item) => item.id === data.get("id")) || {};
  return {
    ...existing,
    id: data.get("id") || `news-${Date.now()}`,
    title: data.get("title"),
    category: data.get("category"),
    source: data.get("source"),
    sourceUrl: data.get("sourceUrl"),
    imageUrl: data.get("imageUrl"),
    summary: data.get("summary"),
    body: data.get("body"),
    tags: data.get("tags"),
    pinned: data.get("pinned") === "on",
    status,
    reviewFeedback: existing.reviewFeedback || null,
  };
}

function setFormValue(item) {
  form.elements.id.value = item.id || "";
  form.elements.title.value = item.title || "";
  form.elements.category.value = item.category === "赛事介绍" ? "赛事预告" : item.category || "赛事预告";
  form.elements.source.value = item.source || "";
  form.elements.sourceUrl.value = item.sourceUrl || "";
  form.elements.imageUrl.value = item.imageUrl || "";
  form.elements.summary.value = item.summary || "";
  form.elements.body.value = item.body || "";
  form.elements.tags.value = Array.isArray(item.tags) ? item.tags.join("，") : item.tags || "";
  form.elements.pinned.checked = Boolean(item.pinned);
  form.elements.returnReason.value = item.reviewFeedback?.reason || "";
  form.elements.returnNote.value = item.reviewFeedback?.note || "";
  if (item.reviewFeedback?.reason) {
    reviewFeedbackRecord.hidden = false;
    reviewFeedbackRecord.textContent = `上次退回：${item.reviewFeedback.reason}${item.reviewFeedback.note ? ` · ${item.reviewFeedback.note}` : ""}`;
  } else {
    reviewFeedbackRecord.hidden = true;
    reviewFeedbackRecord.textContent = "";
  }
  activeId = item.id || "";
  editorHeading.textContent = item.id ? "编辑资讯" : "新建资讯";
  editorStatus.textContent = statusText[item.status] || "草稿";
  if (item.agent || item.verification || item.sourceSnapshot) {
    renderAgentReview({ source: item.sourceSnapshot, review: item.verification, draft: item });
  } else {
    agentReview.hidden = true;
  }
}

function makeEmptyDraft() {
  return {
    id: "",
    title: "",
    category: "赛事预告",
    source: "",
    sourceUrl: "",
    imageUrl: "",
    summary: "",
    body: "",
    tags: "",
    pinned: false,
    status: "draft",
    reviewFeedback: null,
  };
}

function renderAgentReview(payload) {
  const source = payload?.source || {};
  const review = payload?.review || {};
  const warnings = Array.isArray(review.warnings) ? review.warnings : [];
  const checks = Array.isArray(review.checks) ? review.checks : [];

  agentReview.hidden = false;
  agentSourceTitle.textContent = source.title || payload?.draft?.source || "已读取公开来源";
  agentSourceMeta.textContent = [source.siteName, source.publishedAt, source.textLength ? `读取 ${source.textLength} 字` : ""]
    .filter(Boolean)
    .join(" · ");
  agentConfidence.textContent = confidenceText[review.confidence] || confidenceText.low;
  agentConfidence.dataset.confidence = review.confidence || "low";
  agentWarnings.innerHTML = (warnings.length ? warnings : ["模型未标记明显缺口，发布前仍需对照原文复核关键信息。"])
    .map((warning) => `<li>${escapeHtml(warning)}</li>`)
    .join("");
  agentChecks.innerHTML = checks.length
    ? checks
        .map(
          (check) => `
            <div data-status="${escapeHtml(check.status)}">
              <span>${escapeHtml(checkStatusText[check.status] || "待确认")}</span>
              <strong>${escapeHtml(check.field)}</strong>
              <small>${escapeHtml(check.detail)}</small>
            </div>
          `,
        )
        .join("")
    : "<p>来源没有提供可单列的事实检查项，请人工阅读全文。</p>";
}

function formatAgentTime(value, fallback) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toLocaleString("zh-CN", { hour12: false });
}

function renderAgentStatus(status = {}) {
  const result = status.lastResult;
  agentRunState.textContent = status.running ? "巡检中" : status.enabled ? "自动运行中" : "已暂停";
  agentRunState.dataset.confidence = status.running ? "medium" : status.enabled ? "high" : "low";
  agentLastRun.textContent = formatAgentTime(status.lastRunAt, "尚未运行");
  agentNextRun.textContent = formatAgentTime(status.nextRunAt, status.enabled ? "等待安排" : "已暂停");
  agentLastResult.textContent = result
    ? `新增 ${result.created || 0} · 忽略 ${result.ignored || 0} · 失败 ${result.failed || 0}`
    : "暂无记录";
  agentRunNowButton.disabled = Boolean(status.running || !status.enabled);
  agentRunNowButton.textContent = status.running ? "正在巡检" : "立即巡检";
}

async function loadAgentStatus({ refreshDrafts = false } = {}) {
  try {
    const response = await fetch(`${apiOrigin}/api/admin/news-agent/status`, { credentials: "include" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.error?.message || "无法读取巡检状态。");
    renderAgentStatus(payload.data || {});
    if (refreshDrafts) {
      await window.DPNewsStore.syncFromServer({ admin: true });
      renderList();
    }
  } catch (error) {
    agentRunState.textContent = "状态不可用";
    agentRunState.dataset.confidence = "low";
    agentFeedback.textContent = error.message || "无法读取巡检状态。";
    agentFeedback.dataset.tone = "error";
  }
}

async function runAgentNow() {
  agentRunNowButton.disabled = true;
  agentRunNowButton.textContent = "正在巡检";
  agentFeedback.textContent = "正在读取白名单来源并生成草稿，这可能需要一两分钟。";
  agentFeedback.dataset.tone = "working";
  try {
    const response = await fetch(`${apiOrigin}/api/admin/news-agent/run`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.error?.message || "巡检失败。");
    renderAgentStatus(payload?.data?.status || {});
    await window.DPNewsStore.syncFromServer({ admin: true });
    const newestId = payload?.data?.status?.recentDrafts?.[0]?.id;
    if (newestId) loadItem(newestId);
    else renderList();
    const result = payload?.data?.result || {};
    agentFeedback.textContent = result.created
      ? `巡检完成，新增 ${result.created} 条草稿。请核对后再发布。`
      : "巡检完成，本轮没有发现新的可用内容。";
    agentFeedback.dataset.tone = "success";
    loadAuditLog();
  } catch (error) {
    agentFeedback.textContent = error.message || "巡检失败。";
    agentFeedback.dataset.tone = "error";
  } finally {
    agentRunNowButton.disabled = false;
    agentRunNowButton.textContent = "立即巡检";
  }
}

function filteredItems() {
  const items = window.DPNewsStore.readAll();
  if (activeFilter === "all") return items;
  return items.filter((item) => item.status === activeFilter);
}

function renderCounts(items) {
  const counts = items.reduce(
    (total, item) => {
      total[item.status] = (total[item.status] || 0) + 1;
      return total;
    },
    { draft: 0, review: 0, published: 0 },
  );
  draftCount.textContent = String(counts.draft || 0);
  reviewCount.textContent = String(counts.review || 0);
  publishedCount.textContent = String(counts.published || 0);
}

function renderList() {
  const allItems = window.DPNewsStore.readAll();
  renderCounts(allItems);
  const items = filteredItems();
  adminList.innerHTML = items.length
    ? items
        .map(
          (item) => `
            <article class="${item.id === activeId ? "active" : ""}" data-news-id="${escapeHtml(item.id)}">
              <span>${escapeHtml(statusText[item.status] || "草稿")} · ${escapeHtml(item.category)}</span>
              <strong>${escapeHtml(item.title)}</strong>
              <small>${escapeHtml(item.summary)}</small>
              ${item.reviewFeedback?.reason ? `<em>已退回：${escapeHtml(item.reviewFeedback.reason)}</em>` : ""}
            </article>
          `,
        )
        .join("")
    : `
      <article>
        <span>空列表</span>
        <strong>当前筛选暂无内容</strong>
        <small>可以新建资讯，或者生成一条智能体草稿。</small>
      </article>
    `;
}

function saveWithStatus(status) {
  const item = window.DPNewsStore.upsert(formDataToItem(status));
  activeId = item.id;
  setFormValue(item);
  renderList();
  window.DPNewsStore.syncItemToServer(item);
  loadAuditLog();
  if (adminFeedback) {
    adminFeedback.textContent = status === "published" ? "已发布，客户端资讯页会自动更新。" : status === "review" ? "已提交审核，仍未展示在客户端。" : "草稿已保存。";
    adminFeedback.dataset.tone = status;
  }
}

function returnToDraft() {
  const reason = form.elements.returnReason.value;
  const note = form.elements.returnNote.value.trim();
  if (!reason) {
    adminFeedback.textContent = "请先选择退回原因。";
    adminFeedback.dataset.tone = "error";
    form.elements.returnReason.focus();
    return;
  }
  const item = formDataToItem("draft");
  item.reviewFeedback = { reason, note, returnedAt: new Date().toISOString() };
  const saved = window.DPNewsStore.upsert(item);
  activeId = saved.id;
  setFormValue(saved);
  renderList();
  window.DPNewsStore.syncItemToServer(saved);
  loadAuditLog();
  adminFeedback.textContent = "已退回为草稿，原因已保存。这条内容不会展示在客户端。";
  adminFeedback.dataset.tone = "review";
}

function loadItem(id) {
  const item = window.DPNewsStore.readAll().find((candidate) => candidate.id === id);
  if (!item) return;
  setFormValue(item);
  renderList();
}

document.querySelector("[data-new-draft]").addEventListener("click", () => {
  setFormValue(makeEmptyDraft());
  agentReview.hidden = true;
  agentFeedback.textContent = "";
  renderList();
});

agentRunNowButton.addEventListener("click", runAgentNow);

document.querySelector("[data-save-draft]").addEventListener("click", () => saveWithStatus("draft"));
document.querySelector("[data-submit-review]").addEventListener("click", () => saveWithStatus("review"));
document.querySelector("[data-publish-news]").addEventListener("click", () => saveWithStatus("published"));
document.querySelector("[data-return-draft]").addEventListener("click", returnToDraft);
document.querySelector("[data-delete-news]").addEventListener("click", () => {
  if (!activeId) return;
  window.DPNewsStore.remove(activeId);
  window.DPNewsStore.removeItemFromServer(activeId);
  loadAuditLog();
  const nextItem = window.DPNewsStore.readAll()[0];
  setFormValue(nextItem || makeEmptyDraft());
  renderList();
  if (adminFeedback) adminFeedback.textContent = "资讯已删除。";
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  saveWithStatus("draft");
});

adminList.addEventListener("click", (event) => {
  const item = event.target.closest("[data-news-id]");
  if (!item) return;
  loadItem(item.dataset.newsId);
});

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    filterButtons.forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    activeFilter = button.dataset.adminFilter || "all";
    renderList();
  });
});

async function loadAdminData() {
  await window.DPNewsStore.syncFromServer({ pushIfEmpty: true, admin: true });
  setFormValue(window.DPNewsStore.readAll()[0] || makeEmptyDraft());
  renderList();
  await loadAgentStatus();
}

function showAdminApp() {
  loginPanel.hidden = true;
  adminApp.hidden = false;
  loadAdminData();
  loadAuditLog();
  renderLocalFeedbackSummary();
  if (!agentStatusTimer) agentStatusTimer = window.setInterval(() => loadAgentStatus({ refreshDrafts: true }), 30000);
}

window.addEventListener("storage", (event) => {
  if (event.key === "river-note-report-feedback-v1") renderLocalFeedbackSummary();
});

async function checkAdminSession() {
  try {
    const response = await fetch(`${apiOrigin}/api/admin/session`, { credentials: "include" });
    const payload = await response.json();
    if (payload?.data?.authenticated) showAdminApp();
  } catch {
    loginFeedback.textContent = "后台服务未启动，请先启动本地服务。";
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginFeedback.textContent = "正在验证...";
  const data = new FormData(loginForm);
  try {
    const response = await fetch(`${apiOrigin}/api/admin/login`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: data.get("username"), password: data.get("password") }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.error?.message || "登录失败。");
    loginForm.reset();
    showAdminApp();
  } catch (error) {
    loginFeedback.textContent = error.message || "登录失败，请检查后台服务。";
  }
});

document.querySelector("[data-admin-logout]").addEventListener("click", async () => {
  await fetch(`${apiOrigin}/api/admin/logout`, { method: "POST", credentials: "include" });
  adminApp.hidden = true;
  loginPanel.hidden = false;
  loginFeedback.textContent = "已退出登录。";
  if (agentStatusTimer) window.clearInterval(agentStatusTimer);
  agentStatusTimer = null;
});

checkAdminSession();
