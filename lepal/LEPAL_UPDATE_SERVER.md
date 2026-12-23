# LePal 桌面端自动更新服务器

本指南定义 LePal Desktop 自动更新所需的 HTTP 服务。Desktop 客户端已经包含本文描述的行为；缺少的是提供 feed、安装包与强制更新决策的服务。本文是此服务的实现规格，不表示已经部署了相应端点。

客户端行为由 [Desktop 更新](../apps/desktop/README.zh.md#updates)、[Desktop 发布](../apps/desktop/publishing/README.zh.md) 与[强制更新策略](../apps/desktop/README.zh.md#mandatory-update-policy)定义。LePal 打包限制记录在 [LEPAL.md](LEPAL.md)。

当前实现是同级 `lepal-server` 的内嵌 update 模块（入口 `src/main.mjs`，与其他四个模块共用 `127.0.0.1:3100`）；原来的独立 `lepal-update-server` 仓库已并入并退役，不再单独部署。下文请求路径与协议仍是对客户端的规格。

## 当前能力与代码改动边界

LePal 安装包默认使用 `DSH_DESKTOP_UPDATES_DISABLED=1`。这种安装包不包含更新 feed、强制更新策略和检查更新入口。LePal 安装包只有在 `DSH_DESKTOP_AUTO_UPDATE_ENV=test`，且更新 origin 与策略配置都指定显式 LePal 自有 HTTP(S) origin 时，才能启用共享更新器；支持未签名 Windows 与 macOS 包。`production` 部署固定为 `https://download.deepseek.com`，LePal 打包会拒绝它。

| 目标 | 是否需要客户端或打包代码改动 | 所需工作 |
|---|---|---|
| 使用现有更新器做内部试点 | 否 | 启用 test 部署，保持同一个 release ID，并实现下文端点；支持未签名 Windows/macOS 包和 HTTP test origin |
| 使用稳定 URL 的内部正式服务 | 是 | 增加可配置的 LePal production origin，接受 LePal production 部署，并使用匿名 production 策略 |
| 从本仓库发布到内部 HTTP 服务器 | 是或使用外部工具 | `upload:*` 命令只写腾讯云 COS；需要替换传输层，或使用独立的发布工具上传 |

### 未签名构建与明文 HTTP

- 未签名 Windows 安装包使用共享 NSIS 更新器，但不校验发布者签名。未签名 macOS 安装包使用 ZIP 替换更新器：Desktop 解压并校验 feed ZIP，把应用包暂存到已安装应用旁，在进程退出后替换应用包并重新启动。本地未签名默认仍关闭更新，除非平台发布文件显式设置 `DSH_DESKTOP_UPDATES_DISABLED=0`；macOS ZIP 替换要求应用父目录可写。
- test 部署的更新、策略、页面 origin 和登录 origin 配置接受 HTTP(S)；production 仍要求 HTTPS。未签名包配合明文 HTTP 时既没有传输认证也没有发布者认证，只能用于受信任的测试网络。

### 立即启用 test 部署

使用 LePal 统一前置服务器（兄弟目录 `lepal-portal` 的 Nginx 层）时，打包只需在目标平台发布配置中设置一个 `LEPAL_PORTAL_URL`（例如 `http://127.0.0.1:8080`）。打包会从该 origin 派生 `DOWNLOAD_TEST_ORIGIN`、`DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN`、`allowedAuthOrigins`，并默认使用 `DOWNLOAD_TEST_RELEASE_ID=0123456789abcdef0123456789abcdef`；详见 [统一前置服务器域名](LEPAL_PORTAL.md)。`lepal-server` 内置的 test 默认 release ID 是 `740f6a3ed25188bf4ece93d7687e1395`，与打包默认值不同，配套部署时要显式把 `LEPAL_UPDATE_SERVER_RELEASE_ID` 与 `DOWNLOAD_TEST_RELEASE_ID` 设为同一个值。下面的逐项配置仍然有效，显式非空值会覆盖派生值。GitHub Actions 的 `lepal-package-windows` 工作流通过 `lepal_portal_url` 输入使用同一规则。

在目标平台的发布配置（`.env.macos` 或 `.env.windows`，或所选机器预设）中设置以下值。打包从这些文件读取发布字段，不读取 shell 变量。

```sh
DSH_DESKTOP_UPDATES_DISABLED=0
DSH_DESKTOP_AUTO_UPDATE_ENV=test
DSH_DESKTOP_UPDATE_CHANNEL=stable
DOWNLOAD_TEST_ORIGIN=https://updates.intranet.example
DOWNLOAD_TEST_RELEASE_ID=0123456789abcdef0123456789abcdef
DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN=https://updates.intranet.example
DSH_DESKTOP_MANDATORY_UPDATE_CONFIG={"allowedAuthOrigins":["https://sso.intranet.example"],"allowedPageOrigins":["https://updates.intranet.example"]}
DSH_DESKTOP_PUBLISHER_NAME=Your legal entity
```

- 两个 origin 都必须是绝对 HTTP(S) origin，不带凭据、路径、查询或片段；production 要求 HTTPS。`deepseek.com` 主机及其子域会被拒绝。
- `DOWNLOAD_TEST_RELEASE_ID` 必须包含 32 个小写十六进制字符。它会成为安装包中嵌入的 feed URL 的一部分。向同一批已安装客户端提供的后续版本必须使用同一个 ID；更换 ID 的新安装包指向另一个 feed，不会更新旧安装。
- test 策略要求非空的 `allowedAuthOrigins` 数组。同一 JSON 对象还可以定义 `allowedPageOrigins`、`intervalMs`、`timeoutMs`、`maxBackoffMs` 和 `jitter`。打包会拒绝此 JSON 中的 `origin` 和 `authentication`。
- 签名 LePal 安装包还要求 `DSH_DESKTOP_PUBLISHER_NAME` 和平台签名凭据。未签名构建在平台文件设置 `DSH_DESKTOP_UPDATES_DISABLED=0` 时可通过 test 部署启用更新；本地未签名默认关闭更新。
- `DSH_DESKTOP_UPDATE_CHANNEL` 设置安装包内嵌的通道标记和默认运行通道。设置 → 通用页还会在无需解锁的情况下提供 Stable 与 Development，并在完成解锁操作后提供 Nightly。用户可选的每个通道都必须有 feed；序列化 feed 的选择见下文。

### 内部正式服务所需的代码改动

正式的内部服务需要修改共享 Desktop 代码。当前实现不包含这些改动。

1. `apps/desktop-publisher/src/desktop-auto-update-environment.mjs` 写死了 production origin。增加由配置选择的 LePal 自有 production origin，并继续拒绝上游 DeepSeek origin 和路径。
2. `apps/desktop/scripts/desktop-package-environment.mjs` 拒绝 `com.lepal.harness` 的 production 部署。只为该应用身份、且显式指定 LePal 自有 origin 时允许 production。
3. production 策略为匿名模式，使用 `DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN`；当前打包已经要求该 origin。增加 production 更新支持后，确认 LePal 构建能进入此路径。
4. 发布需要面向内部存储的传输层。当前上传器使用 `cos-nodejs-sdk-v5` 写 `ap-beijing` 的腾讯云 COS；没有新的传输层或独立上传器时，它无法写入任意 HTTP 服务器。
5. 固定安装包别名沿用 `/desktop/` 下的 `dsh-latest-*` 名称。改成 LePal 名称是另一项客户端与发布改动；基于 feed 的更新不依赖这些别名。

## 客户端请求面

客户端分别请求三个功能面。更新 origin 与策略 origin 可以是同一主机，但它们是独立的配置项。

| 功能面 | 请求 | 认证 |
|---|---|---|
| Feed 元数据 | `GET {updateOrigin}/{feedPrefix}/{channel}{suffix}.yml` | 无 |
| 安装包与 blockmap | `GET` 或 `HEAD {updateOrigin}/{binaryPrefix}/{filename}` | 无 |
| 强制更新策略 | `GET {policyOrigin}/api/v0/check_client_update?scenario={scenario}` | production 匿名；test 使用网关 Cookie |
| 固定安装包别名 | `GET {updateOrigin}/desktop/{alias}` | 无；可选归档路径 |

### 对象前缀与 feed 文件名

更新 origin 必须是不带路径的 HTTP(S) origin；production 要求 HTTPS。以下路径相对于该 origin。

- test 部署前缀为 `dsh-desk/<release-id>`。production 前缀为 `dsh-desk`。保留字面量 `dsh-desk`；它是客户端内嵌 URL 的一部分，不能按部署配置。
- target 为 `mac-arm64`、`mac-x64` 或 `win-x64`。继承的 `linux-x64` 目标只支持 test nightly feed。
- `feedPrefix` 为 `<prefix>/feeds/<target>`。对 `stable` 和 `develop`，`binaryPrefix` 为 `<prefix>/bin/<target>/<channel>`；对 `nightly`，`binaryPrefix` 为 `<prefix>/bin/<target>`。
- feed 文件名的平台后缀在 Windows 为空，macOS 为 `-mac`，Linux 为 `-linux`。feed 为 `<channel><suffix>.yml`。
- 示例：Windows stable 使用 `feeds/win-x64/stable.yml`；macOS arm64 stable 使用 `feeds/mac-arm64/stable-mac.yml`；Linux x64 nightly 使用 `feeds/linux-x64/nightly-linux.yml`。

| 目标与通道 | Feed 路径（test 部署） | 安装包路径（test 部署） |
|---|---|---|
| Windows x64 stable | `/dsh-desk/<release-id>/feeds/win-x64/stable.yml` | `/dsh-desk/<release-id>/bin/win-x64/stable/lepal-<version>-win-x64.exe` |
| macOS arm64 stable | `/dsh-desk/<release-id>/feeds/mac-arm64/stable-mac.yml` | `/dsh-desk/<release-id>/bin/mac-arm64/stable/lepal-<version>-mac-arm64.zip` |
| macOS x64 develop | `/dsh-desk/<release-id>/feeds/mac-x64/develop-mac.yml` | `/dsh-desk/<release-id>/bin/mac-x64/develop/lepal-<version>-mac-x64.zip` |

production 从两个路径中移除 `<release-id>`。feed 必须引用其自身目标的安装包 URL。

### Feed 元数据响应

feed 是一个 YAML 文档。现有上传器以 electron-builder 生成的元数据文件为起点，把安装包 URL 替换为绝对 URL，再以通道文件名发布。自行生成 feed 的服务器必须产生更新器使用的字段。

```yaml
version: 0.2.1
files:
  - url: https://updates.intranet.example/dsh-desk/0123456789abcdef0123456789abcdef/bin/win-x64/stable/lepal-0.2.1-win-x64.exe
    sha512: <base64 SHA-512 of the payload>
    size: 123456789
path: https://updates.intranet.example/dsh-desk/0123456789abcdef0123456789abcdef/bin/win-x64/stable/lepal-0.2.1-win-x64.exe
sha512: <base64 SHA-512 of the payload>
releaseDate: '2026-12-17T08:00:00.000Z'
stagingPercentage: 10
```

- `version` 是完整 SemVer 的打包 Desktop 版本，包含预发布标识符。
- `files` 只包含一个目标更新安装包条目。其 `url` 为绝对 HTTP(S) URL，`sha512` 为该安装包的 base64 SHA-512 摘要，`size` 为字节长度。
- `path` 和顶层 `sha512` 是更新器仍在使用的旧字段。现有发布把 `path` 设为安装包绝对 URL，并保留摘要。两个字段都要保留。
- `releaseDate` 可选。`stagingPercentage` 可选，用于限制符合条件的安装比例；省略时向所有安装提供该版本。
- 以 HTTP 200 和 YAML 内容类型提供该文档。不需要认证，不要重定向。不要长时间缓存；过期 feed 会延迟更新发现。`404`、`5xx`、超时或无效 YAML 会使检查失败。
- 按以下顺序发布：先传安装包和 blockmap，最后传 feed。不要把 feed 指向缺失或未校验的字节。为仍在安装的客户端保留旧版本安装包和 blockmap。
- 客户端用 SemVer 比较 feed 版本与已安装版本，只提供高于已安装版本的版本。发布较低版本不会降级。预发布版本可被接受。

### 安装包与 blockmap 响应

- 提供 `files[0].url` 引用的原始安装包字节。Windows 安装包是 NSIS `.exe`；macOS 安装包是 `.zip`（正式构建签名，内部测试构建可以未签名）；Linux 安装包是 AppImage。`.dmg` 是手工安装器，不是更新安装包。
- 返回 `Content-Length` 和 `Accept-Ranges: bytes`。对 `Range` 返回 HTTP 206 与 `Content-Range`；差分更新会从安装包及其 blockmap 请求字节范围。blockmap URL 是安装包 URL 追加 `.blockmap`（macOS 为 `...zip.blockmap`，Windows 为 `...exe.blockmap`）。上传器在同一个 binaryPrefix 下发布它。
- 这些请求不需要认证，不需要 Cookie、CORS 或交互式浏览器挑战。feed 发布摘要后不要改动字节。
- 版本化安装包使用长期缓存。至少保留差分更新所需的上一版本。更新器校验 SHA-512；字节损坏时报告校验失败，而不是安装损坏内容。
- 流式返回响应，不要缓冲延迟。客户端在 60 秒内没有收到响应头或响应字节时判定请求失败；下载没有总时长截止时间。下载中断后需要用户重新操作，因此避免代理空闲超时。
- 可选固定安装包别名为 `/desktop/dsh-latest-macos-arm64.dmg`、`/desktop/dsh-latest-macos-x64.dmg` 和 `/desktop/dsh-latest-windows-x64.exe`。如果提供，返回安装包时带 `Content-Disposition: attachment; filename="<versioned installer name>"`。更新器 feed 不读取这些别名。

## 强制更新策略 API

策略端点返回已安装客户端的强制更新决策。它不公布目标版本，不选择安装包，也不替代 feed。客户端独立于更新 feed 检查它。

```http
GET /api/v0/check_client_update?scenario=launch HTTP/1.1
Host: updates.intranet.example
x-client-platform: desktop-win
x-client-version: 0.2.1
x-client-bundle-id:
x-client-locale: zh_CN
x-client-timezone-offset: 28800
x-client-arch: x64
x-client-update-channel: stable
x-client-bundled-dsh-version: 0.2.1
```

Desktop 在每次策略请求中发送上述全部请求头。值描述已安装应用；`x-client-bundle-id` 始终为空。校验平台、架构、通道和 SemVer 值。必要值缺失或无效时必须返回显式错误，不能返回无条件通过决策。

| Scenario 查询值 | 触发条件 |
|---|---|
| `launch` | 应用启动 |
| `periodic` | 到达间隔或退避时间后的定时轮询 |
| `manual` | 用户发起的检查或强制更新刷新 |
| `foreground-or-resume` | 窗口进入前台或系统恢复 |
| `channel-change` | 成功选择通道 |
| `login-return` | 从 test 登录窗口返回 |

服务器可以记录或忽略 scenario。对其它请求头完全相同的客户端，不能仅因 scenario 改变决策。

无强制更新响应（HTTP 2xx，`application/json`）：

```json
{
  "code": 0,
  "msg": "",
  "data": {
    "biz_code": 0,
    "biz_msg": "",
    "biz_data": null
  }
}
```

强制更新响应（HTTP 2xx，`application/json`）：

```json
{
  "code": 40005,
  "msg": "Client version too low",
  "data": {
    "show_content": {
      "title": "Update LePal",
      "detail": "This version is no longer supported. Download and install the new version."
    },
    "desktop_app_link": "https://updates.intranet.example/download"
  }
}
```

- 客户端检查顶层 `code`；`40005` 是响应体值，不是 HTTP 状态码。即使消息字段缺失，客户端也把 `40005` 视为阻止状态：`data.show_content.title`（最多 256 个纯文本字符）与 `data.show_content.detail`（最多 16,384 个纯文本字符）有效时替代本地回退文案；`data.desktop_app_link` 必须是 HTTPS URL、不超过 2,048 个字符，且 origin 列在 `allowedPageOrigins` 中。
- 有效的无强制更新响应在 HTTP 2xx 上同时包含顶层 `code: 0`、`data.biz_code: 0` 和 `data.biz_data: null`。它会清除之前建立的阻止状态。
- `desktop_app_link` 缺失或不在允许范围内不会清除阻止状态；客户端会隐藏外部页面操作。在请求匹配当前决策之前保持阻止。
- 其他状态码、响应体、解析失败或超时都会让已有阻止继续生效，并记录不可用错误。服务错误绝不能表现为成功，因为成功会清除阻止。
- 每次请求都评估当前客户端。使用服务器拥有的范围与 SemVer 比较平台、架构、通道、完整 Desktop 版本和捆绑的 dsh 版本。不要因为版本较低就推断为降级触发。阻止状态不持久化；进程重启后重新检查。
- 服务器可以始终返回无强制更新响应。如果启用强制更新，先发布可解决该要求的 feed 与安装包，并提供可用的、已获批准的下载页面；否则客户端可能被阻止却没有可用升级路径。
- 使用 `Cache-Control: no-store`。不要只按 URL 在不同客户端版本、平台、架构、通道或登录状态之间共享策略响应。
- 客户端默认每 600,000 ms 轮询一次，带最多 20% 随机抖动，失败后退避至一小时。按每个在线安装的持续检查量规划容量，而不只考虑定时轮询；十万个在线客户端在启动、手动和恢复触发之前平均约为每秒 167 次请求。

## Test 部署认证

test 部署的策略认证模式是 `feishu-test`。客户端使用专用 Electron 会话中的网关 Cookie 发送策略请求。feed 与安装包请求从不使用该会话或这些 Cookie。

- 需要请求登录时，返回 HTTP 401 与 `{"error":{"code":"UNAUTHENTICATED"}}`。仅当本地 `updates.allowTestAuthPopupWindow` 设置为 `true`（默认 `false`），且用于用户发起的检查与初始启动检查时，客户端才提供登录。该设置为关闭时，认证错误会保留；已有阻止也会保留。
- 登录窗口在沙箱窗口中打开策略 origin 的 `/`。只允许导航到策略 origin 和 `allowedAuthOrigins` 中的 origin。到达策略 origin 的 `/` 或 `/feishu_auth_callback` 即完成登录；客户端随后发送新的策略请求。Cookie 属于该进程，进程退出时丢弃。
- 策略请求拒绝重定向。策略路由必须直接返回 JSON，不要把它重定向到登录页。
- 如果内部服务器不需要登录，绝不要返回 401 `UNAUTHENTICATED`。对匿名请求返回正常策略 JSON。打包在 test 部署中仍要求非空的、由有效 HTTP(S) origin 组成的 `allowedAuthOrigins` 数组。只有在实际提供登录时才需要真实 SSO origin。

## 发布接口

服务器必须在上文的公开路径提供对象。它可以从对象存储、文件系统或内部上传 API 获取这些对象。Desktop 客户端从不调用发布接口。

仓库当前的 `upload:*` 命令写腾讯云 COS，无法面向任意 HTTP 端点。内部 HTTP 服务器需要新增传输层，或使用独立发布工具上传。如果服务器提供自己的写入接口，把它放在内部已认证路由上，并满足以下操作。

| 操作 | 契约 |
|---|---|
| `PUT /internal/v1/objects/{key}` | 已认证的流式上传。要求 `Content-Length`，并校验 `Content-MD5` 或 feed 中的 SHA-512。只接受配置的 `dsh-desk` 前缀下的 key。新建返回 201，相同重试返回 200，对不可变版本化对象的冲突覆盖返回 409，无效 key 返回 400。 |
| `HEAD /internal/v1/objects/{key}` | 对已有对象返回 200，带 `Content-Length` 和 `X-Object-Sha512`；不存在返回 404。发布器在发布 feed 前用它回读校验。 |
| feed 替换 | 仅当所有被引用安装包与 blockmap 存在且大小和摘要正确时，才写入 feed。按 target 与 channel 串行执行替换。除非操作员显式回滚，拒绝低于当前 feed 版本的版本。 |

- 安装包与 blockmap 不可变；feed 是可变发布点。摘要已经出现在 feed 中的版本化安装包不能重写。
- 内部写凭据不能出现在客户端可见配置、打包产物、日志或浏览器可访问的路由中。客户端 feed 与安装包路由必须保持无需认证。
- 如果使用没有 HTTP 发布路由的对象存储或 CDN，在发布流水线中执行相同检查。公开路径与发布顺序仍是契约。

## 运行与验收

- production 要求使用受托管桌面镜像信任的 HTTPS 证书，包括任何企业根证书。test 部署可以使用 HTTP；优先使用带可信 CA 的 HTTPS。客户端拒绝不受信任的 HTTPS 证书；只有内部主机名不够。
- 监控 feed 可用性与新鲜度、安装包 GET 与范围请求成功率、策略延迟与错误率、发布失败。对 feed 404/5xx、摘要不匹配与策略错误告警。
- feed 不缓存或短缓存，并在发布时显式清除缓存。版本化内容积极缓存。确认代理与 CDN 保留 `Range`、`206`、`Content-Range` 和 `Content-Length`，且没有网关缓冲到触发 60 秒空闲截止时间。
- 当使用上述设置的安装包（签名或未签名）内嵌内部更新 origin 与策略 origin、不请求 DeepSeek 主机，并在 Windows x64 与 macOS arm64/x64 上通过发现、下载、哈希校验、适用时的代码签名校验、重启及数据保留的端到端检查时，接受该服务。验证较低 feed 版本不会降级、错误摘要会被拒绝、feed 与策略故障保持文档规定行为，并且服务器为每个用户可选通道提供 feed。
- 本地 `test:updates:local` 资格测试使用回环服务器，不验证已部署的内部服务或真实安装包替换。在开放正式流量之前，在目标平台完成已安装升级验收。
- 做隔离的打包自测时，将 `DSH_DESKTOP_USER_DATA_DIR` 设为私有目录，并将 `DSH_HOME` 设为私有数据目录；打包启动会遵守 user-data 覆盖并跳过默认协议注册。把未签名 macOS 测试副本放在用户可写目录，以便 ZIP 更新器暂存并替换它。
