const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

function createMemoryStorage() {
  const storage = {};
  return {
    getItem: (key) => storage[key] || null,
    setItem: (key, value) => {
      storage[key] = String(value);
    },
    removeItem: (key) => {
      delete storage[key];
    },
  };
}

function loadRuntime() {
  global.window = global;
  global.localStorage = createMemoryStorage();
  require(path.join(ROOT, "poker-engine.js"));
  require(path.join(ROOT, "memory-store.js"));
  require(path.join(ROOT, "quality-classifier.js"));
  require(path.join(ROOT, "hand-schema.js"));
  require(path.join(ROOT, "report-builder.js"));
  require(path.join(ROOT, "llm-adapter.js"));
  require(path.join(ROOT, "hand-parser.js"));

  global.DPHandParser.configure({
    defaultHand: {
      heroPosition: "CO",
      heroCards: ["A♠", "Q♠"],
      stack: "100积分",
      pot: "18积分",
      board: ["Q♥", "7♦", "2♣"],
      villainPosition: "BTN",
      villainStyle: "未知",
      actions: [],
      report: { title: "默认报告" },
    },
  });
}

function findLatestExport() {
  const exportsDir = path.join(ROOT, "exports");
  if (!fs.existsSync(exportsDir)) return "";
  return fs
    .readdirSync(exportsDir)
    .filter((name) => name.includes("llm-doc-eval") && name.endsWith(".json"))
    .map((name) => path.join(exportsDir, name))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || "";
}

function readRawInputs(filePath) {
  const jsonPath = filePath || findLatestExport();
  if (!jsonPath) throw new Error("NO_EXPORT_JSON_FOUND");
  const data = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  const records = Array.isArray(data.records) ? data.records : [];
  return {
    filePath: jsonPath,
    rawInputs: records.map((record) => String(record.rawInput || "")).filter(Boolean),
  };
}

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function measure(rawText) {
  const hand = global.DPHandParser.parseHandInput(rawText);
  const request = global.DPLLMAdapter.createParseRequest(rawText, hand, { inputType: "text" });
  const messages = global.DPLLMAdapter.createPromptMessages(request);
  return {
    rawChars: rawText.length,
    requestChars: JSON.stringify(request).length,
    systemChars: messages[0]?.content?.length || 0,
    userChars: messages[1]?.content?.length || 0,
    messageChars: messages.reduce((sum, message) => sum + String(message.content || "").length, 0),
  };
}

function main() {
  loadRuntime();
  const limitArg = process.argv.find((arg) => arg.startsWith("--limit="));
  const limit = limitArg ? Number(limitArg.split("=")[1]) : 20;
  const fileArg = process.argv.find((arg) => !arg.startsWith("--") && arg.endsWith(".json"));
  const { filePath, rawInputs } = readRawInputs(fileArg);
  const selected = rawInputs.slice(0, Number.isFinite(limit) && limit > 0 ? limit : rawInputs.length);
  const rows = selected.map(measure);
  const messageChars = rows.map((row) => row.messageChars);
  const summary = {
    filePath,
    promptVersion: global.DPLLMAdapter.promptVersion,
    total: selected.length,
    avgMessageChars: Math.round(average(messageChars)),
    minMessageChars: messageChars.length ? Math.min(...messageChars) : 0,
    maxMessageChars: messageChars.length ? Math.max(...messageChars) : 0,
    avgRequestChars: Math.round(average(rows.map((row) => row.requestChars))),
    avgRawChars: Math.round(average(rows.map((row) => row.rawChars))),
  };
  console.log(JSON.stringify({ summary, rows }, null, 2));
}

main();
