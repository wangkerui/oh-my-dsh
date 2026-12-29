# LePal 隐私与数据流向

本文说明 LePal Desktop 和 Web 产品的数据流向，是工程说明，不构成法律隐私政策。

## 本地数据

LePal 默认把 home 放在 `~/.lepal`，其中包含 Session、工作区记录、设置、日志以及你配置的凭据。工作区文件和项目技能仍位于你选择的目录。卸载应用不会删除 `~/.lepal` 或你的工作区。

## 模型请求

执行任务时，提示词、相关对话上下文、工具读取的文件内容和工具结果会发送到“设置 → 模型”中配置的模型提供方。LePal 不额外增加代理或第二个提供方。如果你配置 DeepSeek 或其他外部提供方，这些请求适用该提供方的条款和隐私政策。

## 产品分析和会话反馈遥测

LePal Desktop 和 Web composition 中的产品分析保持关闭：`desktop-product-telemetry` 与 `product-analytics` 均不启用。`session-telemetry-otel` 在未配置收集端时使用 `DISABLED` 模式，并且绝不会回退到上游 DeepSeek 收集端。

打包时设置 `LEPAL_PORTAL_URL` 后，发布产物会内置由该域名派生的 `<origin>/v1/logs` 收集端；如果打包时还设置了构建设置 `LEPAL_FEEDBACK_SERVER_TOKEN`，对应的 Bearer ingest token 也会内置，因此用户无需显式配置即可在提交反馈时上传。源码直跑时同样的 `LEPAL_PORTAL_URL` 会派生 `<origin>/v1/logs`，但 ingest token 仍需在运行时 `cordis.patch.yml` 的 `lepal-services.feedbackServerToken` 中提供。运行时可在 profile 或 home 的 `cordis.patch.yml` 的 `lepal-services` 行设置 `feedbackServerUrl` 与 `feedbackServerToken` 覆盖内置或源码派生值（例如指向本地 lepal-server 的 `http://127.0.0.1:3100/v1/logs`）；逐服务运行时环境变量不再读取。设置 URL 后，LePal 会以 `FEEDBACK_ONLY` 模式上传；令牌会作为 Bearer 凭据发送给收集端。打包内置 token 只在生效 URL 仍是内置端点时复用，避免发送到另一个收集端。每次显式提交反馈会让截至该反馈事件的规范 Session 前缀上传到已配置的收集端，其中包含对话、工具调用与结果、已捕获事件中的文件内容、Session 工作目录、主机环境信息、用户 id 和应用版本。用户 id 取自本地 `lepal-auth/account` 授权记录：已登录时使用 LePal 账号 `user.id`，未登录或授权无效时回退匿名用户 id；登录、退出或切换账号后的后续反馈上传使用最新凭证。LePal 未挂载脱敏规则，因此只应打包或配置你控制并信任的收集端。

设置收集端 URL（`cordis.patch.yml` 的 `lepal-services` 配置、源码 `LEPAL_PORTAL_URL` 派生值或打包内置默认值）也会解除 `lepal` CLI 启动器默认的遥测关闭开关。任何显式且非空的 `DSH_TELEMETRY_DISABLED` 仍然优先，即使已配置收集端 URL 也会禁用该行；URL 未设置或为空白时保持上传关闭。产品分析在任何情况下都保持关闭。

## 反馈入口

侧栏“意见反馈”会在系统浏览器中打开配置的 HTTPS 收集页。LePal 不会向该 URL 追加账号、设备、工作区或 Session 数据。该页面由第三方运营，适用其自己的条款和隐私政策。

## 更新与账号

自动更新在本地未签名默认打包中关闭；LePal 打包产物不携带上游更新 feed，也不会检查上游更新服务。发布负责人在打包时提供统一前置域名并启用 test 更新模式后，产物会内置该域名的 LePal test 更新 feed 与强制更新策略，运行时从该域名检查更新与策略。已打包且启用更新的 Desktop 应用可在 profile/home `cordis.patch.yml` 的 `lepal-services.updateServerUrl` 中把更新 feed 与强制更新策略请求改指另一个更新服务器 origin；该设置同时把新 origin 加入策略页面与登录来源白名单，更新 release ID 与路径仍来自打包配置。上游 DeepSeek 账号登录和账号 UI 不在 LePal composition 中挂载。

LePal 自己的账号入口只在用户发起登录后，才访问配置的认证源。打包时设置 `LEPAL_PORTAL_URL` 后，产物内置同源认证地址；源码直跑时在 `.env` 或进程环境设置同一个 `LEPAL_PORTAL_URL` 也会派生认证地址。运行时可在 profile 或 home 的 `cordis.patch.yml` 的 `lepal-services` 行设置 `authServerUrl` 覆盖上述默认值，不再读取逐服务运行时环境变量。本地完整开发栈由 lepal-server 的 `npm run dev` 启动，统一域名为 `http://127.0.0.1:8080`；账号认证内嵌在 lepal-server 中。用户在浏览器页面输入的用户名、可选显示名称和密码只发送给这个配置的 LePal 认证服务。浏览器保存该服务的 `HttpOnly` 会话 Cookie；LePal 通过本地回环回调接收一次性授权码，使用 PKCE 换取令牌，并把访问令牌、刷新令牌、issuer、过期时间、用户名和显示名称保存到 `~/.lepal` 下的本地凭证文件。浏览器账号对话框只接收已登录身份和登录状态，密码与令牌不会进入该对话框。退出登录删除本地授权，并请求认证服务撤销整个令牌族。模型请求不会附带账号凭证，模型供应商的计费或 API Key 仍在“设置 → 模型”中单独配置。认证服务持有的账号数据由该服务的运营方控制。

## 插件与工具

已安装插件、MCP 连接、网页搜索或抓取工具、模型提供方可能自行发起网络请求。它们的行为由你启用的插件或配置决定，不属于 LePal 自身的遥测链路。

## 本地诊断

崩溃报告和日志写入 LePal 应用数据和日志目录。LePal 不会自动上传；只有你主动提供时才会共享。

## 删除数据

要删除 LePal 数据，请退出应用后删除 `~/.lepal`、LePal 应用数据目录，以及你创建的工作区 `.dsh` 或 `.agents` 技能目录。删除工作区是独立操作，不属于卸载应用的一部分。
