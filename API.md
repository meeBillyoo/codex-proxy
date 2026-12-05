# Codex Proxy API

[Documentation index](docs/README.md) · [Configuration (中文)](docs/CONFIGURATION.md) · [中文](API_CN.md)

This is a reference for the main endpoints, not a complete OpenAPI schema. See `src/http/routes/`, `src/http/admin/` and the corresponding tests for request/response details.

## Authentication

External proxy clients should send `Authorization: Bearer <PROXY_API_KEY>`. Anthropic and Gemini clients may use `x-api-key` or `x-goog-api-key` with the same environment-provided secret.

The Dashboard uses an HttpOnly session cookie after login. Ordinary management routes also accept a valid Bearer key. Health, the login page and login-state endpoints do not require an existing session; login itself still validates the key. Do not use a Dashboard cookie as a long-lived integration credential. The `official-agent` API independently requires Bearer authentication.

## Protocol endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/v1/chat/completions` | OpenAI Chat Completions |
| POST | `/v1/responses` | Codex Responses HTTP requests; streaming output uses SSE |
| GET (Upgrade) | `/v1/responses` | Client WebSocket connection using `response.create` frames |
| POST | `/v1/responses/review` | Responses request marked as a review subagent |
| POST | `/v1/responses/compact` | Codex compact |
| POST | `/v1/messages` | Anthropic Messages |
| POST | `/v1/messages/count_tokens` | Local token estimate |
| POST | `/v1beta/models/:modelAction` | Gemini generate/stream content |
| POST | `/v1/images/generations` | OpenAI Images-compatible generation |
| GET | `/v1/models` | Model list |
| GET | `/v1/models/catalog` | Full model metadata |
| GET | `/v1/models/:modelId` | One model |
| GET | `/v1/models/:modelId/info` | Extended model information |
| GET | `/v1beta/models` | Gemini model list |
| GET | `/v1/dashboard/billing/subscription` | OpenAI-compatible subscription/quota view |
| GET | `/v1/dashboard/billing/usage` | Virtual usage view, not an actual billing statement |

Unprefixed aliases: `POST /responses`, `/responses/review`, `/responses/compact` and `/images/generations` behave exactly like their `/v1/` counterparts (some Codex clients omit the prefix). `/api/v2/auth/login` and `/api/v2/app/version` are removed legacy endpoints and always return HTTP 410.

### Concurrency, queues and stream failures

The shared account handler defaults to 6 running requests and 8 queued requests. FIFO waiting is limited to 180 seconds, excluding upstream execution time. A full queue or expired wait returns HTTP 503 with `account_queue_full` or `account_queue_timeout`, plus `Retry-After: 5` and `X-Codex-Proxy-Error-Code`. Responses SSE uses the corresponding `response.failed` error code. Clients must inspect stream errors and terminal events rather than treating HTTP 200 as completed generation.

Upstream WebSocket and client-facing WebSocket are separate layers. `CODEX_PROXY_DISABLE_WS=1` disables upstream WS: full-history requests can use HTTP SSE, while explicit `previous_response_id` continuation fails closed instead of silently dropping context. See [configuration](docs/CONFIGURATION.md).

## CLI account endpoints

| Method | Path | Description |
|---|---|---|
| GET | `/auth/status` | CLI authentication status and auth-file path |
| GET | `/auth/account` | Current CLI account, quota, and usage without credentials |
| POST | `/auth/reload` | Reread the current OS user's Codex CLI auth file |

There are no login, logout, import, deletion, rotation, provider-key, client-key, or token-refresh APIs. Use `codex login` and `codex logout` as the same OS user that runs the service.

## Codex App Server sessions

When `official_agent.enabled` is enabled, the session API provides multiple independent conversations. Different sessions can run concurrently; turns within the same session remain ordered.

| Method | Path | Description |
|---|---|---|
| POST | `/official-agent/sessions` | Create a session and return its `sessionId` and upstream `threadId` |
| GET | `/official-agent/sessions` | List sessions held by this process |
| GET | `/official-agent/sessions/:sessionId` | Get session status and active turn |
| DELETE | `/official-agent/sessions/:sessionId` | Interrupt its active turn, archive the upstream thread, and delete the local session |
| POST | `/official-agent/sessions/:sessionId/turns` | Start an SSE turn in a session |
| POST | `/official-agent/sessions/:sessionId/turns/:turnId/cancel` | Interrupt the active turn |

All endpoints require `Authorization: Bearer <PROXY_API_KEY>`. Sessions are held in memory and must be recreated after a server restart.

The default limit is 50 sessions (`official_agent.max_sessions`). Idle sessions are automatically archived and removed after 24 hours without activity (`official_agent.session_idle_ttl_hours`); running sessions are never removed mid-turn. A cancel request received before the upstream `turnId` is known is acknowledged with HTTP 202 and applied as soon as `turn/start` returns. Disconnecting an SSE client also requests cancellation of the upstream turn. If the App Server does not implement `thread/archive`, local cleanup still completes and the delete response reports `archived: false`.

The turn stream first emits `official_agent.turn_started` with the local `sessionId` and `turnId`. Use that local `turnId` with the cancel endpoint; the later `official_agent.result` event contains the App Server's upstream result.

## Dashboard and operations

| Method | Path | Description |
|---|---|---|
| POST | `/auth/dashboard-login` | Sign in with `PROXY_API_KEY` |
| POST | `/auth/dashboard-logout` | Remove the Dashboard session |
| GET | `/auth/dashboard-status` | Dashboard session status |
| GET | `/health` | Service and current-account status |
| GET/POST | `/admin/general-settings` | Non-sensitive runtime settings |
| GET | `/admin/api-config` | Current proxy API key; requires a Dashboard session or valid Bearer key |
| GET/POST | `/admin/quota-settings` | Quota refresh and warning settings |
| GET | `/admin/usage-stats/summary` | Usage summary |
| GET | `/admin/usage-stats/history` | Usage history |
| GET | `/admin/logs` | Request logs |
| GET | `/admin/error-logs` | Error logs |

The service does not return CLI access, refresh or ID tokens. `/admin/api-config` is an explicit proxy-key disclosure endpoint: after Dashboard-session or valid Bearer authentication it returns `PROXY_API_KEY` for the API setup page, with `Cache-Control: no-store`. Do not log that response body.

### Additional management endpoints

| Method | Path | Description |
|---|---|---|
| GET | `/auth/reset-credits` | Remaining Codex reset credits for the current account |
| GET | `/admin/error-logs/count` | Unread/total error counts for the Dashboard badge |
| GET | `/admin/error-logs/raw` | Raw JSONL error log download |
| POST | `/admin/error-logs/seen` | Mark errors as read |
| POST | `/admin/error-logs/report` | Build a redacted report bundle for issue filing |
| GET | `/admin/logs/state` / `/admin/logs/:id` | Request-log capture state / one record |
| POST | `/admin/logs/state` / `/admin/logs/clear` | Enable, pause or clear in-memory request logs |
| GET/POST | `/admin/ollama-settings` | Ollama bridge settings; `GET /admin/ollama-status` reports the listener |
| POST | `/admin/refresh-models` | Refresh the model catalog from upstream now |
| POST | `/admin/test-connection` | Run auth, network and upstream connectivity checks |
| GET | `/admin/update-status` | Proxy and Codex fingerprint update status |
| POST | `/admin/check-update` / `/admin/apply-update` | Check for / apply a proxy update (see the self-update caveat in [Maintenance](docs/MAINTENANCE.md)) |
| GET | `/debug/fingerprint`, `/debug/diagnostics` | Client fingerprint and runtime diagnostics; with `NODE_ENV=production` only from localhost |
| GET | `/debug/models` | Model-store internals |

### Optional Ollama bridge

When `ollama.enabled` is on, a separate listener (default `127.0.0.1:11434`) serves `GET /api/version`, `GET /api/tags`, `POST /api/show`, `POST /api/chat`, and forwards `/v1/*` to the main proxy. It does not require `PROXY_API_KEY` from clients and must not be exposed without network-level access control.

### Additional official-agent endpoints

`GET /official-agent/apps`, `POST /official-agent/threads` and `POST /official-agent/threads/:threadId/turns` expose the App Server's app list and raw thread API, with the same Bearer authentication as the session API.
