(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DPQualityClassifier = api;
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  function uniqueList(value) {
    return [...new Set((Array.isArray(value) ? value : []).map((item) => String(item || "").trim()).filter(Boolean))];
  }

  function cleanClarificationQuestions(value) {
    return uniqueList(value).slice(0, 3);
  }

  function isInternalQaWarning(value) {
    const text = String(value || "");
    return /lightweightParse|轻量解析|source\.rawText|以原文为准|已按原文|已按\s*rawText|冲突|误记|误判|误识别|修正|不符|原文为|原文已|公共牌.*亮牌/.test(
      text,
    );
  }

  function isUserFacingWarning(value) {
    const text = String(value || "");
    if (!text || isInternalQaWarning(text)) return false;
    return /请|补充|缺少|缺失|未确认|关键信息不足|需要用户|核对|无法确认|不明确|信息不足/.test(text);
  }

  function classifyWarnings(warnings = []) {
    const originalWarnings = uniqueList(warnings);
    const userWarnings = [];
    const internalQaWarnings = [];
    const neutralWarnings = [];

    originalWarnings.forEach((warning) => {
      if (isInternalQaWarning(warning)) {
        internalQaWarnings.push(warning);
        return;
      }
      if (isUserFacingWarning(warning)) {
        userWarnings.push(warning);
        return;
      }
      neutralWarnings.push(warning);
    });

    return {
      warnings: originalWarnings,
      userWarnings: uniqueList(userWarnings),
      internalQaWarnings: uniqueList(internalQaWarnings),
      neutralWarnings: uniqueList(neutralWarnings),
    };
  }

  function classifyQuality(quality = {}) {
    const classified = classifyWarnings(quality.warnings || []);
    return {
      ...quality,
      clarificationQuestions: cleanClarificationQuestions(quality.clarificationQuestions || []),
      warnings: classified.warnings,
      userWarnings: uniqueList([...(quality.userWarnings || []), ...classified.userWarnings]),
      internalQaWarnings: uniqueList([...(quality.internalQaWarnings || []), ...classified.internalQaWarnings]),
      neutralWarnings: uniqueList([...(quality.neutralWarnings || []), ...classified.neutralWarnings]),
    };
  }

  function hasUserActionRequired(quality = {}) {
    const classified = classifyQuality(quality);
    return Boolean(
      classified.needsClarification ||
        (classified.clarificationQuestions || []).length ||
        (classified.userWarnings || []).length ||
        classified.needsUserCorrection,
    );
  }

  return {
    classifyWarnings,
    classifyQuality,
    cleanClarificationQuestions,
    hasUserActionRequired,
    isInternalQaWarning,
    isUserFacingWarning,
  };
});
