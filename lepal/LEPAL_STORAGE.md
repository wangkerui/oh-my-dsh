# LePal 持久化与三层架构

## 结论

LePal 服务端最终只有三层：**`lepal-portal`（仅 Nginx）→ `lepal-server`（一个 Node 服务）→ `lepal-storage-infrastructure`（持久化）**。

1. `lepal-portal` 只有 Nginx 配置模板、`site/` 和 `admin/` 静态资源；没有 Node 运行时、`package.json` 或 `node_modules`。TLS、统一域名和静态文件都在这一层。
2. `lepal-server` 是唯一的 Node 业务服务。入口 `src/main.mjs` 只创建一个 HTTP listener，内嵌 portal-api、auth、feedback、update 与 plugin-index；BFF 对后端的 admin 调用也回到同一个 listener。原来的独立仓库已并入并退役，不再是生产进程；`services/zhaohu-auth-server-mock` 仅为开发 Mock。
3. 持久业务数据只在 `lepal-storage-infrastructure`。它支持互斥的 `local` 与 `mysql+s3` 模式，配置不完整或连接失败时启动失败，不降级到本地。只有它在 `mysql+s3` 模式下需要 `mysql2` 与 `@aws-sdk/client-s3`。

三个令牌是最终模型：`LEPAL_SERVER_ADMIN_TOKEN`（一个共享内部 admin 令牌，供内嵌 plugin/update/feedback admin API 与内嵌 portal-api 使用）、`LEPAL_SERVER_INGEST_TOKEN`（仅 `POST /v1/logs` 的客户端凭据）、`LEPAL_STORAGE_TOKEN`（必须等于 storage 的 `STORAGE_TOKEN`）。原来的按后端拆分 token、URL 与端口已移除。

## 为什么把持久化做成独立层

账号、反馈批次、更新安装包和插件数据原本各自写数据目录；生产要维护多个持久卷、多套备份和升级步骤，业务镜像还得携带数据库/对象存储 SDK。新的划分把“数据放在哪里”从业务代码中抽离：

```text
浏览器 / 客户端
      │ 统一域名（HTTPS）
      ▼
lepal-portal —— Nginx：site/、admin/、TLS、反向代理
      │ http://127.0.0.1:3100
      ▼
lepal-server —— 一个 Node 进程，内嵌 portal-api、auth、feedback、update、plugin-index
      │ 内网 HTTP + Bearer LEPAL_STORAGE_TOKEN
      ▼
lepal-storage-infrastructure
  ├─ local：一个 STORAGE_DATA_DIR
  └─ mysql+s3：MySQL 元数据 + S3 对象字节
```

storage 不代理公网请求，也不知道业务字段的语义；它只保证文档读写、对象流式读写、哈希、Range、乐观 revision 与覆盖规则。业务规则、鉴权、校验和展示仍在 lepal-server 的内嵌模块里。

## 数据归属

namespace 名称保持不变：

| namespace | 使用方（均在 lepal-server 内嵌） | 持久化形态 |
|---|---|---|
| `lepal-portal` | portal-api 管理操作审计 | JSON 文档 |
| `lepal-auth-server` | auth 账号、浏览器会话、OAuth 授权与刷新令牌 | JSON 文档（含令牌哈希） |
| `lepal-feedback-server` | feedback 已接收的反馈批次 | 对象，前缀 `batches/` |
| `lepal-update-server` | update 安装包、blockmap、feed、策略与故障注入状态 | 对象 + JSON 文档 |
| `lepal-plugin-index` | plugin-index registry/public 元数据、插件 tarball、上传归档 | JSON 文档 + 对象 |

门户的浏览器登录会话在 lepal-server 进程内存中，不写 storage，也不跨实例共享；重启后管理员需要重新登录。更新上传暂存在 `PORTAL_DATA_DIR/staging`，是带 24 小时过期的本地临时文件，发布成功后删除，不属于长期业务数据。`PORTAL_DATA_DIR` 下按组件的本地目录只在未配置 `LEPAL_STORAGE_URL` 时作为回退；配置 storage 后保持为空，e2e 对此有断言。

## 接口

storage 提供两类资源，所有 `/v1/*` 请求使用 `Authorization: Bearer <STORAGE_TOKEN>`：

- `/v1/documents/{namespace}/{collection}/{id}`：JSON 文档。`PUT` 可带 `ifRevision: null` 创建或带数字做 compare-and-swap；冲突返回 409。
- `/v1/objects/{namespace}/{key}`：二进制对象。支持流式 `PUT`、`GET`/`HEAD`、单 Range、删除与按前缀列举；读取返回 sha256/sha512，`overwrite=0` 拒绝用不同字节覆盖已有版本。

详细字段与环境变量见同级 `lepal-storage-infrastructure/README.md`。服务端只把上传流写入临时文件、计算哈希，再把对象字节放入本地文件或 S3，不会把大安装包整体读进内存。

## local 与 mysql+s3

### local

文档和对象都在 `STORAGE_DATA_DIR`。生产必须把它放在持久卷上并备份；local 模式假设只有一个 storage 进程，不能把同一目录挂给多个实例同时写。适合开发、单机或小规模部署。

### mysql+s3

MySQL 保存文档和对象元数据，S3 兼容对象存储保存字节。对象字节先写不可变的随机 S3 key，再在 MySQL 提交引用切换；这样元数据提交失败时不会暴露半写对象。备份必须按同一时间点恢复数据库和 bucket。

`mysql2` 与 `@aws-sdk/client-s3` 只属于 storage。`STORAGE_MODE=mysql+s3` 缺少配置时直接报错；数据库或对象存储不可达时不会写回本地造成两份数据。

## 运行时依赖与发布

- **lepal-portal**：不需要 Node.js，没有 npm 包或 `node_modules`，只安装 Nginx 与静态文件。
- **lepal-server**：Node.js 22+、原生 ESM、无编译产物；五个内嵌组件都不需要第三方运行时包，交付目录不含 `node_modules`。plugin-index 仍 vendor 了 `semver` 源码与许可证，这是“没有 node_modules”，不是“没有第三方代码”。
- **lepal-storage-infrastructure**：local 模式只用 Node.js 内置模块；只有 mysql+s3 需要 `mysql2` 和 `@aws-sdk/client-s3`。发布包只携带 storage 的 `node_modules`（`npm run build:release` 默认）。
- **可选 UI 测试**：`npm run test:ui` 导入 `playwright-core`，但它已不是包依赖，生产运行也不需要；未单独提供该模块时不能运行界面自动化检查。

## 最终运行方式

从 `lepal-server` 目录：`npm run dev` 启动 local 模式的 storage、开发专用招乎 Mock、**一个** lepal-server 和 Nginx；开发端口为 Nginx 8080、storage 8790、lepal-server 3100、招乎 Mock 4500。它先启动 storage，再启动 server，最后启动 Nginx。`npm start` 只运行 `node src/main.mjs`（默认 `127.0.0.1:3100`），不依赖 Nginx；没有 storage 时使用本地回退目录。

生产目录为 `/opt/lepal/lepal-{portal,server,storage-infrastructure}`，env 位于 `/etc/lepal/`，启动顺序 storage → server → Nginx。只有 storage 的 `STORAGE_DATA_DIR`（或 MySQL/S3）需要持久备份；lepal-server 的会话、暂存与回退目录不需要作为业务数据备份。完整步骤见 `lepal-server/docs/DEPLOYMENT.md`。

已有未配置 storage 的本地数据不会因为改配置自动出现在 storage；切换前需要一次性的导入或停机迁移并校验，迁移完成前保留旧数据的只读副本。

## 验证状态

- 在 Node.js **22.22.1** 上：`node scripts/test.mjs` 全部 **172** 项通过，`node scripts/e2e.mjs` **15/15** 组通过，`build:release` 的测试通过。e2e 使用真实 Nginx + 一个 lepal-server + storage + 招乎 Mock，确认只有一个 lepal-server 子进程、内嵌组件没有独立端口/日志，并确认配置 storage 后 lepal-server 的本地回退目录为空。
- 离线发布包是三层归档，只带 storage 的 `node_modules`；可选 Playwright UI 检查未运行，`playwright-core` 不再是依赖。
- **真实的 MySQL/TDSQL 与 S3 网络集成尚未在本机验证**。本地测试覆盖 local 模式、配置完整性，以及对 `mysql+s3` 的非回环 token 等约束；上线前必须按 storage README 的核对清单，在目标环境实际写入、重启读回并做备份恢复。
