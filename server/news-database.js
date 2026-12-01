const fs = require("node:fs");
const path = require("node:path");

const DATA_DIR = path.resolve(__dirname, "data");
const NEWS_PATH = path.join(DATA_DIR, "news.json");

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readNews() {
  if (!fs.existsSync(NEWS_PATH)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(NEWS_PATH, "utf8"));
    return Array.isArray(data) ? data.filter((item) => item && item.id) : [];
  } catch {
    return [];
  }
}

function writeNews(items) {
  ensureDataDir();
  fs.writeFileSync(NEWS_PATH, JSON.stringify(items, null, 2), "utf8");
}

function upsertNews(item) {
  const items = readNews();
  const index = items.findIndex((candidate) => candidate.id === item.id);
  if (index >= 0) items[index] = item;
  else items.unshift(item);
  writeNews(items);
  return item;
}

function syncNews(items) {
  const validItems = Array.isArray(items) ? items.filter((item) => item && item.id) : [];
  writeNews(validItems);
  return validItems;
}

function removeNews(id) {
  const nextItems = readNews().filter((item) => item.id !== id);
  writeNews(nextItems);
  return nextItems;
}

module.exports = { NEWS_PATH, readNews, writeNews, upsertNews, syncNews, removeNews };
