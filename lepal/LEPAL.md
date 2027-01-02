# LePal fork 补充说明

本仓库是在 DeepSeek Harness 引擎之上增加 LePal 产品层。继承的 [README](../README.zh.md) 和 `docs/` 仍描述双方共用的上游引擎。本补充文件只记录 LePal 特有差异，使上游文档保持原样，并让后续合并范围尽量小。

## 产品边界

LePal 使用自己的显示名称、蓝色菱形图形、`com.lepal.harness` 应用身份和 `lepal` 公开命令。桌面应用使用 LePal 应用数据，CLI 与桌面端共享选定的 LePal home。官方 DeepSeek Harness 仍可独立安装。

内部引擎标识刻意保持不变：`@deepseek-ai/dsh-*` 包名、`DSH_HOME`、`DSH_DESKTOP_*`、`dsh` manifest 字段、`dsh-app://`、SDK 类型名、Session 格式和 wire 协议。

## 运行 LePal

从源码运行时，上游开发启动器仍为 `pnpm dsh`：

```sh
pnpm install
pnpm dsh web
```

安装后的 LePal 只暴露 `lepal`，不安装 `dsh` 别名：

```sh
lepal web
lepal --profile headless "summarize this repository"
lepal plugin --profile web list
```

默认数据目录为 `~/.lepal`。LePal 不检查、复制、迁移或删除 `~/.dsh`。仅在明确需要共享或其他数据目录时设置 `DSH_HOME`。首次使用工作区位于 `<Documents>/lepal`；继承的 workspace-controller README 仍描述上游路径，这是刻意保持不变的。

## P0 产品行为

每次 Desktop 进程启动都会在工作区之前显示 LePal 启动页；其行为记录在 [Desktop 启动页](LEPAL_DESKTOP_STARTUP.md)。页面不执行账号、凭证、服务地址或模型发现操作。

新会话空白页以使命作为标题：中文为“服务实体 装备未来”，英文为“Serves the Real Economy, Equips the Future”。

LePal 读作 /ˈlə pæl/（LUH-pal）。启动页主标题内联展示该音标，Desktop 的“关于”面板也会重复说明。

上游 DeepSeek 账号路由和账号 UI 仍保留在源码中，但在 LePal Web 与 Desktop 组合中禁用。稍后在设置 → 模型中配置 provider。现有凭证和账号实现保留，避免上游合并时需要处理已删除模块。

自动更新默认关闭：本地未签名打包默认不携带更新源、更新通道或强制更新策略，也不暴露 Web 更新设置；平台发布文件显式设置 `DSH_DESKTOP_UPDATES_DISABLED=0` 时除外。发布负责人可以在打包时选择一个 LePal 统一前置服务器 `LEPAL_PORTAL_URL`，由它派生并内置更新 feed、强制更新策略以及认证、反馈和插件索引地址，详见 [统一前置服务器域名](LEPAL_PORTAL.md)。仍可显式配置 test 部署和 LePal 自有 HTTP(S) origin 来覆盖派生值，支持未签名的 Windows 与 macOS 包。已打包且启用更新的 Desktop 应用可在 profile/home `cordis.patch.yml` 的 `lepal-services` 行设置 `updateServerUrl` 在运行时改指更新服务器（同时覆盖 feed 与强制更新策略 origin），保留打包的 release ID、目标平台路径与渠道。未签名 Windows 包使用共享 NSIS 更新器；未签名 macOS 包使用 ZIP 替换更新器，因为 Squirrel.Mac 要求稳定的代码签名要求；签名包使用共享 Electron 更新器。production 部署和上游 DeepSeek 的 origin 会被拒绝。

## P1 产品身份

模型身份是 LePal：系统提示词和运行时上下文使用 LePal 名称；在描述继承实现时仍如实说明引擎是 DeepSeek Harness。Desktop 设置页的版本来自 `app.getVersion()`；LePal 不单独发布产品版本。

产品分析和会话反馈遥测在 Desktop 与 Web composition 中默认关闭，`lepal` CLI 启动器也默认关闭。打包时设置 `LEPAL_PORTAL_URL` 会把派生的 `<origin>/v1/logs` 及可选 `LEPAL_FEEDBACK_SERVER_TOKEN` 构建设置内置到制品，用户无需配置；源码直跑时在 `.env` 或环境设置同一个 `LEPAL_PORTAL_URL` 也会派生 `<origin>/v1/logs`。运行时只在 profile 或 home 的 `cordis.patch.yml` 中通过 `lepal-services` 行设置 `feedbackServerUrl` 与 `feedbackServerToken` 覆盖默认值，不再读取逐服务运行时环境变量。任何非空的 `DSH_TELEMETRY_DISABLED` 仍是强制关闭开关，产品分析保持关闭。上传内容见 [LEPAL_PRIVACY.md](LEPAL_PRIVACY.md#产品分析和会话反馈遥测)。

`packages/client/ui-lepal-*` 下的 LePal 专属 Client 包随 LePal 应用分发。

## LePal 自有账号登录

LePal 在 Web 与 Desktop 组合中内置自有账号插件 `@deepseek-ai/dsh-client-ui-lepal-auth`。它占用上游既有的 `settings.launcher` 席位，把侧边栏底部收拢为一个账号菜单：已登录时入口显示头像与登录者名称，菜单提供“设置”“意见反馈”和“退出登录”；未登录时入口显示“登录”，菜单提供“设置”“意见反馈”和“登录”。点击“登录”打开账号对话框；点击“使用浏览器登录”会让桌面应用跳转到系统默认浏览器中的 LePal 认证服务。用户在浏览器中登录或自助注册后，浏览器回到本地 LePal Host 的回环回调，对话框显示已登录身份，凭证不会传到浏览器界面。

Host 使用带一次性 state 和 S256 PKCE 的授权码，在配置的认证服务换取令牌、读取账号资料，并通过 credentials 服务保存到 `lepal-auth/account`。访问令牌在到期前用轮换的 refresh token 刷新；退出登录删除本地授权，并请求服务撤销整个授权族。模型供应商配置保持独立：登录 LePal 不会替代或提供模型 API Key。会话反馈上传时，OTel Resource 的 `user.id` 使用该授权记录中的 LePal 账号 `user.id`；未登录或授权无效时回退匿名用户 id，登录、退出或切换账号后的后续反馈会使用最新凭证。启动页的“未登录时”策略也读取 LePal 登录状态，不再依赖上游账号。

认证服务现在是同级 `lepal-server` 的内嵌模块，与门户 API、feedback、update、plugin-index 共用同一个进程和监听端口；旧的 `lepal-auth-server` 独立仓库已并入，不再单独部署。本地完整开发栈由 `lepal-server` 的 `npm run dev` 启动，统一开发域名为 `http://127.0.0.1:8080`。源码直跑和打包都只需配置 `LEPAL_PORTAL_URL`：源码放在启动目录或 `~/.lepal/.env` 的 `.env` 层（或进程环境变量），打包放在构建环境；认证、反馈与插件索引地址由该 origin 派生。运行时只能在 `cordis.patch.yml` 的 `lepal-services` 行分别填写 `authServerUrl`、`feedbackServerUrl`、`feedbackServerToken`、`pluginIndexUrls` 覆盖内置值，不再读取逐服务运行时环境变量；详见 [统一前置服务器域名](LEPAL_PORTAL.md#运行时覆盖cordispatchyml)。`issuer` 校验接受不带凭据、路径、查询或片段的 HTTP(S) 源，不以 HTTPS 或回环主机为前置条件。服务端部署与路由见 [LEPAL_SERVER.md](LEPAL_SERVER.md) 和同级 `lepal-server` 的 README。

## 文档与合并策略

不为品牌改写上游 README、包 README 和 `docs/` 文件。LePal 特有行为写入本补充文件、`LEPAL_P0_PLAN.md`、新增升级指南或新增包 README。独立的 LePal Markdown 文档统一放在 `lepal/`，且只使用中文撰写，不维护英文版本或英文对照文件。只有共享契约变化、继续保留原文档会产生错误描述时，才修改上游文档。

优先新增，其次修改，最后才删除。优先新增品牌包、locale 行和文档文件。账号后端、通知模块及其测试夹具继续存在；LePal 组合隐藏其入口，并用新增品牌欢迎页替代旧账号页。不删除上游测试夹具。不再描述 LePal 实际交付面的旧测试会带原因跳过。

Python SDK 和 Python runtime 在 P0 中保持不变。它们仍是面向上游 `dsh` 命令的开发者集成，在新增适配层获批前不是 LePal 启动入口。原因记录在计划文档中。

生成型参考页遵循各自生成器。源码命令名或配置默认值变化时，重新生成受影响的目录，而不是手工编辑。

合并上游发布时，按[上游合并处理指南](LEPAL_UPSTREAM_MERGE.md)执行冲突处理和验证流程。

## 发布命令

打包由发布负责人执行，不在日常开发中自动运行。未签名 macOS 本地验证：

```sh
pnpm run package:desktop:mac:arm64:unsigned
pnpm run package:desktop:win:x64:unsigned
```

Windows 命令在 Windows 环境执行。如果打包主机无法访问 GitHub，但已有 Electron zip（例如位于 `apps/desktop/.desktop-build/downloads/`），把 `DSH_DESKTOP_ELECTRON_ARCHIVE` 指向该 zip，即可跳过网络下载和校验文件获取。在链接工作树中复用主工作根的 Electron 下载与 Desktop pnpm 缓存，见 [Desktop 工作树缓存指南](LEPAL_DESKTOP_WORKTREE_CACHE.md)。本地 macOS 打包的主机工具链与运行时缓存绕过方法记录在 [macOS 打包环境指南](LEPAL_MACOS_PACKAGING_ENVIRONMENT.md)。完全离线的 Windows x64 打包步骤见 [Windows 离线打包指南](LEPAL_OFFLINE_WINDOWS_PACKAGING.md)。请在真实终端中运行打包：runtime smoke 会创建伪终端，在非 TTY runner 中可能 abort。若 Harness shell 导出了 `ELECTRON_RUN_AS_NODE=1`，执行前必须 unset。签名 macOS 和 Windows 打包需要[打包指南](../apps/desktop/packaging/README.zh.md)定义的发布主体与平台凭据。正式命令记录在 [LEPAL_P0_PLAN.md](LEPAL_P0_PLAN.md)。

## 文档导航

### 产品行为与变更

- [LEPAL_CHANGELOG.md](LEPAL_CHANGELOG.md) — 各版本的用户可感知变更。
- [LEPAL_COMPACTION_HEADROOM.md](LEPAL_COMPACTION_HEADROOM.md) — 压缩触发余量按上下文窗口缩放的当前默认行为与调优。
- [LEPAL_DESKTOP_STARTUP.md](LEPAL_DESKTOP_STARTUP.md) — 每次启动的启动页、文案与进入工作区。
- [LEPAL_PLUGIN_EXCEPTIONS.md](LEPAL_PLUGIN_EXCEPTIONS.md) — 默认启用的可选插件、隐藏的官方连接器目录和内置内部插件索引。
- [LEPAL_SKILL_MARKET.md](LEPAL_SKILL_MARKET.md) — 内置技能浏览器的技能市场浏览、订阅、安装和本地技能分享。
- [LePal 账号插件包](../packages/client/ui-lepal-auth/README.zh.md) — 浏览器登录入口、本地回调与保存的授权。

### 开发与发布

- [LEPAL_BUILD_CHECK.md](LEPAL_BUILD_CHECK.md) — `build:check` 的检查范围、内存限制和本地验证命令。
- [LEPAL_QUALITY_REPORT.md](LEPAL_QUALITY_REPORT.md) — 仓库质量门禁盘点、本次运行结果、已修复问题与仍存在的限制。
- [LEPAL_DESKTOP_WORKTREE_CACHE.md](LEPAL_DESKTOP_WORKTREE_CACHE.md) — 复用主工作根的 Electron 与 Desktop pnpm 缓存。
- [LEPAL_MACOS_PACKAGING_ENVIRONMENT.md](LEPAL_MACOS_PACKAGING_ENVIRONMENT.md) — C++ 头文件、Electron 归档与主运行时缓存的 macOS 主机绕过方法。
- [LEPAL_OFFLINE_WINDOWS_PACKAGING.md](LEPAL_OFFLINE_WINDOWS_PACKAGING.md) — 无外网 Windows x64 桌面安装包的缓存准备与离线打包步骤。
- [Windows 本地打包脚本](scripts/windows-packaging/USAGE.md) — 完整缓存打包与增量快速打包的 PowerShell 入口，支持在主工作区或链接工作树内执行。
- [LEPAL_SERVER.md](LEPAL_SERVER.md) — 单 Node 服务 `lepal-server`：内嵌组件、唯一监听端口、三个令牌与数据边界。
- [LEPAL_WEKNORA_INTEGRATION.md](LEPAL_WEKNORA_INTEGRATION.md) — LeKnora 知识库插件（`weknora-knowledge`）集成方案、LePal 登录身份传递与三端改造清单。
- [LEPAL_PORTAL.md](LEPAL_PORTAL.md) — 统一前置服务器 `LEPAL_PORTAL_URL` 的派生规则、打包内置、生效优先级与自测。
- [LEPAL_UPDATE_SERVER.md](LEPAL_UPDATE_SERVER.md) — 启用共享更新器与内部更新服务器协议。
- [LEPAL_STORAGE.md](LEPAL_STORAGE.md) — 三层持久化边界、storage 协议与最终架构状态。
- [LEPAL_UPSTREAM_MERGE.md](LEPAL_UPSTREAM_MERGE.md) — 解决上游合并冲突、验证与 PR 交付。

### 计划与验收记录

- [LEPAL_P0_PLAN.md](LEPAL_P0_PLAN.md) — 已确认决策、实施边界、命令与验收。
- [LEPAL_P1_PLAN.md](LEPAL_P1_PLAN.md) — 已实施的 P1 范围、验收状态与延后事项。
- [LEPAL_P0_DEFECTS.md](LEPAL_P0_DEFECTS.md) — 验收中发现的 P0 缺陷及处理结论。
- [LEPAL_P1_IDENTITY_LEGAL_PLAN.md](LEPAL_P1_IDENTITY_LEGAL_PLAN.md) — P1 产品身份与法律归属方案。

### 法律与隐私

- [LEPAL_LEGAL.md](LEPAL_LEGAL.md) — 许可、归属、商标与分发边界。
- [LEPAL_PRIVACY.md](LEPAL_PRIVACY.md) — 本地数据、模型请求、遥测默认值与反馈入口。
- [NOTICE](../NOTICE) 与 [LEPAL_THIRD_PARTY_NOTICES.md](LEPAL_THIRD_PARTY_NOTICES.md) — fork 归属和 LePal 专属第三方声明。

### 升级指南与决策

- [LePal 命令指南](../docs/upgrade-guide/v0.2.2-rc.5/lepal-cli-command/guide.zh.md) — 将脚本从 `dsh` 迁移到 `lepal`。
- [LePal home 指南](../docs/upgrade-guide/v0.2.2-rc.5/lepal-home-directory/guide.zh.md) — 手工把数据迁移到 `~/.lepal`。
- [LePal Desktop 身份指南](../docs/upgrade-guide/v0.2.2-rc.5/lepal-desktop-identity/guide.zh.md) — 与官方 DeepSeek Harness 共存。
- [LePal P0 Agent Note](../.agents/notes/implemented/architecture/2026-11-29-lepal-p0-independent-brand.zh.md) — 理由与备选方案。
