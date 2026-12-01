const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  buildNewsDraftMessages,
  extractPageContent,
  fetchSourceDocument,
  fetchSourcePage,
  normalizeNewsDraft,
  validatePublicUrl,
} = require("./news-agent.js");

const CONFIG_PATH = path.join(__dirname, "news-sources.json");
const STATE_PATH = path.join(__dirname, "data", "news-agent-state.json");
const MAX_SEEN_RECORDS = 800;

function readJsonFile(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function loadConfig() {
  const config = readJsonFile(CONFIG_PATH, {});
  const scheduleHours = [...new Set((Array.isArray(config.scheduleHours) ? config.scheduleHours : [])
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value >= 0 && value <= 23))]
    .sort((left, right) => left - right);
  return {
    enabled: config.enabled !== false,
    scheduleTimezone: config.scheduleTimezone === "Asia/Shanghai" ? "Asia/Shanghai" : "",
    scheduleHours,
    intervalMinutes: Math.max(Number(config.intervalMinutes) || 360, 15),
    initialDelaySeconds: Math.max(Number(config.initialDelaySeconds) || 45, 10),
    maxDraftsPerRun: Math.min(Math.max(Number(config.maxDraftsPerRun) || 2, 1), 10),
    maxDraftsPerSource: Math.min(Math.max(Number(config.maxDraftsPerSource) || 1, 1), 5),
    maxCandidatesPerSource: Math.min(Math.max(Number(config.maxCandidatesPerSource) || 6, 1), 30),
    maxAgeDays: Math.max(Number(config.maxAgeDays) || 45, 1),
    sources: Array.isArray(config.sources) ? config.sources.filter((source) => source?.id && source?.url) : [],
  };
}

function nextShanghaiScheduleAt(now = new Date(), hours = []) {
  const scheduleHours = [...new Set(hours.map((value) => Number(value)))]
    .filter((value) => Number.isInteger(value) && value >= 0 && value <= 23)
    .sort((left, right) => left - right);
  if (!scheduleHours.length) return null;

  const nowMs = now.getTime();
  // China has no daylight-saving adjustment, so a fixed UTC+8 conversion keeps the run slots stable.
  const chinaTime = new Date(nowMs + 8 * 60 * 60 * 1000);
  const year = chinaTime.getUTCFullYear();
  const month = chinaTime.getUTCMonth();
  const day = chinaTime.getUTCDate();
  for (let offset = 0; offset <= 1; offset += 1) {
    for (const hour of scheduleHours) {
      const candidate = new Date(Date.UTC(year, month, day + offset, hour - 8, 0, 0, 0));
      if (candidate.getTime() > nowMs) return candidate;
    }
  }
  return null;
}

function orderSourcesForRun(sources = [], cursor = 0) {
  const preferred = sources.filter((source) => Number(source.priority) === 1);
  const remaining = sources.filter((source) => Number(source.priority) !== 1);
  if (!remaining.length) return preferred;
  const offset = ((Number(cursor) || 0) % remaining.length + remaining.length) % remaining.length;
  return [...preferred, ...remaining.slice(offset), ...remaining.slice(0, offset)];
}

function defaultState() {
  return {
    lastRunAt: "",
    nextRunAt: "",
    lastResult: null,
    seen: [],
    recentDrafts: [],
    sourceCursor: 0,
  };
}

function loadState() {
  const state = readJsonFile(STATE_PATH, defaultState());
  return { ...defaultState(), ...state, seen: Array.isArray(state.seen) ? state.seen : [] };
}

function saveState(state) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), "utf8");
}

function decodeEntities(value = "") {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCandidateUrl(value, baseUrl) {
  try {
    const url = new URL(decodeEntities(value), baseUrl);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    url.hash = "";
    [...url.searchParams.keys()].forEach((key) => {
      if (/^(utm_|fbclid$|gclid$|sr$)/i.test(key)) url.searchParams.delete(key);
    });
    return url.href;
  } catch {
    return "";
  }
}

function sourceAllowsUrl(source, value) {
  try {
    const url = new URL(value);
    const allowedHosts = Array.isArray(source.allowedHosts) && source.allowedHosts.length
      ? source.allowedHosts.map((host) => String(host).toLowerCase())
      : [new URL(source.url).hostname.toLowerCase()];
    if (!allowedHosts.includes(url.hostname.toLowerCase())) return false;
    if (source.includePath && !new RegExp(source.includePath, "i").test(url.pathname)) return false;
    if (source.excludePath && new RegExp(source.excludePath, "i").test(url.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

function parseRssCandidates(content, sourceUrl) {
  const candidates = [];
  const blocks = content.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  for (const block of blocks) {
    const linkMatch = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i)
      || block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)
      || block.match(/<guid\b[^>]*>([\s\S]*?)<\/guid>/i);
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const url = normalizeCandidateUrl(linkMatch?.[1] || "", sourceUrl);
    if (url) candidates.push({ url, title: decodeEntities(titleMatch?.[1] || "") });
  }
  return candidates;
}

function parseHtmlCandidates(content, sourceUrl) {
  const candidates = [];
  const pattern = /<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = pattern.exec(content))) {
    const url = normalizeCandidateUrl(match[1] || match[2] || match[3] || "", sourceUrl);
    if (url) candidates.push({ url, title: decodeEntities(match[4] || "") });
  }
  return candidates;
}

function parseCpgCandidates(content, source) {
  let payload;
  try {
    payload = JSON.parse(content);
  } catch {
    return [];
  }
  const rows = Array.isArray(payload?.data?.data) ? payload.data.data : [];
  return rows
    .map((item) => {
      const id = String(item?.id || "").trim();
      if (!id) return null;
      const internalUrl = new URL(`xwArt.html?newsid=${encodeURIComponent(id)}`, source.siteUrl).href;
      const url = normalizeCandidateUrl(item.link || internalUrl, source.siteUrl);
      return url
        ? {
            url,
            title: decodeEntities(item.title || ""),
            publishedAt: String(item.created_at || ""),
            apiId: id,
          }
        : null;
    })
    .filter(Boolean);
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function fetchCpgCandidatePage(source, candidate) {
  const detail = await fetchSourceDocument(source.detailUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: `id=${encodeURIComponent(candidate.apiId)}`,
    accept: "application/json",
    allowedContentType: /application\/json/i,
  });
  let payload;
  try {
    payload = JSON.parse(detail.content);
  } catch {
    throw new Error("NEWS_SOURCE_CONTENT_EMPTY");
  }
  const data = payload?.code === 80000 ? payload.data : null;
  const content = String(data?.content || "").replace(/http:\/\/cpgweb-oss\.cpg\.cn\//gi, "https://cpgweb-oss.cpg.cn/");
  if (!content.trim()) {
    if (/^https?:\/\/mp\.weixin\.qq\.com\//i.test(candidate.url)) return fetchSourcePage(candidate.url);
    throw new Error("NEWS_SOURCE_CONTENT_EMPTY");
  }
  const pageUrl = new URL(`xwArt.html?newsid=${encodeURIComponent(candidate.apiId)}`, source.siteUrl).href;
  const html = `<html><head><title>${escapeHtml(data.title || candidate.title)}</title><meta name="date" content="${escapeHtml(data.created_at || candidate.publishedAt)}"><meta property="og:site_name" content="CPG中国海南国际扑克大赛"></head><body><article>${content}</article></body></html>`;
  const page = extractPageContent(html, pageUrl, "text/html");
  let imageUrl = "";
  const imageMatch = content.match(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const rawImageUrl = page.imageUrl || imageMatch?.[1] || imageMatch?.[2] || imageMatch?.[3] || "";
  if (rawImageUrl) {
    try {
      imageUrl = (await validatePublicUrl(new URL(rawImageUrl.replace(/&amp;/gi, "&"), pageUrl).href)).href;
    } catch {
      imageUrl = "";
    }
  }
  return {
    ...page,
    canonicalUrl: pageUrl,
    imageUrl,
    siteName: "CPG中国海南国际扑克大赛",
    publishedAt: data.created_at || candidate.publishedAt || "",
    fetchedAt: new Date().toISOString(),
  };
}

async function discoverSourceCandidates(source, limit) {
  const document = await fetchSourceDocument(source.url, {
    method: source.type === "cpg-api" ? "POST" : "GET",
    headers: source.type === "cpg-api" ? { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" } : undefined,
    body: source.type === "cpg-api" ? `page=1&per_page=${Math.max(limit, 10)}` : undefined,
    accept: "application/rss+xml,application/atom+xml,text/xml,application/xml,text/html;q=0.9,*/*;q=0.1",
    allowedContentType: /(rss|atom|xml|html|text\/plain|application\/json)/i,
  });
  const parsed = source.type === "rss"
    ? parseRssCandidates(document.content, document.sourceUrl)
    : source.type === "cpg-api"
      ? parseCpgCandidates(document.content, source)
      : parseHtmlCandidates(document.content, document.sourceUrl);
  const unique = new Map();
  for (const candidate of parsed) {
    if (!sourceAllowsUrl(source, candidate.url) || unique.has(candidate.url)) continue;
    unique.set(candidate.url, { ...candidate, sourceId: source.id, sourceName: source.name });
    if (unique.size >= limit) break;
  }
  return [...unique.values()];
}

async function discoverSourceCandidatesWithRetry(source, limit) {
  try {
    return await discoverSourceCandidates(source, limit);
  } catch (error) {
    const code = String(error?.message || "");
    if (!/(NEWS_SOURCE_(FETCH_FAILED|TIMEOUT|HTTP_(405|408|429|5\d\d)))/.test(code)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 600));
    return discoverSourceCandidates(source, limit);
  }
}

function isOlderThan(value, maxAgeDays) {
  const timestamp = Date.parse(value || "");
  if (!Number.isFinite(timestamp)) return false;
  return Date.now() - timestamp > maxAgeDays * 24 * 60 * 60 * 1000;
}

function draftIdForUrl(url) {
  return `agent-${crypto.createHash("sha256").update(url).digest("hex").slice(0, 16)}`;
}

function createNewsAgentScheduler(options = {}) {
  if (typeof options.invokeModel !== "function") throw new Error("NEWS_MODEL_INVOKER_REQUIRED");
  if (typeof options.readNews !== "function" || typeof options.upsertNews !== "function") {
    throw new Error("NEWS_DATABASE_REQUIRED");
  }

  let timer = null;
  let running = false;
  let state = loadState();

  function getStatus() {
    const config = loadConfig();
    return {
      enabled: config.enabled,
      running,
      intervalMinutes: config.intervalMinutes,
      scheduleTimezone: config.scheduleTimezone || "",
      scheduleHours: config.scheduleHours,
      lastRunAt: state.lastRunAt,
      nextRunAt: state.nextRunAt,
      lastResult: state.lastResult,
      recentDrafts: state.recentDrafts || [],
      sources: config.sources.map((source) => ({ id: source.id, name: source.name, url: source.url })),
    };
  }

  function rememberSeen(url, status, detail = "") {
    state.seen = [
      { url, status, detail: String(detail || "").slice(0, 160), seenAt: new Date().toISOString() },
      ...state.seen.filter((item) => item.url !== url),
    ].slice(0, MAX_SEEN_RECORDS);
  }

  async function run(reason = "schedule") {
    if (running) return { skipped: true, reason: "already_running" };
    const config = loadConfig();
    if (!config.enabled) return { skipped: true, reason: "disabled" };

    running = true;
    const result = { reason, scanned: 0, discovered: 0, created: 0, ignored: 0, failed: 0, sourceErrors: [] };
    const existingUrls = new Set(options.readNews().map((item) => item.sourceUrl).filter(Boolean));
    const seenUrls = new Set(state.seen.map((item) => item.url));

    try {
      const orderedSources = orderSourcesForRun(config.sources, state.sourceCursor);
      for (const source of orderedSources) {
        let sourceCreated = 0;
        let candidates;
        try {
          candidates = await discoverSourceCandidatesWithRetry(source, config.maxCandidatesPerSource);
          result.discovered += candidates.length;
        } catch (error) {
          result.failed += 1;
          result.sourceErrors.push({ source: source.name, code: error?.message || "SOURCE_DISCOVERY_FAILED" });
          continue;
        }

        for (const candidate of candidates) {
          if (result.created >= config.maxDraftsPerRun || sourceCreated >= config.maxDraftsPerSource) break;
          result.scanned += 1;
          if (seenUrls.has(candidate.url) || existingUrls.has(candidate.url)) continue;
          try {
            const page = source.type === "cpg-api"
              ? await fetchCpgCandidatePage(source, candidate)
              : await fetchSourcePage(candidate.url);
            if (isOlderThan(page.publishedAt, config.maxAgeDays)) {
              rememberSeen(candidate.url, "old", page.publishedAt);
              result.ignored += 1;
              continue;
            }
            const modelResult = await options.invokeModel(buildNewsDraftMessages(page));
            const normalized = normalizeNewsDraft(modelResult, page);
            const item = {
              ...normalized.draft,
              id: draftIdForUrl(normalized.draft.sourceUrl),
              status: "draft",
              pinned: false,
              agent: {
                mode: "scheduled",
                sourceId: source.id,
                sourceName: source.name,
                discoveredAt: new Date().toISOString(),
              },
              verification: normalized.review,
              sourceSnapshot: normalized.source,
            };
            options.upsertNews(item);
            options.appendAudit?.({
              action: "news.agent_auto_draft",
              username: "news-agent",
              detail: `${source.id}:${item.id}`,
            });
            rememberSeen(candidate.url, "draft", item.id);
            state.recentDrafts = [
              { id: item.id, title: item.title, source: source.name, createdAt: new Date().toISOString() },
              ...(state.recentDrafts || []).filter((draft) => draft.id !== item.id),
            ].slice(0, 12);
            existingUrls.add(candidate.url);
            seenUrls.add(candidate.url);
            result.created += 1;
            sourceCreated += 1;
          } catch (error) {
            const code = String(error?.message || "NEWS_AGENT_FAILED").split(":")[0];
            if (["NEWS_SOURCE_NOT_USABLE", "NEWS_SOURCE_CONTENT_EMPTY", "NEWS_VIDEO_PAUSED", "NEWS_MODEL_SCHEMA_INVALID"].includes(code)) {
              rememberSeen(candidate.url, "ignored", code);
              seenUrls.add(candidate.url);
              result.ignored += 1;
            } else {
              result.failed += 1;
            }
          }
        }
        if (result.created >= config.maxDraftsPerRun) break;
      }
    } finally {
      const rotatingSources = config.sources.filter((source) => Number(source.priority) !== 1);
      if (rotatingSources.length) state.sourceCursor = (state.sourceCursor + 1) % rotatingSources.length;
      state.lastRunAt = new Date().toISOString();
      state.lastResult = result;
      running = false;
      saveState(state);
    }
    return result;
  }

  function scheduleNext(delayMs) {
    if (timer) clearTimeout(timer);
    const config = loadConfig();
    if (!config.enabled) {
      state.nextRunAt = "";
      saveState(state);
      return;
    }
    const scheduledAt = config.scheduleTimezone === "Asia/Shanghai"
      ? nextShanghaiScheduleAt(new Date(), config.scheduleHours)
      : null;
    const delay = scheduledAt ? Math.max(scheduledAt.getTime() - Date.now(), 10_000) : Math.max(delayMs, 10_000);
    state.nextRunAt = (scheduledAt || new Date(Date.now() + delay)).toISOString();
    saveState(state);
    timer = setTimeout(async () => {
      await run("schedule");
      scheduleNext(loadConfig().intervalMinutes * 60_000);
    }, delay);
    timer.unref?.();
  }

  function start() {
    const config = loadConfig();
    if (!config.enabled) return getStatus();
    if (config.scheduleTimezone === "Asia/Shanghai" && config.scheduleHours.length) {
      scheduleNext(10_000);
      return getStatus();
    }
    const lastRun = Date.parse(state.lastRunAt || "");
    const intervalMs = config.intervalMinutes * 60_000;
    const delay = Number.isFinite(lastRun)
      ? Math.max(lastRun + intervalMs - Date.now(), 10_000)
      : config.initialDelaySeconds * 1000;
    scheduleNext(delay);
    return getStatus();
  }

  function stop() {
    if (timer) clearTimeout(timer);
    timer = null;
    state.nextRunAt = "";
    saveState(state);
  }

  async function runNow() {
    const result = await run("manual");
    scheduleNext(loadConfig().intervalMinutes * 60_000);
    return result;
  }

  return { getStatus, runNow, start, stop };
}

module.exports = {
  CONFIG_PATH,
  STATE_PATH,
  createNewsAgentScheduler,
  discoverSourceCandidates,
  fetchCpgCandidatePage,
  normalizeCandidateUrl,
  orderSourcesForRun,
  parseHtmlCandidates,
  parseCpgCandidates,
  parseRssCandidates,
  nextShanghaiScheduleAt,
  sourceAllowsUrl,
};
