function getActions(record = {}) {
  const actions = record.hand?.schema?.hand?.actions;
  return Array.isArray(actions) ? actions : [];
}

function getBoard(record = {}) {
  const board = record.hand?.schema?.hand?.board || {};
  const schemaBoard = [...(Array.isArray(board.flop) ? board.flop : []), board.turn || "", board.river || ""].filter(Boolean);
  if (schemaBoard.length) return schemaBoard;
  return Array.isArray(record.hand?.board) ? record.hand.board : [];
}

function reportFocusStreet(record = {}) {
  const report = record.hand?.report || {};
  const metaFocus = report.meta?.focusStreet || "";
  const schemaFocus = record.hand?.schema?.analysisInput?.focusStreet || "";
  return String(metaFocus || schemaFocus || "").toLowerCase();
}

function hasStreet(actions, street) {
  return actions.some((action) => action.street === street);
}

function hasActorAction(actions, actor, pattern) {
  return actions.some((action) => action.actor === actor && pattern.test(String(action.action || "")));
}

function rawLooksLikeVillainBetHeroCall(rawText = "") {
  return /(?:他|对手|反派|玩家)[^。；;\n，,]{0,14}(?:打|下注|bet|全下|all\s*in)[^。；;\n，,]{0,14}(?:我|hero|Hero|本人)[^。；;\n，,]{0,14}(?:call|跟注|跟了)/i.test(rawText);
}

function hasVillainBetHeroCallSequence(actions) {
  const streets = ["preflop", "flop", "turn", "river"];
  return streets.some((street) => {
    const streetActions = actions.filter((action) => action.street === street);
    const villainBetIndex = streetActions.findIndex(
      (action) => action.actor === "villain" && /下注|全下|bet/i.test(String(action.action || "")),
    );
    if (villainBetIndex < 0) return false;
    return streetActions
      .slice(villainBetIndex + 1)
      .some((action) => action.actor === "hero" && /跟注|call/i.test(String(action.action || "")));
  });
}

function actionLineLooksReversed(record = {}) {
  const rawText = String(record.rawText || "");
  if (!rawLooksLikeVillainBetHeroCall(rawText)) return false;
  const actions = getActions(record);
  return !hasVillainBetHeroCallSequence(actions)
    && hasActorAction(actions, "hero", /下注|全下|bet/i)
    && hasActorAction(actions, "villain", /跟注|call/i);
}

function pushIssue(issues, severity, code, title, detail) {
  issues.push({ severity, code, title, detail });
}

function summarizeStatus(issues) {
  if (issues.some((issue) => issue.severity === "blocker" || issue.code === "needs_clarification")) return "缺信息";
  if (issues.some((issue) => issue.severity === "error")) return "结构异常";
  if (issues.some((issue) => issue.severity === "warn")) return "需复核";
  return "可用";
}

function auditReview(record = {}) {
  const issues = [];
  const quality = record.quality || {};
  const hand = record.hand || {};
  const schemaHand = hand.schema?.hand || {};
  const actions = getActions(record);
  const board = getBoard(record);
  const focusStreet = reportFocusStreet(record);
  const factAudit = auditHandFacts({ rawText: record.rawText, hand });
  const semanticHints = globalThis.DPStreetSemantics?.infer?.(record.rawText) || [];
  const hasUnknownFlop = semanticHints.some((hint) => hint.type === "low_board" && hint.street === "flop");
  const hasUnknownTurn = semanticHints.some((hint) => ["blank", "safe", "no_pair"].includes(hint.type) && hint.street === "turn");

  if (record.sourceType === "test-agent") {
    pushIssue(
      issues,
      "warn",
      "synthetic_test_sample",
      "测试智能体样本",
      "该记录只用于验证解析、模型接管和质量门，不进入训练候选。",
    );
  }

  semanticHints
    .filter((hint) => hint.type === "low_board" && hint.knownRanks?.length)
    .forEach((hint) => {
      const streetCards = hint.street === "flop"
        ? (schemaHand.board?.flop || [])
        : hint.street === "turn"
          ? [schemaHand.board?.turn].filter(Boolean)
          : [schemaHand.board?.river].filter(Boolean);
      const concreteCount = streetCards.length;
      const allowedCount = hint.street === "flop" ? hint.knownRanks.length : 0;
      if (concreteCount > allowedCount) {
        pushIssue(
          issues,
          "error",
          "unknown_card_invented",
          "未知公共牌被补成具体牌",
          `原文“${hint.phrase}”只确认${hint.knownRanks.join("、")}和一张未知低张；结构化牌面不应补写该未知牌。`,
        );
      }
    });

  if (quality.needsClarification || (Array.isArray(quality.missingFieldCodes) && quality.missingFieldCodes.length)) {
    pushIssue(
      issues,
      "blocker",
      "needs_clarification",
      "需要补充信息",
      "解析层认为这手牌缺少核心事实，不应直接进入高质量训练样本。",
    );
  }

  if (!Array.isArray(hand.heroCards) || hand.heroCards.length < 2) {
    pushIssue(issues, "error", "missing_hero_cards", "缺少Hero手牌", "没有稳定识别到两张Hero手牌。");
  }

  if (!hand.heroPosition || !hand.villainPosition) {
    pushIssue(issues, "error", "missing_positions", "缺少位置", "Hero或主要对手位置不完整。");
  }

  if (board.length < 3) {
    pushIssue(
      issues,
      hasUnknownFlop ? "warn" : "error",
      "missing_flop",
      hasUnknownFlop ? "翻牌含未知低张" : "缺少翻牌",
      hasUnknownFlop ? "原文只确认部分翻牌点数；报告可保留条件分析，但不进入训练样本。" : "公共牌不足三张，无法形成可靠复盘事实。",
    );
  }

  if ((focusStreet.includes("turn") || focusStreet.includes("转")) && board.length < 4) {
    pushIssue(
      issues,
      hasUnknownTurn ? "warn" : "error",
      "missing_turn",
      hasUnknownTurn ? "转牌为无关张条件" : "报告提到转牌但结构缺转牌",
      hasUnknownTurn ? "原文确认转牌不改变核心牌力，但未写具体牌；报告可条件输出，不进入训练样本。" : "报告焦点在转牌，标准牌局结构里没有转牌。",
    );
  }

  if ((focusStreet.includes("river") || focusStreet.includes("河")) && board.length < 5) {
    pushIssue(issues, "error", "missing_river", "报告提到河牌但结构缺河牌", "报告焦点在河牌，标准牌局结构里没有河牌。");
  }

  if (!actions.length) {
    pushIssue(issues, "error", "missing_actions", "缺少行动线", "标准结构里没有可审计的行动线。");
  } else {
    if (!hasStreet(actions, "preflop")) {
      pushIssue(issues, "warn", "missing_preflop", "缺少翻前行动", "翻前open、加注或跟注没有完整进入行动线。");
    }
    if (!hasStreet(actions, "flop")) {
      pushIssue(issues, "warn", "missing_flop_actions", "缺少翻牌行动", "有公共牌但翻牌行动线不足。");
    }
    if (board.length >= 4 && !hasStreet(actions, "turn")) {
      pushIssue(issues, "warn", "missing_turn_actions", "缺少转牌行动", "存在转牌但没有转牌行动线。");
    }
    if (board.length >= 5 && !hasStreet(actions, "river")) {
      pushIssue(issues, "warn", "missing_river_actions", "缺少河牌行动", "存在河牌但没有河牌行动线。");
    }
  }

  if (actionLineLooksReversed(record)) {
    pushIssue(
      issues,
      "error",
      "possible_actor_reversal",
      "疑似行动归属反转",
      "原文出现“他下注/我跟注”结构，但结构化行动线里存在Hero下注、对手跟注的组合，需要人工复核。",
    );
  }

  factAudit.issues.forEach((issue) => {
    pushIssue(issues, "error", `fact_${issue.code}`, issue.title, "结构化事实与用户原文不一致，需要人工确认后才能使用。");
  });

  if (schemaHand.board && board.length !== (Array.isArray(hand.board) ? hand.board.length : board.length)) {
    pushIssue(issues, "warn", "board_summary_mismatch", "公共牌摘要不一致", "外层牌库摘要与标准schema公共牌数量不一致。");
  }

  const status = summarizeStatus(issues);
  return {
    status,
    usableForTraining: status === "可用",
    issueCount: issues.length,
    issues,
  };
}

module.exports = {
  auditReview,
};
const { auditHandFacts } = require("../facts-audit.js");
require("../street-semantics.js");

