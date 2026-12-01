(function () {
  const STORAGE_KEY = "river-note-report-feedback-v1";
  const MAX_RECORDS = 100;

  function readAll() {
    try {
      const records = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return Array.isArray(records) ? records : [];
    } catch {
      return [];
    }
  }

  function writeAll(records) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, MAX_RECORDS)));
  }

  function findByReportKey(reportKey) {
    return readAll().find((record) => record.reportKey === reportKey) || null;
  }

  function getSummary() {
    const records = readAll();
    const helpful = { "很有帮助": 0, "一般": 0, "不太对": 0 };
    const issues = {};
    records.forEach((record) => {
      if (Object.prototype.hasOwnProperty.call(helpful, record.helpful)) helpful[record.helpful] += 1;
      if (record.issue) issues[record.issue] = (issues[record.issue] || 0) + 1;
    });
    const topIssue = Object.entries(issues).sort((left, right) => right[1] - left[1])[0]?.[0] || "暂无";
    return { total: records.length, helpful, topIssue, recent: records.slice(0, 4) };
  }

  function saveFeedback(input = {}) {
    const record = {
      id: input.id || `feedback-${Date.now()}`,
      reportKey: String(input.reportKey || ""),
      helpful: String(input.helpful || ""),
      issue: String(input.issue || ""),
      note: String(input.note || "").trim().slice(0, 500),
      context: input.context && typeof input.context === "object" ? input.context : {},
      createdAt: new Date().toISOString(),
    };
    if (!record.reportKey || !record.helpful) return null;
    const records = readAll();
    const existing = records.find((item) => item.reportKey === record.reportKey);
    if (existing) record.id = existing.id;
    writeAll([record, ...records.filter((item) => item.reportKey !== record.reportKey)]);
    return record;
  }

  window.DPReportFeedbackStore = { readAll, findByReportKey, getSummary, saveFeedback };
})();
