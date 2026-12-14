---
description: "在设置中展示 LePal 已发布版本的用户可感知变化。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-changelog

[English](README.md) | 中文

## 概述

本包在设置中增加 LePal 更新日志页面。每个已发布版本按最新在前展示用户可感知的变化；条目随浏览器包一起提供，因此页面不需要 Host 或网络访问。本包不增加设置项，也不产生模型可见内容。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延后事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

LePal 的发布组合会挂载本包，无需安装、启用或配置。

### 何时选择它

当 LePal 构建需要在设置内提供更新日志时选择本包。页面是增量组件：只注册一个 `settings.section` 贡献，不改动现有分区。

### 最小配置

本包没有配置字段。

-----

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节——点击展开</summary>

`apply` 注册 `changelog` 字典与一个 `settings.section` 贡献（`id: 'changelog'`，order 90）。分区按最新在前渲染 `src/client/entries.ts` 中的条目，并给第一条加「最新」徽章。每个分组和条目都通过 locale 键命名，所有可见文字都留在字典中。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [ui-settings](../ui-settings/README.zh.md) — 声明 `settings.section` 槽契约。
- [ui-settings-general](../ui-settings-general/README.zh.md) — 渲染设置导航与分区的外壳。

-----

<a id="model-experience"></a>
## 模型体验

无；本包只贡献浏览器界面。

#### KV Cache 影响

无；本包不组装或发送模型请求。

## 已知限制与延后事项

<a id="known-limitations-and-deferred-work"></a>

- **未读徽章** — 页面尚未在设置导航中标记新版本。
- **两种语言** — 条目提供英文与简体中文；其他语言回退到英文。

<a id="dev-note"></a>
### 开发备注

条目位于 `src/client/entries.ts`；新增版本时同步维护 [LEPAL_CHANGELOG.md](../../../lepal/LEPAL_CHANGELOG.md)。
