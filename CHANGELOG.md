# Changelog

[文档索引](docs/README.md) · [维护指南](docs/MAINTENANCE.md) · [上游历史归档](docs/history/CHANGELOG-upstream.md)

本项目的重要变更记录在此文件中，格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/)。
v2.0.x 及更早版本（源工程时期的账号池、Electron、Docker、CI 等）已归档到
[docs/history/CHANGELOG-upstream.md](docs/history/CHANGELOG-upstream.md)，这些条目不代表当前仓库仍具备对应能力。

## [Unreleased]

### Changed

- 重构整理（对外 HTTP/WS 接口、配置键、环境变量和数据文件格式均不变）：
  - 后端按职责分层：`app/`（装配与启动）、`config/`、`http/{middleware,routes,admin,pipeline}`、`protocols/<协议>/{schema,request,response,adapter}`、`upstream/`（含 `ws/`）、`account/`、`observability/`、`update/`、`integrations/`。各协议路由的公共入口逻辑收敛到 `http/pipeline/ingress.ts`。`account` 与 WS 连接池的循环依赖改为由 container 注入回调。`PROXY_API_KEY` 的读取与比较统一到 `config/api-key.ts`。
  - 前端：`shared/` 并入 `web/src/`。新增 `app/`（路由表、登录门、更新提示）、`api/`、`components/ui`、`useFieldDrafts`。翻译按语言拆分为独立文件，并新增键一致性测试。拆分了概览、日志、通用设置等大组件。
  - 删除死代码：未使用的反向翻译器、旧上游适配器、fetch dispatcher、直连回退，以及 Dashboard 中未挂载的 AnthropicSetup、CodeExamples、CodexAccountCard 和 Ollama 设置页（Ollama bridge 后端保留）。
  - 文档：新增 `docs/ARCHITECTURE.md`；补全 API 文档的路由和配置文档的环境变量；部署文档去掉服务器信息；v2.0.x 及更早的变更记录归档。

### Fixed

- Dashboard 概览页“全部刷新”调用了不存在的 `usageHistory.reload`，现已补上。
- 日志统计在切换方向筛选后不重新计算。
- Dashboard 会话中间件比较 API Key 时改为常量时间比较。
- 完善上游 Responses WebSocket 的失败语义与安全降级：捕获并保留非 `101` 握手响应的 HTTP 状态和有限错误体；新请求发生握手失败时自动回退 HTTP SSE，由 HTTP 响应判定 token 是否真正失效；依赖 `previous_response_id` 的请求保持物理 WebSocket 连续性并 fail closed，不再静默丢历史。`CODEX_PROXY_DISABLE_WS=1` 现在统一覆盖 Responses、Messages、Images、隐式续链和恢复重试路径；禁用时跳过增量隐式续链并保留完整输入。连接池创建失败会关闭半初始化连接，避免定时器/连接泄漏，并新增握手 401、禁用续链和 HTTP 回退回归测试。

## [v2.1.x](https://github.com/icebear0828/codex-proxy/releases?q=2.1) - 2026-09-01 至 2026-09-07

### Fixed

- 修复 `latest-lite` 等 Alpine 镜像在 x86_64 上启动即崩溃（`Error loading shared library ld-linux-x86-64.so.2: No such file or directory`，#805）：镜像发布流水线此前在 glibc runner 上以 musl target 交叉编译 `codex-tls.linux-x64-musl.node`，aws-lc 等 C 依赖仍被链接到 glibc，产出名为 musl 实为 glibc 的二进制，在 Alpine 中无法加载。现改为在 `napi-rs/nodejs-rust:lts-alpine` 容器内原生构建（与 Lite zip / Release 流水线一致），并新增 readelf glibc 依赖断言与**推送到远程仓库前**的本地冒烟门禁测试（镜像自带 Node 下 dlopen addon + 空卷启动 + `/health`）。（`.github/workflows/docker-publish.yml`）


- 完善 Token 刷新错误与过载流关闭处理：将 `refresh_token_invalidated` 纳入永久失效错误避免无效轮转；流关闭事件中可重试的 `server_is_overloaded` 不再持久化到错误日志（`src/auth/refresh-scheduler.ts`、`src/logs/stream-close-event.ts`）。
- 废弃的 `/api/v2/auth/login` 与 `/api/v2/app/version` 端点改为返回 410 响应及迁移提示，便于区分旧客户端探测并避免误记为服务端故障（`src/routes/web.ts`）。

- 修复发布 Docker 镜像内根 `package.json` / `package-lock.json` 仍保留旧版本的问题：构建时将解析出的 `PROXY_VERSION` 同步写入包元数据，并让 Docker smoke test 校验运行时版本与包元数据一致（`Dockerfile`、`.github/scripts/sync-package-version.mjs`、`.github/workflows/ci-docker.yml`）。

- 修复第三方供应商模型列表长期不更新导致新模型（如 gpt-6）最长 7 天不可见的问题：原缓存按 URL 共享、TTL 7 天且无任何刷新入口，现默认 1 小时 TTL 并提供手动强制刷新与每日自动刷新。（#802）

- **确定性的工具 schema 校验错误不再被当成可重试的 5xx。** 真实复现：Claude Code 内置 Artifact 工具的 JSON Schema 用了上游校验器不认的正则语法，上游报 `Invalid schema for function 'Artifact': ... is not a 'regex'.`；这类错误重放多少次都是同一个结果，不是传输抖动，但上游把它报成 5xx，而 `withRetry` 只按 `status >= 500` 判定可重试（Claude Code 客户端自己的 502 退避重试同理），于是交互式会话被无限重试拖住、用户拿不到任何回答。新增 `isDeterministicSchemaOrParamErrorBody()` / `classifyRawUpstreamError()`（`src/proxy/error-classification.ts`）：命中这类文本特征时把 5xx 改写成 400，`withRetry` 因此不再重试；只对 5xx 生效，不影响真正的传输层 5xx，也不把 4xx（401/402/429…）的既有语义压平成 400。接入点：原始 HTTP 错误路径（`codex-api.ts` 的 `createResponseViaHttp` / `createCompactResponse`、`anthropic-upstream.ts`、`gemini-upstream.ts`、`openai-upstream.ts`、`responses-upstream.ts`、`codex-responses-upstream.ts`）与 SSE/WS 事件错误路径（`codex-api-error-from-event.ts` 的 `codexApiErrorFromEvent`）共用同一份判据，不再各自维护。
- **转发工具 schema 前清掉上游正则引擎编译不了的 `pattern`，不再因此被上游拒收整个请求。** 真实复现：Claude Code 2.1.265+ 内置 Artifact 工具的 `field` 参数 pattern 同时含 `\p{Cc}` 这类 Unicode 属性转义和 `(?!__.*__$)` 负向前瞻，`collection` / `doc_id` 参数也各带一条 `(?!`；GPT 系上游用 RE2（从设计上不支持前瞻），多数厂商的 JSON Schema 校验器则把 `\p{...}` 判成 `is not a 'regex'`，于是上游在收到请求那一刻就拒收整个请求——Artifact 是默认自带工具，每一轮正常对话都失败。新增 `sanitizeSchemaPatterns()`：复用既有的 `walkSchema` 递归管线（不另写第二份遍历器），对含 `\p{` / `\P{` / `(?=` / `(?!` / `(?<=` / `(?<!` / `(?>` / `(?(` 的 `pattern` **整键删除**，`patternProperties` 的**键名**是正则、命中同样删掉整个条目；覆盖位置包括 `properties` / `patternProperties` / `$defs` / `definitions` / `items`（对象与 draft-07 数组两种写法）/ `prefixItems` / `oneOf` / `anyOf` / `allOf` / `if`-`then`-`else`-`not`，以及既有遍历器从不进入、但值同样是 schema 的 `additionalProperties` / `unevaluatedProperties` / `unevaluatedItems` / `propertyNames` / `contains` / `dependentSchemas` 条目（这些扩展位置只在清 pattern 时下钻、且下钻时不带 `additionalProperties` 注入，以免改变结构化输出的既有行为）。选择整键删除而非改写：`(?!__.*__$)` 在 RE2 里无法等价表达，而 `pattern` 只是校验约束、不是工具的功能定义，删掉不影响工具可用性；也**不按上游模型区分**（实测 claude-* / qwen3.8 / kimi-k3 本可通过）——清洗发生在路由之前、拿不到最终命中的上游（换号/降级都可能改），模型白名单必然过时，能保留的合法 `pattern` 仍然保留。三条协议的工具参数路径（Anthropic / OpenAI / Gemini）统一经 `normalizeSchema()` 接入。（`src/translation/shared-utils.ts`、`src/translation/tool-format.ts`）

- 修复 Docker 镜像版本号显示错误（容器内始终回退到过期的 `package.json` 版本而非实际发布版本，#794）：#673 重构 `docker-publish.yml` 时移除了产生 `outputs.version` 的步骤，而 #677 引入的 `--build-arg PROXY_VERSION` 仍引用该输出，导致注入值为空。恢复 "Resolve image tags" 步骤的 `version` 输出（tag 构建取 tag 本身，分支构建取 `package.json` 与最新 stable tag 的较大者），并在 checkout 中启用 `fetch-tags` 以保证分支构建能读到历史 tag；新增 workflow 输出引用完整性测试防止同类回归。（`.github/workflows/docker-publish.yml`、`tests/unit/ci/workflow-outputs.test.ts`）
- 修复 No-Node Lite zip 制品全部条目以 STORE（不压缩）模式写入的问题：传给 `writestr()` 的 `ZipInfo` 会忽略归档级压缩配置并默认 `ZIP_STORED`，导致制品体积约为正常 deflate -9 的两倍以上（实测 18.8MB → 3.6MB 量级）；现在为每个文件条目显式设置 `compress_type = ZIP_DEFLATED` 与 `compresslevel=9`，归档级测试新增"文件条目必须为 deflate 且压缩率有效"的防回归断言（`scripts/portable/build-portable.mjs`、`scripts/portable/test-portable.mjs`）。
- 修复 Dashboard 底栏在更新状态尚未缓存时无法显示 Codex Desktop 版本的问题，并更新 2026 年版权文案。

- 修复速率限制重置卡（Reset Cards）在请求转发后从控制台消失的问题：被动响应头更新 quota 时保留已知的 `reset_credits_available`，并在重置卡查询与消耗逻辑中同步更新账号配额缓存（`src/auth/account-registry.ts`、`src/auth/active-quota-refresher.ts`、`src/routes/accounts.ts`）。

- 修复 Dashboard 顶部导航栏与侧栏「Codex Proxy」左侧品牌图标错误的问题：将手绘六边形 SVG 替换为官方 Logo 图片（`web/public/icon.png`），与桌面端 / Web 应用图标保持一致。（`web/src/components/Header.tsx`、`web/src/components/Sidebar.tsx`）

- 修复上一条改动后在桌面 / 生产构建中品牌图标与 favicon 仍显示裂图的问题：后端 Web 路由对非哈希资源改为显式读文件返回（此前挂载在精确路径上的 `serveStatic` 无法推导相对路径，`/icon.png`、`/favicon.ico` 始终 404）。（`src/routes/web.ts`）

- 修复并统一桌面端与 Web 端应用图标与 Logo：生成包含 Windows 完整多分辨率的 `icon.ico`、Web `favicon.ico` / `icon.png`，Electron 主进程窗口配置中注入应用图标并移除 `electron-builder` 的 `signAndEditExecutable: false` 以确保可执行文件与任务栏/桌面快捷方式正确嵌入图标；统一 Dashboard 顶部导航栏 Logo 为品牌立方体图标。（`packages/electron/`、`web/`、`scripts/build/generate-ico.ps1`）

- 移除 Dashboard 顶部导航栏与侧栏重复展示的「服务运行中」状态徽标（`web/src/components/Header.tsx`）。

### Added

- API Keys 新增「备忘录」：保存第三方供应商的 API Key / Base URL / 协议 / 能力作为添加模板，模型清单随模板保存并可一键刷新；添加条目时点选备忘录即可预填表单并勾选模型（支持筛选），无需重复输入凭据，条目添加后与备忘录解耦（自持 key 快照，不影响现有路由与轮询）。提供「从现有条目生成备忘录」一键迁移（仅当存在未被覆盖的凭据组合时显示）。（`src/auth/api-key-memo-store.ts`、`src/routes/api-keys.ts`、`web/src/components/ApiKeyManager.tsx`、`shared/hooks/use-api-keys.ts`）

- API Keys 添加面板支持每日后台自动刷新备忘录模型清单（串行、逐备忘录强制直连上游，不同 token 的模型列表差异不会被 URL 级缓存污染），可通过 `api_keys.memo_auto_refresh: false` 关闭。（`src/memo-model-refresher.ts`、`src/config-schema.ts`）

- 新增基于 Alpine 的 Docker 镜像变体 `ghcr.io/icebear0828/codex-proxy:latest-lite`（及 `:sha-*-lite`、`<版本>-lite` tag；标签名 lite 仅为内部变体标识）：**功能与现有 Debian 镜像完全一致**，镜像只包含应用本体与运行时必需内容——`node:22-alpine` 基底、esbuild 单文件 bundle、前端资源、仅 Linux musl TLS addon（不含 gnu/Windows/macOS 文件、node_modules 与构建工具链），压缩拉取体积约为 Debian 镜像的 1/12.6（GHCR manifest 实测 57.2MB vs 722MB）；sqlite 使用 Node 22 内置 `node:sqlite`（node:20 alpine 未内置），健康检查用 Node fetch（无 curl）；与 Debian 镜像保持相同的 `/app` 目录布局、`./data`/`./config` 卷契约及空 config 卷自动播种（entrypoint 从 `/defaults` 拷贝），stock `docker-compose.yml` 仅替换 image tag 即可互换；发布流水线在 glibc runner 上借 gnu addon 完成冒烟测试后将其移出镜像构建上下文。（`Dockerfile.lite`、`scripts/docker/stage-lite.mjs`、`.github/workflows/docker-publish.yml`）
- No-Node Lite 在 Windows 缺少 WebView2 运行时且显式指定 `--mode=webview2` 时，新增经用户确认后的按需安装路径：从微软官方端点下载 Evergreen Bootstrapper（约 2MB），校验 Windows 可执行格式与 Authenticode 签名（须为 Microsoft 签发）后以 `/silent /install` 静默安装，下载器缓存于系统临时目录并复用；下载或校验失败时回退为打开官方安装页，仍支持 `CODEX_PROXY_WEBVIEW2_BOOTSTRAPPER` 指定本地安装器。（`scripts/portable/server.mjs`）

- 新增 Linux x64 musl TLS native addon 构建与验证流程，并将 `codex-tls.linux-x64-musl.node` 接入 No-Node Lite 的构建和发布包，使 Lite 可在 Alpine 等 musl Linux 环境中使用。（`native/package.json`、`scripts/native/`、`scripts/portable/`、`.github/workflows/native-musl-ci.yml`）

- 新增可选 No-Node Lite Browser/Server 发行版：保留现有 Electron 安装包不变，额外提供 `codex-proxy-<版本>-no-node-lite-all-platforms.tar.xz`，包含后端、前端资源、各平台 native addon 和启动器，支持无图形界面的 server 模式以及浏览器模式；Windows 通过 MSYS2 MinGW 构建 x86/x64 WebView2 host，并可选携带 Evergreen Bootstrapper。（`scripts/portable/`、`.github/workflows/lite-ci.yml`、`.github/workflows/release.yml`）

- 支持 OpenAI GPT-6 Astra 系列（`gpt-6-astra`、`gpt-6-astra-aeon` 及别名 `gpt-6`）与 GPT-Reserve（`gpt-reserve`）：内置静态模型元数据与推理级别定义（`/v1/models/catalog` 可见），`gpt-6` 别名解析到 `gpt-6-astra`，可路由性已由 #776 的名称形态放行覆盖；同步适配 1,050,000 上下文窗口、Ollama 桥接架构系列识别与官方定价估算（`src/models/model-store.ts`、`src/ollama/bridge.ts`、`config/model-pricing.yaml`、`README.md`）。

- 重构 Dashboard UI 视觉体系与设置交互逻辑：
  - 移除窗口顶部菜单栏，并将窗口标题统一为「Codex Proxy」（`packages/electron/electron/main.ts`、`web/index.html`）。
  - 全局优化浅色与深色色彩体系及统一系统/等宽字体层级渲染（`web/src/index.css`、`web/tailwind.config.ts`）。
  - 新增独立「信息」Tab 页（`#/info`），归拢 API 配置、Anthropic SDK 配置、代码示例及连通性测试只读卡片（`web/src/pages/InfoPage.tsx`、`web/src/navigation.ts`、`shared/i18n/`）。
  - 改版设置界面（`#/settings`）：重新组织分类设置项，升级为项级即时生效机制（修改后行内显示 `✅` 保存按钮，点击转圈加载，生效后平滑淡出，需重启项显示 `🔄 等待重启` 徽章），移除底部全局保存按钮（`web/src/components/`）。

- 请求日志新增「账号 / 后备」列：展示每条请求实际服务的账号（label / 邮箱 / ID 短标识），走了后备（备用账号重试或后备上游 apikey）时显示橙色「后备」徽章；详情抽屉同步展示账号信息（`src/logs/`、`src/routes/shared/proxy-*.ts`、`shared/hooks/use-logs.ts`、`web/src/pages/LogsPage.tsx`、`shared/i18n/`）。

- 首页「后备上游 (API Key)」卡片新增运行状态指示：请求切到后备（备用账号或后备上游）时卡片橙色高亮并脉冲闪动，显示「后备中」徽章；停止走后约 60 秒内自动恢复（`src/auth/fallback-state.ts`、`src/routes/accounts.ts`、`shared/hooks/use-accounts.ts`、`web/src/components/FallbackUpstreamCard.tsx`）。

- 通用设置新增「更新到测试版 (Beta)」选项（默认关闭）：开启后自动更新检查将包含测试版（GitHub Releases 预发布版本与 Docker `-beta.` 标签），Electron 客户端同步开启测试版通道（`config/default.yaml`、`src/routes/admin/`、`src/self-update.ts`、`web/src/components/GeneralSettings.tsx`、`shared/i18n/`）。

- 控制台新增日語 (ja)、繁體中文 (台灣, zh-TW)、繁體中文 (香港, zh-HK) 完整語言字典與本地化支援，並將頂部導航列語言切換升級為多語言下拉選擇器（`shared/i18n/`、`web/src/components/Header.tsx`、`shared/utils/format.ts`）。

- 新增「后备上游 (API Key)」账户类型：配置一个 baseUrl + apiKey，固定走 Responses 接口，仅在所有账号均不可用时作为最后兜底启用；添加账户弹窗可添加，账户列表末尾独占一行展示，支持卡片上编辑/删除，仅允许配置一个。（`src/auth/fallback-upstream.ts`、`src/routes/accounts.ts`、`src/routes/shared/proxy-handler.ts`、`web/src/components/FallbackUpstreamCard.tsx`、`web/src/components/AddAccount.tsx`）

### Changed

- API Keys 第三方供应商模型列表缓存 TTL 从 7 天缩短至 1 小时；`POST /auth/api-keys/models` 新增 `force` 参数强制绕过缓存，响应新增 `fetchedAt` / `fromCache` / `stale` 字段；非强制刷新遇上游故障时降级返回过期缓存（`stale` 标记）而不是直接退回手动输入。（`src/auth/api-key-model-cache.ts`、`src/routes/api-keys.ts`）

- API Keys 添加面板模型清单新增手动「刷新」按钮与模型筛选框，显示模型数量与更新时间；刷新失败时保留当前列表。（`web/src/components/ApiKeyManager.tsx`、`shared/hooks/use-api-keys.ts`）

- API Keys 添加表单「供应商」标签更名为「供应商类型」；添加接口跳过已存在的（模型, key）组合并返回 `duplicates` 计数，同模型不同 key 仍允许添加以支持轮询。（`src/routes/api-keys.ts`、`shared/i18n/translations.ts`）

- No-Node Lite 制品格式从 tar.xz 改为 zip：Python zipfile deflate -9 极限压缩、条目确定性排序，`codex-proxy.sh` 以 0755 权限位写入；产物更名为 `codex-proxy-<版本>-no-node-lite-all-platforms.zip`，打包现依赖 Python 3。（`scripts/portable/build-portable.mjs`、`scripts/portable/test-portable.mjs`、`.github/workflows/lite-ci.yml`、`.github/workflows/release.yml`、`README.md` 及各语言版本）

- 统一各页面工具栏按钮风格：管理账号（`AccountBulkActions`）、API Keys（`ApiKeyManager`）、代理池（`ProxyPool`）、错误页面（`ErrorsPage`）的顶部与行内按钮全部改用 `accountToolbarControlClass` / `accountToolbarIconClass`，与首页账号列表工具栏保持一致；代理池及错误页面的文字操作按钮改为纯图标按钮（tooltip 保留文字），批量操作栏按钮样式一致化。（`web/src/components/AccountBulkActions.tsx`、`web/src/components/ApiKeyManager.tsx`、`web/src/components/ProxyPool.tsx`、`web/src/pages/AccountManagement.tsx`、`web/src/pages/ErrorsPage.tsx`）

- 官方模型识别改为按名称形态前缀放行（`gpt*` / `codex*` / `oN*`），不再要求模型已收录于本地 catalog：当后端/账号尚未下发的新官方模型（如 `gpt-6-astra`）被客户端请求时，不再返回 `404 model_not_found` 或静默回退默认模型，而是按原名透传交由上游裁决；`resolveModelId` 对官方形态模型原样解析、不回退默认。边界保持不变：非官方形态的未知模型仍 `404`，裸 `codex` 哨兵仍解析为默认模型（`src/models/model-store.ts`）。

- 点击「添加账户」不再立即弹出授权网页，改为弹出对话框展示授权 URL，提供「复制」与「打开链接」按钮，由用户自行选择打开时机；下方保留 RT（Refresh Token）输入与导入入口。（`web/src/components/AddAccount.tsx`、`shared/hooks/use-accounts.ts`）

### Removed

- No-Node Lite 包内不再携带 Evergreen Bootstrapper（`tools/MicrosoftEdgeWebView2Setup.exe`，约 2MB）：WebView2 安装改为运行时按需下载（见 Added）；删除 `scripts/portable/download-webview2-bootstrapper.mjs` 与 `npm run download:webview2-bootstrapper`，CI 不再下载、签名校验或打包该安装器。（`scripts/portable/`、`package.json`、`.github/workflows/lite-ci.yml`、`.github/workflows/release.yml`）
