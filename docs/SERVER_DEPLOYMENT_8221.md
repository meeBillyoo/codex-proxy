# codex-proxy 服务器标准部署说明（8221）

本文档是所有 codex-proxy 服务器的统一部署说明。新增服务器、日常更新、故障修复和
回滚都使用可追溯的 release，并遵循本文的默认配置和验收要求。

截至 2026-11-10，`GCAIProxy` 正式环境使用 Docker Compose，按下文专节发布和回滚。
历史 PM2 节点继续使用 Node.js 24、不可变 release 目录、`current` 软链接及共享数据；
本文其余标注 PM2 的操作仅适用于这些节点。更新前先确认实际运行方式。

## 服务器登记表

| 名称 | 公网地址 | SSH | 应用根目录 | 状态 |
| --- | --- | --- | --- | --- |
| `GCCollaborators` | `34.28.243.240` | `ssh -p 22 collaborators@34.28.243.240 -i /Users/token/Work/sshfile/id_rsa_collaborators` | `/home/collaborators/services/codex-proxy` | 当前生产环境，Plus 账号 |
| `AIAPI` | `34.133.17.22` | `ssh -p 54322 aiagent@34.133.17.22 -i /Users/token/Work/sshfile/id_rsa_aiagent` | `/home/aiagent/apps/codex-proxy` | 当前生产环境，Pro 账号 |
| `GCMakePopular` | `34.70.149.162` | `ssh -p 54322 makepopular@34.70.149.162 -i /Users/token/Work/sshfile/id_rsa_makepopular` | `/home/makepopular/apps/codex-proxy` | 当前生产环境，Pro 账号 |
| `GCMakePopularOne` | `34.9.173.184` | `ssh GCMakePopularOne`（管理员 `makepopularone`，端口 `33311`） | `/home/codexproxy/apps/codex-proxy` | 2026-11-03 新部署，独立用户 `codexproxy`；仅回环 8221，SSH 隧道访问；账号登录待完成 |
| `GCAIProxy` | `35.247.84.183` | `ssh GCAIProxy`（`aiproxy`，端口 `33311`） | `/srv/pluto-ai-proxy` | 2026-11-10 已核验：Docker Compose `proxy` 服务，容器 `pluto-proxy`，8221 服务及 Codex 认证正常；默认 6 并发、8 排队、180 秒等待 |

2026-11-03 安全事件迁移：旧 `AIAPI` 的 8221 保持关闭。新 `GCMakePopularOne`
从仓库提交 `a9e43b6c8609184d717600a5920ca1bf2dc46171` 重新构建 2.1.9，
不使用旧机登录凭据或构建产物。新 API Key 独立生成，保存在该机
`shared/codex-proxy.env`；不在文档中展开。用户选择暂缓账号登录，当前仅完成程序部署。

新机访问：`ssh -N -L 127.0.0.1:18221:127.0.0.1:8221 GCMakePopularOne`，
浏览器打开 `http://127.0.0.1:18221/#/info`。登录必须使用服务账号：
`sudo -iu codexproxy env PATH=/home/codexproxy/runtime/node/bin:/usr/bin:/bin codex login --device-auth`，
完成后通过带新服务 Key 的 `POST /auth/reload` 加载账号。

该节点使用自动生成的 `pm2-codexproxy.service` 运行 PM2；服务沙箱隐藏其他业务目录，
release 目录只读，共享数据可写。SELinux 为当前 Node/PM2 入口设置 `bin_t`，
PM2 PID 文件位于 `/run/pm2-codexproxy/pm2.pid`。升级 Node 后须核对入口标签及服务路径。
专属用户的 nft 网络规则阻断数据库、内网及元数据 HTTP，仅允许 DNS、HTTPS 和响应流量。
原主机其他服务保持运行，公网未开放新 8221。

2026-09-20 核验到的 8221 生产节点为表中的前三台，此记录仅反映当时状态。原 `GCUbuntuDemo`（旧公网地址
`35.201.250.172`，现对应实例地址 `104.155.193.240`）当前没有运行 codex-proxy 的
`8221` 监听，不计入当时三台生产节点；保留该信息仅用于历史追溯。

新增服务器时先在本表登记名称、SSH 连接方式和应用根目录。不要在文档中记录私钥内容、
`PROXY_API_KEY`、Codex 登录 token 或其他凭据。

## 默认并发与等待队列

新部署统一采用以下项目默认配置，`config/default.yaml`、配置校验和账号池运行时
兜底值保持一致：

```yaml
auth:
  max_concurrent_per_account: 6
  max_queued_requests: 8
  queue_timeout_ms: 180000
```

单账号同时执行最多 6 个请求；执行槽位占满后，最多再接受 8 个等待请求，按 FIFO
顺序获得释放的槽位。等待上限为 180 秒，从入队时开始计算，不包含获得槽位后的
上游执行时间。Codex Responses、Messages、Chat Completions 等使用共享处理器的请求，
以及 Responses compact 请求，共用该账号池队列。

- 客户端取消或断开时立即移出队列，不占用执行槽位。
- 队列满返回 HTTP 503，错误码为 `account_queue_full`；等待超时返回 HTTP 503，
  错误码为 `account_queue_timeout`。响应包含 `Retry-After: 5` 和
  `X-Codex-Proxy-Error-Code`；Responses SSE 使用对应的 `response.failed` 错误码。
- 执行槽位在请求生命周期结束后释放，长请求不会因为超过五分钟而被自动释放；
  同步诊断请求不能越过队列抢占刚释放的槽位。
- `max_queued_requests: 0` 可显式关闭排队。`data/local.yaml` 中已有的显式配置继续
  覆盖项目默认值；升级不会自动将旧的 `max_concurrent_per_account: 3` 改为 6，
  应在部署时核对并调整。只合并相关配置项，保留该文件其他设置。

`GET /health` 的 `concurrency` 应显示 `max_concurrent_per_account: 6`、`total_slots: 6`、
`queue_limit: 8` 和 `queue_timeout_ms: 180000`。`used_slots`、`available_slots` 与
`queued_requests` 为实时计数，部署验收时核对它们随请求执行和完成正常变化。
客户端及入口代理的超时应覆盖排队时间和执行时间；客户端仍可能先于服务端排队上限超时。

## GCAIProxy 当前生产部署（Docker Compose）

### 目录与运行约束

- Compose 文件：`/srv/pluto-ai-proxy/compose.yaml`，服务名 `proxy`，容器名 `pluto-proxy`。
- 基础配置：`/srv/pluto-ai-proxy/config/proxy-base`，只读挂载到 `/app/config`。
- 共享数据：`/srv/pluto-ai-proxy/proxy/data`，挂载到 `/app/data`；服务器覆盖配置为
  `/srv/pluto-ai-proxy/proxy/data/local.yaml`，采用上面的 6 / 8 / 180000 参数。
- Codex 登录目录：`/srv/pluto-ai-proxy/proxy/codex`，挂载到 `/home/proxy/.codex`。
- 发布制品：`/srv/pluto-ai-proxy/releases/<release-id>/`，保存提交号、构建记录、
  文件校验值及 `rollback/` 回滚资料；回滚配置仅 root 可读。
- 保留现有安全约束：用户 `991:991`、只读根文件系统、host 网络、640 MiB 内存、
  1 CPU、128 pids 上限，以及现有挂载、原生 TLS 模块和 SQLite 原生模块。

该节点的历史 PM2 路径 `/home/aiproxy/apps/codex-proxy` 不再作为当前发布入口。

### 发布与回滚

1. 从待发布 Git 提交的干净源码构建，完成 TypeScript 编译及相关测试，记录完整提交号。
   使用现有安全加固镜像或其受控构建流程；针对模块更新逐一核对变更及产物，保留安全约束。
2. 在新 release 目录保存原 Compose、`local.yaml`、权限/所有者和旧镜像标识。
   镜像标记使用可追溯的 release 名，并写入 `org.opencontainers.image.revision`。
3. 先在无网络、不挂载生产账号的独立容器中验证调度：默认 6 执行 / 8 等待、FIFO、
   180 秒超时、取消、溢出、账号不可用及长请求不误释放；再校验候选 Compose 和配置。
4. 等待正在执行的请求结束，按受控发布窗口切换配置并重建 `proxy` 服务；
   重建会中断仍在执行的请求。不要启动或重启其他业务服务。

   ```bash
   docker compose -f /srv/pluto-ai-proxy/compose.yaml \
     up -d --no-deps --pull never --force-recreate proxy
   ```

5. 核对运行镜像、提交标签和产物校验值，确认容器 `healthy`、账号已认证、并发参数正确，
   无 OOM 或持续重启；从实际客户端链路验证一次 Responses SSE 收到 `response.completed`。
   同时检查 HTTP 状态及队列/流错误日志。
6. 关键验收失败时恢复本次备份的 Compose 和配置，保留原权限/所有者，重新创建
   `proxy` 使用旧镜像，并重复健康验收。代码回滚不恢复或覆盖账号及业务数据。

### 2026-11-10 发布记录

当前已验收提交为 `374132ef0a8b39b2f4a4306b2bcd412f459e57ee`，镜像
`pluto-proxy:git-374132ef0a8b`，镜像 ID
`sha256:89293d9c8a801edd80dfa55c93c5053f7b9023cf91adb6dd5ad1bfe7f0e5411c`。
release 目录为 `/srv/pluto-ai-proxy/releases/git-374132ef0a8b/`，其 `rollback/` 保留
切换前配置及镜像信息。该次发布使用服务器覆盖配置 6 / 8 / 180000；将项目默认并发
由 3 调为 6 的源码变更发生在此提交之后。

该提交的干净源码快照通过 14 个文件、156 项相关测试及 TypeScript 编译，覆盖队列、
HTTP 断开、Responses 错误协议和路由回归。线上 6 个运行模块哈希与构建产物全部一致；
本机经客户端链路的 Responses SSE 返回 HTTP 200、`response.completed`，耗时约
3.588 秒，请求 ID `664cd7b2`。部署后短时观察到 28 条 Responses/Messages 请求日志
均为 HTTP 200，未发现已检查的流错误，容器无 OOM、无自动重启。

首次队列部署为 `pluto-proxy:queue-20261110-065429`，镜像 ID
`sha256:0dca42ae77b69a1ed7664524f60df16c94881e133fa661aac23d2e145ec53c3d`，
回滚资料位于 `/srv/pluto-ai-proxy/releases/queue-20261110-065429/rollback/`。
当时 SSE 验证耗时 3.943 秒，请求 ID `a4dc11f4`。扩大回归另发现既有
`usage-stats.test.ts` 精确对象断言遗漏 `tracking_started_at` 字段；该实现及测试未修改，
不计入上述 156 项通过结果。

## PM2 节点登录方式与部署环境

### SSH 登录命令

以下命令在本地终端执行。三台服务器均通过 SSH 连接；`GCCollaborators` 使用公网的
`22` 端口，另外两台使用公网的 `54322` 端口。私钥只保存在本地指定路径，不要复制到
仓库或写入脚本。

```bash
# GCCollaborators（公网 SSH，22 端口）
ssh -p 22 collaborators@34.28.243.240 \
  -i /Users/token/Work/sshfile/id_rsa_collaborators

# AIAPI（公网 SSH）
ssh -p 54322 aiagent@34.133.17.22 \
  -i /Users/token/Work/sshfile/id_rsa_aiagent

# GCMakePopular（公网 SSH）
ssh -p 54322 makepopular@34.70.149.162 \
  -i /Users/token/Work/sshfile/id_rsa_makepopular
```

### 已核验的运行环境

以下信息按 2026-09-20 三台生产节点的实际环境记录；Node.js 的补丁版本可以随系统维护
升级，但必须保持在 24.x。三台服务器均使用同一套 Node.js + PM2 + Rust/N-API 部署方式，
应用通过 `0.0.0.0:8221` 对外提供服务。

| 服务器 | 系统环境 | Node.js | 进程管理 | 应用端口 | 当前账号类型 |
| --- | --- | --- | --- | --- | --- |
| `GCCollaborators` | Linux x86_64，EL9，内核 `5.14.0-419.el9.x86_64` | `v24.19.0` | PM2 | `8221` | Plus |
| `AIAPI` | Linux x86_64，EL9，内核 `5.14.0-615.el9.x86_64` | `v24.11.1` | PM2 | `8221` | Pro |
| `GCMakePopular` | Linux x86_64，EL9，内核 `5.14.0-522.el9.x86_64` | `v24.11.1` | PM2 | `8221` | Pro |

三台服务器的部署目录均遵循以下结构：

- 应用代码：各自 `APP_ROOT/releases/<release-id>`，`current` 软链接指向当前版本。
- 共享配置：`APP_ROOT/shared/codex-proxy.env`，权限必须为 `600`。
- 共享数据：`APP_ROOT/shared/data`，每个 release 的 `data` 链接到该目录。
- 代码来源：`https://github.com/meeBillyoo/codex-proxy.git` 的 `dev` 分支。
- 构建要求：根项目、`native/` 原生 TLS 模块和 `web/` 前端都必须分别安装依赖并构建。
- 服务管理：PM2 应用名为 `codex-proxy`；发布完成并验收通过后执行 `pm2 save`。

## PM2 节点统一参数

登录目标服务器后先设置该服务器的参数。除 `APP_ROOT` 外，所有服务器原则上使用相同
值：

```bash
APP_ROOT="$HOME/apps/codex-proxy"
REPO_URL=https://github.com/meeBillyoo/codex-proxy.git
DEPLOY_BRANCH=dev
PORT=8221
PM2_APP_NAME=codex-proxy
```

标准目录结构如下：

```text
<APP_ROOT>/
├── current -> releases/<release-id>
├── releases/
│   ├── <previous-release-id>/
│   └── <release-id>/
└── shared/
    ├── codex-proxy.env
    └── data/
```

约束：

- `releases/<release-id>` 是可回滚的完整源码和构建产物。
- `current` 只指向通过切换前检查的 release。
- 每个 release 的 `data` 必须链接到 `shared/data`。
- `shared/codex-proxy.env` 必须保持 `600` 权限。
- 切换和回滚不得覆盖或删除 `shared`。
- 不在 release 中直接开发或手工修改源码；修复应提交到仓库，再部署新 release。

## PM2 节点运行时准备

### Node.js、npm、PM2 和 Rust

项目要求 Node.js 24。Linux 原生 TLS transport 需要 Rust/N-API 构建工具链：

```bash
export NVM_DIR="$HOME/.nvm"

if [ ! -s "$NVM_DIR/nvm.sh" ]; then
  curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
fi

. "$NVM_DIR/nvm.sh"
nvm install 24
nvm use 24
nvm alias default 24

if ! command -v cargo >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
  . "$HOME/.cargo/env"
fi

npm install --global npm@11.9.0 pm2

node --version
npm --version
pm2 --version
cargo --version
```

`node --version` 必须为 `v24.x.x`。非交互 SSH 不一定加载 nvm；自动化脚本和运维命令
必须显式加载 `$HOME/.nvm/nvm.sh`，不能假定 `npm` 和 `pm2` 已经位于 `PATH`。

### Codex CLI 账号

使用运行 PM2 的同一个系统用户安装并登录 Codex CLI：

```bash
codex --version
codex login
test -f "${CODEX_HOME:-$HOME/.codex}/auth.json"
```

服务读取该用户的 `${CODEX_HOME:-$HOME/.codex}/auth.json`。不得把 auth 文件复制进
release，也不得在部署日志中打印其中的 token。

### 共享配置

创建标准目录并写入服务器自己的环境文件：

```bash
mkdir -p "$APP_ROOT/releases" "$APP_ROOT/shared/data"
touch "$APP_ROOT/shared/codex-proxy.env"
chmod 600 "$APP_ROOT/shared/codex-proxy.env"
```

环境文件至少提供：

```dotenv
PROXY_API_KEY=<server-specific-secret>
```

各服务器应使用独立、高熵的 Key。不要在命令行参数、Git、聊天记录或部署文档中保存
真实 Key。

## PM2 节点标准发布流程

### 1. 登录并设置参数

```bash
export NVM_DIR="$HOME/.nvm"
. "$NVM_DIR/nvm.sh"
nvm use 24
export PATH="$HOME/.cargo/bin:$PATH"

APP_ROOT="$HOME/apps/codex-proxy"
REPO_URL=https://github.com/meeBillyoo/codex-proxy.git
DEPLOY_BRANCH=dev
PORT=8221
PM2_APP_NAME=codex-proxy
```

### 2. 创建 release

每次发布创建新目录，不在 `current` 指向的运行版本中执行 `git pull`：

```bash
set -e

RELEASE_ID="$(date -u +%Y%m%d-%H%M%S)"
RELEASE_DIR="$APP_ROOT/releases/$RELEASE_ID"

mkdir -p "$APP_ROOT/releases" "$APP_ROOT/shared/data"

git clone --depth 1 --branch "$DEPLOY_BRANCH" \
  "$REPO_URL" \
  "$RELEASE_DIR"

ln -s ../../shared/data "$RELEASE_DIR/data"
```

记录部署提交，后续验收必须确认 `HEAD` 与远端分支一致：

```bash
git -C "$RELEASE_DIR" fetch --prune origin
git -C "$RELEASE_DIR" rev-parse HEAD
git -C "$RELEASE_DIR" rev-parse "origin/$DEPLOY_BRANCH"
```

### 3. 安装依赖和构建

根项目、原生模块和 Web 项目有各自的依赖安装步骤，三者都不能省略：

```bash
cd "$RELEASE_DIR"
npm ci

cd "$RELEASE_DIR/native"
npm ci
npm run build
test -s codex-tls.linux-x64-gnu.node

cd "$RELEASE_DIR/web"
npm ci

cd "$RELEASE_DIR"
npm run build
test -s dist/index.js
test -s public/index.html
```

根目录的 `npm run build` 只构建 Web 和 TypeScript，不会生成 Linux 原生 TLS 模块。
必须单独执行 `native/npm run build`。

2026-09-18 曾发生 release 漏掉 `native/codex-tls.linux-x64-gnu.node` 的事故，PM2
连续重启后进入 `errored`，日志为：

```text
Cannot find module 'codex-tls-linux-x64-gnu'
```

### 4. 切换前检查

验证原生模块导出：

```bash
cd "$RELEASE_DIR"
node - <<'NODE'
const bindings = require("./native/index.js");
for (const name of ["httpGet", "httpPost", "httpPostStream"]) {
  if (typeof bindings[name] !== "function") {
    throw new Error(`native export missing: ${name}`);
  }
}
console.log("native addon OK");
NODE
```

确认 release 没有意外源码改动；允许的未跟踪项只有标准 `data` 软链接和构建产物：

```bash
git -C "$RELEASE_DIR" status --short --branch
readlink "$RELEASE_DIR/data"
```

### 5. 原子切换 current

先记录旧 release，再替换 `current`：

```bash
OLD_RELEASE="$(readlink -f "$APP_ROOT/current" 2>/dev/null || true)"
echo "Previous release: $OLD_RELEASE"

ln -sfn "$RELEASE_DIR" "$APP_ROOT/current.next"
mv -Tf "$APP_ROOT/current.next" "$APP_ROOT/current"
```

`OLD_RELEASE` 是本次发布的直接回滚目标。在新版本验收完成前不得删除它。

### 6. 创建或重启 PM2 任务

已有任务时，保留 PM2 中的现有运行环境并重启：

```bash
if pm2 describe "$PM2_APP_NAME" >/dev/null 2>&1; then
  pm2 restart "$PM2_APP_NAME"
else
  set -a
  . "$APP_ROOT/shared/codex-proxy.env"
  set +a

  export NODE_ENV=production
  export PORT
  export CODEX_PROXY_HOST=0.0.0.0

  pm2 start "$(command -v npm)" \
    --name "$PM2_APP_NAME" \
    --cwd "$APP_ROOT/current" \
    --interpreter "$(command -v node)" \
    --time \
    -- start
fi
```

如果本次发布同时修改了 `shared/codex-proxy.env`，必须先加载新值，并使用
`--update-env` 重启：

```bash
set -a
. "$APP_ROOT/shared/codex-proxy.env"
set +a
export NODE_ENV=production
export PORT
export CODEX_PROXY_HOST=0.0.0.0
pm2 restart "$PM2_APP_NAME" --update-env
```

默认不要设置 `CODEX_PROXY_DISABLE_WS`：服务优先使用上游 Responses WebSocket，
无状态请求遇到握手/传输故障会自动回退到 HTTP SSE。只有目标网络完全无法访问上游
WebSocket 时，才在 `shared/codex-proxy.env` 中设置
`CODEX_PROXY_DISABLE_WS=1` 并用 `--update-env` 重启。

不要在切换前执行 `pm2 save`。只有新 release 通过全部验收后才保存任务列表。

## PM2 节点验收

### 进程和启动日志

```bash
pm2 status "$PM2_APP_NAME"
pm2 describe "$PM2_APP_NAME"
pm2 logs "$PM2_APP_NAME" --lines 120 --nostream
ss -lntp | grep ":$PORT "
```

PM2 必须为 `online`，观察期间 restart 计数不能继续增长。启动日志必须包含：

```text
[TLS] Using native (rustls) transport
Status: Authenticated
```

### 健康和鉴权

```bash
BASE_URL="http://127.0.0.1:$PORT"

curl -fsS "$BASE_URL/health"

set -a
. "$APP_ROOT/shared/codex-proxy.env"
set +a

# 不带 Key 必须返回 401。
curl -sS -o /dev/null -w '%{http_code}\n' \
  "$BASE_URL/v1/models"

# 带 Key 必须返回 200。
curl -sS -o /dev/null -w '%{http_code}\n' \
  "$BASE_URL/v1/models" \
  -H "Authorization: Bearer $PROXY_API_KEY"
```

`/health` 必须返回 HTTP `200`，并包含 `"status":"ok"`、
`"authenticated":true` 和 active 账号状态。

### 外部验证

从另一台机器验证该服务器的公网地址：

```bash
curl -fsS "http://<server-public-ip>:$PORT/health"
```

如果服务器本机正常但公网超时，检查云防火墙是否允许 TCP `8221`。生产环境应限制
可信来源 IP，或者在公网入口前配置 HTTPS 反向代理。

### 最终验收清单

- `HEAD` 与 `origin/$DEPLOY_BRANCH` 一致。
- 原生 TLS 模块存在并能加载三个预期导出。
- 根项目、Web 和 TypeScript 生产构建成功。
- `current` 指向本次 release，`data` 指向 `shared/data`。
- PM2 任务为 `online`，restart 计数稳定。
- `0.0.0.0:8221` 正常监听。
- `/health` 返回 HTTP `200` 且认证账号 active。
- `/health` 的并发配置符合默认 6 执行 / 8 排队 / 180 秒等待，或有明确记录的节点覆盖值。
- `/v1/models` 无 Key 返回 `401`，正确 Key 返回 `200`。
- 模型同步日志正常，没有新的启动错误。
- 公网健康检查成功。

验收全部通过后执行：

```bash
pm2 save
```

## PM2 节点回滚

任何关键验收失败都应立即回滚，不在故障 release 上临时堆叠修改：

```bash
ROLLBACK_RELEASE="$APP_ROOT/releases/REPLACE_WITH_PREVIOUS_RELEASE_ID"

test -d "$ROLLBACK_RELEASE"
ln -sfn "$ROLLBACK_RELEASE" "$APP_ROOT/current.next"
mv -Tf "$APP_ROOT/current.next" "$APP_ROOT/current"
pm2 restart "$PM2_APP_NAME"
curl -fsS "http://127.0.0.1:$PORT/health"
pm2 save
```

回滚只切换代码和构建产物。不得删除或回滚 `shared/data`，不得覆盖
`shared/codex-proxy.env`。

## PM2 节点日常运维

```bash
export NVM_DIR="$HOME/.nvm"
. "$NVM_DIR/nvm.sh"
nvm use 24

pm2 status codex-proxy
pm2 describe codex-proxy
pm2 logs codex-proxy --lines 200 --nostream
```

服务启动后如果重新执行了 `codex login` 或替换认证文件，可重启或热加载账号：

```bash
pm2 restart codex-proxy

set -a
. "$APP_ROOT/shared/codex-proxy.env"
set +a
curl -fsS -X POST "http://127.0.0.1:$PORT/auth/reload" \
  -H "Authorization: Bearer $PROXY_API_KEY"
```

## PM2 节点常见故障

### 非交互 SSH 找不到 npm 或 PM2

原因通常是未加载 nvm：

```bash
export NVM_DIR="$HOME/.nvm"
. "$NVM_DIR/nvm.sh"
nvm use 24
```

### PM2 为 errored

```bash
pm2 describe codex-proxy
pm2 logs codex-proxy --lines 200 --nostream
```

如果出现 `Cannot find module 'codex-tls-linux-x64-gnu'`，说明 release 不完整。标准处理
是构建一个包含 Linux 原生模块的新 release；紧急恢复时可以先回滚到上一个完整 release。

### 客户端仍请求 api.openai.com

如果错误 URL 是 `https://api.openai.com/v1/responses`，请求没有进入本代理。检查 Codex
App 的 `model_provider`、`base_url` 和 Bearer Token，完全退出并重新打开 App，然后
新建会话。旧会话可能继续使用创建时保存的 provider。

客户端基础地址应为：

```text
http://<server-public-ip>:8221/v1
```

### PM2 开机恢复

PM2 节点由既有 PM2 运维机制恢复进程。本项目不自行创建 systemd 服务，也不在
日常发布中重复执行 `pm2 startup`。如果服务器重启后任务没有自动恢复，登录相同系统
用户执行：

```bash
pm2 resurrect
```

随后重新执行完整验收。
