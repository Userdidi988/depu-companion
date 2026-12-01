const crypto = require("node:crypto");

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_LOGIN_FAILURES = 3;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
const COOKIE_NAME = "dp_admin_session";
const sessions = new Map();
const failedLogins = new Map();

function readCookieHeader(header = "") {
  return String(header)
    .split(";")
    .map((part) => part.trim().split("="))
    .reduce((cookies, [key, ...value]) => {
      if (key) cookies[key] = decodeURIComponent(value.join("="));
      return cookies;
    }, {});
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyPassword(password) {
  const configuredHash = process.env.ADMIN_PASSWORD_HASH || "";
  const salt = process.env.ADMIN_PASSWORD_SALT || "";
  if (configuredHash && salt) {
    const derived = crypto.scryptSync(String(password || ""), salt, 32).toString("hex");
    return safeEqual(derived, configuredHash);
  }
  if (String(process.env.NODE_ENV || "").toLowerCase() === "production") return false;
  // Local-only fallback. Do not use plaintext ADMIN_PASSWORD in production.
  return Boolean(process.env.ADMIN_PASSWORD) && safeEqual(password, process.env.ADMIN_PASSWORD);
}

function verifyCredentials(username, password) {
  const expectedUsername = process.env.ADMIN_USERNAME || "admin";
  return safeEqual(username, expectedUsername) && verifyPassword(password);
}

function loginKey(req, username) {
  return `${req.socket?.remoteAddress || "unknown"}:${String(username || "").trim().toLowerCase()}`;
}

function getLoginBlock(req, username) {
  const entry = failedLogins.get(loginKey(req, username));
  if (!entry) return null;
  if (entry.lockedUntil && entry.lockedUntil <= Date.now()) {
    failedLogins.delete(loginKey(req, username));
    return null;
  }
  return entry.lockedUntil ? { retryAfterSeconds: Math.ceil((entry.lockedUntil - Date.now()) / 1000) } : null;
}

function recordLoginFailure(req, username) {
  const key = loginKey(req, username);
  const entry = failedLogins.get(key) || { failures: 0, lockedUntil: 0 };
  entry.failures += 1;
  if (entry.failures >= MAX_LOGIN_FAILURES) entry.lockedUntil = Date.now() + LOGIN_LOCKOUT_MS;
  failedLogins.set(key, entry);
  return getLoginBlock(req, username);
}

function recordLoginSuccess(req, username) {
  failedLogins.delete(loginKey(req, username));
}

function createSession(username) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { username, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function getSession(req) {
  const token = readCookieHeader(req.headers.cookie)[COOKIE_NAME];
  const session = token ? sessions.get(token) : null;
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token, ...session };
}

function destroySession(req) {
  const token = readCookieHeader(req.headers.cookie)[COOKIE_NAME];
  if (token) sessions.delete(token);
}

function sessionCookie(token) {
  const secure = /^(1|true|yes|on)$/i.test(process.env.ADMIN_COOKIE_SECURE || "");
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure ? "; Secure" : ""}`;
}

function clearSessionCookie() {
  return `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

function requireConfiguredPassword() {
  const hasHash = Boolean(process.env.ADMIN_PASSWORD_HASH && process.env.ADMIN_PASSWORD_SALT);
  if (String(process.env.NODE_ENV || "").toLowerCase() === "production") return hasHash;
  return Boolean(process.env.ADMIN_PASSWORD || hasHash);
}

module.exports = {
  COOKIE_NAME,
  clearSessionCookie,
  createSession,
  destroySession,
  getLoginBlock,
  getSession,
  recordLoginFailure,
  recordLoginSuccess,
  requireConfiguredPassword,
  sessionCookie,
  verifyCredentials,
};
