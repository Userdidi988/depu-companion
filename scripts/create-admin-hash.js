const crypto = require("node:crypto");
const fs = require("node:fs");

const envPath = ".env";
if (!fs.existsSync(envPath)) {
  console.error("找不到 .env 文件。请先配置 ADMIN_PASSWORD。");
  process.exit(1);
}

const values = {};
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const separator = trimmed.indexOf("=");
  if (separator < 1) continue;
  values[trimmed.slice(0, separator)] = trimmed.slice(separator + 1).replace(/^['"]|['"]$/g, "");
}

if (!values.ADMIN_PASSWORD) {
  console.error(".env 中没有 ADMIN_PASSWORD，无法生成哈希。");
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString("hex");
const hash = crypto.scryptSync(values.ADMIN_PASSWORD, salt, 32).toString("hex");
console.log("请把下面两行加入 .env，并删除原来的 ADMIN_PASSWORD 行：");
console.log(`ADMIN_PASSWORD_HASH=${hash}`);
console.log(`ADMIN_PASSWORD_SALT=${salt}`);
console.log("密码本身没有被打印。转换完成后，建议重启服务并再次登录测试。");
