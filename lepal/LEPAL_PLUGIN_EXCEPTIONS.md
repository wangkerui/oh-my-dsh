# LePal 插件特例说明

本补充文件记录 LePal 特有的插件界面例外。描述上游默认行为的继承版包 README、用户指南和上游 Agent Notes 保持不变；LePal 例外以本文件为准。

## 默认启用的可选组合包

新的 Web 与 Desktop profile 默认启用三个可选组合包：

- `@deepseek-ai/dsh-experimental-plugin-market-bundle`（自定义插件索引）
- `@deepseek-ai/dsh-client-ui-connectors`（连接器）
- `@deepseek-ai/dsh-session-auto-resume`（会话续跑）

它们仍是插件管理器中的可选组合包，插件页「实验性插件」下的开关仍可分别关闭。Desktop profile 复用 Web 模板并追加 `@deepseek-ai/dsh-desktop-host`。

已有的 Web 与 Desktop profile 会各接收每个新随附默认值一次。Web profile 在加载时通过 `packages/boot/app-boot/src/profile.ts` 的 `withDefaultOptionalBundles` 应用默认值；Desktop profile 准备时由 `apps/desktop/src/project-manager.ts` 调用同一个辅助函数。缺失的默认组合包按模板位置插入，并记录在 `dsh.profile.defaultOptionalBundles` 中；之后从 profile 中省略的组合包不会被重新添加，因此关闭状态会保留。新 profile 使用相同的模板顺序。

## 隐藏官方连接器目录

LePal 的「连接器」标签页隐藏官方连接器目录，但保留功能：

- 列表视图只显示自定义 MCP 服务器区块及其「导入 MCP 服务器」和「添加 MCP 服务器」操作。
- `packages/experimental/client-ui-connectors/src/client/connectors.ts` 中的 `OFFICIAL_CONNECTORS_VISIBLE` 为 `false`。`ConnectorsTab` 接受 `showOfficialConnectors`，可在显式组合或测试中重新显示目录。
- 连接器状态读取、安装、启用、详情页、Host 连接器服务以及官方连接器组合包都保持不变；只隐藏目录界面。

## 内置内部插件索引

`plugin-market-bundle` 在 `packages/experimental/plugin-market-bundle/cordis.patch.yml` 中读取 `lepalServices.pluginIndexUrls` 作为 `plugin-market` 行的索引源。该服务由 `packages/bundle/web-app/cordis.patch.yml` 挂载的 `lepal-services` 行提供，默认按统一前置域名派生：`<LEPAL_PORTAL_URL>/private/index.json`（LePal 官方插件）与 `<LEPAL_PORTAL_URL>/public/index.json`（公共插件），详见 [统一前置服务器域名](LEPAL_PORTAL.md)。打包把这两个 URL 写入制品的 `dshLePalPortal.pluginIndexUrls`，运行时通过 `LEPAL_PACKAGED_PLUGIN_INDEX_URLS` 回退提供，因此源码中没有实际索引域名或占位地址。源码直接运行时默认不配置任何索引；在 `cordis.patch.yml` 的 `lepal-services` 行设置 `pluginIndexUrls`，或显式设置环境变量 `LEPAL_PLUGIN_INDEX_URLS`（JSON 字符串数组），可覆盖内置默认值。索引列表仍是 profile 设置，因此用户保存的索引源会覆盖组合包默认值。

## 验证

[official-bundles 测试](../packages/util/official-bundles/tests/official-bundles.spec.ts)、[app-boot profile 测试](../packages/boot/app-boot/tests/profile.spec.ts)、[Desktop project-manager 测试](../apps/desktop/tests/project-manager.spec.ts)、[可选组合包组合测试](../scripts/optional-bundles.spec.ts)和[连接器标签页测试](../packages/experimental/client-ui-connectors/tests/connectors-tab.client.spec.tsx)覆盖这些例外；[LePal 门户测试](../apps/desktop/tests/lepal-portal.spec.ts)、[Desktop Host 内置默认值测试](../apps/desktop-host/tests/lepal-portal.spec.ts)和 [Web 反馈与认证配置测试](../packages/bundle/web-app/tests/product-analytics.spec.ts)覆盖派生、内置和覆盖优先级。
