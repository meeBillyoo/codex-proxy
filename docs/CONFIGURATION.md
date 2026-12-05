# 配置与运行数据

[文档索引](README.md) · [维护指南](MAINTENANCE.md) · [环境示例](../.env.example)

## 配置来源

实现入口为 [config/loader.ts](../src/config/loader.ts)、[config/config.ts](../src/config/config.ts)、[config/schema.ts](../src/config/schema.ts) 和 [config/paths.ts](../src/config/paths.ts)。配置不是简单的“环境变量总是最高优先级”。

1. 读取 `config/default.yaml`。
2. 深度合并数据目录下的 `local.yaml`；数组直接替换，不追加。只覆盖需要变更的项，不复制整份默认配置长期冻结默认值。
3. 应用数据目录中的客户端版本状态（`version-state.json`，必要时参考 `extracted-fingerprint.json`）；显式 `local.yaml` 客户端版本字段优先。
4. 按下面的逐项规则应用环境变量，最后由配置 schema 校验并补全默认值。

源码模式下数据目录默认为当前工作目录的 `data/`，可由 `CODEX_PROXY_DATA_DIR` 指定。CLI 账号目录是另一条路径，由 `CODEX_HOME` 决定；两者不要混淆。Lite 启动器会预先设置资源与数据路径，另见其文档。

## 主要环境变量

| 变量 | 作用 / 默认 | 优先级或注意事项 |
| --- | --- | --- |
| `PROXY_API_KEY` | 必填，代理与 Dashboard 共用 Key | 只认进程环境；YAML 中的 `server.proxy_api_key` 会被移除 |
| `CODEX_HOME` | CLI 认证目录，默认 `~/.codex` | 读取该目录的 `auth.json`；不要填写文件路径 |
| `CODEX_PROXY_DATA_DIR` | 源码模式运行数据目录，默认 `./data` | 建议用绝对路径；不改变 CLI 认证路径 |
| `CODEX_PROXY_HOST` | 监听地址，默认 `127.0.0.1` | 仅当 `local.yaml` 未显式配置 `server.host` 时生效 |
| `PORT` | 监听端口，默认 `8080` | 有效整数覆盖 YAML 中的端口；服务器手册约定的 `8221` 不是源码默认端口 |
| `CODEX_PLATFORM` / `CODEX_ARCH` | 上游客户端元数据平台 / 架构 | 覆盖 `client.platform` / `client.arch`；不是选择本机原生模块的开关 |
| `CODEX_PROXY_DISABLE_WS` | 值为 `1` 时禁用上游 WS | 完整请求走 HTTP SSE；显式 `previous_response_id` 续链失败关闭，不丢弃历史 |
| `HTTPS_PROXY` / `https_proxy` | 上游网络代理 | 仅当 `local.yaml` 未显式配置 `tls.proxy_url` 时应用；显式 `null` 也阻止该环境覆盖 |
| `CORS_ALLOWED_HOSTS` | 逗号分隔的 CORS 列表 | `local.yaml` 的 `server.cors` 优先 |
| `CORS_ALLOW_NULL_ORIGIN` | 是否允许 null Origin | `local.yaml` 的 `server.cors_allow_null_origin` 优先；环境值 `1` / `true` 表示开启 |
| `OLLAMA_BRIDGE_ENABLED` | 是否开启 bridge，默认关闭 | 非空值覆盖 YAML；`1` / `true` / `yes` 开启 |
| `OLLAMA_BRIDGE_HOST` / `OLLAMA_BRIDGE_PORT` | bridge 监听，默认 `127.0.0.1:11434` | 非空有效环境值覆盖 YAML |
| `OLLAMA_BRIDGE_VERSION` | bridge 报告的兼容版本 | 非空值覆盖 YAML |
| `OLLAMA_BRIDGE_DISABLE_VISION` | 是否禁用 bridge 的 vision | 非空值覆盖 YAML；布尔值解析同 ENABLED |
| `VITE_PROXY_TARGET` | 前端开发代理，默认 `http://localhost:8080` | 只用于 Vite 开发服务器，不是后端监听配置 |

### 日志与诊断

| 变量 | 作用 / 默认 | 注意事项 |
| --- | --- | --- |
| `NODE_ENV` | `production` 时日志默认 `info`，并关闭开发文件日志 | 其他值（含未设置）按开发模式处理；`test` 也关闭文件日志 |
| `LOG_LEVEL` | `debug` / `info` / `warn` / `error`；默认生产 `info`、开发 `debug` | 只影响控制台日志器，不影响请求日志面板 |
| `CODEX_PROXY_FILE_LOG` | 值为 `0` 时关闭开发文件日志 | 开发模式默认把 stdout/stderr 同时写入 `<数据目录或 cwd>/logs/dev-YYYY-MM-DD.log` |
| `CODEX_PROXY_DEBUG_DUMP` | 非空时把上游事件逐行转储到 `os.tmpdir()/codex-proxy-dump-<启动毫秒>.jsonl` | 包含请求与响应正文，只在本地排障时临时开启，用完删除文件 |

### Lite / Windows 启动器

以下变量只被 [scripts/portable/](../scripts/portable/README.md) 的启动器读取，源码模式和 PM2 部署不使用：

| 变量 | 作用 |
| --- | --- |
| `CODEX_PROXY_FORCE_NO_WEBVIEW2` | 值为 `1` 时不使用 WebView2 窗口，改用浏览器打开 Dashboard |
| `CODEX_PROXY_WEBVIEW2_HOST` | 指定 WebView2 宿主程序路径（相对包根目录） |
| `CODEX_PROXY_WEBVIEW2_BOOTSTRAPPER` | 指定 WebView2 运行时安装器路径 |
| `CODEX_PROXY_NATIVE_TRAY` | 值为 `1` 时由原生托盘宿主接管窗口生命周期 |

`CODEX_JWT_TOKEN` 不再是当前服务的登录入口；请使用官方 Codex CLI，而不是在环境中粘贴 token。

## `.env` 不会自动加载

当前 `npm start` 和 `npm run dev` 没有 dotenv 或 `--env-file` 加载逻辑。`.env.example` 只是环境注入模板，不是“复制后立即生效”的配置文件。

可以由终端、PM2 或部署环境显式注入；构建后的 Node.js 入口也可显式加载你自己创建并限制权限的环境文件：

```bash
node --env-file=.env dist/index.js
```

不要覆盖已有 `.env`，不要提交它，不要在工单中贴出内容。修改进程环境需要重启进程；`POST /auth/reload` 只重新读取 CLI 凭据，不会重新加载 shell 环境。

## 常见覆盖配置

将需要的部分**合并**到自己的数据目录 `local.yaml`，保留其他设置；下例不是要求覆盖整个文件：

```yaml
# 单账号标准调度参数
auth:
  max_concurrent_per_account: 6
  max_queued_requests: 8
  queue_timeout_ms: 180000

# 维护与受控发布环境不自动应用源码更新
update:
  auto_update: false
```

配置字段的类型、范围和完整默认值以 [config/schema.ts](../src/config/schema.ts) 与 [default.yaml](../config/default.yaml) 为准。

- 排队上限 8 是等待请求数，不含 6 个运行请求。等待超时 180 秒不含上游执行时间。
- `max_queued_requests: 0` 关闭等待队列。旧 `local.yaml` 的显式值在升级后仍覆盖新默认值。
- 上游请求的默认超时由 `api.timeout_seconds` 控制，目前为 600 秒；客户端和入口代理还需覆盖排队与执行时间。
- `update.auto_update: false` 禁止自动应用更新，**不等于关闭全部网络检查**。服务启动还会启动后台模型、额度和更新检查。
- `official_agent` 默认关闭；启用前需准备自己的 App Server，并核对 `app_server_url`、认证与 session 限额，详见 [API](../API_CN.md)。
- `ollama.enabled` 默认关闭，启用会增加独立监听入口；不要未经网络与访问控制核验就暴露到公网。

## 数据、备份和秘密

| 位置 | 性质 | 维护方式 |
| --- | --- | --- |
| `$CODEX_HOME/auth.json` 或 `~/.codex/auth.json` | 官方 CLI 登录凭据 | 本服务只读；由 CLI 管理，不写入仓库，不随 release 打包 |
| 进程环境 / 受限环境文件 | `PROXY_API_KEY` 等秘密 | 由部署系统保护；不要写入 `local.yaml` 或请求日志 |
| `config/` | 受版本控制的默认配置、模型与提示词资源 | 通过代码变更维护，不作为生产秘密目录 |
| 数据目录的 `local.yaml` | 节点非敏感覆盖设置 | 升级时保留，备份和恢复时不覆盖其他字段 |
| 数据目录的 `usage-history.json` | 持久用量快照 | 需要历史连续性时备份；不要当作真实结算账单 |
| 数据目录的 `error-log.jsonl` / `error-log.1.jsonl` | 持久错误日志及轮转 | 按访问权限保护，对外分享前脱敏 |
| 进程内请求日志 | 有界内存记录 | 默认关闭，重启不保留；捕获正文需额外考虑隐私 |
| 进程内 Dashboard / official-agent 会话 | 临时状态 | 重启后重新登录 / 创建 session，不承诺持久恢复 |

发布与回滚分别处理“代码制品”和“可变数据”。不要用新 release 的空数据目录覆盖生产状态，也不要在文档验证、单元测试或普通调试中挂载生产凭据。
