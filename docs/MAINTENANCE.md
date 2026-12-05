# 工程维护指南

[文档索引](README.md) · [配置说明](CONFIGURATION.md) · [测试指南](../tests/README.md) · [服务器部署](DEPLOYMENT.md)

本指南面向继续维护本仓库的开发者。以下为本地源码可核对的工程约定，不是生产运行状态报告。

## 1. 先明确维护边界

- 当前系统用户的 Codex CLI 是唯一账号来源；本服务只读 `auth.json`，不承担登录、凭据刷新或账号轮换。
- `PROXY_API_KEY` 是代理与 Dashboard 共用的管理凭据；不是按客户隔离的多租户 Key。
- 主运行形态是 Node.js + 浏览器 Dashboard。Lite 脚本仍存在，Electron 应用的发布工程不在当前仓库内。
- 队列、WebSocket 续链、协议转换和图片输出属于高回归风险区；修改时优先补充边界测试，不顺带重构无关逻辑。
- 默认单人/单 Agent 执行；多 Agent 使用遵循 [AGENTS.md](../AGENTS.md)，不要为了文档、搜索或简单修改增加调度。

## 2. 环境与首次构建

### 版本和依赖

- `.nvmrc` / `.node-version` 固定 Node.js `24.21.0`，根 `package.json` 要求 `>=24.0.0`；复现问题优先使用项目固定版本。
- 根 `package.json` 声明 `npm@11.9.0`。根目录、`web/`、`native/` 分别有锁文件，不是 npm workspace。
- `native/` 是 Rust / N-API TLS 模块；根目录构建不会替你编译它。
- `better-sqlite3` 也是原生依赖；换 Node.js 或跨平台部署时，不能直接复制另一台机器的 `node_modules`。

以下命令均在仓库根目录执行。先安装根与前端依赖：

```bash
npm ci
```

```bash
npm --prefix web ci
```

检查当前主机能否加载 TLS 原生模块（仅加载本地模块，不发送请求）：

```bash
node -e 'require("./native/index.js"); console.log("native addon OK")'
```

若缺少匹配平台/架构的产物，或修改了 Rust 源码，在已具备 Rust/Cargo 与该平台编译工具链的环境中构建：

```bash
npm --prefix native ci
```

```bash
npm --prefix native run build
```

仓库当前跟踪 macOS arm64 和 Windows x64 的 `.node` 产物；加载器列出的平台不等于仓库已经提供该平台二进制。Linux glibc/musl 必须匹配目标环境，具体服务器构建检查见部署手册。

构建后端与 Dashboard：

```bash
npm run build
```

产物为 `dist/`（后端）和 `public/`（Web）。启动时应以仓库/release 根目录为工作目录，不能只拷贝 `dist/`：运行还依赖 `config/`、`native/`、`public/` 和安装的依赖。

### 本地启动与开发

按 [README](../README.md) 在同一系统用户下完成 Codex CLI 登录，并设置 `PROXY_API_KEY`。环境变量和覆盖配置的完整规则见 [配置说明](CONFIGURATION.md)。

开发前，在独立开发数据目录的 `local.yaml` 中合并设置 `update.auto_update: false`，不要覆盖已有配置。**启动服务会启动后台模型、额度与更新检查，可能访问网络；`npm run dev` 并不是离线测试。** 不要借用生产认证目录或生产数据目录做普通调试。

后端热重载：

```bash
npm run dev
```

在另一个终端，从仓库根目录启动前端：

```bash
npm run dev:web
```

前端开发端口为 `5173`，默认将 `/v1`、`/v1beta`、`/auth`、`/health`、`/debug`、`/admin` 代理到 `http://localhost:8080`。后端端口改变时，在前端进程设置 `VITE_PROXY_TARGET`。`/official-agent` 不在当前 Vite 代理表中，调试该接口时直接请求后端。

构建产物的服务入口是：

```bash
npm start
```

## 3. 代码地图

| 模块 | 入口 | 维护重点 |
| --- | --- | --- |
| 服务生命周期 | [src/index.ts](../src/index.ts) | 配置、TLS、路由、后台任务、监听与关闭 |
| 启动与装配 | [src/index.ts](../src/index.ts)、[src/app/](../src/app/) | CLI 入口、依赖装配（container）、Hono 应用、后台任务、监听与关闭 |
| 配置与路径 | [src/config/](../src/config/)（config、loader、schema、paths、api-key、fingerprint） | 默认值、覆盖优先级、校验、数据位置、`proxy_api_key` 比较 |
| CLI 认证与调度 | [src/account/cli-auth.ts](../src/account/cli-auth.ts)、[account-pool.ts](../src/account/account-pool.ts) | 只读账号、并发槽位、FIFO 排队、取消和释放 |
| 访问控制 | [src/http/middleware/](../src/http/middleware/) | 协议 Key、Dashboard cookie、管理接口边界 |
| 协议路由 | [src/http/routes/](../src/http/routes/) | Chat、Messages、Gemini、Responses、Images、Models、Billing |
| 管理接口 | [src/http/admin/](../src/http/admin/) | 设置、日志、诊断、更新、Dashboard 登录与静态页面 |
| 共享代理流程 | [src/http/pipeline/](../src/http/pipeline/)（`proxy-handler.ts`、`ingress.ts` 等） | 请求准备、重试、流式/非流式输出、额度与日志 |
| 协议转换 | [src/protocols/](../src/protocols/)（openai、anthropic、gemini、responses、codex、shared） | 每个协议的 schema、请求翻译、响应翻译和 FormatAdapter |
| 上游与连接 | [src/upstream/](../src/upstream/)、[src/tls/](../src/tls/)、[native/src/lib.rs](../native/src/lib.rs) | HTTP/SSE、WS 池（`upstream/ws/`）、传输策略、TLS 原生实现 |
| 模型与计费展示 | [src/models/](../src/models/)、[src/account/usage-stats.ts](../src/account/usage-stats.ts)、[src/http/routes/billing.ts](../src/http/routes/billing.ts) | 模型目录、账号额度快照和虚拟用量，不等于真实账单 |
| 可选功能 | [src/integrations/ollama/](../src/integrations/ollama/)、[src/integrations/codex-app-server/](../src/integrations/codex-app-server/)、[src/http/routes/official-agent.ts](../src/http/routes/official-agent.ts) | 独立监听/上游会话；默认不启用 |
| Dashboard | [web/src/](../web/src/) | Preact 页面（`pages/`）、应用壳（`app/`）、hooks、`api/`、`components/ui`、国际化（`i18n/locales`） |
| 日志与诊断 | [src/observability/](../src/observability/) | 日志器、脱敏、错误日志、内存请求日志、调试转储 |
| 构建与更新 | [scripts/build/](../scripts/build/)、[scripts/portable/](../scripts/portable/)、[src/update/](../src/update/) | 指纹更新、Lite 制品、继承的源码自更新流程 |

### 请求主链路

```text
客户端 → 全局中间件 / 路由鉴权 → 协议路由
       → 协议转换 / Responses 处理 → 单账号并发槽位与等待队列
       → Codex 上游（WebSocket 或 HTTP SSE）
       → 事件 / 错误 / usage 转换 → 客户端
```

- 代理默认优先上游 WebSocket。依赖 `previous_response_id` 的续链不能在连接失败后当成全新请求发送；需要保持上下文或明确失败。
- `CODEX_PROXY_DISABLE_WS=1` 关闭上游 WS；完整历史请求可走 HTTP SSE，显式续链应 fail closed。不要将此开关误写为关闭客户端 `/v1/responses` 的 WS 接口。
- 标准账号调度默认 6 个执行槽位、8 个等待位、180 秒队列超时；不要把等待时间当成上游执行超时，也不要在请求仍执行时提前释放槽位。
- `official-agent` session 是独立的进程内管理状态；不要承诺服务重启后的 session 恢复，也不要假设所有可选接口都走同一个账号队列。

## 4. 开发与验收流程

1. 开工先检查工作树，明确修改范围、失败影响和最小验收；保留他人的未提交修改。当前主要集成分支为 `dev`，不要自动提交或推送。
2. 从行为对应的测试入手：复现问题、补用例，再调整实现。协议改动同时检查流式、非流式、错误和断开路径。
3. 根据改动选择 [测试指南](../tests/README.md) 中的针对性回归；提交前执行默认套件、前端套件、脚本类型检查和构建。
4. 文档、配置示例和中英文接口表随行为一起更新；变更历史记录用户可感知变化，不伪造版本号、发布时间或通过结果。
5. 报告测试命令、通过/失败/跳过项及原因。真实上游测试、部署、发布和提交要单独获得授权。

本地基线检查（先安装相应依赖）：

```bash
npm test
```

```bash
npm run test:web
```

```bash
npm run typecheck:scripts
```

```bash
npm run build
```

当前 checkout 没有受跟踪的 `.github/workflows/` 流水线定义，不能从历史 CHANGELOG 的 CI 描述推断现在会自动执行这些检查。

### 修改内容与必看回归

| 改动 | 至少检查 |
| --- | --- |
| CLI 认证 / API Key | `tests/unit/account/cli-auth.test.ts`、`account-pool-authentication.test.ts`、`tests/unit/http/public-api-auth-contract.test.ts` |
| 并发和排队 | `tests/unit/account/account-pool-queue.test.ts`、`tests/unit/http/pipeline/account-acquisition.test.ts`，以及请求终止与槽位释放测试 |
| WS / 上游恢复 | `tests/unit/upstream/` 下的 WS 与传输策略测试，`tests/unit/http/implicit-resume/`、Responses 断开/错误测试 |
| 协议与图片 | `tests/unit/protocols/`、`tests/contract/`、对应 `tests/e2e/`；检查图片不重复输出 |
| 配置 | `tests/unit/config/`、`tests/unit/http/general-settings.test.ts` |
| Dashboard | `npm run test:web`、默认套件中的 `tests/unit/web/`；实际视觉变化另做浏览器验收 |
| 打包 / 原生模块 | `tests/unit/ci/package-boundary.test.ts`、`tests/unit/portable/`，以及对应目标平台的原生产物和 Lite 检查 |

## 5. 发布与回滚边界

具体命令只维护在 [服务器部署手册](DEPLOYMENT.md)。发布前必须确认：目标节点、实际运行方式（PM2 / 定制 Compose）、服务用户、`CODEX_HOME`、共享数据位置及回滚制品。

- 使用可追溯 Git 提交构建 release；保存测试结果、运行配置和产物信息。包版本号不能唯一标识本地分支或生产发布。
- release 中的代码与原生产物匹配目标平台；账号目录和运行数据不随代码回滚被覆盖。
- 核对未授权请求被拒绝、健康状态和并发配置；真实上游 SSE 验收需确认终止事件，不能只看 HTTP 200。
- 重启前考虑正在执行的长请求与队列；发布结果记录未完成或中断的请求。
- 不把 Dashboard 自更新当成本仓库的受控发布方式：当前 `src/update/self-update.ts` 仍包含原仓库发布检查和 `git pull origin master`，且只允许 `master/main` 分支及干净工作树；`dev` 不走这条更新路径。维护环境关闭自动应用更新并使用明确的提交发布。

## 6. 常见问题定位

| 现象 | 优先检查 |
| --- | --- |
| 启动提示必须设置 `PROXY_API_KEY` | 进程环境是否真正注入；仅创建 `.env` 或写 `local.yaml` 无效 |
| `Native transport addon not found` | `native/` 是否有匹配 OS/架构/libc 的产物；根 build 不编译 Rust |
| 账号未登录 / 重新登录不生效 | 服务用户与 CLI 登录用户是否一致，`CODEX_HOME` 是否正确；登录后 `POST /auth/reload` |
| Dashboard 正常但客户端 401 | 发送的是代理 Key 还是 CLI token；协议请求头和 Key 是否匹配 |
| 设置了 host 仍未改变监听 | `local.yaml` 的 `server.host` 优先于 `CODEX_PROXY_HOST` |
| Dashboard 页面缺失 | 是否构建 `public/`、服务 cwd 是否在 release 根目录 |
| 503 / 请求排队过久 | `/health` 并发计数、队列错误码、客户端和反向代理超时；不要盲目扩大并发 |
| SSE 中途断开 / WS 续链失败 | 错误日志、终止事件、WS 握手状态及 `previous_response_id`；不要通过丢历史来“恢复” |
| 日志找不到 | 请求日志为内存存储，默认关闭；持久错误日志在数据目录；重启后请求列表不保留 |

排查先记录提交号、运行版本、去敏配置、请求 ID、HTTP 状态及 SSE 错误，不复制真实凭据和完整业务正文。线上节点的旧状态、历史失败和未验证项以原记录日期为准。
