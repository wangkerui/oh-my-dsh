# LePal P0 独立品牌改造方案

本文记录 LePal P0 的实施基线、已确认决策、工作包和验收条件。面向使用者的 LePal 差异见 [LEPAL.md](LEPAL.md)。本文是实施计划，不描述尚未完成的代码行为；完成状态以代码和测试为准。

## 当前实施状态

品牌、CLI、数据目录、Desktop 身份、一次性 Welcome、账号首启隐藏、命令共存、签名配置和更新禁用已在本分支实现。Python SDK 保持上游原样。`build:artifacts`、`build:check`、GUI 测试、CLI built-bin、Desktop 测试和文档检查是本地验收入口。未签名 macOS arm64 DMG 已在本机生成并通过 runtime smoke；Windows、签名/公证和真实安装验收仍需对应发布环境。Electron 网络下载可被 `DSH_DESKTOP_ELECTRON_ARCHIVE` 离线归档绕过，打包 smoke 必须从真实 TTY 运行。

## 上游合并策略

本方案以“新增优于变更，变更优于删除”为硬约束。每个改动按以下层级归类：

1. **新增**：`packages/client/ui-lepal-brand`、LePal 图标与 locale、`welcome-state`、`LEPAL.md`、升级指南和 Agent Note。新增文件不改变上游行号，优先承载全部品牌差异。
2. **最小修改**：Web/Desktop composition、CLI 包名与帮助、应用身份、home 默认值、builder 和更新开关。每处修改必须直接改变交付契约；能用新文件包装的，不复制上游代码。
3. **隐藏而非删除**：账号后端、API Key 首启、账号通知源码和账号 e2e 保留在仓库中；LePal composition 禁用入口，Welcome 使用新增品牌页，旧账号页面不再渲染，旧 e2e 以带原因 skip 保留。
4. **文档补充**：不重写继承的 README、包 README 或 `docs/`。LePal 差异写入 `LEPAL.md`；只有生成器产物随源码契约更新。
5. **发布动作外置**：本机不能执行的打包、签名和安装只输出命令，由发布负责人执行，不把未执行的产物标记为通过。

## 基线与固定决策

| 项目 | 决策 |
|---|---|
| 上游基线 | `dsh-v0.2.2-rc.5` |
| 实施分支 | `lepal/p0-independent-brand` |
| 交付平台 | Web、Windows x64、macOS arm64/x64 |
| 产品名称与 appId | `LePal`、`com.lepal.harness` |
| 发布主体 | 后续提供；正式签名前必须补齐 |
| 品牌图形 | 沿用 `le-pal-dev` 的蓝色菱形图标 |
| 首页装饰 | 移除官方 PixelWhale，使用简洁 LePal 首页 |
| 首次启动 | 一次性纯品牌欢迎页，只有产品介绍和“开始使用” |
| 账号与凭据首启 | 移除浏览器账号登录和 DeepSeek API Key 首启；Models 页面保留后续手动配置 |
| 数据目录 | 默认 `~/.lepal`，不自动迁移、不读取旧 `~/.dsh` |
| Python SDK / runtime | 完全保持上游原样，不作为 P0 LePal 启动入口 |
| 账号与旧 Welcome 代码 | 账号后端、通知与 e2e 保留；LePal 使用新增品牌 Welcome，旧账号页面隐藏，旧 e2e 带原因跳过 |
| 文档策略 | 新增 `LEPAL.md` 与升级指南；继承文档不改写 |
| Home 环境变量 | 保留 `DSH_HOME`，不新增 `LEPAL_HOME` |
| 对外命令 | 仅安装 `lepal`，不安装 `dsh` 别名 |
| URL scheme | 仅注册和处理 `lepal://` |
| 自动更新 | 禁用，不连接上游更新服务 |
| 签名 | 支持 Windows/macOS 正式签名；凭据齐全后验收 |
| 私有 gateway 与 skill explorer | 不属于 P0 |

## 目标状态

Web、Desktop、安装器和一次性欢迎页统一显示 LePal。首次启动不配置账号、API Key、Base URL 或模型服务；点击“开始使用”后直接进入工作区，后续启动不再显示欢迎页。未配置模型不阻塞启动，用户可在 Models 页面手动配置 provider。

macOS 使用 `LePal.app`，Windows 使用 `LePal.exe`，安装产物使用 `lepal-<version>-<os>-<arch>.<ext>`。LePal 与官方 DSH 可同时安装，不共享应用身份、命令所有权或默认数据目录。自动更新不发起上游网络请求。

以下技术接口保持不变：既有 `@deepseek-ai/dsh-*` 包名、`app.asar/dsh` runtime 目录、manifest 的 `dsh` 字段、profile/bundle ID、`DSH_HOME` 和 `DSH_DESKTOP_*`、SDK 类型名及 `dshBin`/`dsh_bin` 参数、JSON-RPC、Session 格式、事件名、内部 IPC、DeepSeek provider 和 `DEEPSEEK_API_KEY`、上游版权和许可。Python SDK 与 Python runtime 的文件、console script 和测试全部保持上游原样；LePal 的 Python 适配若需要，另以新增包实现。

## WP1：Web 与 Client 品牌

1. 修改 `apps/web/index.html`、PWA manifest、Vite 配置和 Client 构建环境，统一 local/official build 的 LePal 标题、主题色和图标。
2. 新增 `packages/client/ui-lepal-brand`，仅贡献 `sidebar.brand.mark`、`sidebar.brand.name` 和 `conversation.hero.brand.mark` 三个 slot occupants；P0 不单独发布该包。
3. 在 Web bundle 中禁用 `ui-brand-official`，启用 LePal 品牌插件；官方 PixelWhale 随官方插件退出组合，不使用负优先级覆盖。
4. 替换 favicon、Apple touch、PWA 和 Desktop 各尺寸图标，保持同一蓝色菱形设计。
5. 修改指代本产品或公开命令的 locale 文案。真实 DeepSeek 模型、API、历史文档和技术标识保持原义。
6. 为插件注册、卸载、真实 Web composition 和 official build 增加测试。

## WP2：`lepal` 唯一对外命令

1. 将 `apps/cli/package.json` 的 bin 改为仅声明 `lepal`，同步 Commander 名称、usage、帮助示例和错误文案。
2. 保留内部 `parseDshArgs`、`DshInvocation` 等类型和函数名，不做无关 API 重命名。
3. 更新 TypeScript SDK manifest bin 读取和测试，保持公共 SDK 配置键不变。
4. Python SDK 和 Python runtime 不修改；其开发者 API 仍面向官方 `dsh` 命令，LePal 的 Python 入口不在 P0 范围。
5. 更新 CLI 帮助生成器和生成的 CLI 文档；不修改 Python staging 测试。
6. 将 Desktop shim 改为 `lepal`/`lepal.cmd`，macOS 使用 `/usr/local/bin/lepal`，不创建或修改官方 `dsh`。

## WP3：独立 `~/.lepal`

1. 默认 home 解析顺序为显式 `dshHome`、`DSH_HOME`、`~/.lepal`。
2. 不增加旧目录探测，不复制、移动、删除或合并 `~/.dsh`，不显示迁移提示。
3. `~/.agents` 继续作为共享 agent 配置根。
4. packaged Desktop 使用独立 LePal Electron userData，并在读取 locale cache 和设置日志目录前完成设置。
5. 开发模式继续尊重 `--user-data-dir`、`DSH_DESKTOP_USER_DATA_DIR` 和开发启动器的隔离路径。
6. 只更新默认行为所属的 JSDoc 和生成配置；不批量改写 package README、卸载指南和历史文档，LePal 差异写入 `LEPAL.md`。

## WP4：一次性纯品牌 Welcome

1. 在 LePal Web/Desktop composition 中停用 `deepseek-account`、`llm-deepseek-account`、`ui-settings-account` 和 `ui-account-notifications`，保留 `llm-deepseek`、Models 设置和 credentials 基础设施；账号源码文件不删除。
2. LePal Welcome 只显示品牌图形、产品名、介绍和“开始使用”，不包含账号、API Key、Base URL、模型发现、充值或凭据相关跳过按钮。
3. LePal Welcome 使用新增的完成 IPC；旧登录、API Key、账号状态和通知实现保留在源码与测试树中，只是不被品牌页调用。
4. 使用 Desktop 自有 LePal userData 保存 `welcomeCompleted`，不依赖 credentials、account、模型 provider 或已停用的 onboarding 设置。
5. 首次启动只在 `welcomeCompleted` 为 false 时显示 Welcome；完成后直接启动工作区。`lepal://open` 只唤起窗口，不修改完成状态。
6. LePal 启动只读取语言、主题等启动偏好和通用产品分析；保留的 welcome backend 账号方法不进入 LePal 启动路径。旧账号 e2e 以带原因 skip 保留，不删除测试和截图夹具。
7. 保留 Models 页面后续手动配置能力；未配置模型时执行任务由现有模型设置提示负责，不重新打开 Welcome。

## WP5：Desktop 应用身份和 Deep Link

1. 统一 builder、打包环境、开发应用和类型声明中的 `productName`、appId、exe/app 名、artifact 名和 LePal 图标。
2. 开发 appId 使用 `com.lepal.harness.dev.<workspace-hash>`，开发应用名为 `LePal Dev`。
3. About、菜单、托盘、权限说明和 installer locale 使用 LePal。
4. 仅注册 `lepal`，仅处理 `lepal://open` 和 `lepal://open/`；内部 `dsh-app://` 和 `dsh-welcome:*` 保持技术标识。
5. 在共享打包/preflight 层拒绝真实 LePal 包使用 `com.deepseek.*`，覆盖手工、签名和目录包，不只检查某个 workflow。
6. 所有 packaging env 示例使用 LePal 身份；只有不进入真实打包路径的 upstream fixture 可保留旧 ID。

## WP6：安装、命令和卸载共存

1. Windows PATH OwnerKey 改为 LePal 独立键；保留共享 PATH 互斥锁以串行化系统状态修改。
2. Windows 命令管理只查找和验证 `lepal.cmd`，不读取或删除官方 OwnerKey 拥有的 PATH 项。
3. 文件命令收据、备份和临时项使用 `.lepal-*`，避免与官方 DSH 冲突；按“无旧用户”决策不实现旧收据迁移。
4. 替换安装器和卸载器品牌资源，更新卸载注册中的 LePal exe、appId、协议和命令 OwnerKey。
5. 内部 installer 窗口类和共享互斥锁不改；macOS 公证代理锁继续共享，因为它保护整机网络代理状态。
6. 默认卸载不删除官方应用、命令、`~/.dsh` 或 LePal home；单独清理指南只针对 LePal 路径。

## WP7：签名支持和禁用自动更新

1. 增加明确的 updates-disabled 配置，贯穿环境解析、builder、packaged metadata、主进程、设置入口和测试。
2. updates-disabled 模式下不要求上游 mandatory-update policy，不生成上游更新配置或 latest feed，不发起更新检查请求。
3. 检查更新入口隐藏或明确不可用，不能在用户点击后才暴露缺失 feed。
4. 禁止 `com.lepal.harness` 与 DeepSeek production origin 组合发布；P0 不接入 LePal 自有更新服务。
5. 保留并验证 Windows Authenticode、macOS Developer ID、Team ID、notarization 和 helper 签名路径。
6. 发布主体未提供前允许 unsigned 开发构建，正式 signed release preflight 必须明确失败。
7. monorepo/npm 包版本保持 `0.2.2-rc.5`；Desktop 首个对外版本由发布参数显式指定，建议 `0.1.0`。

## 发布命令（由用户执行）

本地未签名 macOS 目录包验证：

```sh
pnpm run package:desktop:mac:arm64:unsigned
pnpm run package:desktop:mac:x64:unsigned
```

Windows 未签名目录包在 Windows 环境执行：

```sh
pnpm run package:desktop:win:x64:unsigned
```

正式签名打包前，先复制并填写 `apps/desktop/.env.macos.example` 或 `.env.windows.example`，提供 `DSH_DESKTOP_PUBLISHER_NAME` 和平台签名凭据，然后执行：

```sh
pnpm run package:desktop:mac:arm64
pnpm run package:desktop:mac:x64
pnpm run package:desktop:win:x64
```

Windows 命令应在 Windows 打包环境执行；macOS 签名和 notarization 需要 Developer ID、Team ID 和 Apple 凭据。若打包机无法访问 GitHub 但已有 Electron zip，可用 `DSH_DESKTOP_ELECTRON_ARCHIVE=<zip>` 跳过网络下载。打包必须从真实终端运行，因为 runtime smoke 会创建伪终端；在 Harness 等非 TTY 环境还需 `env -u ELECTRON_RUN_AS_NODE`。安装后验收与升级验证也在发布环境执行。本分支只提供配置和测试覆盖，不把未完成的安装验收标记为通过。

## 提交顺序

1. `brand(web): add LePal shell, icons and brand occupants`
2. `brand(cli): expose only the lepal command`
3. `feat(home): isolate LePal data under ~/.lepal`
4. `feat(desktop): add one-time brand-only LePal welcome`
5. `feat(desktop): use LePal identity and lepal protocol`
6. `fix(desktop): isolate command ownership and installer state`
7. `build(desktop): support signed LePal packages with updates disabled`
8. `docs(lepal): document command, home, protocol and coexistence behavior`

每个提交包含自己的测试、生成文件和文档，不整串 cherry-pick `le-pal-dev`。

## P0 验收

### 品牌与首启

- local/official Web build 只显示 LePal 品牌，无 PixelWhale 或 FishLogo。
- Windows/macOS Welcome、About、菜单、托盘和安装器均为 LePal。
- 全新数据目录首次启动显示纯品牌 Welcome，无账号、API Key、Base URL、模型发现或充值入口。
- Welcome renderer 和 preload 不存在凭据提交接口；首启不调用 account、credentials 或模型发现 API。
- 点击“开始使用”直接进入工作区，第二次启动不再显示 Welcome；未完成时退出可在下次重新显示。
- 未配置 provider 可进入工作区，Models 页面仍可手动配置。
- 中英文、明暗主题和固定窗口尺寸下无溢出、遮挡或焦点丢失；实际页面检查和 GUI PR 证据齐全。

### CLI 与数据

- 安装后只有 `lepal`，没有新增 `dsh`；帮助和错误示例一致。
- TypeScript SDK 解析 `bin.lepal`；Python SDK 和 wheel 保持上游 `dsh` 行为，不纳入 LePal P0 启动链路。
- 未设置 `DSH_HOME` 使用 `~/.lepal`；显式配置优先。
- 原 README、包 README 和历史文档不被 LePal 改写；LePal 差异只在新增补充文件中说明。
- 同时存在 `.dsh` 和 `.lepal` 时只读写 `.lepal`，不导入旧数据。

### Desktop 共存

- 与官方 DSH 同时安装不覆盖或卸载对方。
- 命令安装、修复和移除不修改官方 `dsh`，Windows PATH 所有权互不影响。
- 只注册 `lepal://`，`lepal://open` 在 Welcome 和工作区状态均只唤起窗口。
- 卸载 LePal 后官方应用、命令和数据保持完整。

### 合并友好性

- `git status --short` 不出现 `D` 或 `R`：不删除、不改名上游文件。
- `git diff --name-only -- python/` 为空：Python SDK 和 runtime 完全未改。
- Markdown 变更仅限生成型参考页和发布快照 fixture；继承 README、包 README 与用户文档保持上游原样。
- 账号、Welcome 旧 e2e 和截图夹具仍在仓库中；旧 e2e 通过 skip 原因说明与 LePal 交付面的差异。

### 打包与更新

- 所有真实打包入口拒绝 `com.deepseek.*`，生成 LePal 应用和 `lepal-*` 产物。
- 启动和检查更新操作均无上游网络请求。
- 凭据齐备后，Windows/macOS 签名、公证和 packaged runtime smoke 通过。
- 手工安装新版 LePal 保留 `.lepal` 和 userData，不依赖自动更新。

## 验证与发布前置条件

按差异运行聚焦测试、`build:artifacts` 后 `build:check`、CLI help 校验、Client i18n、Cordis config、tsconfig paths、installer locale、双语文档和受影响 Web replay。打包、签名、安装和真实浏览器截图由发布负责人按上文命令执行；Windows 发布信号来自真实 Windows 打包环境。

正式 signed release 前仍需提供法定发布主体、首个 Desktop 版本号、Windows 签名证书、macOS Developer ID/Team ID/notarization 凭据以及 runner secrets。缺少这些凭据时不得声称正式签名验收完成。

P0 不包含私有 gateway、LePal 模型目录、自动更新服务、skill explorer、Agent system-prompt 身份改造和全仓 npm rescope。
