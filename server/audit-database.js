const fs = require("node:fs");
const path = require("node:path");

const AUDIT_PATH = path.join(path.resolve(__dirname, "data"), "admin-audit.jsonl");

function ensureAuditFile() {
  fs.mkdirSync(path.dirname(AUDIT_PATH), { recursive: true });
  if (!fs.existsSync(AUDIT_PATH)) fs.writeFileSync(AUDIT_PATH, "", "utf8");
}

function appendAudit({ action, result = "success", username = "unknown", req, detail = "" }) {
  ensureAuditFile();
  const record = {
    id: `audit-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    action,
    result,
    username,
    ip: req?.socket?.remoteAddress || "unknown",
    userAgent: String(req?.headers?.["user-agent"] || "").slice(0, 180),
    detail: String(detail || "").slice(0, 240),
  };
  fs.appendFileSync(AUDIT_PATH, `${JSON.stringify(record)}\n`, "utf8");
  return record;
}

function readAudit(limit = 50) {
  ensureAuditFile();
  return fs
    .readFileSync(AUDIT_PATH, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .slice(-Math.min(Math.max(Number(limit) || 50, 1), 200))
    .reverse();
}

ensureAuditFile();

module.exports = { AUDIT_PATH, appendAudit, readAudit };
