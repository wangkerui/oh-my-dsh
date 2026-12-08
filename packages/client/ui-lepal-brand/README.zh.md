---
description: "在侧栏和空白首页展示 LePal 名称与标识。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-brand

[English](README.md) | 中文

## 概述

本包在侧栏提供 LePal 标识和名称，并在空白首页提供 LePal 标识。随产品提供的 Web 与 Desktop 组合以本包替代官方品牌插件，因此两种构建 profile 展示同一品牌。本包不提供设置，也不产生模型可见内容。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

随产品提供的 Web 与 Desktop 组合已经挂载本包。它不需要安装、启用或配置。

### 何时选择

当产品需要展示 LePal 而不是上游 DeepSeek Harness 品牌时选择本包。使用本包替代 `ui-brand-official`；两者是同一组侧栏 slot 的互斥填充。本包不提供官方首页装饰层，因此空白首页保持无装饰背景。

### 最小配置

本包没有配置字段。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

`apply` 以一组声明感知的注册安装三个填充：`sidebar.brand.mark`、`sidebar.brand.name` 和 `conversation.hero.brand.mark`。嵌套的 `ctx.slots.inject()` 调用等待三个声明，因此激活顺序不影响结果；声明消失时整组撤回，重新声明后整组再次安装。标识是侧栏和首页共用的内联 SVG，仅用于装饰；侧栏名称承载产品文本。

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [ui-sidebar](../ui-sidebar/README.zh.md)——声明侧栏品牌 slot 并渲染回退。
- [ui-conversation](../ui-conversation/README.zh.md)——声明空白首页品牌 slot。
- [Web 客户端架构](../../../docs/subsystems/web-client.zh.md)——浏览器插件和 slot 如何加载。

-----

<a id="model-experience"></a>
## 模型体验

无，因为本包只贡献浏览器呈现。

#### KV Cache 影响

无；本包既不组装也不发送模型请求。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- **固定图形**——需要其他图形的部署应组合另一个填充包。

<a id="dev-note"></a>
### 开发备注

无。
