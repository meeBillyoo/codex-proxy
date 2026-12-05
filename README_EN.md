# Codex Proxy

[中文](README.md) · [Documentation index](docs/README.md) · [Architecture (中文)](docs/ARCHITECTURE.md) · [Maintenance guide (中文)](docs/MAINTENANCE.md) · [Configuration (中文)](docs/CONFIGURATION.md) · [API](API.md)

Codex Proxy exposes the Codex CLI account logged in by the current OS user through OpenAI-, Anthropic-, Gemini-, and Codex Responses-compatible APIs.

This build is intentionally single-account:

- Credentials are read only from `$CODEX_HOME/auth.json`, or `~/.codex/auth.json` by default.
- Login, refresh, and logout belong to the official Codex CLI. This service does not persist or refresh credentials.
- There is no account import, account pool, rotation, third-party provider key store, or client-key system.
- Every proxy endpoint and the dashboard login use `PROXY_API_KEY` from the process environment.

## Install and run

Node.js 24 and Codex CLI are required. Use the pinned development version in `.nvmrc` when reproducing issues. Run from the repository root:

```bash
codex login
```

```bash
npm ci
```

```bash
npm --prefix web ci
```

Verify that the TLS native addon loads on this host:

```bash
node -e 'require("./native/index.js"); console.log("native addon OK")'
```

If it is missing or incompatible, build `native/` with the target platform's Rust toolchain as described in the [maintenance guide](docs/MAINTENANCE.md). The root build does not compile Rust; a clean Linux checkout needs a matching addon.

```bash
npm run build
```

```bash
export PROXY_API_KEY='replace-with-a-strong-random-secret'
```

```bash
export CODEX_PROXY_HOST=127.0.0.1
```

```bash
export PORT=8080
```

```bash
npm start
```

These commands do not automatically load `.env`. An explicit `server.host` in `local.yaml` takes precedence over `CODEX_PROXY_HOST`; see [configuration](docs/CONFIGURATION.md). Disable automatic update application in maintenance environments before startup; the inherited source self-update path is not the controlled release procedure for this repository.

Upstream Responses WebSocket is preferred by default. A request that does not
depend on `previous_response_id` safely falls back to HTTP SSE when the upgrade
or transport fails. Set `CODEX_PROXY_DISABLE_WS=1` only when the deployment
network cannot use upstream WebSocket at all. In that mode full-history
requests remain intact, while an explicit `previous_response_id` fails closed
instead of silently losing conversation context.

Open `http://127.0.0.1:8080/` and sign in with `PROXY_API_KEY`.

```bash
curl http://127.0.0.1:8080/v1/chat/completions \
  -H "Authorization: Bearer $PROXY_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"model":"gpt-5.6-sol","messages":[{"role":"user","content":"Reply only with ok"}],"stream":false}'
```

Use `POST /auth/reload` to reread the CLI auth file after it changes. See [API.md](./API.md) and [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for details.

## How this build differs from upstream

This repository is based on [icebear0828/codex-proxy](https://github.com/icebear0828/codex-proxy), but is intentionally scoped to “a stable server proxy for the one Codex CLI account logged in on this machine.” The main requirement-level changes are:

| Area | Upstream | This repository |
| --- | --- | --- |
| Runtime | Electron desktop, Lite, Docker, and source deployments | Primarily Node.js server and browser Dashboard; Lite scripts remain; PM2 and existing server-specific Compose deployments have separate procedures |
| Accounts | Account import, pools, rotation, fallback accounts, and session affinity across accounts | Exactly one account from the current OS user's Codex CLI; no import, rotation, or cross-account retry |
| Credentials | Application-managed persistence and refresh for multiple credentials | Read-only access to `CODEX_HOME/auth.json`; the official Codex CLI owns login, refresh, and logout |
| Authentication | Multiple upstream and client key systems | One process-injected `PROXY_API_KEY` protects proxy endpoints and the Dashboard |
| Upstreams | Configurable third-party providers, API keys, proxy groups, and model routing | Codex official upstream as the account source, with OpenAI, Anthropic, Gemini, and Images protocol adapters retained |
| Dashboard | Account, key, proxy-pool, and rotation management | Current CLI account, quota, request logs, usage statistics, and service settings |
| Usage and billing | Multi-account/provider billing model | Virtual usage snapshots based on the current account's weekly quota plus OpenAI-compatible usage/billing endpoints |
| Deployment constraints | Node.js 18+ and several packaged distribution paths | Node.js 24 maintenance baseline; no generic Docker, Electron, or project-specific systemd release definitions in this checkout |

These changes deliberately remove configuration and operational surface that is not needed for a single-account server. Protocol translation and Codex Responses (including SSE and WebSocket) remain supported.

For controlled server releases and rollback, use the [deployment guide](docs/DEPLOYMENT.md). Its Compose section is a generic example; this repository does not ship a Docker image. For retained Lite packaging and development/testing entry points, see the [documentation index](docs/README.md).

Originally evolved from [icebear0828/codex-proxy](https://github.com/icebear0828/codex-proxy). See [LICENCE](./LICENCE).
