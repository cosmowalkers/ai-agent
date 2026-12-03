# 本地性能与浏览器验证

这些脚本只属于测试基础设施，不会修改 API、Web、数据库迁移或部署配置。

## `/health` 并发基线

从仓库根目录运行：

```powershell
pnpm bench:health
```

脚本默认会：

1. 申请一个可用的临时 TCP 端口；
2. 启动隔离的 Wrangler 本地 Worker；
3. 等待 `/health` 就绪；
4. 依次运行并发档位 `1,5,10,20,50`；
5. 每档发送 50 个请求；
6. 输出成功数、错误数、成功率、错误率、P50、P95、P99、最小/最大延迟；
7. 结束时清理 Worker、端口和临时持久化目录。

如果 API 已经由其他方式启动，可以复用它：

```powershell
pnpm bench:health -- --url http://127.0.0.1:8788 --requests 100 --concurrency 1,5,10,20
```

机器可读输出：

```powershell
pnpm bench:health -- --format json
```

这只是 API Worker + D1 健康查询的基线，不代表聊天、模型上游、流式响应或生产容量。

## 浏览器 E2E 启动条件

先构建 Web，再启动一个本地 Web 服务。静态导出不能使用 `next start`，可使用任意只服务 `apps/web/out` 的本地静态服务器，并把 `/chat` 映射到 `out/chat.html`：

```powershell
pnpm --filter web build
pnpm --filter web test:browser:preflight -- --url http://127.0.0.1:3000
pnpm --filter web test:browser -- http://127.0.0.1:3000
```

`workspace.browser.mjs` 使用真实浏览器访问真实 DOM，并通过 init script 拦截 `/rpc/*` 请求。因此它覆盖真实的浏览器、React、布局、交互和状态合并，但不覆盖真实 API、D1、Cookie、模型或生产 Pages Worker。

完整真实 API E2E 还需要一个单独的测试环境：

```text
真实浏览器
  -> 本地 Web
  -> 本地 API Worker
  -> 隔离 D1
  -> 固定响应的模型替身
```

不要用生产账号、生产 D1 或真实模型费用来运行浏览器回归。

`test:browser:preflight` 不会启动服务，不会登录，不会部署，只检查 Node 版本、浏览器脚本、Fixture、agent-browser、构建产物和本地 Web 地址。
