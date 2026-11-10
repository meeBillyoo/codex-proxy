# GCAIProxy 并发与等待队列

2026-11-10 针对 `35.247.84.183:8221` 的调整：

```yaml
auth:
  max_concurrent_per_account: 6
  max_queued_requests: 8
  queue_timeout_ms: 180000
```

Codex Responses、Messages、Chat Completions 等使用共享代理处理器的请求，以及
Responses compact 请求，共用账号池的 FIFO 队列。6 个请求执行时，最多另有 8 个等待；
队列满或等待超过 180 秒时返回 HTTP 503，并包含 `Retry-After: 5` 和
`X-Codex-Proxy-Error-Code: account_queue_full` / `account_queue_timeout`。
Responses SSE 同时提供对应的 `response.failed` 错误代码。客户端取消会立即移除等待项。
客户端自身的请求超时仍然可能早于服务端排队上限。

`GET /health` 的 `concurrency` 增加 `queued_requests`、`queue_limit`、
`queue_timeout_ms`。执行请求仅在生命周期结束后释放容量，不再因为超过五分钟而
自动忘记执行中的槽位。同步诊断请求不能越过队列占用刚释放的槽位。

该服务器当前实际运行 `/srv/pluto-ai-proxy/compose.yaml` 中的 `proxy` 服务，
容器名为 `pluto-proxy`。本次以现有安全加固镜像为基础，只替换经过差异核对的
排队相关模块；保留其用户、只读文件系统、网络、挂载、资源限制和原生 TLS 模块。
服务器参数写入 `/srv/pluto-ai-proxy/proxy/data/local.yaml`，不改变其他节点的并发配置。

发布前保存原 compose、local.yaml 和镜像标识。新镜像先在无网络且不挂载生产账号
的容器内验证调度逻辑，再更新 compose 并重建 `proxy` 服务。健康验收不通过时恢复
原 compose 和配置，重新启动旧镜像。新版本制品和回滚资料存放于服务器
`/srv/pluto-ai-proxy/releases/queue-<timestamp>/`，其中回滚配置仅 root 可读。

验证范围：账号池六并发/八排队、FIFO、180 秒超时、排队取消、队列溢出、账号不可用、
长请求不误释放、HTTP 客户端断开、Responses 错误协议、相关路由回归与 TypeScript 编译。

本次已发布版本：`pluto-proxy:queue-20261110-065429`，镜像 ID
`sha256:0dca42ae77b69a1ed7664524f60df16c94881e133fa661aac23d2e145ec53c3d`。
回滚资料目录：`/srv/pluto-ai-proxy/releases/queue-20261110-065429/rollback/`。
2026-11-10 本机经实际客户端链路验证 Responses SSE，返回 HTTP 200、
`response.completed`，耗时 3.943 秒，请求 ID `a4dc11f4`。
目标验证 14 个文件、157 项测试全部通过，TypeScript 编译通过。扩大回归中另有一个
既有的 `usage-stats.test.ts` 精确对象断言失败：预期漏了现有的 `tracking_started_at` 字段；
该实现和该测试本次均未修改。
