const { createServer, readProxyConfig } = require("./mock-llm-server.js");

const DEFAULT_PORT = Number(process.env.PORT || 8787);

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

module.exports = require("./mock-llm-server.js");
