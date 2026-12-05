# 测试指南 / Test Suite

[文档索引](../docs/README.md) · [维护指南](../docs/MAINTENANCE.md)

以下命令从仓库根目录执行。先安装根目录依赖；前端测试另需 `npm --prefix web ci`。默认测试与真实上游测试分开，不能把 mock 通过当成真实账号验收。

## 日常回归

默认套件：

```bash
npm test
```

单元测试：

```bash
npm run test:unit
```

集成测试：

```bash
npm run test:integration
```

API 端到端测试（模拟外部边界，不连接真实 Codex）：

```bash
npm run test:e2e
```

前端组件测试：

```bash
npm run test:web
```

运行单个文件（例：账号排队回归）：

```bash
npm test -- tests/unit/account/account-pool-queue.test.ts
```

类型检查与构建不是上述测试的替代品，提交前另执行：

```bash
npm run typecheck:scripts
```

```bash
npm run build
```

## 目录与配置

| 位置 | 用途 | 默认 `npm test` 是否包含 |
| --- | --- | --- |
| `tests/unit/` | 单模块、边界和回归测试；含单账号认证、队列、WS、协议、配置、打包约束 | 是 |
| `tests/integration/` | 多模块协作 | 是 |
| `tests/contract/` | 协议契约与固定样本 | 是 |
| `tests/e2e/` | Hono 路由到外部边界的 API 行为 | 是 |
| `web/src/**/__tests__`、`web/src/**/*.test.ts(x)` | 前端组件、hooks、i18n 键一致性测试 | 否，`test:web` |
| `tests/real/` | 对运行中代理发请求，可能消耗真实上游额度 | 否，`test:real` |
| `tests/bench/`、`tests/scripts/` | 手动 benchmark / 诊断脚本 | 否，逐个审阅后使用 |
| `tests/_helpers/`、`tests/_fixtures/` | 共享 mock、配置、JWT、SSE、WS 工具与测试样本 | 辅助文件，不是独立套件 |

- [根 vitest.config.ts](../vitest.config.ts)：收集 unit、integration、contract、e2e 的 `.test.ts` / `.spec.ts`，Node 环境，加载 [setup.ts](setup.ts)。不包含 Electron 套件。
- [tests/real/vitest.config.ts](real/vitest.config.ts)：只收集 real，配置 60 秒超时；与默认配置分开，不自动加载根测试 setup。使用 `maxWorkers: 1` 串行执行。
- 根 setup 将 `CODEX_HOME`、`CODEX_PROXY_DATA_DIR` 指向 `/tmp` 下以进程号隔离的目录，并创建虚假测试凭据、设置测试 Key；不要把这些值当作可用账号。

## 测试约定与边界

- 后端测试使用 `@src/`、`@helpers/`、`@fixtures/` 别名，尽量复用已有辅助模块。`tests/unit/` 的子目录与 `src/` 分层一一对应（account、config、http、protocols、upstream、observability 等），新增测试放到对应目录。
- 单元测试可 mock 被测模块的依赖；E2E 尽量只 mock 外部边界，保留真实路由和协议转换。
- [E2E setup](./_helpers/e2e-setup.ts) 管理传输、配置与后台任务等 mock；增加路由时先检查相关 mock 是否覆盖新副作用。
- 新测试不能依赖开发者真实 `~/.codex`、生产数据或远程服务器。不要把“运行 npm test”扩展为启动带真实账号的服务。
- 队列测试覆盖 FIFO、满队列、超时、取消、账号不可用、槽位释放；WS 测试覆盖握手失败、早断、续链与安全降级。
- 协议测试覆盖流式和非流式、工具并行、usage、错误事件、图片去重；不要只断言 HTTP 200。

```text
测试 → Hono App → Route → 协议转换 / 共享代理处理 → CodexApi → Mock Transport
       真实路由与中间件                         外部网络边界替换
```

## 真实上游测试：单独授权

`npm run test:real` 会通过已有代理发起真实请求，需要先明确目标、账号、预算和测试范围。运行前显式设置 `PROXY_URL` 与 `PROXY_API_KEY`，不要依赖 helper 的默认 Key。优先用单个测试文件控制范围：

```bash
PROXY_URL=http://127.0.0.1:8080 npm run test:real -- tests/real/models.test.ts
```

上例假定 Key 已安全注入进程环境；不在命令中写真实密钥。

特别注意：

- [real/_helpers.ts](real/_helpers.ts) 在代理不可达时设置跳过标记，部分用例直接 `return`；测试报告为绿色也可能没有真正执行断言。验收要检查日志、请求是否发送和实际覆盖项。
- 套件不限制账号必须为 Free、Plus 或 Pro；结果依赖当次实际账号、模型权限和额度。不能从旧文档推断某个套餐已通过。
- 图片、工具、并发和缓存测试可能产生较多请求；部分测试还有 `REAL_DEFAULT_TOOL` / `REAL_IMAGE_MODEL` 等开关，先阅读对应文件。
- [tests/scripts/official-agent-sessions.ts](scripts/official-agent-sessions.ts) 的默认地址指向历史远程节点。**不要直接执行不带目标配置的 `npm run test:official-agent-sessions`**；获准后必须显式设置 `OFFICIAL_AGENT_BASE_URL` 和对应 Key。它会创建 session、执行 turn 并清理 session。
- `tests/scripts/e2e-session-affinity.py` 属于遗留手动工具，名称不代表当前单账号行为契约；使用前审查接口、目标及写操作。

## Lite 与原生模块

[LITE 文档](../scripts/portable/README.md) 描述制品检查。`npm run test:lite` 会先构建、打包再运行制品测试，涉及子进程、临时目录和本地监听，不属于纯单元测试。

默认允许不完整的平台原生模块矩阵，但当前主机模块仍必须存在；一次本机通过不代表 Windows/macOS/Linux 全矩阵通过。Linux glibc/musl 要在对应环境核验。

## 如何记录验收

记录命令、Node/npm 版本、Git 提交、通过/失败/跳过数量和未覆盖项。将源码回归、制品冒烟、真实上游、线上部署验收分开陈述。没有执行就明确写“未执行”，不要沿用历史发布记录中的通过数字。
