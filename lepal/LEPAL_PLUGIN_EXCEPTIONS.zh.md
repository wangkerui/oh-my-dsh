# LePal 插件特例说明

[English](LEPAL_PLUGIN_EXCEPTIONS.md) | 中文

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

`plugin-market-bundle` 在 `packages/experimental/plugin-market-bundle/cordis.patch.yml` 中为 `plugin-market` 行配置一个内置内部索引源：

```yaml
config:
  indexes:
    - https://internal-plugin-index.invalid/index.json
```

该地址是占位值，等待 LePal 内部索引发布。提供真实地址时只需替换该条目。索引列表仍是 profile 设置，因此用户保存的索引源会覆盖组合包默认值。

## 验证

[official-bundles 测试](../packages/util/official-bundles/tests/official-bundles.spec.ts)、[app-boot profile 测试](../packages/boot/app-boot/tests/profile.spec.ts)、[Desktop project-manager 测试](../apps/desktop/tests/project-manager.spec.ts)、[可选组合包组合测试](../scripts/optional-bundles.spec.ts)和[连接器标签页测试](../packages/experimental/client-ui-connectors/tests/connectors-tab.client.spec.tsx)覆盖这些例外。
