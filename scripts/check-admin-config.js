const fs = require("node:fs");

const envPath = ".env";
if (!fs.existsSync(envPath)) {
  console.log(JSON.stringify({ ok: false, error: "缺少 .env 文件" }, null, 2));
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

const password = values.ADMIN_PASSWORD || "";
const output = {
  ok: true,
  username: values.ADMIN_USERNAME || "未设置，将使用默认账号 admin",
  passwordConfigured: Boolean(password || (values.ADMIN_PASSWORD_HASH && values.ADMIN_PASSWORD_SALT)),
  passwordLength: password.length,
  hashConfigured: Boolean(values.ADMIN_PASSWORD_HASH),
  saltConfigured: Boolean(values.ADMIN_PASSWORD_SALT),
  cookieSecure: values.ADMIN_COOKIE_SECURE || "未设置",
  webOrigin: values.WEB_ORIGIN || "未设置",
};
console.log(JSON.stringify(output, null, 2));
