# LePal 更新日志

本文件只记录用户可感知的功能变化。版本号沿用 LePal 发布标签：`0.2.2-rc.5.lepal.<版本>`。alpha 标签不作为发布基线。

## 0.3.0

发布日期：未发布 　基线：DeepSeek Harness `0.3.0-rc.1`

### 技能市场（新）

- 内置技能浏览器新增“技能市场”入口：可浏览已发布技能、搜索与排序、查看版本记录和更新说明、订阅/取消订阅，并安装最新版本或任意历史版本。详见 [LePal 技能市场](LEPAL_SKILL_MARKET.md)。
- 从技能市场安装技能先选择保存位置，再执行可选的 AI 评审、分类与确认，最终结果和启用状态与本地导入保持一致；同名技能不会覆盖。
- 本地技能卡片新增“分享”，仅当 AI 评审已通过或带警告通过且内容摘要仍与评审一致时可分享到技能市场，可发布新技能或新的不可变版本。
- 技能市场的浏览、订阅、安装和分享均要求登录 LePal；客户端通过本地授权调用技能市场服务，访问令牌不会返回浏览器界面。

### 运行时服务地址覆盖（新）

- 在 profile 或 home 的 `cordis.patch.yml` 中修改 `lepal-services` 行，即可按 `authServerUrl`、`feedbackServerUrl`、`feedbackServerToken`、`pluginIndexUrls` 覆盖打包内置或 `LEPAL_PORTAL_URL` 派生的认证、反馈与插件索引地址，无需重新打包；只需填写要覆盖的字段。详见 [运行时覆盖](LEPAL_PORTAL.md#运行时覆盖cordispatchyml)。
- 运行时不再读取 `LEPAL_AUTH_SERVER_URL`、`LEPAL_FEEDBACK_SERVER_URL`、`LEPAL_FEEDBACK_SERVER_TOKEN`、`LEPAL_PLUGIN_INDEX_URLS` 等逐服务环境变量：运行时覆盖统一走 `lepal-services` 行，打包内置值仍是默认值，源码/开发环境只用 `LEPAL_PORTAL_URL` 派生；打包期 `LEPAL_FEEDBACK_SERVER_TOKEN` 仍用于内置反馈 token。
- 运行时覆盖反馈 URL 会同时启用显式提交时的反馈上传，`DSH_TELEMETRY_DISABLED` 仍是强制关闭开关；覆盖反馈 URL 时，打包内置的反馈 token 不会发送到新收集端，应通过 `feedbackServerToken` 提供新凭据。
- Desktop 已打包且启用更新的构建可在 `lepal-services.updateServerUrl` 设置更新服务器 origin；它在启动时同时改指更新 feed 与强制更新策略，保留打包的 release ID、目标目录与渠道路径。HTTP 仅适用于允许不安全 HTTP 的打包 test 策略，Web/CLI profile 不使用该字段。

### 统一前置服务器域名（新）

- 打包时只填写一个 `LEPAL_PORTAL_URL`（LePal 统一前置服务器 origin），即可按规则派生并内置认证服务、会话反馈 `/v1/logs`、官方与公共插件索引，以及默认 test 更新 feed 和强制更新策略；无需再分别填写更新、认证或因域名而异的服务地址。详见 [统一前置服务器域名](LEPAL_PORTAL.md)。
- GitHub Actions 的 `lepal-windows-package` 工作流可填写 `lepal_portal_url`；该域名写入本次打包配置并内置到制品，安装后无需用户设置环境变量即可生效。`auto_update` 默认启用门户默认 test 更新配置，可关闭更新但保留其余门户服务；可选 `lepal_update_release_id` 输入（留空回退仓库环境 secret `LEPAL_UPDATE_RELEASE_ID`）可指定门户使用的 test release ID。
- 打包支持可选 `LEPAL_FEEDBACK_SERVER_TOKEN` 与仓库环境 secret 同名配置嵌入反馈上报凭据；运行时逐项覆盖统一通过 `cordis.patch.yml` 的 `lepal-services` 行。源码不包含实际域名。

### 压缩触发阈值按上下文窗口缩放（修复）

- 小上下文模型按窗口比例计算压力余量，默认取 `min(65,536, 窗口 × 5%)`；新增 `headroomRatio`（全局与按模型均可配置，默认 0.05）。128k 窗口的默认压缩触发点从约 42% 恢复到 80%，避免过早压缩和反复压缩。
- `headroomTokens` 仍是余量绝对上限与 `maxTokens` 默认值；依赖固定余量提前压缩的部署可降低 `thresholdRatio`，或在模型策略中设置 `headroomRatio: 1`。详见 [压缩余量说明](LEPAL_COMPACTION_HEADROOM.md)。

### 知识库配置（新）

- 设置中新增「知识库配置」页面，可修改 WeKnora 地址、API Key、知识库范围、Agent ID、超时和工具开关；测试连接后保存立即生效。
- 内置 WeKnora 插件行读取 `WEKNORA_*` 环境变量，页面保存的配置写入 profile 补丁。

### 账号登录（新）

- 侧边栏底部原来分开的“意见反馈”和“登录”合并为一个账号菜单，与“设置”一起收在同一个入口里：已登录时入口显示登录者，菜单提供“设置”“意见反馈”和“退出登录”；未登录时入口显示“登录”。点击“登录”打开 LePal 自有账号对话框；桌面应用通过系统默认浏览器登录自建 `lepal-auth-server`，登录完成后本地界面自动更新。
- 支持在认证服务上自助注册、保持浏览器会话、刷新与撤销令牌；LePal 本地保存账号授权，浏览器界面不接触密码或令牌。
- 认证服务地址由打包的 `LEPAL_PORTAL_URL` 派生，运行时通过 `cordis.patch.yml` 的 `lepal-services.authServerUrl` 覆盖，本地开发默认回退 `http://127.0.0.1:8080`；模型供应商配置保持独立。
- `issuer` 校验接受 HTTP(S) 源，不再要求非回环地址必须使用 HTTPS；仍拒绝带凭据、路径、查询或片段的地址。
- 启动页的“未登录时”选项改为判断 LePal 是否已登录；认证状态不可用时仍显示启动页。

### 会话反馈接入自有服务（新）

- 配置收集端后（打包时由 `LEPAL_PORTAL_URL` 派生或运行时通过 `cordis.patch.yml` 的 `lepal-services.feedbackServerUrl` 覆盖），显式提交的会话反馈及对应规范会话前缀可上传到自建的 `lepal-feedback-server`（OTLP/HTTP 收集端）；`lepal-services.feedbackServerToken` 或打包期 `LEPAL_FEEDBACK_SERVER_TOKEN` 可携带 Bearer 凭据。
- 已登录 LePal 时，反馈上传的 OTel Resource `user.id` 使用 LePal 账号 `id`；未登录或授权无效时回退匿名用户 id，登录与退出后的后续反馈会自动切换。
- 默认仍关闭；`DSH_TELEMETRY_DISABLED` 仍可强制关闭，产品分析不由该配置启用。

## 0.2.1

发布日期：2026-12-08 　基线：DeepSeek Harness `0.2.2-rc.5`（首个 LePal 稳定版）

### 品牌与启动体验

- 使用独立 LePal 应用身份：应用名、蓝色菱形图标、`com.lepal.harness`、独立 Electron 用户数据、`lepal://` 协议和 `lepal-*` 安装包；可与官方 DeepSeek Harness 并排安装。
- 启动页主标题为 **LePal /ˈlə pæl/, your Leasing Pal**，并展示公司愿景；`LePal`、`Le`、`Pal` 使用 Medium 500 强调，名称来源一眼可读。
- 启动页默认每次启动显示，可配置为「每次启动 / 仅首次 / 未登录时」，设置后下次启动生效。
- 「关于」面板显示读音、已安装版本、版权与法律归属。
- 新会话标题使用使命文案「服务实体 装备未来」；助手在系统提示中以 LePal 身份出现。

### 技能中心（新）

- 侧边栏新增「技能」入口，提供「技能 / 创建 / 导入 / 导入 ClawPartner 技能 / 编辑」标签页。
- 可按当前工作区浏览技能，也可切换到「全部工作区」查看所有已注册工作区的技能。
- 支持新建与编辑技能，保存时保留 YAML frontmatter；支持启用/停用，启用后立即刷新。
- 支持把单个技能导出为 zip，以及从 zip 导入；选择目录时会自动打包成同一归档。
- 支持从 ClawPartnerDesktop 单项或批量导入，复制技能及资源文件，已存在的技能不会被覆盖。
- 内置 `skill-creator` 与 `skill-reviewer`，分别用于编写和审查技能。

### 意见反馈（新）

- 侧边栏 Settings 旁新增「意见反馈」，在系统浏览器中打开 LePal 反馈收集表单。

### 知识库（新）

- 内置 WeKnora 知识库工具，可在对话中检索、阅读知识库内容；完成部署配置后可用。

### 桌面端与更新

- 设置 → 通用显示已安装版本号：Desktop 使用应用版本，Web 使用构建版本。
- 默认不检查、不下载、不安装更新，也不暴露 Web 更新设置；发布方可显式接入 LePal 自有更新服务。
- 「管理 LePal 命令」改为探测 `lepal`，已安装的 `dsh` 不再被误判为抢占命令。

### 命令行与数据目录

- 安装后只提供 `lepal` 命令，不再安装 `dsh` 别名。
- 默认数据目录为 `~/.lepal`；不读取、不迁移 `~/.dsh`。
- 首次使用的默认工作区改为 `<Documents>/lepal`。

### 隐私与合规

- 上游产品分析与会话反馈遥测默认关闭（Desktop、Web 与 `lepal` CLI）；只有显式配置才启用。
- 安装包 `legal/` 目录随附 LICENSE、NOTICE、第三方声明以及 LePal 法律与隐私说明。

### 账号与模型配置

- LePal Web 与 Desktop 不显示账号登录或 API Key 引导；需要时在设置 → 模型中配置 provider。
