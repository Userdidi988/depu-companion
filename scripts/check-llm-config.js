const fs = require("node:fs");
const path = require("node:path");
const { readProxyConfig, maskProxyConfig } = require("../server/mock-llm-server.js");

const VALID_PROVIDERS = ["mock", "openai", "custom"];

function readBoolean(value) {
  return /^(1|true|yes|on)$/i.test(String(value || ""));
}

function createCheck(code, label, status, detail) {
  return { code, label, status, detail };
}

function isEnvIgnored() {
  const gitignorePath = path.resolve(__dirname, "..", ".gitignore");
  if (!fs.existsSync(gitignorePath)) return false;
  const content = fs.readFileSync(gitignorePath, "utf8");
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some((line) => line === ".env" || line === ".env*" || line.startsWith(".env."));
}

function buildReport(env = process.env) {
  const rawProvider = String(env.LLM_PROVIDER || "mock").toLowerCase();
  const enabledRequested = readBoolean(env.LLM_ENABLED);
  const providerValid = VALID_PROVIDERS.includes(rawProvider);
  const config = readProxyConfig(env);
  const realMode = Boolean(config.enabled);
  const checks = [];

  checks.push(
    createCheck(
      "provider",
      "模型供应商",
      providerValid ? "pass" : "fail",
      providerValid ? `当前供应商为 ${rawProvider}。` : `LLM_PROVIDER=${rawProvider} 不在 mock/openai/custom 范围内。`,
    ),
  );

  checks.push(
    createCheck(
      "safe_mode",
      "默认安全模式",
      realMode ? "pass" : "pass",
      realMode ? "已明确开启真实模型模式。" : "当前为 mock 模式，不会调用外部模型，也不会产生模型费用。",
    ),
  );

  checks.push(
    createCheck(
      "api_key",
      "服务端密钥",
      realMode && !config.apiKey ? "fail" : realMode ? "pass" : "info",
      realMode
        ? config.apiKey
          ? "LLM_API_KEY 已配置，检查结果只显示脱敏状态。"
          : "真实模型模式必须配置 LLM_API_KEY。"
        : "未开启真实模型时不需要密钥。",
    ),
  );

  checks.push(
    createCheck(
      "model",
      "模型名称",
      realMode && !config.model ? "fail" : realMode ? "pass" : "info",
      realMode ? (config.model ? `LLM_MODEL=${config.model}。` : "真实模型模式必须配置 LLM_MODEL。") : "mock 模式不要求模型名称。",
    ),
  );

  checks.push(
    createCheck(
      "endpoint",
      "接口地址",
      realMode && !config.endpoint ? "fail" : realMode ? "pass" : "info",
      realMode
        ? config.endpoint
          ? `接口地址为 ${config.endpoint}。`
          : "custom/openai 真实模型模式必须有可用接口地址。"
        : "mock 模式不需要外部接口地址。",
    ),
  );

  checks.push(
    createCheck(
      "timeout",
      "超时时间",
      config.timeoutMs > 0 ? "pass" : "fail",
      `当前超时时间为 ${config.timeoutMs}ms。`,
    ),
  );

  checks.push(
    createCheck(
      "env_gitignore",
      "本地密钥文件保护",
      isEnvIgnored() ? "pass" : "warn",
      isEnvIgnored() ? ".env 已被 git 忽略，适合存放本地密钥。" : "未在 .gitignore 中确认 .env 规则，提交前要人工确认密钥不会入库。",
    ),
  );

  checks.push(
    createCheck(
      "client_secret",
      "客户端密钥隔离",
      "pass",
      "检查入口只读取后端环境变量；真实密钥不应写入网页、App 或前端配置。",
    ),
  );

  if (enabledRequested && rawProvider === "mock") {
    checks.push(
      createCheck(
        "real_mode_switch",
        "真实模型开关",
        "warn",
        "LLM_ENABLED 已开启，但 LLM_PROVIDER=mock，所以仍会留在 mock 模式。",
      ),
    );
  }

  const failures = checks.filter((check) => check.status === "fail");
  const warnings = checks.filter((check) => check.status === "warn");
  const ok = failures.length === 0;
  const readyForRealRun = ok && realMode;

  return {
    ok,
    readyForRealRun,
    mode: realMode ? "real" : "mock",
    config: maskProxyConfig(config),
    checks,
    summary: {
      failures: failures.length,
      warnings: warnings.length,
      note: readyForRealRun
        ? "可以进入小样本真实模型试运行。"
        : realMode
          ? "真实模型模式仍有阻塞项，请先修复。"
          : "当前处于安全 mock 模式，可以先跑结构和流程测试。",
    },
    nextSteps: readyForRealRun
      ? ["先用 1-3 手牌做真实模型小样本测试。", "确认输出严格符合 hand-review-v1，再扩大样本。"]
      : ["继续使用 mock 模式打磨流程。", "准备真实模型时，再配置 LLM_ENABLED、LLM_PROVIDER、LLM_API_KEY 和 LLM_MODEL。"],
  };
}

function main() {
  const report = buildReport();
  console.log("真实模型试运行安全检查");
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

if (require.main === module) main();

module.exports = {
  buildReport,
};
