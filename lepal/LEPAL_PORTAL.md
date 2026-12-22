# LePal 统一前置服务器域名

LePal 的桌面端服务统一由兄弟目录 `lepal-portal` 提供：一个 HTTP(S) 源承载账号认证、反馈上报、插件索引、客户端更新和下载页。打包时只需要提供一个 `LEPAL_PORTAL_URL`，其余客户端地址由规则派生并内置到制品。制品不需要用户设置服务 URL，源码中也不保存任何实际域名。

## 路径规则

`LEPAL_PORTAL_URL` 必须是无路径、无凭据、无查询、无片段的 HTTP(S) origin，例如 `https://lepal.example.com`。打包会规范化末尾的 `/`，并拒绝 `deepseek.com` 及其子域。

| 客户端配置 | 派生值 | 说明 |
|---|---|---|
| 认证服务 issuer | `<origin>` | 浏览器页面与 `/oauth/*` 同源 |
| 会话反馈 OTLP/HTTP | `<origin>/v1/logs` | 仅反馈模式；可另配 `LEPAL_FEEDBACK_SERVER_TOKEN` |
| 官方插件索引 | `<origin>/private/index.json` | LePal 官方插件 |
| 公共插件索引 | `<origin>/public/index.json` | 门户上传与公共插件 |
| 更新 feed origin | `<origin>` | 只打包 test 部署 |
| 更新 feed 前缀 | `dsh-desk/<release-id>` | 默认 release ID 为 `0123456789abcdef0123456789abcdef`，与门户默认 test 部署一致 |
| 强制更新策略 | `<origin>/api/v0/check_client_update` | 默认登录来源与允许页面来源均为 `<origin>` |
| 下载页 | `<origin>/download` | 默认在策略的 `allowedPageOrigins` 内 |

门户以 `LEPAL_UPDATE_SERVER_DEPLOYMENT=test` 与默认 `LEPAL_UPDATE_SERVER_RELEASE_ID` 启动时不需要额外配置。门户使用其他 release ID 时，打包可显式设置 `DOWNLOAD_TEST_RELEASE_ID`（32 位小写十六进制）；GitHub Actions 工作流使用 `lepal_update_release_id` 输入指定该值。LePal 当前仍只支持 test 部署的更新地址，门户的 production 更新部署不在本规则的打包范围内。

## 本地打包

Windows 本地打包在 `apps/desktop/.env.windows` 中填写一个 `LEPAL_PORTAL_URL`。`apps/desktop/.env.windows.example` 与机器 preset 的 `test.env.example` 已将该字段放在首位。示例：

```dotenv
DSH_DESKTOP_APP_ID=com.lepal.harness
LEPAL_PORTAL_URL=http://127.0.0.1:8080
DSH_DESKTOP_UPDATES_DISABLED=0
DSH_DESKTOP_AUTO_UPDATE_ENV=test
```

- `DSH_DESKTOP_UPDATES_DISABLED=1`（模板默认）只打包客户端服务默认值，不写入更新 feed 或强制更新策略；认证、反馈与插件索引仍使用门户。
- 设为 `0` 且 `DSH_DESKTOP_AUTO_UPDATE_ENV=test` 时，打包同时派生更新 origin、默认 release ID、策略 origin 和 `allowedAuthOrigins`。
- 显式的 `DOWNLOAD_TEST_ORIGIN`、`DOWNLOAD_TEST_RELEASE_ID`、`DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN`、`DSH_DESKTOP_MANDATORY_UPDATE_CONFIG` 优先于派生值；留空视为未设置。macOS 的 `.env.macos` 与 preset 使用同一规则；本地 macOS 未签名构建仍保留原有的更新默认关闭行为。
- `LEPAL_FEEDBACK_SERVER_TOKEN` 可选，非空时与派生的反馈 URL 一起内置，作为门户 `POST /v1/logs` 的客户端 Bearer ingest token。它是所有客户端共享的上报凭据，不应放置管理员令牌或其他秘密。

## GitHub Actions

`.github/workflows/lepal-windows-package.yml` 的 `workflow_dispatch` 新增必填输入 `lepal_portal_url`（前置服务器 origin）。工作流把它写入本次打包的 `apps/desktop/.env.windows`，再由同一条解析规则派生所有地址；不再读取 `LEPAL_UPDATE_ORIGIN` 或 `LEPAL_AUTH_ORIGIN` 仓库变量。

- `LEPAL_APP_ID` 仓库变量仍用于应用身份。
- `auto_update` 默认 `true`，使用门户默认 test 更新部署；设为 `false` 时不写入更新 feed 和策略，但认证、反馈与插件索引仍嵌入门户域名。
- 可选 `lepal_update_release_id` 输入（32 位小写十六进制）写入 `DOWNLOAD_TEST_RELEASE_ID`，覆盖门户默认 test release ID；留空时回退 `LEPAL_UPDATE_RELEASE_ID` 仓库变量，仍为空时使用门户默认值。非法值在配置阶段失败，不会静默回退。
- 可选仓库环境 secret `LEPAL_FEEDBACK_SERVER_TOKEN` 与本地 `LEPAL_FEEDBACK_SERVER_TOKEN` 同义，会内置到制品；未配置时只内置 URL。
- 工作流摘要显示填入的门户地址、更新 release ID 与更新模式；制品包含内嵌门户配置的安装包、blockmap 与 SHA256SUMS。

## 内置与生效方式

打包把派生结果写入安装包 `resources/app.asar/package.json` 的 `dshLePalPortal`：

```json
{
  "dshLePalPortal": {
    "origin": "https://lepal.example.com",
    "authIssuer": "https://lepal.example.com",
    "feedbackUrl": "https://lepal.example.com/v1/logs",
    "pluginIndexUrls": [
      "https://lepal.example.com/private/index.json",
      "https://lepal.example.com/public/index.json"
    ],
    "feedbackToken": "optional client-visible ingest token"
  }
}
```

更新 feed 由 electron-builder 写入 `resources/app-update.yml`，强制更新策略写入同一 manifest 的 `dshMandatoryUpdatePolicy`。

`apps/desktop-host` 的图形 Host 与安装后的 `lepal` CLI 在启动时读取 `dshLePalPortal`，只把内置默认值写入内部 `LEPAL_PACKAGED_*` 环境变量，然后才加载 profile 配置。生效优先级为：显式 `LEPAL_AUTH_SERVER_URL`、`LEPAL_FEEDBACK_SERVER_URL`、`LEPAL_FEEDBACK_SERVER_TOKEN`、`LEPAL_PLUGIN_INDEX_URLS`（JSON 字符串数组），包括项目或 `~/.lepal/.env` 中的值，高于打包内置的 `LEPAL_PACKAGED_*` 默认值；都没有时，源码运行回退到原有本地开发默认值（认证 `http://127.0.0.1:4400`、反馈关闭、不内置插件索引）。因此用户不需要设置任何 URL，开发者仍可在本机用显式变量覆盖。

## 自测

在兄弟目录 `lepal-portal` 按 README 启动真实网关：

```powershell
cd ..\lepal-portal
npm run dev
```

本地默认来源为 `http://127.0.0.1:8080`，更新服务为 test 部署且 release ID 使用默认值。需要验证会话反馈上报时，启动门户时固定 `PORTAL_FEEDBACK_INGEST_TOKEN`，并在打包设置中把同一个值填到 `LEPAL_FEEDBACK_SERVER_TOKEN`。可用下列公开路径检查派生规则（示例域名以本地门户为准）：

```text
http://127.0.0.1:8080/healthz
http://127.0.0.1:8080/private/index.json
http://127.0.0.1:8080/public/index.json
http://127.0.0.1:8080/login
http://127.0.0.1:8080/v1/logs
http://127.0.0.1:8080/api/v0/check_client_update
http://127.0.0.1:8080/dsh-desk/0123456789abcdef0123456789abcdef/feeds/win-x64/stable.yml
```
