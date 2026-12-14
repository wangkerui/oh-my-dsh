# Agent Note: LePal P0 独立产品身份

Status: implemented

[English](2026-11-29-lepal-p0-independent-brand.md) | 中文

## 问题

该 fork 在 Web 外壳、桌面应用、CLI、安装器、用户数据路径、协议处理器、首启流程和发布自动化中继承了 DeepSeek Harness 产品身份。部分改名会留下混合品牌、冲突的应用身份，以及不清晰的凭证和更新归属。此前的 `le-pal-dev` 尝试还把品牌改造与私有模型网关、第三方 skill explorer 和大范围 CI 改写混在一起，因此这些改动无法独立审查或同步。

## 决策

P0 在 `dsh-v0.2.2-rc.5` 上游基线上创建窄范围的独立 LePal 产品。完整改造面和验收条件记录在 [LEPAL_P0_PLAN.md](../../../../lepal/LEPAL_P0_PLAN.md)。

产品使用 LePal 显示文案、专用 Client 品牌填充、LePal PWA 和应用图形、独立的 `com.lepal.harness` 应用 ID、LePal Electron 用户数据、`LePal.app`/`LePal.exe`、`lepal-*` 产物，并且只注册 `lepal://` 协议。

公开 CLI 命令改为 `lepal`，不再安装 `dsh` 别名。TypeScript SDK 读取 `bin.lepal`；Python SDK 和 runtime 完全不动，继续面向上游 `dsh` 开发者契约，因此 Python 支持不是 P0 LePal 启动入口。包名、profile 名、`dsh` manifest 字段、`DSH_*` 变量、内部 runtime 路径、SDK 类型名、Session 格式、wire 协议和 DeepSeek provider 标识保持不变。

用户数据默认位于 `~/.lepal`。LePal 不检查或迁移 `~/.dsh`；`DSH_HOME` 仍是显式覆盖项。Desktop 与 CLI 共享选定的 LePal home，而官方 DeepSeek Harness 仍可独立安装。

启动时使用只有一个“开始使用”操作的纯品牌页，不执行账号、凭证、服务地址或模型发现操作。[每次启动显示品牌页](../feature/2026-12-07-lepal-recurring-brand-startup.zh.md)记录按进程显示和移除完成状态持久化的决策。LePal Web 与 Desktop 组合省略账号路由和账号 UI，同时保留 API Key provider，供用户稍后在 Models 中配置。

P0 默认打包时禁用更新。发布负责人可以用 test 部署和显式配置的 LePal 自有 origin 选择启用共享更新器，此时写入强制更新策略，但 unsigned 构建不生成可用的更新源；production 部署和上游 DeepSeek 的 origin 会被拒绝。默认行为不写入更新源或强制更新策略，不执行自动或用户主动检查，也不暴露 Web 更新设置。共享更新器实现保持休眠，供未来 LePal 自有服务使用。签名构建除了平台签名凭据外，还必须显式提供发布主体名称。

所有真实 LePal 打包路径都拒绝 `com.deepseek.*`。Windows 命令注册使用 LePal 独立 OwnerKey 和收据，同时保留共享 PATH 互斥锁，因此 LePal 与官方 DSH 不会互相移除命令。

## 后果

该 fork 通过增加产品层而不是重命名引擎，保留上游同步能力。内部 DSH 术语仍会出现在包名、内部路径和开发者文档中；这是刻意保留的共享引擎兼容信号。

CLI 改名属于对外破坏性变更，由 [LePal 命令升级指南](../../../../docs/upgrade-guide/v0.2.2-rc.5/lepal-cli-command/guide.zh.md)、[home 迁移指南](../../../../docs/upgrade-guide/v0.2.2-rc.5/lepal-home-directory/guide.zh.md)和 [Desktop 身份指南](../../../../docs/upgrade-guide/v0.2.2-rc.5/lepal-desktop-identity/guide.zh.md)覆盖。

在提供法定发布主体、Desktop 版本、Windows 签名凭据、macOS Developer ID、Team ID 和 notarization 凭据前，正式签名产物仍然受阻。不得把未签名的本地包声称为已签名发布。

不重写上游文档：LePal 行为写入 `lepal/LEPAL.md` 补充文件、新增升级指南和生成型参考页。账号与欢迎模块保留在源码树中，旧账号 e2e 带原因跳过而不是删除，使合并主要落在较小的产品组合面上。打包、签名和安装命令交给发布负责人执行，不把未执行动作当作本地已验证。

## 考虑过的备选方案

- 拒绝继续在 `le-pal-dev` 上开发，因为其品牌、私有网关、内置第三方插件和 CI 策略改动无法独立审查或回退。
- 拒绝重命名 `@deepseek-ai/dsh-*` 包和内部 `DSH_*` 标识，因为这会破坏插件兼容性和上游合并，却不会改善用户可见身份。
- 拒绝保留上游账号流程和 API Key 欢迎页，因为它依赖外部 `dsh://` 完成页，并与纯品牌入口矛盾。
- 拒绝让自动更新继续指向上游服务，因为 LePal 不拥有该命名空间或签名身份。

## 验证

由 LePal 品牌插件测试、Client 组合启动、Desktop 启动与 Welcome 生命周期测试、CLI built-bin 验收、Desktop 打包测试、文档门禁、`build:artifacts` 和 `build:check` 验证。详细证据和未解决的发布输入保留在 [LEPAL_P0_PLAN.md](../../../../lepal/LEPAL_P0_PLAN.md)。
