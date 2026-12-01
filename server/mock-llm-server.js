const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { classifyQuality } = require("../quality-classifier.js");
const { appendReview, getReviewStats, readReviews } = require("./review-database.js");
const { readNews, upsertNews, syncNews, removeNews } = require("./news-database.js");
const { appendAudit, readAudit } = require("./audit-database.js");
const { createNewsDraftFromUrl } = require("./news-agent.js");
const { createNewsAgentScheduler } = require("./news-agent-scheduler.js");
const {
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
} = require("./admin-auth.js");

function loadLocalEnv() {
  const envPath = path.resolve(__dirname, "..", ".env");
  if (!fs.existsSync(envPath)) return false;
  const content = fs.readFileSync(envPath, "utf8");
  content.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    const separator = trimmed.indexOf("=");
    if (separator < 1) return;
    const key = trimmed.slice(0, separator).trim();
    const rawValue = trimmed.slice(separator + 1).trim();
    if (!key || Object.prototype.hasOwnProperty.call(process.env, key)) return;
    process.env[key] = rawValue.replace(/^["']|["']$/g, "");
  });
  return true;
}

loadLocalEnv();

const DEFAULT_PORT = Number(process.env.PORT || 8787);
const MAX_BODY_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 90000;
const OPENAI_COMPATIBLE_ENDPOINT = "https://api.openai.com/v1/chat/completions";

function readBoolean(value) {
  return /^(1|true|yes|on)$/i.test(String(value || ""));
}

function readProxyConfig(env = process.env) {
  const provider = ["mock", "openai", "custom"].includes(String(env.LLM_PROVIDER || "mock").toLowerCase())
    ? String(env.LLM_PROVIDER || "mock").toLowerCase()
    : "mock";
  const enabled = readBoolean(env.LLM_ENABLED) && provider !== "mock";
  const endpoint = env.LLM_ENDPOINT || (provider === "openai" ? OPENAI_COMPATIBLE_ENDPOINT : "");
  const rawTimeoutMs = Number(env.LLM_TIMEOUT_MS);
  return {
    enabled,
    provider,
    endpoint,
    apiKey: env.LLM_API_KEY || "",
    model: env.LLM_MODEL || "",
    timeoutMs: rawTimeoutMs > 0 ? Math.max(rawTimeoutMs, DEFAULT_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS,
  };
}

function maskProxyConfig(config = {}) {
  return {
    enabled: Boolean(config.enabled),
    provider: config.provider || "mock",
    endpoint: config.endpoint || "",
    model: config.model || "",
    timeoutMs: config.timeoutMs || DEFAULT_TIMEOUT_MS,
    apiKey: config.apiKey ? "[configured]" : "",
  };
}

function jsonResponse(res, statusCode, payload) {
  const requestOrigin = String(res.req?.headers?.origin || "");
  const allowedOrigin = process.env.WEB_ORIGIN || (requestOrigin === "http://localhost:8000" ? requestOrigin : "http://127.0.0.1:8000");
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Credentials": "true",
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization,Idempotency-Key",
  });
  res.end(JSON.stringify(payload));
}

function createRequestId() {
  return `req_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let body = "";
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("REQUEST_TOO_LARGE"));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on("end", () => {
      if (!body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", reject);
  });
}

function stripJsonFence(content) {
  return String(content || "")
    .replace(/^\uFEFF/, "")
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
}

function extractJsonBlock(content) {
  const text = stripJsonFence(content);
  const start = Math.min(
    ...["{", "["].map((token) => {
      const index = text.indexOf(token);
      return index >= 0 ? index : Number.POSITIVE_INFINITY;
    }),
  );
  if (!Number.isFinite(start)) return text;

  const opener = text[start];
  const closer = opener === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = inString;
      continue;
    }
    if (char === "\"") {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (char === opener) depth += 1;
    if (char === closer) depth -= 1;
    if (depth === 0) return text.slice(start, index + 1).trim();
  }
  return text.slice(start).trim();
}

function replaceOutsideStrings(text, replacer) {
  let output = "";
  let inString = false;
  let escaped = false;
  for (const char of String(text || "")) {
    if (escaped) {
      output += char;
      escaped = false;
      continue;
    }
    if (char === "\\") {
      output += char;
      escaped = inString;
      continue;
    }
    if (char === "\"") {
      output += char;
      inString = !inString;
      continue;
    }
    output += inString ? char : replacer(char);
  }
  return output;
}

function repairJsonText(content) {
  const extracted = extractJsonBlock(content).replace(/[“”]/g, "\"").replace(/[‘’]/g, "'");
  const normalizedPunctuation = replaceOutsideStrings(extracted, (char) => {
    if (char === "：") return ":";
    if (char === "，") return ",";
    return char;
  });
  const quotedKeys = normalizedPunctuation.replace(
    /([{,]\s*)([A-Za-z_$][\w$-]*)\s*:/g,
    '$1"$2":',
  );
  return quotedKeys
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/"([A-Za-z_$][\w$-]*)"\s+(?=(?:"|\{|\[|-?\d|true|false|null))/g, "\"$1\": ")
    .replace(/(["}\]])\s+(?=(?:"|\{|\[))/g, "$1, ")
    .replace(/\b(true|false|null|-?\d+(?:\.\d+)?)\s+(?=(?:"|\{|\[))/g, "$1, ");
}

function parseJsonContent(content) {
  if (content && typeof content === "object") return content;
  if (typeof content !== "string") throw new Error("MODEL_CONTENT_NOT_JSON");

  const candidates = [stripJsonFence(content), extractJsonBlock(content), repairJsonText(content)];
  let lastError = null;
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("MODEL_CONTENT_NOT_JSON");
}

function validateModelResponse(response) {
  const errors = [];
  if (!response || typeof response !== "object") errors.push("模型返回不是JSON对象");
  if (response?.schemaVersion !== "hand-review-v1") errors.push("schemaVersion不匹配");
  if (!response?.quality || typeof response.quality !== "object") errors.push("quality缺失");
  if (response?.quality?.needsClarification && !Array.isArray(response?.quality?.clarificationQuestions)) {
    errors.push("clarificationQuestions必须是数组");
  }
  if (response?.quality && !response.quality.needsClarification && response?.status !== "out_of_scope") {
    const analysis = response.analysis || {};
    ["finalAdvice", "professionalAnalysis", "coreConflict"].forEach((field) => {
      if (typeof analysis[field] !== "string" || analysis[field].trim().length < 8) errors.push(`${field} missing_or_short`);
    });
    ["gtoBaseline", "exploitThought", "practicalAdjustment"].forEach((field) => {
      const value = analysis[field] || {};
      if (typeof value.action !== "string" || typeof value.reason !== "string" || value.reason.trim().length < 8) {
        errors.push(`${field} action_or_reason_missing`);
      }
    });
    if (!Array.isArray(analysis.keyMistakes)) errors.push("keyMistakes must_be_array");
  }
  return {
    ok: errors.length === 0,
    errors,
  };
}

function normalizeModelResponse(response) {
  if (!response || typeof response !== "object") return response;
  const analysis = response.analysis && typeof response.analysis === "object" ? response.analysis : null;
  if (!analysis) return response;
  return {
    ...response,
    analysis: {
      ...analysis,
      // No clear mistake is a valid result; do not reject a useful report just to force an invented error.
      keyMistakes: Array.isArray(analysis.keyMistakes) ? analysis.keyMistakes.slice(0, 3) : [],
    },
  };
}

function normalizeResponseQuality(response) {
  if (!response || typeof response !== "object" || !response.quality) return response;
  return {
    ...response,
    quality: classifyQuality(response.quality),
  };
}

function attachAbortSignal(controller, externalSignal) {
  if (!externalSignal) return () => {};
  if (externalSignal.aborted) {
    controller.abort(externalSignal.reason);
    return () => {};
  }
  const onAbort = () => controller.abort(externalSignal.reason);
  externalSignal.addEventListener("abort", onAbort, { once: true });
  return () => externalSignal.removeEventListener("abort", onAbort);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const detachAbortSignal = attachAbortSignal(controller, options.signal);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    detachAbortSignal();
  }
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const detachAbortSignal = attachAbortSignal(controller, options.signal);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    const rawBody = await response.text();
    let data = null;
    try {
      data = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      data = null;
    }
    return { response, data, rawBody };
  } finally {
    clearTimeout(timer);
    detachAbortSignal();
  }
}

function waitForRetry(delayMs) {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

function isTransientModelFailure(error, externalSignal) {
  if (externalSignal?.aborted) return false;
  if (error?.name === "AbortError") return true;
  const message = String(error?.message || "");
  if (/^REAL_MODEL_HTTP_(408|425|429|5\d\d)(?::|$)/.test(message)) return true;
  return /fetch failed|network|load failed|socket|connect|timeout/i.test(message);
}

async function invokeJsonModel(messages = [], config = {}, options = {}) {
  if (!config.enabled) throw new Error("REAL_MODEL_DISABLED");
  if (!config.endpoint) throw new Error("LLM_ENDPOINT_REQUIRED");
  if (!config.apiKey) throw new Error("LLM_API_KEY_REQUIRED");
  if (!config.model) throw new Error("LLM_MODEL_REQUIRED");

  const body = {
    model: config.model,
    messages,
    // Hand-review facts and baseline advice must be reproducible for the same input.
    temperature: options.temperature ?? 0,
    response_format: { type: "json_object" },
  };

  let parseError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const requestBody = attempt === 0 ? body : { ...body, temperature: 0 };
    try {
      const { response, data, rawBody } = await fetchJsonWithTimeout(
        config.endpoint,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify(requestBody),
          signal: options.signal,
        },
        config.timeoutMs,
      );

      if (!response.ok) {
        const upstreamCode = String(data?.error?.code || data?.code || "").replace(/[^A-Z0-9_-]/gi, "").slice(0, 80);
        const upstreamMessage = String(data?.error?.message || data?.message || rawBody || "")
          .replace(/[\r\n]+/g, " ")
          .slice(0, 240);
        const detail = [upstreamCode, upstreamMessage].filter(Boolean).join(":");
        throw new Error(`REAL_MODEL_HTTP_${response.status}${detail ? `:${detail}` : ""}`);
      }

      const content = data?.choices?.[0]?.message?.content || data?.response || data?.output || data?.content || data;
      return parseJsonContent(content);
    } catch (error) {
      if (attempt === 0 && isTransientModelFailure(error, options.signal)) {
        console.warn(`[llm] transient model failure, retrying once: ${error?.message || "UNKNOWN"}`);
        await waitForRetry(700);
        continue;
      }
      if (error?.name !== "SyntaxError") throw error;
      parseError = error;
    }
  }

  throw parseError || new Error("MODEL_CONTENT_NOT_JSON");
}

async function invokeRealModel(payload = {}, config = {}, options = {}) {
  const parsed = normalizeModelResponse(normalizeResponseQuality(await invokeJsonModel(payload.messages || [], config, options)));
  const validation = validateModelResponse(parsed);
  if (!validation.ok) throw new Error(`REAL_MODEL_SCHEMA_INVALID:${validation.errors.join("；")}`);
  return parsed;
}

async function createProxyResponse(payload = {}, config = readProxyConfig(), options = {}) {
  if (!config.enabled) {
    return {
      response: createClarificationResponse(payload),
      meta: {
        mode: "mock",
        provider: "mock-proxy",
        fallbackReason: null,
      },
    };
  }

  try {
    const response = await invokeRealModel(payload, config, options);
    return {
      response: {
        ...response,
        provider: response.provider || config.provider,
      },
      meta: {
        mode: "real",
        provider: config.provider,
        fallbackReason: null,
      },
    };
  } catch (error) {
    console.warn(`[llm] real model fallback: ${error?.message || "REAL_MODEL_FAILED"}`);
    return {
      response: {
        ...createClarificationResponse(payload),
        provider: "mock-proxy",
      },
      meta: {
        mode: "mock-fallback",
        provider: config.provider,
        fallbackReason: error?.message || "REAL_MODEL_FAILED",
      },
    };
  }
}

function createClarificationResponse(payload = {}) {
  const request = payload.request || payload;
  const lightweightParse = request.lightweightParse || {};
  const quality = lightweightParse.quality || {};
  const board = lightweightParse.board || {};
  const villain = lightweightParse.villain || {};
  const hero = lightweightParse.hero || {};
  const profile = request.memoryContext?.opponentProfile || {};
  const hasStableProfile = profile && profile.source !== "temporary" && (profile.name || profile.profileKey);
  const needsClarification = Boolean(quality.needsClarification);
  return {
    schemaVersion: "hand-review-v1",
    provider: "mock-proxy",
    analysis: needsClarification
      ? {}
      : {
          parserMode: "llm",
          focusStreet: board.river ? "river" : board.turn ? "turn" : "flop",
          focusBoard: [...(board.flop || []), board.turn, board.river].filter(Boolean),
          spotLabel: `${hero.position || "Hero"} vs ${villain.position || "对手"} ${lightweightParse.potType || "积分局"} 决策`,
          coreConflict: "牌力价值 vs 对手持续施压",
          professionalAnalysis:
            "这手牌不能只看自己牌力，要把位置、筹码深度、下注线和对手画像一起读。模型草稿会先保守接管核心结论，避免在信息不足时输出过度确定的判断。",
          finalAdvice: "先按控池和谨慎继续处理，除非对手画像明确显示过度诈唬。不要让单手牌的情绪放大底池。",
          keyMistakes: ["不要只看最后一口价格", "不要忽略转牌和河牌带来的范围变化", "没有稳定画像时不要强行英雄跟注"],
          gtoBaseline: {
            title: "GTO基准：保留防守，但控制底池",
            action: "谨慎继续",
            reason: "理论上需要保留部分防守组合，但动态牌面和连续压力会降低边缘牌的进攻价值。",
            frequencies: {
              call: 45,
              raise: 5,
              fold: 50,
            },
          },
          exploitThought: {
            title: "Exploit思路（针对性打法）",
            action: hasStableProfile ? "结合长期画像调整抓诈频率" : "无长期画像时先偏保守",
            reason: hasStableProfile
              ? `当前读取到${profile.name || "该对手"}的长期画像，实战偏离应优先参考他的大注、诈唬和摊牌记录。`
              : "没有稳定对手编号或昵称时，只能生成本手临时画像，不要把一次激进动作直接当成长期漏洞。",
          },
          practicalAdjustment: {
            title: "实战偏离：先控风险",
            action: "降低加注频率，保留跟注或弃牌选择",
            reason: "积分局里多数玩家在大底池持续施压时价值偏重，除非有明确过度诈唬证据，否则不要用边缘牌放大波动。",
          },
          practicalReminder: {
            tone: "discipline",
            title: "纪律提醒",
            text: "稳住。真正强的不是每次都抓住对手，而是在证据不够时也能把筹码留给下一手更清楚的局面。",
            reason: "当前模型草稿更强调长期纪律和证据链。",
          },
          frequencies: {
            call: 45,
            raise: 5,
            fold: 50,
          },
          route: [
            {
              stage: "当前最佳行动",
              action: "谨慎继续",
              note: "先确认下注线和对手画像，再决定是否保留抓诈。",
            },
          ],
          risks: [
            {
              title: "被价格绑架",
              text: "底池很大不等于必须跟注，关键是对手是否真的有足够诈唬。",
            },
            {
              title: "忽略画像证据",
              text: "没有长期记录时，不要把对手一手牌的激进行为直接升级成稳定漏洞。",
            },
          ],
          adjustments: [
            {
              condition: "如果对手长期过度诈唬",
              advice: "保留更多抓诈组合，但仍然避免把所有边缘牌打成大底池。",
            },
            {
              condition: "如果对手偏价值",
              advice: "面对转牌或河牌大注明显降低跟注频率。",
            },
          ],
          memoryPoint: "下次遇到同类局面，先问对手画像是否足够支持抓诈，再看价格。",
          tags: ["模型增强", "控池", "画像读取"],
        },
    memory: needsClarification
      ? {}
      : {
          memoryPoint: "下次遇到同类局面，先问对手画像是否足够支持抓诈，再看价格。",
          leakCandidate: "大底池里过度依赖河牌价格，而忽略整条下注线。",
          libraryTitle: `${hero.position || "Hero"} vs ${villain.position || "对手"} 模型增强复盘`,
          librarySubtitle: "模型草稿 / GTO基准 / Exploit思路",
        },
    quality: classifyQuality({
      confidence: quality.confidence ?? null,
      missingFields: quality.missingFieldCodes || quality.missingFields || [],
      needsUserCorrection: Boolean(quality.needsUserCorrection),
      needsClarification,
      clarificationQuestions: quality.clarificationQuestions || [],
      warnings: quality.warnings || [],
    }),
  };
}

function createServer(options = {}) {
  const proxyConfig = options.config || readProxyConfig();
  const newsScheduler = options.newsScheduler === false
    ? null
    : options.newsScheduler || createNewsAgentScheduler({
        invokeModel: (messages) => invokeJsonModel(messages, proxyConfig, { temperature: 0.1 }),
        readNews,
        upsertNews,
        appendAudit,
      });
  const server = http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      jsonResponse(res, 204, null);
      return;
    }

    const url = new URL(req.url, "http://127.0.0.1");
    const requestId = createRequestId();

    if (req.method === "POST" && url.pathname === "/api/admin/login") {
      try {
        const payload = await readJsonBody(req);
        if (!requireConfiguredPassword()) {
          appendAudit({ action: "admin.login", result: "config_error", username: payload.username, req });
          jsonResponse(res, 503, { requestId, data: null, error: { code: "ADMIN_PASSWORD_NOT_CONFIGURED", message: "后台密码尚未配置。" } });
          return;
        }
        const blocked = getLoginBlock(req, payload.username);
        if (blocked) {
          appendAudit({ action: "admin.login", result: "locked", username: payload.username, req, detail: "登录失败次数达到上限" });
          res.setHeader("Retry-After", String(blocked.retryAfterSeconds));
          jsonResponse(res, 429, { requestId, data: null, error: { code: "ADMIN_LOGIN_LOCKED", message: `尝试次数过多，请 ${Math.ceil(blocked.retryAfterSeconds / 60)} 分钟后再试。` } });
          return;
        }
        if (!verifyCredentials(payload.username, payload.password)) {
          const lock = recordLoginFailure(req, payload.username);
          if (lock) {
            appendAudit({ action: "admin.login", result: "locked", username: payload.username, req, detail: "连续三次登录失败" });
            res.setHeader("Retry-After", String(lock.retryAfterSeconds));
            jsonResponse(res, 429, { requestId, data: null, error: { code: "ADMIN_LOGIN_LOCKED", message: "连续 3 次登录失败，后台已暂时锁定 15 分钟。" } });
          } else {
            appendAudit({ action: "admin.login", result: "failed", username: payload.username, req });
            jsonResponse(res, 401, { requestId, data: null, error: { code: "ADMIN_LOGIN_FAILED", message: "账号或密码不正确。" } });
          }
          return;
        }
        recordLoginSuccess(req, payload.username);
        appendAudit({ action: "admin.login", result: "success", username: process.env.ADMIN_USERNAME || "admin", req });
        const token = createSession(process.env.ADMIN_USERNAME || "admin");
        res.setHeader("Set-Cookie", sessionCookie(token));
        jsonResponse(res, 200, { requestId, data: { authenticated: true, username: process.env.ADMIN_USERNAME || "admin" }, error: null });
      } catch {
        jsonResponse(res, 400, { requestId, data: null, error: { code: "INVALID_JSON", message: "请求格式不正确。" } });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/admin/session") {
      const session = getSession(req);
      jsonResponse(res, 200, { requestId, data: { authenticated: Boolean(session), username: session?.username || null }, error: null });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/admin/logout") {
      const session = getSession(req);
      destroySession(req);
      appendAudit({ action: "admin.logout", result: "success", username: session?.username || "unknown", req });
      res.setHeader("Set-Cookie", clearSessionCookie());
      jsonResponse(res, 200, { requestId, data: { authenticated: false }, error: null });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/llm/health") {
      jsonResponse(res, 200, {
        requestId,
        data: {
          status: "ok",
          provider: proxyConfig.enabled ? proxyConfig.provider : "mock-proxy",
          mode: proxyConfig.enabled ? "real" : "mock",
          contract: "hand-review-v1",
          config: maskProxyConfig(proxyConfig),
          timestamp: new Date().toISOString(),
        },
        error: null,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/admin/reviews") {
      if (!getSession(req)) {
        jsonResponse(res, 401, { requestId, data: null, error: { code: "ADMIN_AUTH_REQUIRED", message: "请先登录后台。" } });
        return;
      }
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 100, 1), 1000);
      jsonResponse(res, 200, {
        requestId,
        data: {
          stats: getReviewStats(),
          reviews: readReviews({ limit }),
        },
        error: null,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/admin/audit") {
      const session = getSession(req);
      if (!session) {
        jsonResponse(res, 401, { requestId, data: null, error: { code: "ADMIN_AUTH_REQUIRED", message: "请先登录后台。" } });
        return;
      }
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 200);
      jsonResponse(res, 200, { requestId, data: { records: readAudit(limit) }, error: null });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/admin/news-agent/status") {
      if (!getSession(req)) {
        jsonResponse(res, 401, { requestId, data: null, error: { code: "ADMIN_AUTH_REQUIRED", message: "请先登录后台。" } });
        return;
      }
      jsonResponse(res, 200, {
        requestId,
        data: newsScheduler?.getStatus() || { enabled: false, running: false, sources: [] },
        error: null,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/news") {
      const status = url.searchParams.get("status");
      const adminScope = url.searchParams.get("scope") === "admin";
      if (adminScope && !getSession(req)) {
        jsonResponse(res, 401, { requestId, data: null, error: { code: "ADMIN_AUTH_REQUIRED", message: "请先登录后台。" } });
        return;
      }
      const items = readNews().filter((item) => adminScope || item.status === "published").filter((item) => !status || item.status === status);
      jsonResponse(res, 200, { requestId, data: { items }, error: null });
      return;
    }

    if (req.method !== "POST") {
      jsonResponse(res, 405, {
        requestId,
        data: null,
        error: {
          code: "METHOD_NOT_ALLOWED",
          message: "仅支持 GET /api/llm/health 和 POST /api/llm/*。",
        },
      });
      return;
    }

    try {
      const payload = await readJsonBody(req, MAX_BODY_BYTES);

      if (url.pathname === "/api/reviews/archive") {
        const record = appendReview(payload);
        jsonResponse(res, 200, {
          requestId,
          data: {
            id: record.id,
            createdAt: record.createdAt,
            stats: getReviewStats(),
          },
          error: null,
        });
        return;
      }

      if (url.pathname === "/api/news") {
        const session = getSession(req);
        if (!session) {
          jsonResponse(res, 401, { requestId, data: null, error: { code: "ADMIN_AUTH_REQUIRED", message: "请先登录后台。" } });
          return;
        }
        const items = payload.deleteId
          ? removeNews(payload.deleteId)
          : Array.isArray(payload.items)
            ? syncNews(payload.items)
            : [upsertNews(payload.item || {})];
        appendAudit({
          action: payload.deleteId ? "news.delete" : Array.isArray(payload.items) ? "news.sync" : "news.upsert",
          username: session.username,
          req,
          detail: payload.deleteId || payload.item?.id || `${items.length} items`,
        });
        jsonResponse(res, 200, { requestId, data: { items }, error: null });
        return;
      }

      if (url.pathname === "/api/admin/news-agent/run") {
        const session = getSession(req);
        if (!session) {
          jsonResponse(res, 401, { requestId, data: null, error: { code: "ADMIN_AUTH_REQUIRED", message: "请先登录后台。" } });
          return;
        }
        if (!newsScheduler) {
          jsonResponse(res, 503, { requestId, data: null, error: { code: "NEWS_AGENT_DISABLED", message: "定时资讯 Agent 尚未启用。" } });
          return;
        }
        const result = await newsScheduler.runNow();
        appendAudit({ action: "news.agent_run", username: session.username, req, detail: JSON.stringify(result) });
        jsonResponse(res, 200, { requestId, data: { result, status: newsScheduler.getStatus() }, error: null });
        return;
      }

      if (url.pathname === "/api/llm/parse-hand") {
        const proxyResult = await createProxyResponse(payload, proxyConfig);
        jsonResponse(res, 200, {
          requestId,
          data: {
            mode: proxyResult.meta.mode,
            provider: proxyResult.meta.provider,
            fallbackReason: proxyResult.meta.fallbackReason,
            config: maskProxyConfig(proxyConfig),
          },
          response: proxyResult.response,
          error: null,
        });
        return;
      }

      if (url.pathname === "/api/llm/news-draft") {
        const session = getSession(req);
        if (!session) {
          jsonResponse(res, 401, { requestId, data: null, error: { code: "ADMIN_AUTH_REQUIRED", message: "请先登录后台。" } });
          return;
        }
        if (!proxyConfig.enabled) {
          jsonResponse(res, 503, { requestId, data: null, error: { code: "NEWS_MODEL_DISABLED", message: "真实大模型尚未启用，无法生成资讯草稿。" } });
          return;
        }
        try {
          const result = await createNewsDraftFromUrl(payload.sourceUrl, {
            invokeModel: (messages) => invokeJsonModel(messages, proxyConfig, { temperature: 0.1 }),
          });
          appendAudit({
            action: "news.agent_draft",
            username: session.username,
            req,
            detail: new URL(result.draft.sourceUrl).hostname,
          });
          jsonResponse(res, 200, {
            requestId,
            data: {
              ...result,
              provider: proxyConfig.provider,
              model: proxyConfig.model,
            },
            error: null,
          });
        } catch (error) {
          const code = String(error?.message || "NEWS_AGENT_FAILED").split(":")[0];
          const messageByCode = {
            NEWS_SOURCE_URL_INVALID: "请输入有效的公开网页链接。",
            NEWS_SOURCE_PORT_BLOCKED: "仅支持标准 HTTP 或 HTTPS 网页链接。",
            NEWS_SOURCE_PRIVATE_NETWORK: "不能读取本机或内网地址。",
            NEWS_SOURCE_TIMEOUT: "来源网页读取超时，请稍后重试。",
            NEWS_SOURCE_FETCH_FAILED: "来源网页暂时无法读取。",
            NEWS_SOURCE_TOO_LARGE: "来源网页内容过大，暂不支持自动整理。",
            NEWS_SOURCE_REDIRECT_FAILED: "来源网页跳转异常，暂时无法读取。",
            NEWS_SOURCE_TYPE_UNSUPPORTED: "该链接不是可读取的网页内容。",
            NEWS_SOURCE_CONTENT_EMPTY: "没有从来源网页读取到足够内容。",
            NEWS_SOURCE_NOT_USABLE: "该来源不足以生成可靠的德扑资讯草稿。",
            NEWS_VIDEO_PAUSED: "当前暂停视频内容，请改用赛程或德扑新闻来源。",
            NEWS_MODEL_SCHEMA_INVALID: "模型返回的草稿不完整，请重试或改为人工录入。",
          };
          appendAudit({ action: "news.agent_draft", result: "failed", username: session.username, req, detail: code });
          jsonResponse(res, 422, {
            requestId,
            data: null,
            error: { code, message: messageByCode[code] || "资讯草稿生成失败，请稍后重试。" },
          });
        }
        return;
      }

      if (url.pathname === "/api/llm/generate-report") {
        jsonResponse(res, 501, {
          requestId,
          data: null,
          error: {
            code: "NOT_IMPLEMENTED",
            message: "该接口已预留，当前 mock server 只实现 parse-hand。",
          },
        });
        return;
      }

      jsonResponse(res, 404, {
        requestId,
        data: null,
        error: {
          code: "NOT_FOUND",
          message: "接口不存在。",
        },
      });
    } catch (error) {
      jsonResponse(res, error.message === "REQUEST_TOO_LARGE" ? 413 : 400, {
        requestId,
        data: null,
        error: {
          code: error.message === "INVALID_JSON" ? "INVALID_JSON" : error.message,
          message: error.message === "INVALID_JSON" ? "请求体不是合法 JSON。" : "请求处理失败。",
        },
      });
    }
  });
  server.once("listening", () => newsScheduler?.start());
  server.once("close", () => newsScheduler?.stop());
  server.newsAgentScheduler = newsScheduler;
  return server;
}

if (require.main === module) {
  const server = createServer();
  server.listen(DEFAULT_PORT, "127.0.0.1", () => {
    const config = readProxyConfig();
    const mode = config.enabled ? `real:${config.provider}` : "mock";
    console.log(`LLM proxy listening on http://127.0.0.1:${DEFAULT_PORT} (${mode})`);
    console.log(`Health: http://127.0.0.1:${DEFAULT_PORT}/api/llm/health`);
    console.log(`Parse:  http://127.0.0.1:${DEFAULT_PORT}/api/llm/parse-hand`);
  });
}

module.exports = {
  createServer,
  createClarificationResponse,
  createProxyResponse,
  invokeJsonModel,
  invokeRealModel,
  parseJsonContent,
  readProxyConfig,
  maskProxyConfig,
  validateModelResponse,
  normalizeModelResponse,
};
