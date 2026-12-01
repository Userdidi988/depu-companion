const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { auditReview } = require("./review-quality.js");

const DATA_DIR = path.resolve(__dirname, "data");
const REVIEWS_PATH = path.join(DATA_DIR, "hand-reviews.jsonl");
const MAX_RAW_TEXT_LENGTH = 12000;

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function createReviewId() {
  return `review_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
}

function buildOfficialSnapshot(hand = {}) {
  const report = hand.report && typeof hand.report === "object" ? hand.report : {};
  const { trainingData, modelReportSource, ...officialReport } = report;
  const board = [
    ...(Array.isArray(hand.board) ? hand.board : []),
    hand.turn || "",
    hand.river || "",
  ].filter(Boolean);
  const route = Array.isArray(officialReport.route) ? officialReport.route.slice(0, 3) : [];
  const hasCoreFacts = Boolean(hand.heroPosition && Array.isArray(hand.heroCards) && hand.heroCards.length >= 2 && board.length >= 3);
  const hasReport = Boolean(officialReport.title || officialReport.finalAdvice || route.length);
  return {
    version: "official-review-v1",
    status: hasCoreFacts && hasReport ? "consistent" : "needs_review",
    facts: {
      gameType: hand.gameType || "积分局",
      heroPosition: hand.heroPosition || "",
      villainPosition: hand.villainPosition || "",
      heroCards: Array.isArray(hand.heroCards) ? hand.heroCards.slice(0, 2) : [],
      board,
      focusStreet: hand.focusStreet || officialReport.meta?.focusStreet || "",
    },
    currentNode: {
      label: officialReport.spotLabel || "关键决策节点",
      action: route[0]?.action || officialReport.finalAdvice || "暂无明确行动建议",
    },
    report: officialReport,
    consistency: {
      hasCoreFacts,
      hasReport,
      checkedAt: new Date().toISOString(),
    },
  };
}

function compactHand(hand = {}) {
  const llmDraft = hand.llmDraft && typeof hand.llmDraft === "object" ? hand.llmDraft : {};
  const llmRequest = llmDraft.request && typeof llmDraft.request === "object" ? llmDraft.request : {};
  const llmResponse = llmDraft.response && typeof llmDraft.response === "object" ? llmDraft.response : {};
  const boardCards = [
    ...(Array.isArray(hand.board) ? hand.board : []),
    hand.turn || "",
    hand.river || "",
  ].filter(Boolean);
  return {
    gameType: hand.gameType || "积分局",
    heroPosition: hand.heroPosition || "",
    villainPosition: hand.villainPosition || "",
    villainName: hand.villainName || "",
    villainStyle: hand.villainStyle || "",
    heroCards: Array.isArray(hand.heroCards) ? hand.heroCards : [],
    board: boardCards,
    effectiveStack: hand.effectiveStack || "",
    potType: hand.fourBet ? "4bet底池" : hand.threeBet ? "3bet底池" : "单加注底池",
    tags: Array.isArray(hand.report?.tags) ? hand.report.tags.slice(0, 3) : [],
    official: buildOfficialSnapshot(hand),
    schema: hand.schema || null,
    report: hand.report || null,
    result: hand.result || null,
    opponentProfileKey: hand.opponentProfileKey || "",
    opponentProfileSnapshot: hand.opponentProfileSnapshot || null,
    modelReportStatus: hand.modelReportStatus || "",
    analysisVersion: hand.analysisVersion || hand.report?.analysisVersion || "",
    analysisFingerprint: hand.analysisFingerprint || "",
    modelReportFallbackReason: hand.modelReportFallbackReason || llmDraft.fallbackReason || "",
    llmAudit: {
      provider: llmDraft.provider || llmResponse.provider || "",
      mode: llmDraft.mode || "",
      status: llmDraft.status || "",
      adapterVersion: llmDraft.adapterVersion || "",
      promptVersion: llmDraft.promptVersion || "",
      traceId: llmDraft.traceId || "",
      validation: llmDraft.validation || null,
      quality: llmResponse.quality || null,
      lightweightParse: llmRequest.lightweightParse || null,
      constraints: llmRequest.constraints || null,
    },
  };
}

function buildReviewRecord(payload = {}) {
  const hand = payload.hand && typeof payload.hand === "object" ? payload.hand : {};
  const rawText = String(payload.rawText || hand.schema?.source?.rawText || "").slice(0, MAX_RAW_TEXT_LENGTH);
  return {
    id: createReviewId(),
    schemaVersion: "hand-review-v1",
    sourceType: payload.sourceType || hand.schema?.source?.inputType || "text",
    rawText,
    hand: compactHand(hand),
    quality: hand.schema?.quality || null,
    clientContext: payload.clientContext || {},
    createdAt: new Date().toISOString(),
  };
}

function getActions(record = {}) {
  const actions = record.hand?.schema?.hand?.actions;
  return Array.isArray(actions) ? actions : [];
}

function isModelApplied(record = {}) {
  return record.hand?.modelReportStatus === "applied" || record.hand?.report?.modelReportApplied === true;
}

function hasReadyReport(record = {}) {
  const report = record.hand?.report || {};
  return Boolean(
    report.memoryPoint
      || report.finalAdvice
      || (Array.isArray(report.route) && report.route.length)
      || report.modelReportApplied,
  );
}

function hasCompleteCoreFacts(record = {}) {
  const hand = record.hand || {};
  const board = Array.isArray(hand.board) ? hand.board : [];
  return Boolean(
    record.rawText
      && hand.heroPosition
      && hand.villainPosition
      && Array.isArray(hand.heroCards)
      && hand.heroCards.length >= 2
      && board.length >= 3
      && getActions(record).length,
  );
}

function buildIntakeChecklist(record = {}) {
  const qa = record.qa || auditReview(record);
  const factsComplete = hasCompleteCoreFacts(record);
  const reportReady = hasReadyReport(record);
  const modelApplied = isModelApplied(record);
  const trainingCandidate = qa.usableForTraining === true && factsComplete && reportReady;

  return {
    status: trainingCandidate ? "训练候选" : qa.status || "待复核",
    trainingCandidate,
    modelApplied,
    factsComplete,
    reportReady,
    items: [
      {
        code: "raw_input",
        label: "原始输入",
        ok: Boolean(record.rawText),
        detail: record.rawText ? "已保存用户自然语言原文。" : "缺少用户原文，无法回溯。",
      },
      {
        code: "model_applied",
        label: "模型接管",
        ok: modelApplied,
        detail: modelApplied ? "真实模型报告已应用。" : "当前为轻量兜底或模型未接管。",
      },
      {
        code: "core_facts",
        label: "核心事实",
        ok: factsComplete,
        detail: factsComplete ? "位置、手牌、公共牌和行动线已形成结构。" : "核心牌局事实不完整。",
      },
      {
        code: "report_ready",
        label: "报告输出",
        ok: reportReady,
        detail: reportReady ? "已生成可阅读报告摘要。" : "缺少可用报告摘要。",
      },
      {
        code: "qa",
        label: "后台质检",
        ok: qa.usableForTraining === true,
        detail: qa.usableForTraining ? "质检通过。" : `质检状态：${qa.status || "待复核"}。`,
      },
    ],
  };
}

function appendReview(payload) {
  ensureDataDir();
  const record = buildReviewRecord(payload);
  fs.appendFileSync(REVIEWS_PATH, `${JSON.stringify(record)}\n`, "utf8");
  return record;
}

function readReviews({ limit = 100 } = {}) {
  if (!fs.existsSync(REVIEWS_PATH)) return [];
  const lines = fs
    .readFileSync(REVIEWS_PATH, "utf8")
    .split(/\r?\n/)
    .filter(Boolean);
  const parsed = [];
  for (const line of lines) {
    try {
      parsed.push(JSON.parse(line));
    } catch {
      // Keep corrupted lines from breaking admin review export.
    }
  }
  return parsed
    .slice(-limit)
    .reverse()
    .map((record) => {
      const qa = record.qa || auditReview(record);
      const withQa = { ...record, qa };
      return {
        ...withQa,
        intake: buildIntakeChecklist(withQa),
      };
    });
}

function getReviewStats() {
  const reviews = readReviews({ limit: Number.MAX_SAFE_INTEGER });
  const opponentNames = new Set();
  const qaCounts = {};
  let modelApplied = 0;
  let fallback = 0;
  let completeFacts = 0;
  let readyReports = 0;
  let trainingCandidates = 0;
  reviews.forEach((record) => {
    const name = record.hand?.villainName || record.hand?.opponentProfileSnapshot?.name;
    if (name) opponentNames.add(name);
    const status = record.qa?.status || "未质检";
    qaCounts[status] = (qaCounts[status] || 0) + 1;
    if (record.intake?.modelApplied) modelApplied += 1;
    else fallback += 1;
    if (record.intake?.factsComplete) completeFacts += 1;
    if (record.intake?.reportReady) readyReports += 1;
    if (record.intake?.trainingCandidate) trainingCandidates += 1;
  });
  return {
    total: reviews.length,
    opponents: opponentNames.size,
    qaCounts,
    usable: qaCounts["可用"] || 0,
    needsReview: (qaCounts["需复核"] || 0) + (qaCounts["结构异常"] || 0) + (qaCounts["缺信息"] || 0),
    modelApplied,
    fallback,
    completeFacts,
    readyReports,
    trainingCandidates,
    latestId: reviews[0]?.id || "",
    latestStatus: reviews[0]?.intake?.status || reviews[0]?.qa?.status || "",
    latestModelApplied: reviews[0]?.intake?.modelApplied || false,
    latestAt: reviews[0]?.createdAt || "",
  };
}

module.exports = {
  DATA_DIR,
  REVIEWS_PATH,
  appendReview,
  readReviews,
  getReviewStats,
  buildIntakeChecklist,
  buildOfficialSnapshot,
};
