# LePal 统一前置服务器域名

LePal 的桌面端服务统一由兄弟目录 `lepal-portal` 的 Nginx 层提供：一个 HTTP(S) 源承载账号认证、反馈上报、插件索引、客户端更新和下载页。账号认证、反馈、插件索引、更新和下载页实际由它反向代理到唯一的同级 `lepal-server`（单进程内嵌这些模块）；`lepal-portal` 自身只有 Nginx 和静态文件，没有 Node 服务。打包时只需要提供一个 `LEPAL_PORTAL_URL`，其余客户端地址由规则派生并内置到制品。制品不需要用户设置服务 URL，源码中也不保存任何实际域名。

## 路径规则

`LEPAL_PORTAL_URL` 必须是无路径、无凭据、无查询、无片段的 HTTP(S) origin，例如 `https://lepal.example.com`。打包会规范化末尾的 `/`，并拒绝 `deepseek.com` 及其子域。

| 客户端配置 | 派生值 | 说明 |
|---|---|---|
| 认证服务 issuer | `<origin>` | 浏览器页面与 `/oauth/*` 同源 |
| 会话反馈 OTLP/HTTP | `<origin>/v1/logs` | 仅反馈模式；打包时可用 `LEPAL_FEEDBACK_SERVER_TOKEN` 构建设置内置 token |
| 官方插件索引 | `<origin>/private/index.json` | LePal 官方插件 |
| 公共插件索引 | `<origin>/public/index.json` | 管理控制台上传与公共插件 |
| 更新 feed origin | `<origin>` | 只打包 test 部署 |
| 更新 feed 前缀 | `dsh-desk/<release-id>` | 桌面打包默认的 release ID 是 `0123456789abcdef0123456789abcdef` |
| 强制更新策略 | `<origin>/api/v0/check_client_update` | 默认登录来源与允许页面来源均为 `<origin>` |
| 下载页 | `<origin>/download` | 默认在策略的 `allowedPageOrigins` 内 |

`lepal-server` 以 `LEPAL_UPDATE_SERVER_DEPLOYMENT=test` 与匹配的 `LEPAL_UPDATE_SERVER_RELEASE_ID` 启动时，客户端不需要额外配置。注意 `lepal-server` 内置的 test 默认 release ID 是 `740f6a3ed25188bf4ece93d7687e1395`，与桌面打包默认的值不同；配套使用时必须显式把两者设为相同值，否则更新 feed 会 404。使用其他 release ID 时，打包可显式设置 `DOWNLOAD_TEST_RELEASE_ID`（32 位小写十六进制）；GitHub Actions 工作流使用 `lepal_update_release_id` 输入指定该值。LePal 当前仍只支持 test 部署的更新地址，lepal-server 的 production 更新部署不在本规则的打包范围内。

## 本地打包

Windows 本地打包在 `apps/desktop/.env.windows` 中填写一个 `LEPAL_PORTAL_URL`。`apps/desktop/.env.windows.example` 与机器 preset 的 `test.env.example` 已将该字段放在首位。示例：

```dotenv
DSH_DESKTOP_APP_ID=com.lepal.harness
LEPAL_PORTAL_URL=http://127.0.0.1:8080
DSH_DESKTOP_UPDATES_DISABLED=0
DSH_DESKTOP_AUTO_UPDATE_ENV=test
```

- `DSH_DESKTOP_UPDATES_DISABLED=1`（模板默认）只打包客户端服务默认值，不写入更新 feed 或强制更新策略；认证、反馈与插件索引仍使用统一域名。
- 设为 `0` 且 `DSH_DESKTOP_AUTO_UPDATE_ENV=test` 时，打包同时派生更新 origin、默认 release ID、策略 origin 和 `allowedAuthOrigins`。
- 显式的 `DOWNLOAD_TEST_ORIGIN`、`DOWNLOAD_TEST_RELEASE_ID`、`DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN`、`DSH_DESKTOP_MANDATORY_UPDATE_CONFIG` 优先于派生值；留空视为未设置。macOS 的 `.env.macos` 与 preset 使用同一规则；本地 macOS 未签名构建仍保留原有的更新默认关闭行为。
- `LEPAL_FEEDBACK_SERVER_TOKEN` 可选，非空时与派生的反馈 URL 一起内置，作为统一域名 `POST /v1/logs` 的客户端 Bearer ingest token。它是所有客户端共享的上报凭据，不应放置管理员令牌或其他秘密。

## GitHub Actions

`.github/workflows/lepal-windows-package.yml` 的 `workflow_dispatch` 新增必填输入 `lepal_portal_url`（前置服务器 origin）。工作流把它写入本次打包的 `apps/desktop/.env.windows`，再由同一条解析规则派生所有地址；不再读取 `LEPAL_UPDATE_ORIGIN` 或 `LEPAL_AUTH_ORIGIN` 仓库变量。

- `LEPAL_APP_ID` 仓库变量仍用于应用身份。
- `auto_update` 默认 `true`，使用打包默认的 test 更新部署；设为 `false` 时不写入更新 feed 和策略，但认证、反馈与插件索引仍嵌入统一域名。
- 可选 `lepal_update_release_id` 输入（32 位小写十六进制）写入 `DOWNLOAD_TEST_RELEASE_ID`，覆盖打包默认的 test release ID；留空时回退仓库环境 secret `LEPAL_UPDATE_RELEASE_ID`，仍为空时使用打包默认值。非法值在配置阶段失败，不会静默回退。
- 可选仓库环境 secret `LEPAL_FEEDBACK_SERVER_TOKEN` 与本地 `LEPAL_FEEDBACK_SERVER_TOKEN` 同义，会内置到制品；未配置时只内置 URL。
- 工作流摘要显示填入的统一域名、更新 release ID 与更新模式；制品包含内嵌统一域名配置的安装包、blockmap 与 SHA256SUMS。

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

`apps/desktop-host` 的图形 Host 与安装后的 `lepal` CLI 在启动时读取 `dshLePalPortal`，只把内置默认值写入内部 `LEPAL_PACKAGED_*` 环境变量，然后才加载 profile 配置。运行时覆盖只通过 profile/home `cordis.patch.yml` 的 `lepal-services` 行；不再读取逐服务运行时环境变量 `LEPAL_AUTH_SERVER_URL`、`LEPAL_FEEDBACK_SERVER_URL`、`LEPAL_FEEDBACK_SERVER_TOKEN`、`LEPAL_PLUGIN_INDEX_URLS`。

## 运行时覆盖（cordis.patch.yml）

不重新打包也可以覆盖各类服务器地址：在 profile 的 `$DSH_HOME/profiles/<profile>/cordis.patch.yml`（Desktop 默认 `~/.lepal/profiles/desktop/cordis.patch.yml`）或优先级更高的 home 级 `$DSH_HOME/cordis.patch.yml` 中修改 `lepal-services` 行。该行由 `@deepseek-ai/dsh-lepal-services` 提供，是认证、反馈、插件索引与 Desktop 更新服务器地址的统一运行时入口：

```yaml
- id: lepal-services
  config:
    authServerUrl: https://auth.example.com
    feedbackServerUrl: https://feedback.example.com/v1/logs
    feedbackServerToken: replace-with-your-ingest-token
    pluginIndexUrls:
      - https://plugins.example.com/private/index.json
      - https://plugins.example.com/public/index.json
    updateServerUrl: https://updates.example.com
```

- `authServerUrl`：浏览器可见的认证服务源（HTTP(S) origin）。
- `feedbackServerUrl`：`FEEDBACK_ONLY` 使用的完整 OTLP/HTTP logs 端点；配置非空地址后即使没有源码 `LEPAL_PORTAL_URL` 或打包内置收集端，也会启用反馈上传。
- `feedbackServerToken`：可选 Bearer ingest token。覆盖反馈 URL 时应同时提供它；打包内置 token 只在生效 URL 仍是打包内置端点时复用，避免把原部署凭据发送到另一个收集端。
- `pluginIndexUrls`：按显示顺序排列的插件索引 URL；显式空数组 `[]` 会关闭内置索引但保留行配置。
- `updateServerUrl`：Desktop Electron 更新器与强制更新策略使用的更新服务器 origin。它保留打包的 release 前缀、目标平台目录、渠道路径与 release ID，例如把 `https://old.example.com/dsh-desk/<release-id>/feeds/win-x64/` 替换为 `https://updates.example.com/dsh-desk/<release-id>/feeds/win-x64/`；同时把策略请求改到 `<updateServerUrl>/api/v0/check_client_update`，并把新 origin 加入策略页面与登录来源白名单。

只需填写要覆盖的字段；未填写的字段保留其回退值。该行的字段优先级为：本次 patch 的显式字段 > 打包内置 `LEPAL_PACKAGED_*` 默认值 > `LEPAL_PORTAL_URL` 源码/开发派生值 > 本地开发默认值。`DSH_TELEMETRY_DISABLED` 仍是强制关闭开关，会覆盖任何反馈上传配置；产品分析仍保持关闭。

`cordis.patch.yml` 的 patch 会整体替换目标行的 `config`。建议始终修改 `lepal-services` 行（它只包含上面五个字段），不要直接 patch `ui-lepal-auth`、`session-telemetry-otel` 或 `plugin-market` 的完整配置块。`updateServerUrl` 由 Desktop 主进程在启动时直接读取 profile/home 的 `cordis.patch.yml` 并应用，修改后需要重启应用；它要求打包产物已经启用更新（存在 `app-update.yml`）。打包 test 策略允许不安全 HTTP 时才接受 HTTP 更新服务器，否则必须是 HTTPS origin。更新 release ID 仍来自打包配置，必须与更新服务器的 release ID 一致。Web 与 CLI profile 不使用该更新覆盖。默认的更新 feed 与强制更新策略仍由打包写入 `resources/app-update.yml` 和 manifest 的 `dshMandatoryUpdatePolicy`。

## 源码直跑

登录完成后，统一域名的授权页会跨站跳回本机回环 Host 的 `/lepal-auth/callback`。Host 的请求来源栅栏只对精确配置的 `crossOriginCallbackPaths: ["/lepal-auth/callback"]` 放行这一种 GET 顶层文档导航，其他路由仍拒绝跨站请求；回调处理继续校验一次性的随机 state。

源码运行时不需要分别设置各服务地址。在当前工作目录的 `.env`、`~/.lepal/.env` 或进程环境变量中设置一个 `LEPAL_PORTAL_URL`（例如本地开发栈的 `http://127.0.0.1:8080`），配置求值会从它派生：

- 认证 issuer：`<origin>`
- 反馈收集端：`<origin>/v1/logs`
- 插件索引：`<origin>/private/index.json` 与 `<origin>/public/index.json`

优先级为：`cordis.patch.yml` 中 `lepal-services` 行的显式字段 > 打包内置的 `LEPAL_PACKAGED_*` > `LEPAL_PORTAL_URL` 派生值 > 本地开发栈默认值。进程环境变量高于工作目录 `.env`，后者高于 `~/.lepal/.env`。没有 `LEPAL_PORTAL_URL` 时认证地址回退到 `http://127.0.0.1:8080`，反馈关闭，插件索引为空。要逐项覆盖源码运行地址或提供反馈 token，在 `cordis.patch.yml` 的 `lepal-services` 行填写对应字段。

反馈 Bearer token 不是可以从 URL 推导的凭据：如果收集端要求 ingest token（当前 lepal-server 的开发栈默认如此），源码运行时在 `cordis.patch.yml` 的 `lepal-services.feedbackServerToken` 中提供；打包时仍用构建设置 `LEPAL_FEEDBACK_SERVER_TOKEN` 将其内置到制品。打包期的同名变量不会作为运行时逐服务环境变量读取。不要把这个 token 与 admin 或 storage token 混用。

## 自测

在兄弟目录 `lepal-server` 启动真实开发栈（local storage + 招乎 Mock + 一个 lepal-server + Nginx）：

```powershell
cd ..\lepal-server
npm run dev
```

本地默认来源为 `http://127.0.0.1:8080`，更新为 test 部署。需要验证会话反馈上报时，在 `lepal-server` 的 `.env` 中固定 `LEPAL_SERVER_INGEST_TOKEN`；源码运行时在 `cordis.patch.yml` 的 `lepal-services.feedbackServerToken` 中填入同一个值，打包时在构建设置中填到 `LEPAL_FEEDBACK_SERVER_TOKEN`。可用下列公开路径检查派生规则（示例域名以本地 Nginx 为准；feed 示例用的是开发栈默认 release ID）：

```text
http://127.0.0.1:8080/healthz
http://127.0.0.1:8080/private/index.json
http://127.0.0.1:8080/public/index.json
http://127.0.0.1:8080/login
http://127.0.0.1:8080/v1/logs
http://127.0.0.1:8080/api/v0/check_client_update
http://127.0.0.1:8080/dsh-desk/740f6a3ed25188bf4ece93d7687e1395/feeds/win-x64/stable.yml
```
