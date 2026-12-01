const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "www");

const files = [
  "index.html",
  "styles.css",
  "poker-engine.js",
  "news-store.js",
  "memory-store.js",
  "feedback-store.js",
  "street-semantics.js",
  "review-version.js",
  "poker-vocabulary.js",
  "facts-audit.js",
  "quality-classifier.js",
  "hand-schema.js",
  "report-builder.js",
  "llm-adapter.js",
  "hand-parser.js",
  "hand-fixtures.js",
  "app.js",
  "quality-suite.js",
  "news-admin.html",
  "news-admin.css",
  "news-admin.js",
  "review-admin.html",
  "review-admin.css",
  "review-admin.js",
];

function resetOutputDir() {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
}

function copyFile(file) {
  const from = path.join(root, file);
  const to = path.join(outDir, file);

  if (!fs.existsSync(from)) {
    throw new Error(`Missing web asset: ${file}`);
  }

  fs.copyFileSync(from, to);
}

resetOutputDir();
files.forEach(copyFile);

console.log(`Prepared ${files.length} web assets in ${path.relative(root, outDir)}`);
