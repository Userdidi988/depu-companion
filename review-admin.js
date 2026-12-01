// Local preview uses the separate API port; deployed pages use their own origin.
const isLocalPreview = ["127.0.0.1", "localhost"].includes(window.location.hostname);
const reviewApiBase = isLocalPreview
  ? "http://127.0.0.1:8787"
  : window.location.origin;
const reviewList = document.querySelector("[data-review-list]");
const reviewTotal = document.querySelector("[data-review-total]");
const reviewOpponents = document.querySelector("[data-review-opponents]");
const reviewNeedsReview = document.querySelector("[data-review-needs-review]");
const reviewTraining = document.querySelector("[data-review-training]");
const reviewModelApplied = document.querySelector("[data-review-model-applied]");
const reviewModel = document.querySelector("[data-review-model]");
const reviewModelDetail = document.querySelector("[data-review-model-detail]");
const reviewLatest = document.querySelector("[data-review-latest]");
const reviewLimit = document.querySelector("[data-review-limit]");
const reviewStatusFilter = document.querySelector("[data-review-status-filter]");
const refreshButton = document.querySelector("[data-refresh-reviews]");
const downloadButton = document.querySelector("[data-download-reviews]");
const intakeOverall = document.querySelector("[data-intake-overall]");
const intakeFlow = document.querySelector("[data-intake-flow]");
const reviewTitle = document.querySelector("[data-review-title]");
const reviewSource = document.querySelector("[data-review-source]");
const reviewHand = document.querySelector("[data-review-hand]");
const reviewBoard = document.querySelector("[data-review-board]");
const reviewAction = document.querySelector("[data-review-action]");
const reviewQuality = document.querySelector("[data-review-quality]");
const reviewIntake = document.querySelector("[data-review-intake]");
const reviewRaw = document.querySelector("[data-review-raw]");
const reviewQa = document.querySelector("[data-review-qa]");
const reviewActions = document.querySelector("[data-review-actions]");
const reviewDecision = document.querySelector("[data-review-decision]");

let records = [];
let latestPayload = null;
let activeId = "";

function escapeHtml(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDate(value) {
  if (!value) return "暂无";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function summarizeTitle(record) {
  const official = record.hand?.official;
  if (official?.facts) {
    const cards = Array.isArray(official.facts.heroCards) ? official.facts.heroCards.join("") : "";
    return `${official.facts.heroPosition || "Hero"} ${cards} vs ${official.facts.villainPosition || "对手"}`.trim();
  }
  const hand = record.hand || {};
  const heroCards = Array.isArray(hand.heroCards) ? hand.heroCards.join("") : "";
  return `${hand.heroPosition || "Hero"} ${heroCards || ""} vs ${hand.villainPosition || "对手"}`.trim();
}

function getOfficialSnapshot(record = {}) {
  const stored = record.hand?.official;
  if (stored?.facts && stored?.report) return stored;
  const hand = record.hand || {};
  const report = hand.report || {};
  const board = Array.isArray(hand.board) ? hand.board : [];
  const route = Array.isArray(report.route) ? report.route : [];
  return {
    version: "legacy",
    status: "legacy",
    facts: {
      heroPosition: hand.heroPosition || "",
      villainPosition: hand.villainPosition || "",
      heroCards: Array.isArray(hand.heroCards) ? hand.heroCards : [],
      board,
      focusStreet: hand.focusStreet || report.meta?.focusStreet || "",
    },
    currentNode: {
      label: report.spotLabel || "关键决策节点",
      action: route[0]?.action || report.finalAdvice || "暂无明确行动建议",
    },
    report,
    consistency: { hasCoreFacts: false, hasReport: Boolean(report.finalAdvice || route.length) },
  };
}

function summarizeQuality(record) {
  if (record.qa?.status) return record.qa.status;
  const quality = record.quality || {};
  if (quality.needsClarification) return "需要补充";
  if (Array.isArray(quality.userWarnings) && quality.userWarnings.length) return "用户提示";
  if (Array.isArray(quality.internalQaWarnings) && quality.internalQaWarnings.length) return "内部质检";
  return "可用";
}

function qaClass(status) {
  if (status === "可用") return "qa-ok";
  if (status === "缺信息" || status === "结构异常") return "qa-error";
  if (status === "需复核") return "qa-warn";
  return "qa-neutral";
}

function streetLabel(street) {
  const labels = {
    preflop: "翻前",
    flop: "翻牌",
    turn: "转牌",
    river: "河牌",
    showdown: "摊牌",
  };
  return labels[street] || street || "行动";
}

function actorLabel(actor) {
  const labels = {
    hero: "Hero",
    villain: "对手",
    system: "系统",
  };
  return labels[actor] || actor || "未知";
}

function renderMetrics(payload) {
  const stats = payload?.data?.stats || {};
  reviewTotal.textContent = String(stats.total || 0);
  if (reviewOpponents) reviewOpponents.textContent = String(stats.opponents || 0);
  if (reviewNeedsReview) reviewNeedsReview.textContent = String(stats.needsReview || 0);
  reviewTraining.textContent = String(stats.trainingCandidates || 0);
  reviewModelApplied.textContent = String(stats.modelApplied || 0);
  reviewLatest.textContent = stats.latestAt ? formatDate(stats.latestAt) : "暂无";
  renderIntakeFlow(stats);
}

function renderHealth(payload) {
  const data = payload?.data || {};
  const config = data.config || {};
  const ready = data.mode === "real";
  reviewModel.textContent = ready ? "真实" : data.mode || "离线";
  reviewModelDetail.textContent = ready ? `${data.provider || "模型"} · ${config.model || "未命名"}` : "请检查本地模型代理";
}

function flowClass(ok) {
  return ok ? "flow-ok" : "flow-warn";
}

function renderIntakeFlow(stats = {}) {
  const total = Number(stats.total || 0);
  const latestOk = Boolean(stats.latestAt);
  const modelOk = Number(stats.modelApplied || 0) > 0 && stats.latestModelApplied !== false;
  const factsOk = total > 0 && Number(stats.completeFacts || 0) === total;
  const trainingOk = total > 0 && Number(stats.trainingCandidates || 0) > 0;
  const allOk = latestOk && modelOk && factsOk && trainingOk && Number(stats.needsReview || 0) === 0;

  intakeOverall.textContent = allOk ? "正常" : total ? "需关注" : "待测试";
  intakeOverall.className = `status-pill ${allOk ? "qa-ok" : total ? "qa-warn" : ""}`;
  intakeFlow.innerHTML = [
    {
      label: "最新归档",
      value: latestOk ? formatDate(stats.latestAt) : "暂无",
      ok: latestOk,
      note: latestOk ? "客户端生成报告后已写入后台。" : "还没有收到测试样本。",
    },
    {
      label: "模型接管",
      value: `${stats.modelApplied || 0}/${total}`,
      ok: modelOk,
      note: modelOk ? "真实模型输出已进入报告。" : "最近样本可能仍是轻量兜底。",
    },
    {
      label: "事实完整",
      value: `${stats.completeFacts || 0}/${total}`,
      ok: factsOk,
      note: factsOk ? "核心牌局事实都有结构化记录。" : "部分样本缺手牌、位置、公共牌或行动线。",
    },
    {
      label: "训练候选",
      value: `${stats.trainingCandidates || 0}/${total}`,
      ok: trainingOk,
      note: trainingOk ? "已有可沉淀样本。" : "还没有样本满足训练候选条件。",
    },
  ]
    .map(
      (item) => `
        <article class="${flowClass(item.ok)}">
          <span>${escapeHtml(item.label)}</span>
          <strong>${escapeHtml(item.value)}</strong>
          <small>${escapeHtml(item.note)}</small>
        </article>
      `,
    )
    .join("");
}

function filteredRecords() {
  const mode = reviewStatusFilter?.value || "all";
  if (mode === "training") return records.filter((record) => record.intake?.trainingCandidate);
  if (mode === "review") return records.filter((record) => !record.intake?.trainingCandidate || record.qa?.usableForTraining !== true);
  if (mode === "model") return records.filter((record) => record.intake?.modelApplied);
  if (mode === "fallback") return records.filter((record) => !record.intake?.modelApplied);
  return records;
}

function renderList() {
  const visibleRecords = filteredRecords();
  reviewList.innerHTML = visibleRecords.length
    ? visibleRecords
        .map((record) => {
          const hand = record.hand || {};
          const tags = Array.isArray(hand.tags) ? hand.tags.slice(0, 3) : [];
          const status = summarizeQuality(record);
          const intakeStatus = record.intake?.trainingCandidate ? "训练候选" : record.intake?.status || status;
          return `
            <article class="${record.id === activeId ? "active" : ""}" data-review-id="${escapeHtml(record.id)}">
              <span>${escapeHtml(formatDate(record.createdAt))} · ${escapeHtml(record.sourceType || "text")}</span>
              <strong>${escapeHtml(summarizeTitle(record))}</strong>
              <small>${escapeHtml((record.rawText || "暂无原始输入").slice(0, 86))}</small>
              <div class="review-card-meta">
                <em class="${qaClass(status)}">${escapeHtml(status)}</em>
                <em class="${record.intake?.trainingCandidate ? "qa-ok" : "qa-warn"}">${escapeHtml(intakeStatus)}</em>
                ${tags.map((tag) => `<em>${escapeHtml(tag)}</em>`).join("")}
              </div>
            </article>
          `;
        })
        .join("")
    : `
      <article>
        <span>空列表</span>
        <strong>${records.length ? "当前筛选下没有样本" : "暂无归档牌局"}</strong>
        <small>${records.length ? "切换筛选条件可以查看其他样本。" : "在客户端生成一手复盘后，这里会出现记录。"}</small>
      </article>
    `;
}

function renderDetail(record) {
  if (!record) {
    reviewTitle.textContent = "等待选择";
    reviewSource.textContent = "后台";
    reviewHand.textContent = "暂无";
    reviewBoard.textContent = "暂无";
    reviewAction.textContent = "暂无";
    reviewQuality.textContent = "暂无";
    reviewIntake.textContent = "暂无闭环结果。";
    reviewRaw.textContent = "选择左侧牌局后查看。";
    reviewQa.textContent = "暂无质检结果。";
    reviewActions.textContent = "暂无行动线。";
    if (reviewDecision) reviewDecision.textContent = "暂无模型判断。";
    return;
  }

  const hand = record.hand || {};
  const official = getOfficialSnapshot(record);
  const facts = official.facts || {};
  const report = official.report || {};
  const route = Array.isArray(report.route) ? report.route : [];
  const bestAction = official.currentNode?.action || route[0]?.action || report.finalAdvice || "暂无";
  const board = Array.isArray(facts.board) ? facts.board.join(" ") : "";
  const heroCards = Array.isArray(facts.heroCards) ? facts.heroCards.join(" ") : "";

  reviewTitle.textContent = summarizeTitle(record);
  reviewSource.textContent = record.sourceType || "后台";
  reviewHand.textContent = `${facts.heroPosition || "Hero"} ${heroCards || ""}`.trim() || "暂无";
  reviewBoard.textContent = board || "暂无";
  reviewAction.textContent = bestAction;
  reviewQuality.textContent = summarizeQuality(record);
  renderIntake(record);
  reviewRaw.textContent = record.rawText || "暂无原始输入";
  renderQa(record);
  renderActions(record);
  renderModelDecision(record, official);
}

function renderModelDecision(record, official = getOfficialSnapshot(record)) {
  if (!reviewDecision) return;
  const hand = record.hand || {};
  const report = official.report || {};
  const route = Array.isArray(report.route) ? report.route.slice(0, 3) : [];
  const mistakes = Array.isArray(report.keyMistakes) ? report.keyMistakes.slice(0, 3) : [];
  const gto = report.gtoBaseline || report.gto || {};
  const exploit = report.exploitThought || report.exploit || {};
  const practical = report.practicalAdjustment || {};
  const assumptions = Array.isArray(report.analysisAssumptions)
    ? report.analysisAssumptions
    : hand.schema?.analysisInput?.semanticAssumptions?.map((item) => `${item.street || "该街"}:${item.label || item.type || "条件"}`) || [];
  const modelApplied = hand.modelReportStatus === "applied" || report.modelReportApplied;
  const source = report.modelReportSource || {};
  const finalAdvice = report.finalAdvice || route[0]?.action || "暂无明确行动建议";
  const coreConflict = report.coreConflict || "模型未给出核心矛盾";
  const professionalAnalysis = report.professionalAnalysis || report.body || "该样本目前没有可读的模型分析正文。";
  const strategyCard = (tone, label, item) => `
    <article class="model-block ${tone}">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(item.action || "暂无")}</strong>
      <small>${escapeHtml(item.reason || "暂无明确依据")}</small>
    </article>`;

  reviewDecision.innerHTML = `
    <div class="model-verdict">
      <span>${modelApplied ? "模型最终建议" : "基础分析建议"}</span>
      <strong>${escapeHtml(finalAdvice)}</strong>
      <small>核心矛盾：${escapeHtml(coreConflict)}</small>
    </div>
    <p class="model-analysis">${escapeHtml(professionalAnalysis)}</p>
    <div class="model-route-list">
      <span>关键行动路线</span>
      ${route.length ? route.map((item) => `
        <article class="model-route">
          <span>${escapeHtml(item.stage || "关键节点")}</span>
          <div>
            <strong>${escapeHtml(item.action || "暂无")}</strong>
            <small>${escapeHtml(item.note || "")}</small>
          </div>
        </article>`).join("") : `<article class="model-route"><span>行动路线</span><div><strong>${escapeHtml(finalAdvice)}</strong></div></article>`}
    </div>
    <div class="model-strategy-grid">
      ${strategyCard("gto", "GTO 基准", gto)}
      ${strategyCard("exploit", "针对性打法", exploit)}
      ${strategyCard("practical", "实战取舍", practical)}
    </div>
    ${mistakes.length ? `<div class="model-mistakes">${mistakes.map((item, index) => `<article><span>重点 ${index + 1}</span><strong>${escapeHtml(item)}</strong></article>`).join("")}</div>` : ""}
    <div class="model-meta">
      <article><span>归档状态</span><strong>${official.status === "consistent" ? "正式报告已校验" : official.status === "legacy" ? "历史样本" : "待复核"}</strong><small>${escapeHtml(official.currentNode?.label || "关键决策节点")}</small></article>
      <article><span>分析状态</span><strong>${modelApplied ? "真实模型已接管" : "当前为轻量兜底"}</strong><small>${escapeHtml(source.provider ? `${source.provider}${source.mode ? ` · ${source.mode}` : ""}` : hand.modelReportFallbackReason || "")}</small></article>
      <article><span>假设与版本</span><strong>${escapeHtml(assumptions.length ? assumptions.join("；") : "无额外假设")}</strong><small>${escapeHtml(hand.analysisVersion || report.analysisVersion || "旧版样本")}</small></article>
    </div>
  `;
}

function renderIntake(record) {
  const intake = record.intake || {};
  const items = Array.isArray(intake.items) ? intake.items : [];
  reviewIntake.innerHTML = `
    <div class="intake-status-row ${intake.trainingCandidate ? "qa-ok" : "qa-warn"}">
      <strong>${escapeHtml(intake.trainingCandidate ? "可进入训练候选" : intake.status || "需要复核")}</strong>
      <span>${escapeHtml(intake.trainingCandidate ? "这手牌已经完成内测闭环。" : "进入训练前还要看缺口。")}</span>
    </div>
    <div class="intake-items">
      ${items
        .map(
          (item) => `
            <article class="${item.ok ? "qa-ok" : "qa-warn"}">
              <strong>${escapeHtml(item.label)}</strong>
              <span>${escapeHtml(item.detail)}</span>
            </article>
          `,
        )
        .join("")}
    </div>
  `;
}

function renderQa(record) {
  const qa = record.qa || {};
  const status = qa.status || summarizeQuality(record);
  const issues = Array.isArray(qa.issues) ? qa.issues : [];
  reviewQa.innerHTML = `
    <div class="review-qa-status ${qaClass(status)}">
      <strong>${escapeHtml(status)}</strong>
      <span>${qa.usableForTraining ? "可进入训练候选" : "进入训练前需要复核"}</span>
    </div>
    ${
      issues.length
        ? `<div class="review-qa-list">${issues
            .map(
              (issue) => `
                <article class="${qaClass(issue.severity === "warn" ? "需复核" : "结构异常")}">
                  <strong>${escapeHtml(issue.title)}</strong>
                  <span>${escapeHtml(issue.detail)}</span>
                </article>
              `,
            )
            .join("")}</div>`
        : `<div class="review-qa-list"><article class="qa-ok"><strong>未发现结构风险</strong><span>行动线、公共牌和报告焦点当前一致。</span></article></div>`
    }
  `;
}

function renderActions(record) {
  const actions = record.hand?.schema?.hand?.actions || [];
  if (!actions.length) {
    reviewActions.textContent = "暂无行动线。";
    return;
  }
  const grouped = actions.reduce((groups, action) => {
    const street = action.street || "action";
    if (!groups[street]) groups[street] = [];
    groups[street].push(action);
    return groups;
  }, {});
  const order = ["preflop", "flop", "turn", "river", "showdown"];
  const streets = [...order.filter((street) => grouped[street]), ...Object.keys(grouped).filter((street) => !order.includes(street))];
  reviewActions.innerHTML = streets
    .map(
      (street) => `
        <section>
          <strong>${escapeHtml(streetLabel(street))}</strong>
          <div>
            ${grouped[street]
              .map(
                (action) => `
                  <article>
                    <span>${escapeHtml(actorLabel(action.actor))}</span>
                    <em>${escapeHtml(action.action || "")}</em>
                  </article>
                `,
              )
              .join("")}
          </div>
        </section>
      `,
    )
    .join("");
}

async function fetchJson(url) {
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) {
    const error = new Error(`${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function refresh() {
  reviewList.innerHTML = `
    <article>
      <span>读取中</span>
      <strong>正在连接后台</strong>
      <small>如果长时间无响应，请检查本地代理。</small>
    </article>
  `;

  try {
    const [health, payload] = await Promise.all([
      fetchJson(`${reviewApiBase}/api/llm/health`),
      fetchJson(`${reviewApiBase}/api/admin/reviews?limit=${reviewLimit.value || 20}`),
    ]);
    latestPayload = payload;
    records = payload?.data?.reviews || [];
    if (!records.some((record) => record.id === activeId)) activeId = records[0]?.id || "";
    renderHealth(health);
    renderMetrics(payload);
    renderList();
    renderDetail(records.find((record) => record.id === activeId) || records[0] || null);
  } catch (error) {
    const requiresLogin = error?.status === 401;
    reviewModel.textContent = requiresLogin ? "需要登录" : "异常";
    reviewModelDetail.textContent = requiresLogin ? "请先登录管理员账号" : "后台接口未连接";
    reviewList.innerHTML = `
      <article>
        <span>${requiresLogin ? "需要登录" : "连接失败"}</span>
        <strong>${requiresLogin ? "请先登录资讯后台，再刷新此页" : "无法读取内测牌库后台"}</strong>
        <small>${requiresLogin ? "登录状态会在同一浏览器中自动共享。" : isLocalPreview ? "请确认本地后台服务正在运行。" : "请稍后刷新；若持续发生，请检查云端服务。"}</small>
        ${requiresLogin ? '<a class="ghost-button admin-link" href="news-admin.html">前往管理员登录</a>' : ""}
      </article>
    `;
    renderDetail(null);
  }
}

function downloadJson() {
  if (!latestPayload) return;
  const blob = new Blob([JSON.stringify(latestPayload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  link.href = url;
  link.download = `review-admin-${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

reviewList.addEventListener("click", (event) => {
  const card = event.target.closest("[data-review-id]");
  if (!card) return;
  activeId = card.dataset.reviewId;
  renderList();
  renderDetail(records.find((record) => record.id === activeId) || null);
});

refreshButton.addEventListener("click", refresh);
downloadButton.addEventListener("click", downloadJson);
reviewLimit.addEventListener("change", refresh);
reviewStatusFilter?.addEventListener("change", () => {
  const visibleRecords = filteredRecords();
  activeId = visibleRecords[0]?.id || records[0]?.id || "";
  renderList();
  renderDetail(records.find((record) => record.id === activeId) || null);
});

refresh();
