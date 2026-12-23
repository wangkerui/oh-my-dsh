# LePal Server：单 Node 服务

LePal 服务端最终是三层：**`lepal-portal`（仅 Nginx）→ `lepal-server`（一个 Node 服务）→ `lepal-storage-infrastructure`**。本文件说明 `lepal-server` 的边界；完整命令、路由和配置以同级 `lepal-server/README.md` 与 `lepal-server/docs/DEPLOYMENT.md` 为准。

## 三层

| 层 | 角色 |
|---|---|
| `lepal-portal` | Nginx + `site/` + `admin/` 静态资源；TLS 与统一域名。没有 Node、`package.json`、`node_modules` |
| `lepal-server` | 唯一的 Node 业务服务；唯一的监听业务端口（默认 `127.0.0.1:3100`） |
| `lepal-storage-infrastructure` | 持久业务数据；`local` 或 `mysql+s3`。只有它在 mysql+s3 模式下需要 `node_modules` |

客户端和浏览器只访问 portal 的 Nginx。lepal-server 不依赖 Nginx 也能运行（动态 API 与登录在 3100 上），但静态官网/控制台和 TLS 由 portal 提供。原 portal BFF、auth、feedback、update、plugin-index 的独立仓库已并入本仓库、不再作为独立生产进程；`services/zhaohu-auth-server-mock` 仅为开发 Mock。

## 一个进程、一个监听器

入口 `src/main.mjs` 创建一个 HTTP server，按路径分发到五个内嵌组件：

| 内嵌组件 | 路由示例 |
|---|---|
| portal-api（原门户 BFF） | `/portal-api/*`、`/download` |
| auth | `/login`、`/oauth/*` 等 |
| feedback | `POST /v1/logs`、`/api/v1/*` |
| update | `/dsh-desk/*`、`/api/v0/check_client_update`、`/internal/v1/*` |
| plugin-index | `/private/index.json`、`/public/index.json`、`/registry/*` |

portal-api 对后端的 admin 调用也在同一个 listener 上进行，用内部 `x-lepal-service` 头区分目标；不会为各组件另外监听独立的端口。`GET /healthz` 返回 `service: "lepal-server"`、三层名称与 `embedded` 列表。

## 三个令牌

| 变量 | 用途 |
|---|---|
| `LEPAL_SERVER_ADMIN_TOKEN` | 唯一的内部 admin 令牌：内嵌 plugin/update/feedback 的 admin API 与内嵌 portal-api 共用。只在服务端环境，绝不发给浏览器/客户端 |
| `LEPAL_SERVER_INGEST_TOKEN` | 仅 `POST /v1/logs` 的客户端凭据；桌面打包的 `LEPAL_FEEDBACK_SERVER_TOKEN` 必须与它相同 |
| `LEPAL_STORAGE_TOKEN` | 访问 storage 的 Bearer token；必须等于 storage 的 `STORAGE_TOKEN` |

admin 只需要一个令牌：五个组件同进程、同 listener、同一运维信任边界，拆成多个 admin token 不增加权限隔离，只会增加对齐与轮换成本。省略 admin 或 ingest token 时 `npm run dev` 每次生成新值；生产必须显式设置，否则 admin 是进程内一次性值、`POST /v1/logs` 不做 Bearer 鉴权。旧的按后端拆分的 token、URL 与端口变量已移除。

## 开发、测试、运行

```sh
cd ../lepal-server
npm run dev              # storage(local) + 招乎 Mock + 一个 lepal-server + Nginx
npm start                # 只运行 node src/main.mjs，不依赖 Nginx
node scripts/test.mjs    # 全部内嵌服务的单元测试
node scripts/e2e.mjs     # 真实隔离栈端到端检查
npm run test:ui          # 可选 Playwright 检查
npm run build:release    # 三层离线发布包
```

`npm run dev` 读取同级 `lepal-portal` 与 `lepal-storage-infrastructure`，开发端口为 Nginx 8080、storage 8790、lepal-server 3100、招乎 Mock 4500；未提供的三个令牌每次随机生成，lepal-server 运行产物在 `.runtime/`，而 local 模式的中央存储数据默认在 `lepal-storage-infrastructure/data/`，不放在 lepal-server 的 scratch 下。它需要 Nginx（Windows 可 `npm run setup:nginx`，其他平台安装 Nginx 并设 `NGINX_BIN`）。`npm start` 不读取开发用 `.env`，需要通过环境变量或 systemd `EnvironmentFile` 配置；此时没有静态官网/控制台和 TLS。

环境变量模板：开发 `.env.example`，生产 `deploy/lepal-server.env.example` 与 `deploy/lepal-storage.env.example`。核心包括 `PORTAL_PUBLIC_URL`、`PORTAL_API_HOST/PORT`、`PORTAL_DATA_DIR`、`PORTAL_MAX_PLUGIN_UPLOAD_MB`、`PORTAL_MAX_STAGING_MB`、`PORTAL_SESSION_HOURS`、`PORTAL_COOKIE_SECURE`、`PORTAL_TRUST_PROXY`、storage 的两个变量、`ZHAOHU_*`、`PORTAL_REDIRECT_URI` 与 `LEPAL_UPDATE_SERVER_*`。生产模板在 `lepal-server/deploy/`，安装位置约定为 `/etc/lepal/`。

## 数据边界

- 持久业务数据只在 storage：portal 审计、账号与令牌、反馈批次、更新产物、插件元数据与包；配置 `LEPAL_STORAGE_URL` 后，五个内嵌组件都通过它写入各自 namespace。
- 门户登录会话留在 lepal-server 进程内存，重启后重新登录，不写 storage，也不跨实例共享。
- 更新暂存在 `PORTAL_DATA_DIR/staging`，是本地临时文件，默认 24 小时过期，发布后删除。
- `PORTAL_DATA_DIR` 下按组件的本地目录只在未配置 `LEPAL_STORAGE_URL` 时作为回退；配置后保持为空。e2e 对此有断言。只有 storage 的 `STORAGE_DATA_DIR`（local）或 MySQL/S3 需要长期备份。

## 与 Nginx-only portal 的关系

`lepal-portal` 只剩 Nginx 配置模板、`site/` 与 `admin/`。lepal-server 的 `scripts/render-nginx.mjs` 读取它的模板，把所有动态路径代理到唯一上游 `127.0.0.1:PORTAL_API_PORT`（默认 3100），并负责 TLS 配置。生产应把 `PORTAL_PUBLIC_URL` 设为 Nginx 对外的 origin；省略时 lepal-server 使用自己的监听 origin，只适合直接访问 Node 或开发。

## 验证状态与限制

2026-12-23 在 Node.js 22.22.1 上复核：`node scripts/test.mjs` 172 项、`node scripts/e2e.mjs` 15/15 组通过，离线发布包构建测试通过。e2e 断言只有一个 lepal-server 子进程、内嵌组件没有独立进程/日志，配置 storage 后本地回退目录为空。`npm run test:ui` 未运行；`playwright-core` 已不是包依赖，需要另行提供。

真实 MySQL/TDSQL 与 S3 的网络集成尚未在本机验证（local 模式与配置完整性有测试）。lepal-server 是单实例设计（内存会话）；更新功能不含代码签名，也不是商业发布平台；插件是可执行代码，服务不审计其行为。更新部署的 release ID 需与桌面客户端一致：lepal-server 内置 test 默认 `740f6a3ed25188bf4ece93d7687e1395`，桌面打包默认仍为 `0123456789abcdef0123456789abcdef`，部署时请显式对齐。
