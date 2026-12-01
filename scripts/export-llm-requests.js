const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");

function loadRuntime() {
  global.window = global;
  require(path.join(ROOT, "poker-engine.js"));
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
      pot: "18.5积分",
      board: ["Q♥", "7♦", "2♣"],
      villainPosition: "BTN",
      villainStyle: "偏激进",
      heroState: {
        level: 3,
        label: "3状态｜尚佳",
        note: "状态尚佳，形象偏正面，打法以标准路线为主。",
      },
      actions: [],
      report: { title: "默认报告" },
    },
  });
}

function readDocxText(filePath) {
  const script = `
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead('${filePath.replaceAll("'", "''")}')
$entry = $zip.GetEntry('word/document.xml')
$reader = New-Object System.IO.StreamReader($entry.Open())
$xml = [xml]$reader.ReadToEnd()
$reader.Close()
$zip.Dispose()
$ns = New-Object System.Xml.XmlNamespaceManager($xml.NameTable)
$ns.AddNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main')
$paras = $xml.SelectNodes('//w:p', $ns)
foreach ($p in $paras) {
  $texts = $p.SelectNodes('.//w:t', $ns) | ForEach-Object { $_.'#text' }
  if ($texts) { [string]::Join('', $texts) }
}
`;
  return execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" });
}

function readInputFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".docx") return readDocxText(filePath);
  return fs.readFileSync(filePath, "utf8");
}

function normalizeInputText(text) {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+$/gm, "")
    .trim();
}

function splitByMarkers(text) {
  const chunks = [];
  let current = [];
  const markerPattern = /^\s*(?:#{1,6}\s*)?(?:第?\s*\d+\s*[手、.．:：]|牌局\s*\d+|Hand\s*\d+|No\.\s*\d+)/i;

  text.split("\n").forEach((line) => {
    if (markerPattern.test(line) && current.join("\n").trim()) {
      chunks.push(current.join("\n").trim());
      current = [line.replace(markerPattern, "").trim()];
      return;
    }
    current.push(line);
  });

  if (current.join("\n").trim()) chunks.push(current.join("\n").trim());
  return chunks.filter(Boolean);
}

function looksLikeHand(text) {
  const value = String(text || "").trim();
  const evidence = [
    /[♠♥♦♣]/.test(value),
    /\b(BTN|CO|HJ|UTG|SB|BB|MP|LJ)\b/i.test(value),
    /\d+\s*\/\s*\d+|\d+\s*(?:分|积分)/.test(value),
    /(翻牌|转牌|河牌|flop|turn|river)/i.test(value),
    /(call|raise|check|fold|3bet|4bet|all\s*in|open|limp|overbet|donk|全下|跟|加注|下注|开到|开池|过牌|弃牌)/i.test(value),
    /(问题|想知道|复盘|应该|能不能|是不是)/.test(value),
  ].filter(Boolean).length;
  return value.length >= 60 ? evidence >= 2 : evidence >= 3;
}

function cleanHandChunk(text) {
  return String(text || "")
    .replace(
      /\n\s*(?:\u573a\u666f\u8986\u76d6\u6838\u5bf9|\u8981\u6c42\s*\n\s*\u5bf9\u5e94\u724c\u5c40|\u6df1\u7b79\u7801\u5927\u5e95\u6c60\s+\d+\u624b|\u7c7b\u522b\u7edf\u8ba1)[\s\S]*$/u,
      ""
    )
    .trim();
}

function splitHands(rawText) {
  const text = normalizeInputText(rawText);
  if (!text) return [];

  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => cleanHandChunk(typeof item === "string" ? item : item.input || item.rawText || ""))
        .filter(Boolean);
    }
  } catch {
    // Plain text input is the common path.
  }

  const markerChunks = splitByMarkers(text).map(cleanHandChunk).filter((item) => item && looksLikeHand(item));
  if (markerChunks.length > 1) return markerChunks;

  const blankChunks = text
    .split(/\n{2,}/)
    .map((item) => cleanHandChunk(item.trim()))
    .filter((item) => item.length > 20 && looksLikeHand(item));
  if (blankChunks.length > 1) return blankChunks;

  return [cleanHandChunk(text)];
}

function pickRecord(hand, index) {
  const draft = hand.llmDraft || {};
  const request = draft.request || {};
  const response = draft.response || {};
  const quality = response.quality || hand.schema?.quality || {};
  const messages = draft.messages || [];
  return {
    id: `hand-${String(index + 1).padStart(3, "0")}`,
    status: draft.status || "unknown",
    parserMode: hand.parserMode || "lightweight",
    rawInput: hand.rawText || "",
    prompt: {
      adapterVersion: draft.adapterVersion || global.DPLLMAdapter?.adapterVersion || "",
      promptVersion: draft.promptVersion || global.DPLLMAdapter?.promptVersion || "",
      messageCount: messages.length,
      systemPrompt: messages.find((item) => item.role === "system")?.content || "",
      userPrompt: messages.find((item) => item.role === "user")?.content || "",
    },
    request,
    response,
    validation: draft.validation || null,
    summary: {
      hero: `${hand.heroPosition || ""} ${(hand.heroCards || []).join("")}`.trim(),
      villain: `${hand.villainPosition || ""} ${hand.villainName || ""}`.trim(),
      board: [...(hand.board || []), hand.turn, hand.river].filter(Boolean),
      focusStreet: hand.focusStreet || "",
      focusBet: hand.focusBet || "",
      needsClarification: Boolean(quality.needsClarification),
      clarificationQuestions: quality.clarificationQuestions || [],
      hasOpponentProfileContext: Boolean(request.memoryContext?.opponentProfile),
      hasLightweightParse: Boolean(request.lightweightParse),
      constraints: request.constraints || {},
    },
  };
}

function summarize(records) {
  const counts = records.reduce(
    (memo, record) => {
      memo[record.status] = (memo[record.status] || 0) + 1;
      if (record.summary.needsClarification) memo.needsClarification += 1;
      if (record.summary.hasOpponentProfileContext) memo.withOpponentProfile += 1;
      if (record.prompt.systemPrompt.includes("out_of_scope")) memo.withOutOfScopeRule += 1;
      if (record.prompt.systemPrompt.includes("JSON")) memo.withJsonOnlyRule += 1;
      return memo;
    },
    { needsClarification: 0, withOpponentProfile: 0, withOutOfScopeRule: 0, withJsonOnlyRule: 0 },
  );

  return {
    total: records.length,
    ready: counts.ready || 0,
    needsClarification: counts.needs_clarification || counts.needsClarification || 0,
    withOpponentProfile: counts.withOpponentProfile,
    withOutOfScopeRule: counts.withOutOfScopeRule,
    withJsonOnlyRule: counts.withJsonOnlyRule,
    promptVersion: global.DPLLMAdapter?.promptVersion || "",
    adapterVersion: global.DPLLMAdapter?.adapterVersion || "",
  };
}

function renderMarkdown(sourceFile, summary, records) {
  const lines = [
    "# 大模型请求样本报告",
    "",
    `- 来源文件：${sourceFile}`,
    `- 总手数：${summary.total}`,
    `- 可直接生成草稿：${summary.ready}`,
    `- 需要追问：${summary.needsClarification}`,
    `- 含数据库画像上下文：${summary.withOpponentProfile}`,
    `- 含越界拒答规则：${summary.withOutOfScopeRule}/${summary.total}`,
    `- 含JSON-only规则：${summary.withJsonOnlyRule}/${summary.total}`,
    `- Prompt版本：${summary.promptVersion}`,
    `- Adapter版本：${summary.adapterVersion}`,
    "",
    "## 需要追问的牌局",
    "",
  ];

  const needsClarification = records.filter((record) => record.summary.needsClarification);
  if (!needsClarification.length) {
    lines.push("暂无。");
  } else {
    needsClarification.forEach((record) => {
      lines.push(`### ${record.id}`);
      record.summary.clarificationQuestions.forEach((question) => {
        lines.push(`- ${question}`);
      });
      lines.push("");
    });
  }

  lines.push("", "## 全部请求摘要", "");
  records.forEach((record) => {
    lines.push(`### ${record.id}`);
    lines.push(`- 状态：${record.status}`);
    lines.push(`- Hero：${record.summary.hero || "未识别"}`);
    lines.push(`- 对手：${record.summary.villain || "未识别"}`);
    lines.push(`- 公共牌：${record.summary.board.join(" ") || "未识别"}`);
    lines.push(`- 重点街：${record.summary.focusStreet || "未识别"}`);
    lines.push(`- 数据库画像上下文：${record.summary.hasOpponentProfileContext ? "有" : "无"}`);
    lines.push(`- 追问：${record.summary.clarificationQuestions.join("；") || "无"}`);
    lines.push("");
  });

  return lines.join("\n");
}

function main() {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error("用法：node scripts/export-llm-requests.js <牌局文件.txt|.md|.json|.docx>");
    process.exit(1);
  }

  const resolvedInput = path.resolve(process.cwd(), inputPath);
  loadRuntime();

  const hands = splitHands(readInputFile(resolvedInput));
  const records = hands.map((input, index) => pickRecord(global.DPHandParser.parseHandInput(input), index));
  const summary = summarize(records);
  const timestamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
  const outputDir = path.join(ROOT, "exports");
  fs.mkdirSync(outputDir, { recursive: true });

  const baseName = `${path.basename(resolvedInput, path.extname(resolvedInput))}-${timestamp}`;
  const jsonPath = path.join(outputDir, `${baseName}.llm-requests.json`);
  const mdPath = path.join(outputDir, `${baseName}.llm-report.md`);

  fs.writeFileSync(jsonPath, JSON.stringify({ sourceFile: resolvedInput, summary, records }, null, 2), "utf8");
  fs.writeFileSync(mdPath, renderMarkdown(resolvedInput, summary, records), "utf8");

  console.log(JSON.stringify({ sourceFile: resolvedInput, summary, jsonPath, mdPath }, null, 2));
}

main();
