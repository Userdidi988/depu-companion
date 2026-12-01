(function () {
  function getOpponentProfile(hand) {
    if (window.DPMemoryStore?.getOpponentProfile) return window.DPMemoryStore.getOpponentProfile(hand);
    const profileKey = hand.villainName ? `name:${hand.villainName}` : `temporary:${hand.villainPosition || "unknown"}`;
    return {
      key: profileKey,
      profileKey,
      name: hand.villainName || "对手A",
      style: hand.villainStyle || "暂无稳定画像",
      note: "画像模块尚未加载，当前按牌局事实生成报告。",
      tags: ["样本不足"],
      source: hand.villainName ? "fallback-named" : "temporary",
    };
  }

  function attachOpponentProfile(hand, options = {}) {
    const profile = options.profile || getOpponentProfile(hand);
    const profileKey = profile.profileKey || profile.key || (hand.villainName ? `name:${hand.villainName}` : `temporary:${hand.villainPosition || "unknown"}`);
    return {
      ...hand,
      opponentProfileKey: profileKey,
      opponentProfileSnapshot: {
        ...profile,
        profileKey,
      },
    };
  }

  function buildReport(hand, options = {}) {
    const profile = options.profile || getOpponentProfile(hand);
    if (!window.PokerEngine?.evaluateSpot) {
      return hand.report || {};
    }
    return window.PokerEngine.evaluateSpot(hand, profile);
  }

  function cleanText(value, fallback = "") {
    return typeof value === "string" && value.trim() ? value.trim() : fallback;
  }

  function cleanList(value, limit = 3) {
    return Array.isArray(value) ? value.map((item) => cleanText(item)).filter(Boolean).slice(0, limit) : [];
  }

  function cleanFrequencies(value = {}) {
    const call = Number(value.call);
    const raise = Number(value.raise);
    const fold = Number(value.fold);
    const total = call + raise + fold;
    if (![call, raise, fold].every(Number.isFinite) || total !== 100) return null;
    return { call, raise, fold };
  }

  function cleanCardObject(value, fallback = {}) {
    if (!value || typeof value !== "object") return null;
    const title = cleanText(value.title, fallback.title || "");
    const action = cleanText(value.action, fallback.action || "");
    const reason = cleanText(value.reason, fallback.reason || "");
    if (!title && !action && !reason) return null;
    return {
      ...fallback,
      ...value,
      title: title || fallback.title,
      action: action || fallback.action,
      reason: reason || fallback.reason,
    };
  }

  function hasCardContent(value) {
    return Boolean(value && typeof value === "object" && [value.title, value.action, value.reason].some((item) => cleanText(item)));
  }

  function hasUsefulAnalysisForDecisionNode(analysis = {}) {
    return Boolean(
      cleanText(analysis.finalAdvice) &&
        cleanText(analysis.professionalAnalysis) &&
        hasCardContent(analysis.gtoBaseline) &&
        hasCardContent(analysis.exploitThought),
    );
  }

  function inferDecisionContext(hand = {}) {
    const text = String(hand.rawText || hand.schema?.source?.rawText || "");
    const riverText = text.includes("河牌") ? text.slice(text.lastIndexOf("河牌")) : text;
    const heroAsksValue = /(?:价值下注|怎么.*(?:下注|打)|如何.*(?:下注|打))/.test(riverText);
    const villainChecked = /(?:他|对手|大盲|小盲|BB|SB).{0,12}(?:过牌|ck|check)/i.test(riverText);
    if ((hand.focusStreet === "river" || text.includes("河牌")) && heroAsksValue && villainChecked) {
      return { type: "hero-value-bet", street: "river" };
    }
    return { type: "standard", street: hand.focusStreet || "flop" };
  }

  function stabilizeDecisionNodeCopy(report, hand) {
    const context = inferDecisionContext(hand);
    if (context.type !== "hero-value-bet") return report;

    const strength = report.meta?.strength || "中等摊牌价值";
    const gtoAction = String(report.gtoBaseline?.action || "");
    const route = Array.isArray(report.route) ? report.route : [];
    const firstRoute = route[0] || {};
    const needsRouteRepair = /(?:跟注|弃牌|面对.*注)/.test(String(firstRoute.action || ""));
    return {
      ...report,
      title: `${strength}河牌薄价值，优先小注而非过度施压。`,
      body: "河牌对手过牌，Hero拥有主动下注权。此处应从更差的一对和口袋对获取薄价值，而非按被动防守逻辑处理。",
      spotLabel: "河牌对手过牌，Hero主动薄价值",
      summary: "河牌对手过牌，Hero考虑小尺度薄价值下注",
      gtoBaseline: /(?:跟注|弃牌|面对.*注)/.test(gtoAction)
        ? {
            ...report.gtoBaseline,
            action: "过牌与小注混合；默认小注约1/3池",
            reason: "Hero拥有主动下注权。小尺度可向较差Qx和口袋对取薄价值，同时避免大注只被更强牌跟注。",
          }
        : report.gtoBaseline,
      route: needsRouteRepair
        ? [
            { stage: "当前节点", action: "下注约1/3池", note: "薄价值，目标较差Qx和口袋对" },
            { stage: "若对手加注", action: "弃牌", note: "未知对手的河牌check-raise默认偏价值" },
            { stage: "若对手跟注", action: "摊牌", note: "不再继续投入" },
          ]
        : route,
    };
  }

  function cleanRoute(value, fallback = []) {
    if (!Array.isArray(value)) return fallback;
    const route = value
      .map((item) => ({
        stage: cleanText(item?.stage),
        action: cleanText(item?.action),
        note: cleanText(item?.note),
      }))
      .filter((item) => item.stage && item.action)
      .slice(0, 3);
    return route.length ? route : fallback;
  }

  function cleanPairs(value, keyA, keyB, fallback = []) {
    if (!Array.isArray(value)) return fallback;
    const pairs = value
      .map((item) => ({
        [keyA]: cleanText(item?.[keyA]),
        [keyB]: cleanText(item?.[keyB]),
      }))
      .filter((item) => item[keyA] && item[keyB])
      .slice(0, 3);
    return pairs.length ? pairs : fallback;
  }

  function normalizeModelReport(response = {}, baseReport = {}, hand = {}) {
    if (!response || response.schemaVersion !== "hand-review-v1") return null;
    if (response.status === "out_of_scope") return null;

    if (response.quality?.needsClarification) return null;

    const analysis = response.analysis || {};
    const memory = response.memory || {};
    const modelFinalAdvice = cleanText(analysis.finalAdvice || analysis.bestAction);
    const modelProfessionalAnalysis = cleanText(analysis.professionalAnalysis || analysis.shortReason);
    const modelCoreConflict = cleanText(analysis.coreConflict || analysis.title);
    const modelMemoryPoint = cleanText(memory.memoryPoint || analysis.memoryPoint);
    const modelFrequencies = cleanFrequencies(analysis.frequencies || analysis.gtoBaseline?.frequencies);
    const gtoBaseline = cleanCardObject(analysis.gtoBaseline, baseReport.gtoBaseline);
    const exploitThought = cleanCardObject(analysis.exploitThought, baseReport.exploitThought);
    const practicalAdjustment = cleanCardObject(analysis.practicalAdjustment, baseReport.practicalAdjustment);
    const reminder = analysis.practicalReminder || {};
    const practicalReminder =
      reminder && typeof reminder === "object"
        ? {
            ...baseReport.practicalReminder,
            tone: ["discipline", "confidence"].includes(reminder.tone) ? reminder.tone : baseReport.practicalReminder?.tone || "discipline",
            title: cleanText(reminder.title, baseReport.practicalReminder?.title || "纪律提醒"),
            text: cleanText(reminder.text, baseReport.practicalReminder?.text || ""),
            reason: cleanText(reminder.reason, baseReport.practicalReminder?.reason || ""),
          }
        : baseReport.practicalReminder;

    const keyMistakes = cleanList(analysis.keyMistakes, 3);
    const finalAdvice = modelFinalAdvice || baseReport.finalAdvice;
    const professionalAnalysis = modelProfessionalAnalysis || baseReport.professionalAnalysis;
    const coreConflict = modelCoreConflict || baseReport.coreConflict;
    const memoryPoint = modelMemoryPoint || baseReport.memoryPoint;
    const tags = cleanList(analysis.tags, 3);

    const hasUsefulModelContent = Boolean(
      modelFinalAdvice ||
        modelProfessionalAnalysis ||
        modelCoreConflict ||
        keyMistakes.length ||
        hasCardContent(analysis.gtoBaseline) ||
        hasCardContent(analysis.exploitThought) ||
        hasCardContent(analysis.practicalAdjustment) ||
        modelFrequencies ||
        modelMemoryPoint,
    );
    if (!hasUsefulModelContent) return null;

    const merged = {
      ...baseReport,
      title: cleanText(analysis.title, baseReport.title),
      body: cleanText(analysis.shortReason, baseReport.body),
      spotLabel: cleanText(analysis.spotLabel, baseReport.spotLabel),
      coachTakeaway: cleanText(analysis.coachNote, baseReport.coachTakeaway),
      coreConflict,
      professionalAnalysis,
      finalAdvice,
      keyMistakes: keyMistakes.length ? keyMistakes : baseReport.keyMistakes,
      gtoBaseline: gtoBaseline || baseReport.gtoBaseline,
      exploitThought: exploitThought || baseReport.exploitThought,
      practicalAdjustment: practicalAdjustment || baseReport.practicalAdjustment,
      practicalReminder,
      route: cleanRoute(analysis.route, baseReport.route),
      risks: cleanPairs(analysis.risks, "title", "text", baseReport.risks),
      adjustments: cleanPairs(analysis.adjustments, "condition", "advice", baseReport.adjustments),
      memoryPoint,
      tags: tags.length ? tags : baseReport.tags,
      modelNeedsReview: Boolean(response.quality?.needsClarification),
      modelReportApplied: true,
      modelReportSource: {
        provider: response.provider || "llm",
        appliedAt: new Date().toISOString(),
      },
    };

    if (modelFrequencies) {
      merged.call = modelFrequencies.call;
      merged.raise = modelFrequencies.raise;
      merged.fold = modelFrequencies.fold;
      merged.gtoBaseline = {
        ...(merged.gtoBaseline || {}),
        frequencies: modelFrequencies,
      };
    }

    merged.trainingData = {
      ...(baseReport.trainingData || {}),
      coreConflict: merged.coreConflict,
      professionalAnalysis: merged.professionalAnalysis,
      gtoThought: merged.gtoBaseline?.reason || baseReport.trainingData?.gtoThought,
      exploitThought: merged.exploitThought?.reason || baseReport.trainingData?.exploitThought,
      finalAdvice: merged.finalAdvice,
      keyMistakes: merged.keyMistakes,
      memoryPoint: merged.memoryPoint,
      modelEnhanced: true,
    };

    return stabilizeDecisionNodeCopy(merged, hand);
  }

  function applyModelReport(hand, llmResult = {}) {
    // Model interpretation may have corrected cards or board facts after the
    // lightweight report was built. Rebuild from the final facts so metadata
    // such as hand strength cannot leak in from the stale fallback report.
    const rebuiltReport = buildReport(hand);
    const baseReport = hand.parserMode === "llm-interpreted" ? rebuiltReport : hand.report || rebuiltReport;
    const fallbackReason = llmResult.fallbackReason
      || (llmResult.mode === "mock-fallback" ? "真实模型调用失败，服务器返回了基础分析" : "")
      || (llmResult.response?.provider === "mock-proxy" ? "真实模型未接管本次复盘" : "");
    if (fallbackReason) {
      return {
        ...hand,
        report: baseReport,
        modelReportStatus: "fallback",
        modelReportFallbackReason: fallbackReason,
      };
    }
    const mergedReport = normalizeModelReport(llmResult.response, baseReport, hand);
    if (!mergedReport) {
      return {
        ...hand,
        report: baseReport,
        modelReportStatus: "fallback",
        modelReportFallbackReason:
          llmResult.fallbackReason || llmResult.validation?.errors?.join("；") || "模型结果未包含可接管的报告字段",
      };
    }
    return {
      ...hand,
      report: {
        ...mergedReport,
        analysisAssumptions: [...new Set([...(hand.semanticAssumptions || []).map((item) => `${item.street || "该街"}:${item.label || item.type || "未知条件"}`), ...(hand.analysisAssumptions || [])])].slice(0, 3),
        analysisVersion: hand.analysisVersion || window.DPReviewVersioning?.analysisVersion || "review-harness-v2",
        modelReportSource: {
          ...mergedReport.modelReportSource,
          traceId: llmResult.traceId || null,
          mode: llmResult.mode || null,
        },
      },
      parserMode: hand.parserMode === "lightweight" ? "llm-assisted" : hand.parserMode,
      modelReportStatus: "applied",
    };
  }

  function attachReport(hand, options = {}) {
    const withProfile = attachOpponentProfile(hand, options);
    const profile = withProfile.opponentProfileSnapshot;
    const withSchema = window.DPHandSchema?.attachSchema ? window.DPHandSchema.attachSchema(withProfile, options) : withProfile;
    return {
      ...withSchema,
      schema: window.DPHandSchema?.normalizeHand ? window.DPHandSchema.normalizeHand(withSchema, options) : withSchema.schema,
      report: buildReport(withSchema, { ...options, profile }),
    };
  }

  window.DPReportBuilder = {
    buildReport,
    attachReport,
    attachOpponentProfile,
    getOpponentProfile,
    normalizeModelReport,
    applyModelReport,
  };
})();
