# Codex Proxy API

[文档索引](docs/README.md) · [配置说明](docs/CONFIGURATION.md) · [English](API.md)

本文是主要接口的维护速查，不是完整 OpenAPI schema。请求/响应细节以 `src/http/routes/`、`src/http/admin/` 和对应测试为准。

## 鉴权

外部代理客户端使用以下请求头：

```http
Authorization: Bearer <PROXY_API_KEY>
```

Anthropic 和 Gemini 客户端也可分别使用 `x-api-key`、`x-goog-api-key`，值仍为同一个 `PROXY_API_KEY`。

Dashboard 登录后使用 HttpOnly session cookie；普通管理接口也接受正确的 Bearer Key。`/health`、登录页与登录状态等入口无需预先持有 session，但登录本身仍校验 Key。不要把 Dashboard cookie 作为外部集成的长期凭据；`official-agent` 接口单独要求 Bearer Key。

## 协议接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/v1/chat/completions` | OpenAI Chat Completions，支持流式和非流式 |
| POST | `/v1/responses` | Codex Responses HTTP 请求；流式响应为 SSE |
| GET (Upgrade) | `/v1/responses` | 客户端 WebSocket 连接，使用 `response.create` 帧发起请求 |
| POST | `/v1/responses/review` | 带 review 子代理标记的 Responses 请求 |
| POST | `/v1/responses/compact` | Codex compact |
| POST | `/v1/messages` | Anthropic Messages |
| POST | `/v1/messages/count_tokens` | 本地 token 数量估算 |
| POST | `/v1beta/models/:modelAction` | Gemini `generateContent` / `streamGenerateContent` |
| POST | `/v1/images/generations` | OpenAI Images 兼容接口 |
| GET | `/v1/models` | OpenAI 模型列表 |
| GET | `/v1/models/catalog` | 完整模型元数据 |
| GET | `/v1/models/:modelId` | 单个模型 |
| GET | `/v1/models/:modelId/info` | 单个模型扩展信息 |
| GET | `/v1beta/models` | Gemini 模型列表 |
| GET | `/v1/dashboard/billing/subscription` | OpenAI 兼容订阅/额度展示 |
| GET | `/v1/dashboard/billing/usage` | 虚拟用量展示，不是真实结算账单 |

无前缀别名：`POST /responses`、`/responses/review`、`/responses/compact` 和 `/images/generations` 与对应的 `/v1/` 路径行为完全相同（部分 Codex 客户端会省略前缀）。`/api/v2/auth/login` 和 `/api/v2/app/version` 是已移除的旧接口，固定返回 HTTP 410。

### 并发、排队与流式错误

共享账号处理器默认最多 6 个运行请求、8 个等待请求；FIFO 等待上限为 180 秒，不含上游执行时间。队列满与等待超时返回 HTTP 503，错误码分别为 `account_queue_full`、`account_queue_timeout`，并携带 `Retry-After: 5` 和 `X-Codex-Proxy-Error-Code`；Responses SSE 中使用对应的 `response.failed` 错误码。客户端还需检查流内错误与终止事件，不能把 HTTP 200 当作生成完成。

上游 WebSocket 与客户端接入 WebSocket 是两个层次。`CODEX_PROXY_DISABLE_WS=1` 禁用上游 WS；完整历史请求可走 HTTP SSE，显式 `previous_response_id` 续链则失败关闭，不静默丢弃上下文。配置说明见[配置文档](docs/CONFIGURATION.md)。

## CLI 账号接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/auth/status` | 当前 CLI 认证状态和认证文件路径 |
| GET | `/auth/account` | 当前 CLI 账号、状态、额度和用量；不返回凭据 |
| POST | `/auth/reload` | 重新读取当前系统用户的 Codex CLI `auth.json` |

本服务没有登录、退出、导入、删除、轮换或 token 刷新接口。请在运行服务的同一系统用户下使用 `codex login` / `codex logout`。

## Codex App Server 会话接口

启用 `official_agent.enabled` 后，可通过以下接口管理多个独立对话。不同 session 可以并行执行，同一个 session 内的 turn 仍按顺序执行。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/official-agent/sessions` | 创建 session，并返回 `sessionId` 与上游 `threadId` |
| GET | `/official-agent/sessions` | 列出当前进程维护的 session |
| GET | `/official-agent/sessions/:sessionId` | 查询 session 状态和当前 turn |
| DELETE | `/official-agent/sessions/:sessionId` | 中断运行中的 turn、归档上游 thread 并删除本地 session |
| POST | `/official-agent/sessions/:sessionId/turns` | 在指定 session 中发起 SSE turn |
| POST | `/official-agent/sessions/:sessionId/turns/:turnId/cancel` | 中断指定的运行中 turn |

所有接口都需要 `Authorization: Bearer <PROXY_API_KEY>`。session 是进程内状态，服务重启后需要重新创建。

默认最多保留 50 个 session（`official_agent.max_sessions`）。session 连续 24 小时无活动后会自动归档上游 thread 并清理（`official_agent.session_idle_ttl_hours`）；运行中的 turn 不会被中途清理。若取消请求到达时上游 `turnId` 尚未返回，接口返回 HTTP 202，拿到 `turnId` 后会自动发送中断。SSE 客户端断开也会自动请求取消上游 turn。如果 App Server 不支持 `thread/archive`，本地 session 仍会清理，删除响应中的 `archived` 会为 `false`。

turn 的 SSE 流首先发送 `official_agent.turn_started`，其中包含本地 `sessionId` 和 `turnId`。取消接口使用这个本地 `turnId`；后续 `official_agent.result` 事件则包含 App Server 返回的上游结果。

## Dashboard 与运维

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/auth/dashboard-login` | 使用 `PROXY_API_KEY` 登录 Dashboard |
| POST | `/auth/dashboard-logout` | 删除 Dashboard session |
| GET | `/auth/dashboard-status` | Dashboard session 状态 |
| GET | `/health` | 服务与当前账号状态 |
| GET/POST | `/admin/general-settings` | 非敏感运行设置 |
| GET | `/admin/api-config` | 当前代理 API Key；需 Dashboard session 或正确的 Bearer Key |
| GET/POST | `/admin/quota-settings` | 额度刷新和预警设置 |
| GET | `/admin/usage-stats/summary` | 用量汇总 |
| GET | `/admin/usage-stats/history` | 用量历史 |
| GET | `/admin/logs` | 请求日志 |
| GET | `/admin/error-logs` | 错误日志 |

接口不会返回 CLI access token、refresh token 或 ID token。`/admin/api-config` 是明确的代理 Key 返回入口：通过 Dashboard session 或正确的 Bearer Key 鉴权后，返回当前 `PROXY_API_KEY`，供接口页展示和连通性测试，响应带 `Cache-Control: no-store`。不要记录该响应正文。

### 其他管理接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/auth/reset-credits` | 当前账号剩余的 Codex 重置次数 |
| GET | `/admin/error-logs/count` | Dashboard 角标用的未读/总错误数 |
| GET | `/admin/error-logs/raw` | 下载原始 JSONL 错误日志 |
| POST | `/admin/error-logs/seen` | 标记错误已读 |
| POST | `/admin/error-logs/report` | 生成脱敏的问题报告包 |
| GET | `/admin/logs/state` / `/admin/logs/:id` | 请求日志采集状态 / 单条记录 |
| POST | `/admin/logs/state` / `/admin/logs/clear` | 开启、暂停或清空内存请求日志 |
| GET/POST | `/admin/ollama-settings` | Ollama bridge 设置；`GET /admin/ollama-status` 返回监听状态 |
| POST | `/admin/refresh-models` | 立即从上游刷新模型目录 |
| POST | `/admin/test-connection` | 运行认证、网络和上游连通性检查 |
| GET | `/admin/update-status` | 代理与 Codex 指纹的更新状态 |
| POST | `/admin/check-update` / `/admin/apply-update` | 检查 / 应用代理更新（自更新限制见[维护指南](docs/MAINTENANCE.md)） |
| GET | `/debug/fingerprint`、`/debug/diagnostics` | 客户端指纹与运行诊断；`NODE_ENV=production` 时只允许 localhost 访问 |
| GET | `/debug/models` | 模型存储内部状态 |

### 可选 Ollama bridge

开启 `ollama.enabled` 后会增加独立监听（默认 `127.0.0.1:11434`），提供 `GET /api/version`、`GET /api/tags`、`POST /api/show`、`POST /api/chat`，并把 `/v1/*` 转发到主代理。该入口不要求客户端携带 `PROXY_API_KEY`，没有网络层访问控制时不要对外暴露。

### 其他 official-agent 接口

`GET /official-agent/apps`、`POST /official-agent/threads` 和 `POST /official-agent/threads/:threadId/turns` 暴露 App Server 的应用列表和原始 thread 接口，鉴权与 session 接口相同（Bearer）。
