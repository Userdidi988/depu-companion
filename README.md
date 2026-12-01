# 德扑伴侣 / Depu Companion

一个基于自然语言和 AI 的德州扑克牌局复盘与资讯原型。
A Texas Hold'em hand review and news prototype powered by natural language and AI.

## 本地运行

需要 Node.js 22 或更高版本，以及用于提供静态网页的 HTTP 服务器。

1. 安装依赖：`npm install`。
2. 将 `.env.example` 复制为 `.env`，按需配置模型 API 和后台密码。不要提交真实密钥。
3. 启动后端：`npm run api:proxy`。
4. 在另一个终端启动静态服务，例如 `python -m http.server 8000 --bind 127.0.0.1`，然后访问 `http://127.0.0.1:8000/`。

资讯后台为 `/news-admin.html`，复盘后台为 `/review-admin.html`。模型与后台登录需要相应的环境配置。定时资讯采集默认启用，请根据使用环境检查 `server/news-sources.json` 与来源使用条款。

本项目是实验性原型，不是求解器；生成的复盘可能不准确，需要人工判断。部署至公网前应配置 HTTPS、身份认证、备份和访问控制。

## License

MIT，详见 [LICENSE](LICENSE)。第三方内容及资讯来源不因本项目许可证而获得授权。
