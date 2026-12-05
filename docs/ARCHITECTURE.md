# 架构说明

[文档索引](README.md) · [维护指南](MAINTENANCE.md) · [配置说明](CONFIGURATION.md)

codex-proxy 把本机 Codex CLI 账号可用的 Codex Responses API，转换成 OpenAI、Anthropic、Gemini 和 Ollama 兼容接口，并附带一个 Dashboard。本文说明后端分层、一次请求的路径和模块之间的依赖规则。文件级的定位表见 [维护指南](MAINTENANCE.md#3-代码地图)。

## 后端分层

```
src/
  index.ts        CLI 入口：启动重试、信号处理、退出
  app/            装配层：container（创建依赖）、http-app（挂载中间件和路由）、background（定时任务）、server（监听 HTTP/WS）
  config/         配置加载与校验、数据路径、客户端指纹、PROXY_API_KEY 比较
  http/
    middleware/   CORS、request-id、访问日志、错误处理、Dashboard 会话、请求日志采集、API Key 鉴权
    routes/       对外协议接口：chat、messages、gemini、responses(+compact、WebSocket)、images、models、billing、official-agent
    admin/        Dashboard 登录、静态页面和 /admin/*、/auth/*、/debug/* 管理接口
    pipeline/     所有协议共用的代理流程：入口、取账号槽位、上游尝试、重试、流式/非流式输出、用量与日志
  protocols/      每个协议一个目录：schema（Zod 类型）、request（→ Codex）、response（Codex →）、adapter（FormatAdapter）
    codex/        上游事件类型与提取
    responses/    原生 Responses 透传（输出去重、流错误）
    shared/       工具格式、元组 schema 等跨协议工具
  upstream/       Codex 后端：codex-api、SSE 解析、错误分类、限流头、cookie、推理重放缓存、ws/（连接池与持久连接）
  tls/            传输选择：原生 TLS 插件（native/）、curl、代理
  account/        单账号池：CLI 凭据、并发槽位与 FIFO 队列、额度刷新、用量统计
  models/         模型目录：内置目录、规范化、后台拉取、可路由模型解析
  observability/  日志器、开发文件日志、调试转储、请求日志与错误日志（request-log/）
  update/         更新检查和源码自更新
  integrations/   可选功能：ollama bridge、codex-app-server（official-agent 的上游）
  utils/          与业务无关的纯工具
```

前端在 `web/src/`：`app/`（应用壳、登录门、路由表）、`pages/`、`components/`（含 `ui/` 基础组件）、`hooks/`、`api/`、`lib/`（纯函数）、`i18n/locales/`、`theme/`。构建产物输出到 `public/`，由 `http/admin/web.ts` 提供。

## 启动

1. `src/index.ts` 调用 `startServer()`（`app/server.ts`）。
2. `createContainer()`（`app/container.ts`）加载配置、检查 `PROXY_API_KEY`、加载指纹和静态模型、初始化传输层，再创建 `AccountPool`、`CookieJar` 和 `UsageStatsStore`。账号失效时由 container 注册的回调清理 WS 连接池，`account/` 因此不依赖 `upstream/`。
3. `createHttpApp(container)` 按固定顺序挂载中间件和路由；`startBackgroundJobs()` 启动模型、额度和更新检查。
4. 监听 HTTP，并把 `/v1/responses` 的 Upgrade 请求交给 `responses-websocket.ts`。可选的 Ollama bridge 使用独立监听端口。

Lite 版入口 `scripts/portable/server-entry.ts` 复用同一个 `startServer()`。

## 一次协议请求

以 `POST /v1/chat/completions` 为例，messages、gemini、images 和 responses 的流程相同：

1. **中间件**：CORS → request-id → 访问日志 → Dashboard 会话 → 请求日志采集。路由上的 `apiKeyAuth` 校验 Bearer、`x-api-key` 或 `x-goog-api-key`。
2. **入口**（`http/pipeline/ingress.ts`）：取 request-id，写入口日志，合并默认工具。
3. **协议转换**（`protocols/openai/request.ts`）：Zod 校验请求，再转换成 Codex Responses 请求。
4. **共用代理流程**（`http/pipeline/proxy-handler.ts`）：
   - 从 `AccountPool` 获取并发槽位；槽位已满时进入 FIFO 队列，队列满或等待超时返回 503。
   - 组装会话上下文（previous_response_id、turn state、隐式续接）。
   - 调用 `upstream/codex-api.ts`：优先使用 WS 连接池，失败时按策略回退到 HTTP SSE。
   - 按错误分类决定是否重试，并处理限流头和额度。
5. **响应转换**：流式请求逐个把 Codex 事件交给 FormatAdapter（`protocols/<协议>/adapter.ts`），翻译成目标协议的 SSE；非流式请求先收集完整结果，再一次性翻译。
6. **收尾**：释放槽位，记录用量、请求日志和错误日志。

`/v1/responses` 走 `protocols/responses/passthrough.ts`，基本保持原生事件，只做去重、补全输出和统一流错误。

## 依赖规则

- 依赖方向：`app → http → protocols / upstream / account / models → config / observability / utils`。下层不 import 上层。
- `protocols/` 只做纯数据转换，不发网络请求，也不读写全局状态。
- `upstream/` 不认识任何下游协议；`account/` 不 import `upstream/ws`，跨层通知统一由 container 注入回调。
- `PROXY_API_KEY` 只在 `config/api-key.ts` 读取和比较（常量时间比较）。
- `web/` 只通过 HTTP 接口与后端通信；唯一例外是 `web/src/lib/host.ts` 复用 `src/utils/host.ts` 的纯函数。前端用到的接口形状写在 `web/src/types.ts` 和各 hook 中，改接口时要同步修改。
- 新增协议：在 `protocols/<名称>/` 写 schema、request、response 和 adapter，然后在 `http/routes/` 加一个调用 `handleProxyRequest` 的路由，并补 contract 测试。

## 测试布局

`tests/` 的目录结构与 `src/` 对应（`tests/unit/account`、`tests/unit/http/pipeline`、`tests/unit/protocols` 等），另有 `contract`、`integration`、`e2e`，以及需要真实账号的 `real`。前端测试和源码放在一起（`web/src/**/__tests__`），用 `npm run test:web` 运行。详见 [测试指南](../tests/README.md)。
