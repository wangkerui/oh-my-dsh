# LePal 隐私与数据流向

本文说明 LePal Desktop 和 Web 产品的数据流向，是工程说明，不构成法律隐私政策。

## 本地数据

LePal 默认把 home 放在 `~/.lepal`，其中包含 Session、工作区记录、设置、日志以及你配置的凭据。工作区文件和项目技能仍位于你选择的目录。卸载应用不会删除 `~/.lepal` 或你的工作区。

## 模型请求

执行任务时，提示词、相关对话上下文、工具读取的文件内容和工具结果会发送到“设置 → 模型”中配置的模型提供方。LePal 不额外增加代理或第二个提供方。如果你配置 DeepSeek 或其他外部提供方，这些请求适用该提供方的条款和隐私政策。

## 产品分析和会话反馈遥测

LePal Desktop 和 Web composition 中的产品分析保持关闭：`desktop-product-telemetry` 与 `product-analytics` 均不启用。`session-telemetry-otel` 行默认使用 `DISABLED` 模式，并且绝不会回退到上游 DeepSeek 收集端。

显式设置 `LEPAL_FEEDBACK_SERVER_URL` 后，LePal 会以 `FEEDBACK_ONLY` 模式上传到你指定的收集端，例如配套 `lepal-feedback-server` 的 `http://127.0.0.1:4318/v1/logs`。设置 `LEPAL_FEEDBACK_SERVER_TOKEN` 时，该令牌会作为 Bearer 凭据发送给收集端。每次显式提交反馈会让截至该反馈事件的规范 Session 前缀上传到已配置的收集端，其中包含对话、工具调用与结果、已捕获事件中的文件内容、Session 工作目录、主机环境信息、匿名用户 id 和应用版本。LePal 未挂载脱敏规则，因此只应配置你控制并信任的收集端。

设置 `LEPAL_FEEDBACK_SERVER_URL` 也会解除 `lepal` CLI 启动器默认的遥测关闭开关。任何显式且非空的 `DSH_TELEMETRY_DISABLED` 仍然优先，即使已配置收集端 URL 也会禁用该行；URL 未设置或为空白时保持上传关闭。产品分析在任何情况下都保持关闭。

## 反馈入口

侧栏“意见反馈”会在系统浏览器中打开配置的 HTTPS 收集页。LePal 不会向该 URL 追加账号、设备、工作区或 Session 数据。该页面由第三方运营，适用其自己的条款和隐私政策。

## 更新与账号

自动更新默认关闭；LePal 打包产物不携带更新 feed，也不会检查上游更新服务。账号登录和账号 UI 不在 LePal composition 中挂载。

## 插件与工具

已安装插件、MCP 连接、网页搜索或抓取工具、模型提供方可能自行发起网络请求。它们的行为由你启用的插件或配置决定，不属于 LePal 自身的遥测链路。

## 本地诊断

崩溃报告和日志写入 LePal 应用数据和日志目录。LePal 不会自动上传；只有你主动提供时才会共享。

## 删除数据

要删除 LePal 数据，请退出应用后删除 `~/.lepal`、LePal 应用数据目录，以及你创建的工作区 `.dsh` 或 `.agents` 技能目录。删除工作区是独立操作，不属于卸载应用的一部分。
